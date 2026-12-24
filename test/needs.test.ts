import { describe, expect, it } from "vitest";
import { buildBoard, escapeHtml, isAssistantName, resolveNeed, safeEqual, validateAssistantFile } from "../src/needs";

const file = {
  agent: "Books",
  updated: "2026-01-15T09:00:00Z",
  needs: [
    { id: "a", title: "Approve draft report", since: "2026-01-10", priority: "normal" },
    { id: "b", title: "Confirm bank reconciliation", since: "2026-01-12", priority: "high" },
    { id: "c", title: "Snoozed question", since: "2026-01-01", snoozed_until: "2099-01-01T00:00:00Z" },
  ],
};

function validate(x: unknown) {
  const r = validateAssistantFile(x);
  if (!r.ok) throw new Error(r.errors.join(", "));
  return r.file;
}

describe("validation", () => {
  it("accepts a well-formed file", () => {
    expect(validateAssistantFile(file).ok).toBe(true);
  });
  it("rejects duplicate ids and bad priorities", () => {
    const r = validateAssistantFile({ agent: "X", updated: "2026-01-01T00:00:00Z", needs: [
      { id: "a", title: "one" }, { id: "a", title: "two", priority: "urgent" },
    ] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.length).toBeGreaterThanOrEqual(2);
  });
  it("drops non-https links", () => {
    const r = validateAssistantFile({ agent: "X", updated: "2026-01-01T00:00:00Z", needs: [
      { id: "a", title: "one", link: "javascript:alert(1)" },
    ] });
    expect(r.ok && r.file.needs[0].link).toBeUndefined();
  });
  it("checks assistant names", () => {
    expect(isAssistantName("books")).toBe(true);
    expect(isAssistantName("../etc")).toBe(false);
  });
});

describe("board", () => {
  it("sorts high priority first and hides snoozed items", () => {
    const board = buildBoard([{ assistant: "books", file: validate(file) }], new Date("2026-02-01T00:00:00Z"));
    expect(board.map((i) => i.id)).toEqual(["b", "a"]);
  });
});

describe("resolve", () => {
  it("removes one item by id", () => {
    const r = resolveNeed(validate(file), "a");
    expect(r.removed).toBe(true);
    expect(r.file.needs.map((n) => n.id)).toEqual(["b", "c"]);
  });
  it("reports when nothing matched", () => {
    expect(resolveNeed(validate(file), "zzz").removed).toBe(false);
  });
});

describe("security helpers", () => {
  it("compares keys safely", async () => {
    expect(await safeEqual("abc", "abc")).toBe(true);
    expect(await safeEqual("abc", "abd")).toBe(false);
  });
  it("escapes HTML", () => {
    expect(escapeHtml("<b>&")).toBe("&lt;b&gt;&amp;");
  });
});
