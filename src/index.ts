// needs-tracker-demo: a minimal shared "needs" board for AI assistants.
//
// Each assistant owns one file (here: one KV key) listing what it is waiting on
// from its owner. The owner sees every assistant's open items on one board.
//
//   GET    /                         HTML board
//   GET    /api/needs                combined board as JSON
//   GET    /api/needs/:assistant     one assistant's file
//   PUT    /api/needs/:assistant     replace one assistant's file (key required)
//   POST   /api/needs/:assistant/:id/resolve   remove one item (key required)
//   GET    /health

import {
  buildBoard,
  escapeHtml,
  isAssistantName,
  resolveNeed,
  safeEqual,
  validateAssistantFile,
  type AssistantFile,
  type BoardItem,
} from "./needs";

export interface Env {
  NEEDS: KVNamespace;
  ASSISTANT_KEY?: string;
}

const PREFIX = "assistant:";
const MAX_BODY = 64 * 1024;

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

async function authorized(req: Request, env: Env): Promise<boolean> {
  // Fail closed: with no key configured, writes are refused.
  if (!env.ASSISTANT_KEY) return false;
  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  return token.length > 0 && (await safeEqual(token, env.ASSISTANT_KEY));
}

async function readAll(env: Env): Promise<{ assistant: string; file: AssistantFile }[]> {
  const out: { assistant: string; file: AssistantFile }[] = [];
  let cursor: string | undefined;
  do {
    const page = await env.NEEDS.list({ prefix: PREFIX, cursor });
    for (const k of page.keys) {
      const file = await env.NEEDS.get<AssistantFile>(k.name, "json");
      if (file) out.push({ assistant: k.name.slice(PREFIX.length), file });
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return out;
}

async function readJson(req: Request): Promise<unknown> {
  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > MAX_BODY) throw new Error("too_large");
  const text = await req.text();
  if (text.length > MAX_BODY) throw new Error("too_large");
  return JSON.parse(text);
}

function renderBoard(items: BoardItem[]): string {
  const rows = items.length
    ? items
        .map(
          (i) => '<li class="item ' + i.priority + '">' +
      '<span class="prio">' + escapeHtml(i.priority) + '</span>' +
      '<div><strong>' + escapeHtml(i.title) + '</strong>' +
      (i.detail ? '<p>' + escapeHtml(i.detail) + '</p>' : '') +
      '<small>' + escapeHtml(i.assistant) + (i.since ? ' &middot; since ' + escapeHtml(i.since) : '') + '</small></div>' +
    '</li>',
        )
        .join("\n")
    : '<li class="empty">Nothing is waiting.</li>';
  return '<!doctype html>\n' +
'<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">\n' +
'<title>Needs board (demo)</title>\n' +
'<style>\n' +
'  body{font:16px/1.5 system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 16px;color:#1d2433;background:#f6f7fb}\n' +
'  h1{margin-bottom:4px} .sub{color:#5b6475;margin-top:0}\n' +
'  ul{list-style:none;padding:0} .item{display:flex;gap:12px;background:#fff;border-radius:10px;padding:14px 16px;margin:10px 0;box-shadow:0 1px 2px rgba(0,0,0,.06)}\n' +
'  .item p{margin:4px 0;color:#3b4354} small{color:#6b7385}\n' +
'  .prio{font-size:12px;text-transform:uppercase;letter-spacing:.04em;padding:2px 8px;border-radius:999px;height:fit-content;background:#e6e9f0}\n' +
'  .high .prio{background:#fde7c7} .low .prio{background:#e3f1e6}\n' +
'  .banner{background:#fff6d6;border:1px solid #f0d98a;border-radius:8px;padding:8px 12px;font-size:14px}\n' +
'</style></head>\n' +
'<body>\n' +
'  <p class="banner">Demo with fake data only.</p>\n' +
'  <h1>Needs board</h1>\n' +
'  <p class="sub">' + items.length + ' open item' + (items.length === 1 ? '' : 's') + ' waiting on the owner</p>\n' +
'  <ul>' + rows + '</ul>\n' +
'  <p><small>JSON: <a href="/api/needs">/api/needs</a></small></p>\n' +
'</body></html>';
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);

    if (req.method === "GET" && url.pathname === "/health") return json({ ok: true, service: "needs-tracker-demo" });

    if (req.method === "GET" && url.pathname === "/") {
      const items = buildBoard(await readAll(env));
      return new Response(renderBoard(items), {
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
      });
    }

    if (parts[0] === "api" && parts[1] === "needs") {
      const assistant = parts[2];
      if (!assistant && req.method === "GET") {
        const items = buildBoard(await readAll(env));
        return json({ count: items.length, items });
      }
      if (assistant && !isAssistantName(assistant)) return json({ error: "invalid assistant name" }, 400);
      const key = PREFIX + assistant;

      if (assistant && parts.length === 3 && req.method === "GET") {
        const file = await env.NEEDS.get<AssistantFile>(key, "json");
        return file ? json(file) : json({ error: "not found" }, 404);
      }

      if (assistant && parts.length === 3 && req.method === "PUT") {
        if (!(await authorized(req, env))) return json({ error: "unauthorized" }, 401);
        let body: unknown;
        try {
          body = await readJson(req);
        } catch {
          return json({ error: "invalid or too large JSON body" }, 400);
        }
        const v = validateAssistantFile(body);
        if (!v.ok) return json({ error: "validation failed", details: v.errors }, 422);
        await env.NEEDS.put(key, JSON.stringify(v.file));
        return json({ ok: true, assistant, open: v.file.needs.length });
      }

      if (assistant && parts.length === 5 && parts[4] === "resolve" && req.method === "POST") {
        if (!(await authorized(req, env))) return json({ error: "unauthorized" }, 401);
        const file = await env.NEEDS.get<AssistantFile>(key, "json");
        if (!file) return json({ error: "not found" }, 404);
        const r = resolveNeed(file, parts[3]);
        if (r.removed) await env.NEEDS.put(key, JSON.stringify(r.file));
        return json({ ok: true, removed: r.removed, open: r.file.needs.length });
      }
    }

    return json({ error: "not found" }, 404);
  },
} satisfies ExportedHandler<Env>;
