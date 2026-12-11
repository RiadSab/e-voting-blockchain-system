import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { getElection } from "../api/catalog";
import { ApiError } from "../api/http";
import { getVote, submitVote, type VotePayload } from "../api/relay";
import { prepareVote } from "../crypto/prepareVote";
import { election, renderPage } from "../test/render";
import { VotePage } from "./VotePage";

vi.mock("../api/catalog");
vi.mock("../api/relay");
vi.mock("../crypto/prepareVote");

const PASSPHRASE = "a b c d e f g h i j k l";
const payload = { electionAddress: "0x1" } as VotePayload;

beforeEach(() => {
  vi.mocked(getElection).mockResolvedValue(election("voting"));
  vi.mocked(prepareVote).mockReset().mockResolvedValue(payload);
  vi.mocked(submitVote).mockReset().mockResolvedValue({ operationId: "op", state: "queued" });
  vi.mocked(getVote).mockResolvedValue({ operationId: "op", state: "confirmed", txHash: "0xabc" });
});
afterEach(cleanup);

async function castBallot(passphrase = PASSPHRASE) {
  renderPage(<VotePage />);
  await userEvent.click(await screen.findByRole("radio", { name: /Bilal/ }));
  await userEvent.type(screen.getByLabelText(/passphrase/), passphrase);
  await userEvent.click(screen.getByRole("button", { name: "Cast ballot" }));
}

test("relays the prepared ballot and shows a receipt without the choice", async () => {
  await castBallot();
  expect(await screen.findByText("0xabc")).toBeTruthy();
  expect(vi.mocked(prepareVote).mock.calls[0][0]).toMatchObject({ slot: 1, passphrase: PASSPHRASE });
  expect(submitVote).toHaveBeenCalledWith(payload);
  expect(document.body.textContent).not.toContain("Bilal");
});

test("explains a second vote", async () => {
  vi.mocked(submitVote).mockRejectedValue(new ApiError("Key already used", 409, "IDEMPOTENCY_CONFLICT"));
  await castBallot();
  expect((await screen.findByRole("alert")).textContent).toMatch(/already cast/);
});

test("keeps the choice and the words after a failed attempt", async () => {
  vi.mocked(prepareVote).mockRejectedValue(new Error("Not registered"));
  await castBallot();
  await screen.findByText("Not registered");
  expect(screen.getByLabelText<HTMLTextAreaElement>(/passphrase/).value).toBe(PASSPHRASE);
  expect(screen.getByRole<HTMLInputElement>("radio", { name: /Bilal/ }).checked).toBe(true);
});

test("asks for all the words before doing anything", async () => {
  await castBallot("only three words");
  expect(screen.getByRole("alert").textContent).toMatch(/all 12 words/);
  expect(prepareVote).not.toHaveBeenCalled();
});

test("shows no ballot while voting is closed", async () => {
  vi.mocked(getElection).mockResolvedValue(election("registration"));
  renderPage(<VotePage />);
  expect(await screen.findByText(/Voting is not open/)).toBeTruthy();
  expect(screen.queryByRole("radio")).toBeNull();
});
