// Pure helpers for the needs board: validation, merging and sorting.
// No Worker or KV APIs here, so these are easy to unit test.

export type Priority = "high" | "normal" | "low";

export interface Need {
  id: string;
  title: string;
  detail?: string;
  since?: string; // YYYY-MM-DD
  priority?: Priority;
  link?: string;
  snoozed_until?: string; // ISO timestamp
}

export interface AssistantFile {
  agent: string;
  updated: string;
  needs: Need[];
}

export interface BoardItem extends Need {
  assistant: string;
  priority: Priority;
}

const NAME_RE = /^[a-z0-9_-]{1,32}$/;
const ID_RE = /^[A-Za-z0-9._:-]{1,64}$/;
const PRIORITIES: Priority[] = ["high", "normal", "low"];
const MAX_NEEDS = 200;

export function isAssistantName(name: string): boolean {
  return NAME_RE.test(name);
}

function isShortString(v: unknown, max: number): v is string {
  return typeof v === "string" && v.length > 0 && v.length <= max;
}

/** Returns a cleaned file, or a list of human-readable problems. */
export function validateAssistantFile(
  input: unknown,
): { ok: true; file: AssistantFile } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, errors: ["body must be a JSON object"] };
  }
  const o = input as Record<string, unknown>;
  if (!isShortString(o.agent, 64)) errors.push("agent must be a non-empty string (max 64)");
  if (!isShortString(o.updated, 40) || Number.isNaN(Date.parse(o.updated))) {
    errors.push("updated must be an ISO timestamp");
  }
  if (!Array.isArray(o.needs)) errors.push("needs must be an array");
  else if (o.needs.length > MAX_NEEDS) errors.push(`needs may contain at most ${MAX_NEEDS} items`);

  const needs: Need[] = [];
  const seen = new Set<string>();
  if (Array.isArray(o.needs)) {
    o.needs.forEach((raw, i) => {
      if (!raw || typeof raw !== "object") {
        errors.push(`needs[${i}] must be an object`);
        return;
      }
      const n = raw as Record<string, unknown>;
      if (typeof n.id !== "string" || !ID_RE.test(n.id)) errors.push(`needs[${i}].id is missing or invalid`);
      else if (seen.has(n.id)) errors.push(`needs[${i}].id "${n.id}" is duplicated`);
      else seen.add(n.id);
      if (!isShortString(n.title, 200)) errors.push(`needs[${i}].title must be a non-empty string (max 200)`);
      if (n.priority !== undefined && !PRIORITIES.includes(n.priority as Priority)) {
        errors.push(`needs[${i}].priority must be high, normal or low`);
      }
      if (n.detail !== undefined && (typeof n.detail !== "string" || n.detail.length > 2000)) {
        errors.push(`needs[${i}].detail must be a string (max 2000)`);
      }
      const item: Need = { id: String(n.id), title: String(n.title) };
      if (typeof n.detail === "string") item.detail = n.detail;
      if (typeof n.since === "string") item.since = n.since.slice(0, 40);
      if (n.priority !== undefined) item.priority = n.priority as Priority;
      if (typeof n.link === "string" && /^https:\/\//.test(n.link)) item.link = n.link.slice(0, 500);
      if (typeof n.snoozed_until === "string") item.snoozed_until = n.snoozed_until.slice(0, 40);
      needs.push(item);
    });
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, file: { agent: o.agent as string, updated: o.updated as string, needs } };
}

const RANK: Record<Priority, number> = { high: 0, normal: 1, low: 2 };

/** Combine every assistant file into one board, high priority first, then oldest first. */
export function buildBoard(
  files: { assistant: string; file: AssistantFile }[],
  now: Date = new Date(),
): BoardItem[] {
  const items: BoardItem[] = [];
  for (const { assistant, file } of files) {
    for (const n of file.needs) {
      if (n.snoozed_until && Date.parse(n.snoozed_until) > now.getTime()) continue;
      items.push({ ...n, assistant: file.agent || assistant, priority: n.priority ?? "normal" });
    }
  }
  items.sort((a, b) => {
    const p = RANK[a.priority] - RANK[b.priority];
    if (p !== 0) return p;
    return (a.since ?? "9999").localeCompare(b.since ?? "9999") || a.id.localeCompare(b.id);
  });
  return items;
}

/** Remove one need by id. Returns the new file and whether anything was removed. */
export function resolveNeed(file: AssistantFile, id: string, now: Date = new Date()): { file: AssistantFile; removed: boolean } {
  const needs = file.needs.filter((n) => n.id !== id);
  return { file: { ...file, needs, updated: now.toISOString() }, removed: needs.length !== file.needs.length };
}

/** Constant-time string comparison (compares SHA-256 digests so lengths don't leak). */
export async function safeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  const x = new Uint8Array(ha);
  const y = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
