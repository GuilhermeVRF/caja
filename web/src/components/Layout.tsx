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

export function Layout() {
  return (
    <div className="shell">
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
        <div className="mobile-topbar">
          <Brand />
          <div className="row">
            <InstallButton />
            <NavLink to="/perfil" className="icon-btn" aria-label="Perfil">
              <UserIcon />
            </NavLink>
          </div>
        </div>
        <Outlet />
      </main>

      <aside className="chat-panel">
        <Chat variant="panel" />
      </aside>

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
