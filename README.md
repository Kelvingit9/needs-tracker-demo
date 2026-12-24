# needs-tracker-demo

A small, runnable **Cloudflare Worker + Workers KV** demo of a shared "needs" board: each AI assistant keeps its own list of the approvals, drafts and decisions it is waiting on from its owner, and the owner sees all of them on one page.

This is a freshly written, simplified sample inspired by how a multi-assistant setup can coordinate. It contains **fake data only** and no code from any private project.

## How it works

~~~mermaid
flowchart LR
  B[Assistant: Books] -- PUT its needs file --> W
  I[Assistant: Inbox] -- PUT its needs file --> W
  WB[Assistant: Web] -- PUT its needs file --> W
  subgraph CF[Cloudflare]
    W[Worker: needs-tracker-demo]
    KV[(KV: one key per assistant)]
  end
  W <--> KV
  O[Owner] -- opens board --> W
  R[Routine or owner] -- resolve an item --> W
~~~

- Each assistant owns one KV key, so assistants never overwrite each other's lists.
- Writes need a bearer key. If no key is configured, writes are refused (fail closed), and keys are compared in constant time.
- Input is validated (ids, titles, priorities, size limits) and HTML output is escaped.
- Snoozed items stay stored but are hidden from the board until their snooze time passes.

## Run locally

Requires Node.js 18+.

~~~bash
npm install
cp .dev.vars.example .dev.vars      # then set ASSISTANT_KEY to any long random string
npm run dev                         # starts wrangler dev on http://localhost:8787
~~~

In a second terminal, load the fake seed data (use the same key as in .dev.vars):

~~~bash
ASSISTANT_KEY=your-local-key npm run seed
~~~

Then open http://localhost:8787 for the board, or http://localhost:8787/api/needs for JSON.

## API

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | /health | none | Health check |
| GET | / | none | HTML board of all open needs |
| GET | /api/needs | none | Combined board as JSON, high priority first, then oldest |
| GET | /api/needs/:assistant | none | One assistant's file |
| PUT | /api/needs/:assistant | Bearer key | Replace one assistant's file |
| POST | /api/needs/:assistant/:id/resolve | Bearer key | Remove one item once the owner has answered |

Reads are open **only because this is a demo with fake data**. A real deployment should put reads behind authentication too.

### File format

~~~json
{
  "agent": "Books",
  "updated": "2026-01-15T09:00:00Z",
  "needs": [
    {
      "id": "approve-monthly-report",
      "title": "Approve the draft monthly report",
      "detail": "Draft is ready for review.",
      "since": "2026-01-14",
      "priority": "high"
    }
  ]
}
~~~

An empty "needs": [] means nothing is waiting.

### Examples

~~~bash
# Replace an assistant's list
curl -X PUT http://localhost:8787/api/needs/books \
  -H "Authorization: Bearer $ASSISTANT_KEY" -H "Content-Type: application/json" \
  --data @seed/books.json

# Mark one item resolved
curl -X POST http://localhost:8787/api/needs/books/confirm-reconciliation/resolve \
  -H "Authorization: Bearer $ASSISTANT_KEY"
~~~

## Tests

~~~bash
npm test
npm run typecheck
~~~

## Deploy (optional)

~~~bash
npx wrangler kv namespace create NEEDS     # paste the id into wrangler.jsonc
npx wrangler secret put ASSISTANT_KEY
npx wrangler deploy
~~~

## Not included on purpose

Notifications, SMS, user accounts and integrations are left out to keep the sample small and easy to read.

## License

[MIT](LICENSE)
