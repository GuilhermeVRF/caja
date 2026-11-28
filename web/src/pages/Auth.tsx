import { useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { api } from "../api";
import { ErrorBox } from "../components/ui";

export function AuthPage() {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const user = mode === "login" ? await api.login(email, password) : await api.register(email, password);
      queryClient.setQueryData(["me"], user);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth">
      <div className="auth-card">
        <div className="auth-logo">
          <img src="/icon-192.png" alt="" />
          <h1>Cajá</h1>
          <p className="muted">Dieta, compras e vale-alimentação no mesmo lugar.</p>
        </div>

        <form className="card form-grid" onSubmit={submit}>
          <div className="segmented" style={{ justifySelf: "center" }}>
            <button type="button" aria-pressed={mode === "login"} onClick={() => setMode("login")}>
              Entrar
            </button>
            <button type="button" aria-pressed={mode === "register"} onClick={() => setMode("register")}>
              Criar conta
            </button>
          </div>
          <div className="field">
            <label htmlFor="email">E-mail</label>
            <input id="email" className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="password">Senha</label>
            <input
              id="password"
              className="input"
              type="password"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              minLength={8}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {mode === "register" && <span className="muted small">Mínimo de 8 caracteres.</span>}
          </div>
          <ErrorBox error={error} />
          <button className="btn block" disabled={busy}>
            {busy ? "Aguarde…" : mode === "login" ? "Entrar" : "Criar conta"}
          </button>
        </form>
      </div>
    </div>
  );
}
