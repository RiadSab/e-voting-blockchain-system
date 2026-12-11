import { expect, test } from "vitest";
import { phaseAt } from "./phase";

const election = { registrationStart: 10, registrationEnd: 20, votingStart: 30, votingEnd: 40 };

test.each([
  [9, "upcoming"],
  [10, "registration"],
  [20, "registration"],
  [21, "waiting"],
  [29, "waiting"],
  [30, "voting"],
  [40, "voting"],
  [41, "closed"],
])("at %i the election is %s", (now, phase) => {
  expect(phaseAt(election, now)).toBe(phase);
});
