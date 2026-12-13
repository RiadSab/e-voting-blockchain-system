import type { ReactNode } from "react";
import { NavLink, Outlet, ScrollRestoration } from "react-router-dom";
import { AuthProvider } from "../auth/AuthProvider";
import { useAuth } from "../auth/auth";
import { keycloak } from "../auth/keycloak";

function Shell({ nav, aside }: { nav?: ReactNode; aside: ReactNode }) {
  return (
    <>
      <header className="header">
        <div className="header-inner">
          <NavLink className="brand" to="/">
            <img src="/favicon.svg" alt="" />
            E-Vote
          </NavLink>
          <nav className="nav" aria-label="Main">
            <NavLink to="/elections">Elections</NavLink>
            <a href="/verify">Verify</a>
            {nav}
          </nav>
          <div className="account">{aside}</div>
        </div>
      </header>
      <main>
        <Outlet />
      </main>
      <ScrollRestoration />
    </>
  );
}

function AccountShell() {
  const { status, username, roles } = useAuth();
  return (
    <Shell
      nav={roles.includes("ADMIN") && <NavLink to="/admin">Admin</NavLink>}
      aside={
        status === "signedIn" ? (
          <>
            <span>{username}</span>
            <button
              className="button ghost compact"
              onClick={() => keycloak.logout({ redirectUri: location.origin })}
            >
              Sign out
            </button>
          </>
        ) : (
          <button
            className="button ghost compact"
            disabled={status !== "signedOut"}
            onClick={() => keycloak.login()}
          >
            {status === "unavailable" ? "Sign-in unavailable" : "Sign in"}
          </button>
        )
      }
    />
  );
}

export const AccountLayout = () => (
  <AuthProvider>
    <AccountShell />
  </AuthProvider>
);
