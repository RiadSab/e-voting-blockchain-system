import { useEffect, useState, type PropsWithChildren } from "react";
import { AuthContext, type Auth, type Role } from "./auth";
import { initKeycloak, keycloak } from "./keycloak";

export function AuthProvider({ children }: PropsWithChildren) {
  const [auth, setAuth] = useState<Auth>({ status: "loading", roles: [] });

  useEffect(() => {
    let active = true;
    initKeycloak().then(
      (signedIn) =>
        active &&
        setAuth({
          status: signedIn ? "signedIn" : "signedOut",
          username: keycloak.tokenParsed?.preferred_username,
          roles: (keycloak.realmAccess?.roles ?? []).filter((r): r is Role => r === "ADMIN" || r === "VOTER"),
        }),
      () => active && setAuth({ status: "unavailable", roles: [] }),
    );
    return () => {
      active = false;
    };
  }, []);

  return <AuthContext value={auth}>{children}</AuthContext>;
}
