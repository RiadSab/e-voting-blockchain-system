import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { Election } from "../api/types";

const now = Math.floor(Date.now() / 1000);

export const election = (open: "registration" | "voting"): Election => ({
  id: "e1",
  title: "Council",
  description: "",
  chainId: "31337",
  onChainId: "1",
  contractAddress: "0x1111111111111111111111111111111111111111",
  semaphoreAddress: "0x2222222222222222222222222222222222222222",
  semaphoreGroupId: "0",
  publicKeyX: "0x1",
  publicKeyY: "0x2",
  metadataCid: "cid",
  metadataHash: "0x00",
  registrationStart: now - 100,
  registrationEnd: open === "registration" ? now + 100 : now - 50,
  votingStart: open === "registration" ? now + 200 : now - 50,
  votingEnd: now + 300,
  minimumAge: 18,
  candidates: ["Amina", "Bilal"].map((firstName, slot) => ({
    id: `c${slot}`,
    firstName,
    lastName: "Test",
    partyName: "",
    slot,
    electionId: "e1",
  })),
});

export const renderPage = (page: ReactElement) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/elections/e1"]}>
        <Routes>
          <Route path="/elections/:id" element={page} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
