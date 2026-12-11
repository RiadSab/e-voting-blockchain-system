import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { getElection } from "../api/catalog";
import { getRegistration, register, type Operation } from "../api/server";
import { toCommitment } from "../crypto/passphrase";
import { election, renderPage } from "../test/render";
import { RegisterPage } from "./RegisterPage";

vi.mock("../api/catalog");
vi.mock("../api/server");

beforeEach(() => {
  vi.mocked(getElection).mockResolvedValue(election("registration"));
  vi.mocked(getRegistration).mockResolvedValue(null);
  vi.mocked(register).mockReset().mockResolvedValue({ state: "confirmed" } as Operation);
});
afterEach(cleanup);

async function writeDownWords() {
  const list = await screen.findByRole("list", { name: "Your passphrase" });
  const words = [...list.children].map((item) => item.textContent!);
  await userEvent.click(screen.getByRole("checkbox"));
  await userEvent.click(screen.getByRole("button", { name: "Continue" }));
  return words;
}

async function typeWords(wordAt: (index: number) => string) {
  for (const input of screen.getAllByRole("textbox")) {
    await userEvent.clear(input);
    await userEvent.type(input, wordAt(Number(input.id.split("-")[1])));
  }
  await userEvent.click(screen.getByRole("button", { name: "Register" }));
}

test("sends only the commitment after the words are typed back", async () => {
  renderPage(<RegisterPage />);
  const words = await writeDownWords();
  await typeWords((i) => words[i]);

  expect(await screen.findByText("You are on the voter list.")).toBeTruthy();
  expect(vi.mocked(register).mock.calls).toEqual([["e1", toCommitment(words.join(" "))]]);
});

test("sends nothing when a word is wrong", async () => {
  renderPage(<RegisterPage />);
  await writeDownWords();
  await typeWords(() => "wrong");

  expect(screen.getByRole("alert").textContent).toMatch(/does not match/);
  expect(register).not.toHaveBeenCalled();
});

test("does not create a passphrase outside the registration window", async () => {
  vi.mocked(getElection).mockResolvedValue(election("voting"));
  renderPage(<RegisterPage />);
  expect(await screen.findByText(/Registration is not open/)).toBeTruthy();
  expect(screen.queryByRole("list", { name: "Your passphrase" })).toBeNull();
});
