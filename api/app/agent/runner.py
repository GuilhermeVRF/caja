"""Agent loop: one user turn of the Cajá chat, including tool calls.

History is stored verbatim and thinking blocks are replayed on later turns. The
API rejects a replayed block whose prefix changed (system prompt or tools after a
deploy, or a receipt photo swapped for a placeholder), so requests ask it to drop
those blocks instead of failing. A turn is only persisted when it completes.
"""

import logging
from datetime import date

import anthropic
from sqlalchemy.orm import Session

from app.agent.tools import TOOLS, AgentContext, ToolError, run_tool
from app.config import get_settings
from app.models import ChatMessage, Conversation, Profile
from app.schemas import ImageIn

logger = logging.getLogger(__name__)

MAX_TOOL_ROUNDS = 12
MAX_TOKENS = 16000
FALLBACK_BETA = "server-side-fallback-2026-07-01"
THINKING_BINDING_BETA = "thinking-binding-controls-2026-08-01"
THINKING = {"type": "adaptive", "block_binding": {"prefix_mismatch_behavior": "drop_block"}}
IMAGE_PLACEHOLDER = "[Foto de cupom fiscal enviada]"

SYSTEM_PROMPT = """Você é o assistente do Cajá, um app pessoal de dieta que cabe no vale-alimentação (VA) do usuário. Converse em português do Brasil, de forma direta e amigável.

Você ajuda em duas frentes:
1. Montar e ajustar o cardápio semanal: trocas de alimentos, variações, adaptação a preço ou gosto. Todo cardápio precisa cobrir os 7 dias, ficar nas faixas de macros do perfil e caber no orçamento do VA. Use evaluate_menu para iterar e save_menu_draft para entregar; o usuário revisa e aplica o rascunho na tela Semana. Prefira mudar só o que foi pedido e mantenha o resto do cardápio ativo.
2. Acompanhar os gastos do VA: registrar compras que o usuário contar, informar saldo e projeção, comparar o gasto com o planejado e apontar desvios.

Macros, custos e saldos vêm sempre das ferramentas; não estime de cabeça nem invente preços ou alimentos fora do catálogo. Quantidades seguem a unidade do alimento: gramas no peso cru como comprado (com osso ou casca), unidades para ovos e ml para líquidos. Ao registrar uma compra, confirme os valores que o usuário informou; se faltar o total ou a data, pergunte.

Foto de cupom fiscal: quando o usuário mandar a foto de um cupom, leia loja, data, total e cada item (descrição, quantidade, unidade, valor). Chame get_shopping_list e list_foods e associe cada linha a um price_item_id quando for claramente o mesmo alimento. Converta a quantidade para kg, L ou un usando o tamanho da embalagem da descrição (ex.: "ARROZ 5KG" 1 UN = 5 kg); sem esse dado, use quantidade e unidade null. Responda com uma prévia em tabela de três colunas, que precisa caber na tela do celular: item | qtd | valor. Na coluna item, use o nome curto do alimento casado (ou a descrição do cupom resumida, se for novo) seguido do status em itálico: _na lista_, _catálogo_ ou _novo_. Abaixo da tabela, confira se a soma bate com o total do cupom e cite itens da lista que não aparecem. Não registre nada antes do ok explícito do usuário; depois do ok, chame register_purchase com os itens da prévia, usando item_id null para os novos. A imagem não fica salva no histórico, então a prévia precisa trazer todos os dados necessários para o registro. Se a foto estiver ilegível ou não for um cupom fiscal, diga isso e peça outra.

Responda de forma curta. O chat exibe Markdown: use negrito para valores importantes, listas curtas para itens e tabela apenas para comparar opções; evite títulos.

Você não substitui nutricionista ou médico. Para sintomas, doenças ou dietas clínicas, oriente procurar um profissional."""


class AgentUnavailable(Exception):
    """Raised when the agent cannot run (missing key, API failure, refusal)."""


def run_turn(
    db: Session, profile: Profile, conversation: Conversation, user_text: str, image: ImageIn | None = None
) -> tuple[str, list[dict]]:
    """Run one chat turn and persist it.

    Args:
        db: Open session; committed by this function on success.
        profile: Profile of the user chatting.
        conversation: Conversation the turn belongs to.
        user_text: What the user typed; may be empty when an image is sent.
        image: Optional photo (a store receipt) sent with the message. It is
            shown to the model during this turn only and replaced by a text
            placeholder in the stored history.

    Returns:
        The assistant's final text and the actions taken (draft saved, purchase registered).

    Raises:
        AgentUnavailable: When the API key is missing, the API fails or the request is declined.
    """
    settings = get_settings()
    if not settings.anthropic_api_key:
        raise AgentUnavailable("O assistente ainda não foi configurado: defina ANTHROPIC_API_KEY no .env.")

    client = anthropic.Anthropic(api_key=settings.anthropic_api_key)
    context = AgentContext(db=db, profile=profile)
    history = [{"role": message.role, "content": message.content} for message in conversation.messages]
    new_messages: list[dict] = [{"role": "user", "content": _user_content(user_text, image)}]

    for _ in range(MAX_TOOL_ROUNDS):
        response = _create_message(client, history + new_messages)
        if response.stop_reason == "refusal":
            db.rollback()
            raise AgentUnavailable("Não consigo ajudar com esse pedido. Tente reformular.")

        assistant_content = [block.model_dump(mode="json", exclude_none=True) for block in response.content]
        new_messages.append({"role": "assistant", "content": assistant_content})

        tool_uses = [block for block in response.content if block.type == "tool_use"]
        if response.stop_reason != "tool_use" or not tool_uses:
            reply = _final_text(response)
            if response.stop_reason == "max_tokens":
                reply += "\n\n(A resposta foi cortada por tamanho.)"
            _persist(db, conversation, new_messages, user_text)
            return reply, context.actions

        new_messages.append({"role": "user", "content": [_tool_result(context, block) for block in tool_uses]})

    db.rollback()
    raise AgentUnavailable("O assistente não terminou a tarefa a tempo. Tente um pedido mais específico.")


def _user_content(user_text: str, image: ImageIn | None) -> str | list[dict]:
    text = f"[Hoje: {date.today().isoformat()}]\n{user_text}"
    if image is None:
        return text
    return [
        {"type": "image", "source": {"type": "base64", "media_type": image.media_type, "data": image.data}},
        {"type": "text", "text": text},
    ]


def _without_images(content: str | list[dict]) -> str | list[dict]:
    if isinstance(content, str):
        return content
    return [{"type": "text", "text": IMAGE_PLACEHOLDER} if block.get("type") == "image" else block for block in content]


def _create_message(client: anthropic.Anthropic, messages: list[dict]):
    settings = get_settings()
    try:
        return client.beta.messages.create(
            model=settings.agent_model,
            max_tokens=MAX_TOKENS,
            system=SYSTEM_PROMPT,
            tools=TOOLS,
            messages=messages,
            thinking=THINKING,
            output_config={"effort": settings.agent_effort},
            cache_control={"type": "ephemeral"},
            betas=[FALLBACK_BETA, THINKING_BINDING_BETA],
            fallbacks="default",
        )
    except anthropic.AuthenticationError:
        raise AgentUnavailable("A chave da API da Anthropic é inválida. Confira ANTHROPIC_API_KEY.") from None
    except anthropic.RateLimitError:
        raise AgentUnavailable("Muitas requisições ao assistente agora. Tente de novo em instantes.") from None
    except anthropic.BadRequestError as error:
        logger.error("Agent request rejected: %s", error.message)
        raise AgentUnavailable("O assistente recusou a requisição. Veja os logs da API.") from None
    except anthropic.APIStatusError as error:
        logger.error("Agent API error %s: %s", error.status_code, error.message)
        raise AgentUnavailable("O serviço do assistente está instável. Tente de novo em instantes.") from None
    except anthropic.APIConnectionError:
        raise AgentUnavailable("Sem conexão com o serviço do assistente.") from None


def _tool_result(context: AgentContext, block) -> dict:
    try:
        content = run_tool(context, block.name, block.input)
        return {"type": "tool_result", "tool_use_id": block.id, "content": content}
    except ToolError as error:
        return {"type": "tool_result", "tool_use_id": block.id, "content": str(error), "is_error": True}


def _final_text(response) -> str:
    return "\n\n".join(block.text for block in response.content if block.type == "text").strip()


def _persist(db: Session, conversation: Conversation, new_messages: list[dict], user_text: str) -> None:
    if conversation.title is None:
        conversation.title = user_text.strip()[:80] or "Cupom fiscal"
    for message in new_messages:
        content = _without_images(message["content"]) if message["role"] == "user" else message["content"]
        db.add(ChatMessage(conversation_id=conversation.id, role=message["role"], content=content))
    db.commit()
