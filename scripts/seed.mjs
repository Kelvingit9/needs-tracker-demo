#!/usr/bin/env node
// Loads the fake seed files into a running needs-tracker-demo.
//
//   ASSISTANT_KEY=... node scripts/seed.mjs [baseUrl]
//
// Defaults to http://localhost:8787 (wrangler dev). The key is read from the
// environment and never printed.
import { readFile } from "node:fs/promises";

const base = (process.argv[2] ?? "http://localhost:8787").replace(/\/$/, "");
const key = process.env.ASSISTANT_KEY;
if (!key) {
  console.error("ASSISTANT_KEY is not set.");
  process.exit(2);
}

for (const name of ["books", "inbox", "web"]) {
  const body = await readFile(new URL("../seed/" + name + ".json", import.meta.url), "utf8");
  const res = await fetch(base + "/api/needs/" + name, {
    method: "PUT",
    headers: { "content-type": "application/json", authorization: "Bearer " + key },
    body,
  });
  console.log(name + ": HTTP " + res.status, res.ok ? "" : await res.text());
}
