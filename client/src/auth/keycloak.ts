import Keycloak from "keycloak-js";
import { config } from "../config";

export const keycloak = new Keycloak(config.keycloak);

let ready: Promise<boolean> | undefined;

export function initKeycloak() {
  ready ??= keycloak.init({
    onLoad: "check-sso",
    pkceMethod: "S256",
    checkLoginIframe: false,
    silentCheckSsoRedirectUri: `${location.origin}/silent-check-sso.html`,
  });
  return ready;
}

export async function getToken(): Promise<string> {
  await keycloak.updateToken(30).catch(() => keycloak.login());
  if (!keycloak.token) throw new Error("Sign in again to continue.");
  return keycloak.token;
}
