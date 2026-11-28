# Cajá 🟡

App pessoal de dieta que cabe no vale-alimentação (VA). O nome vem do Caju, o VA que inspirou o projeto.

- **Hoje:** refeições do dia, marcar o que comeu, calorias e macros consumidos, saldo do VA.
- **Semana:** cardápio de 7 dias, avaliação de macros e custo, edição manual e rascunhos do assistente.
- **Compras:** feira da semana e mercearia do mês, com checklist e estimativa de custo; registrar compra com os itens marcados.
- **VA:** saldo, projeção do mês, gasto por categoria e alertas (preço que subiu, compra acima do planejado).
- **Assistente:** agente com a Claude API que ajusta o cardápio (sempre validando macros e orçamento) e registra e consulta gastos.
- **PWA instalável**, com layout responsivo: barra inferior no celular, menu lateral no desktop e assistente fixo à direita em telas largas.

## Rodando

Requisitos: Docker com Compose.

```bash
cp .env.example .env
```

Preencha `POSTGRES_PASSWORD`, `JWT_SECRET` e `ANTHROPIC_API_KEY` (opcional: sem ela o app funciona, só o assistente fica desativado).

```bash
docker compose up -d --build
```

- App: http://localhost:3000
- API (docs interativas): http://localhost:8010/docs

Na subida, a API aplica as migrações (Alembic) e importa alimentos, preços e o cardápio-modelo de `data/` (idempotente).

## Arquitetura

| Serviço | Stack | Papel |
|---|---|---|
| `web` | React 19 + Vite + vite-plugin-pwa, servido por nginx | PWA; o nginx faz proxy de `/api` para a API |
| `api` | Python 3.12, FastAPI, SQLAlchemy 2, Alembic, SDK `anthropic` | REST, autenticação, cálculo nutricional, agente |
| `db` | PostgreSQL 16 | Dados (volume `pgdata`); banco `caja_test` para testes |

Pontos principais do código:

- `api/app/nutrition.py`: metas (Mifflin-St Jeor), avaliação de cardápio e lista de compras. Funções puras, sem I/O.
- `api/app/services.py`: preços atuais (o preço do cupom do usuário vence a pesquisa pública), saldo do VA e alertas.
- `api/app/agent/`: ferramentas do agente e o loop da Claude API (`claude-opus-5-5`, com fallback de recusa no servidor). O agente só age pelas ferramentas, e `save_menu_draft` recusa cardápios fora das metas ou do orçamento.
- `web/src/pages/`: uma tela por arquivo; `web/src/styles.css` concentra os tokens do tema "tropical quente".

Autenticação: e-mail e senha (argon2), sessão em cookie httpOnly com JWT. Cada usuário tem perfil, cardápio, compras e conversas próprios. Alimentos e preços de pesquisa são compartilhados.

## Testes

```bash
docker build --build-arg INSTALL_DEV=true -t caja-api-test -f api/Dockerfile .
```

```bash
docker run --rm --network caja_default -v "$PWD/api:/app" -v "$PWD/data:/app/data" -e DATABASE_URL="postgresql+psycopg://caja:$(grep ^POSTGRES_PASSWORD .env | cut -d= -f2)@db:5432/caja" caja-api-test python -m pytest -q
```

## Desenvolvimento do front

```bash
cd web && npm install && npm run dev
```

O Vite roda em http://localhost:5173 e faz proxy de `/api` para http://localhost:8010.

Para regenerar os ícones: `python3 web/scripts/make_icons.py`.

## Dados de referência

`data/` traz a tabela nutricional (TACO), os preços de referência de Belo Horizonte (novembro de 2026) e o cardápio-modelo usados no seed. `scripts/evaluate_menu.py` avalia o cardápio-modelo pela linha de comando.

> As metas e os macros são estimativas e não substituem um nutricionista.
