import { beforeEach, expect, test } from "vitest";
import { forgetRequestKey, requestKey } from "./requestKey";

beforeEach(() => sessionStorage.clear());

test("reuses the key for the same content, even after a reload", () => {
  const key = requestKey("election", { title: "Council" });
  expect(requestKey("election", { title: "Council" })).toBe(key);
  expect(JSON.parse(sessionStorage.getItem("request-key:election")!).key).toBe(key);
});

test("makes a new key when the content changes or the request succeeded", () => {
  const key = requestKey("election", { title: "Council" });
  expect(requestKey("election", { title: "Board" })).not.toBe(key);
  const next = requestKey("election", { title: "Board" });
  forgetRequestKey("election");
  expect(requestKey("election", { title: "Board" })).not.toBe(next);
});
