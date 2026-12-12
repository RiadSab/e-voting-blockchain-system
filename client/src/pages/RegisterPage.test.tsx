import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { getElection } from "../api/catalog";
import { checkCard, getRegistration, register, type Operation } from "../api/server";
import { toCommitment } from "../crypto/passphrase";
import { election, renderPage } from "../test/render";
import { RegisterPage } from "./RegisterPage";

vi.mock("../api/catalog");
vi.mock("../api/server");

beforeEach(() => {
  vi.mocked(getElection).mockResolvedValue(election("registration"));
  vi.mocked(getRegistration).mockResolvedValue(null);
  vi.mocked(register).mockReset().mockResolvedValue({ state: "confirmed" } as Operation);
  vi.mocked(checkCard).mockReset().mockResolvedValue({ givenNames: "OMAR", surname: "TAZI" });
});

const CARD = { format: "evote-mock-cnie/v1", dg1: "eyJ9", signature: "c2ln" };

async function scan(text = JSON.stringify(CARD)) {
  await userEvent.upload(await screen.findByLabelText(/Scan card/), new File([text], "card.json", { type: "application/json" }));
}
afterEach(cleanup);

async function writeDownWords() {
  await scan();
  await userEvent.click(await screen.findByRole("button", { name: "Continue" }));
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

test("sends the commitment and the card after the words are typed back", async () => {
  renderPage(<RegisterPage />);
  const words = await writeDownWords();
  await typeWords((i) => words[i]);

  expect(await screen.findByText("You are on the voter list.")).toBeTruthy();
  expect(vi.mocked(register).mock.calls).toEqual([["e1", toCommitment(words.join(" ")), CARD]]);
  expect(vi.mocked(checkCard).mock.calls).toEqual([["e1", CARD]]);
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

test("stops at a card the server refuses", async () => {
  vi.mocked(checkCard).mockRejectedValue(new Error("You must be 18 or older when voting opens."));
  renderPage(<RegisterPage />);
  await scan();
  expect((await screen.findByRole("alert")).textContent).toMatch(/18 or older/);
  expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
});

test("refuses a file that is not a card without sending it", async () => {
  renderPage(<RegisterPage />);
  await scan("hello");
  expect((await screen.findByRole("alert")).textContent).toMatch(/not an ID card/);
  expect(checkCard).not.toHaveBeenCalled();
});

test("offers to start again after a failed registration", async () => {
  vi.mocked(getRegistration).mockResolvedValue({ state: "failed", errorMessage: "chain unreachable" } as Operation);
  renderPage(<RegisterPage />);
  await userEvent.click(await screen.findByRole("button", { name: "Try again" }));
  expect(await screen.findByLabelText(/Scan card/)).toBeTruthy();
});
