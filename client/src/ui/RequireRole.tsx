import { Outlet } from "react-router-dom";
import { useAuth, type Role } from "../auth/auth";
import { keycloak } from "../auth/keycloak";
import { Loading, Notice } from "./Feedback";

const WHO: Record<Role, string> = { ADMIN: "an administrator", VOTER: "a voter" };

export function RequireRole({ role }: { role: Role }) {
  const { status, username, roles } = useAuth();
  if (status === "signedIn" && roles.includes(role)) return <Outlet />;

  return (
    <div className="page narrow">
      {status === "loading" && <Loading what="your account" />}
      {status === "unavailable" && (
        <Notice tone="danger">The sign-in service is not reachable. Reload the page to try again.</Notice>
      )}
      {status === "signedIn" && (
        <Notice tone="warning">
          {username} is not {WHO[role]} account. Sign out and use another account.
        </Notice>
      )}
      {status === "signedOut" && (
        <div className="stack">
          <h1>Sign in to continue</h1>
          <p>This page needs {WHO[role]} account.</p>
          <button className="button" onClick={() => keycloak.login()}>
            Sign in
          </button>
        </div>
      )}
    </div>
  );
}
