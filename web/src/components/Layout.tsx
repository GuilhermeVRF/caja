import { useEffect, useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { Chat } from "./Chat";
import { CalendarIcon, CartIcon, HomeIcon, SparkIcon, UserIcon, WalletIcon } from "./icons";
import { InstallButton } from "./InstallButton";

const NAV = [
  { to: "/", label: "Hoje", icon: HomeIcon, end: true },
  { to: "/semana", label: "Semana", icon: CalendarIcon },
  { to: "/compras", label: "Compras", icon: CartIcon },
  { to: "/va", label: "VA", icon: WalletIcon },
];

const navClass = (base: string) => ({ isActive }: { isActive: boolean }) => `${base}${isActive ? " active" : ""}`;

const CHAT_COLLAPSED_KEY = "caja.chatCollapsed";

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(CHAT_COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function Layout() {
  const [chatCollapsed, setChatCollapsed] = useState(readCollapsed);

  useEffect(() => {
    try {
      localStorage.setItem(CHAT_COLLAPSED_KEY, chatCollapsed ? "1" : "0");
    } catch {
      // Storage unavailable; the panel state just won't survive a reload.
    }
  }, [chatCollapsed]);

  return (
    <div className={`shell ${chatCollapsed ? "chat-collapsed" : ""}`}>
      <aside className="sidebar" aria-label="Navegação">
        <Brand />
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className={navClass("side-link")}>
            <Icon /> {label}
          </NavLink>
        ))}
        <NavLink to="/assistente" className={navClass("side-link assistant-link")}>
          <SparkIcon /> Assistente
        </NavLink>
        <div className="spacer" />
        <InstallButton className="btn secondary small" />
        <NavLink to="/perfil" className={navClass("side-link")}>
          <UserIcon /> Perfil
        </NavLink>
      </aside>

      <main className="main">
        <Outlet />
      </main>

      {/* Hidden with CSS instead of unmounted, so an ongoing conversation survives collapsing. */}
      <aside className="chat-panel" aria-hidden={chatCollapsed}>
        <Chat variant="panel" onCollapse={() => setChatCollapsed(true)} />
      </aside>
      <button className="chat-fab" onClick={() => setChatCollapsed(false)} aria-label="Abrir assistente" title="Abrir assistente">
        <SparkIcon />
      </button>

      <nav className="bottom-nav" aria-label="Navegação">
        {NAV.slice(0, 2).map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className={navClass("nav-link")}>
            <Icon /> {label}
          </NavLink>
        ))}
        <NavLink to="/assistente" className={navClass("nav-assistant")} aria-label="Assistente">
          <SparkIcon />
        </NavLink>
        {NAV.slice(2).map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} className={navClass("nav-link")}>
            <Icon /> {label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

function Brand() {
  return (
    <NavLink to="/" className="brand">
      <img src="/favicon.svg" alt="" /> Cajá
    </NavLink>
  );
}
