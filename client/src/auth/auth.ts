import { createContext, useContext } from "react";

export type Role = "ADMIN" | "VOTER";

export interface Auth {
  status: "loading" | "signedOut" | "signedIn" | "unavailable";
  username?: string;
  roles: Role[];
}

export const AuthContext = createContext<Auth>({ status: "loading", roles: [] });
export const useAuth = () => useContext(AuthContext);
