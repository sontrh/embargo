#!/usr/bin/env node
// Runs the desk. The key comes from a file, so that it is in no command line and in no list of processes:
//   PARTNER_KEY_FILE=~/near-partner.txt ORIGINS=https://sontrh.github.io node server/start.mjs [port]
import { readFileSync } from "node:fs";
import { desk } from "./desk.js";
import { listen } from "./http.js";

const { PARTNER_KEY_FILE, ORIGINS = "http://localhost:8080", BEHIND_PROXY } = process.env, port = Number(process.argv[2] ?? 8787);
if (!PARTNER_KEY_FILE) throw new Error("PARTNER_KEY_FILE has to name a file with a partner's key from partners.near-intents.org");
listen(desk({ key: readFileSync(PARTNER_KEY_FILE, "utf8").trim(), origins: ORIGINS.split(",") }), port, Boolean(BEHIND_PROXY));
console.log(`the desk is at http://127.0.0.1:${port}`);
