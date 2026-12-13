import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createElection, getCandidates, getTransaction, type Operation } from "../../api/server";
import type { Candidate } from "../../api/types";
import { NewElectionPage } from "./NewElectionPage";

vi.mock("../../api/server");

const KEYGEN = "public key (put into election metadata / createElection):\n  x: 0x0a\n  y: 0x0b\n";

beforeEach(() => {
  sessionStorage.clear();
  vi.mocked(getCandidates).mockResolvedValue(
    ["Amina", "Bilal"].map((firstName, i) => ({ id: `c${i}`, firstName, lastName: "Test", partyName: "", slot: null, electionId: null }) as Candidate),
  );
  vi.mocked(createElection).mockReset().mockResolvedValue({ operationId: "op" } as Operation);
  vi.mocked(getTransaction).mockResolvedValue({ state: "confirmed", resourceId: "e1" } as Operation);
});
afterEach(cleanup);

async function openForm() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <NewElectionPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await userEvent.type(await screen.findByLabelText("Title"), "Council");
  await userEvent.click(screen.getByRole("button", { name: "Add Amina Test" }));
  await userEvent.click(screen.getByRole("button", { name: "Add Bilal Test" }));
}

const paste = (label: string, text: string) =>
  fireEvent.paste(screen.getByLabelText(label), { clipboardData: { getData: () => text } });

const publish = () => userEvent.click(screen.getByRole("button", { name: "Publish election" }));

test("pasting the keygen output into one field fills both", async () => {
  await openForm();
  paste("x", KEYGEN);
  expect(screen.getByLabelText<HTMLInputElement>("x").value).toBe("0x0a");
  expect(screen.getByLabelText<HTMLInputElement>("y").value).toBe("0x0b");
  await publish();
  expect(vi.mocked(createElection).mock.calls[0][0]).toMatchObject({ publicKeyX: "0x0a", publicKeyY: "0x0b" });
});

test("each field can also be typed on its own", async () => {
  await openForm();
  await userEvent.type(screen.getByLabelText("x"), "0x0a");
  await userEvent.type(screen.getByLabelText("y"), "0x0b");
  await publish();
  expect(vi.mocked(createElection).mock.calls[0][0]).toMatchObject({ publicKeyX: "0x0a", publicKeyY: "0x0b" });
});

test("refuses a coordinate that is not 0x hex", async () => {
  await openForm();
  await userEvent.type(screen.getByLabelText("x"), "0x0a");
  await userEvent.type(screen.getByLabelText("y"), "hello");
  await publish();
  expect(screen.getByRole("alert").textContent).toMatch(/both coordinates/);
  expect(createElection).not.toHaveBeenCalled();
});

test("refuses to take anything from the secret key file", async () => {
  await openForm();
  paste("y", JSON.stringify({ sk: "0x01", pk: { x: "0x0a", y: "0x0b" } }));
  expect(screen.getByRole("alert").textContent).toMatch(/secret key/);
  expect(screen.getByLabelText<HTMLInputElement>("x").value).toBe("");
});
