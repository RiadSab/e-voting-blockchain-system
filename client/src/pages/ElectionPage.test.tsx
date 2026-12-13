import { cleanup, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { getElection } from "../api/catalog";
import { AuthContext, type Auth } from "../auth/auth";
import { election, renderPage } from "../test/render";
import { ElectionPage } from "./ElectionPage";

vi.mock("../api/catalog");

beforeEach(() => vi.mocked(getElection).mockResolvedValue(election("registration")));
afterEach(cleanup);

const renderAs = (auth: Auth) =>
  renderPage(
    <AuthContext value={auth}>
      <ElectionPage />
    </AuthContext>,
  );

test("offers registration to voters and to visitors who are not signed in", async () => {
  renderAs({ status: "signedOut", roles: [] });
  expect(await screen.findByRole("link", { name: "Register to vote" })).toBeTruthy();
  cleanup();
  renderAs({ status: "signedIn", roles: ["VOTER"] });
  expect(await screen.findByRole("link", { name: "Register to vote" })).toBeTruthy();
});

test("does not offer registration to an admin account", async () => {
  renderAs({ status: "signedIn", roles: ["ADMIN"] });
  expect(await screen.findByText("Only voter accounts can register.")).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Register to vote" })).toBeNull();
});
