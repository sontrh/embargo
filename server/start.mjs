#!/usr/bin/env node
// Runs the desk. Keys come from files, so that they are in no command line and in no list of processes:
//   PARTNER_KEY_FILE=~/near-partner.txt ORIGINS=https://sontrh.github.io node server/start.mjs [port]
//
// On BNB Testnet there is no 1Click. Give it a wallet with a little test BNB, and it stands in for 1Click there, under
// /testnet. What it has to remember goes into a file:
//   TESTNET_KEY_FILE=~/testnet.key TESTNET_STATE=~/testnet.json ORIGINS=… node server/start.mjs [port]
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createWalletClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { chains, connect, moneyAbi, networks } from "../js/chain.js";
import { desk } from "./desk.js";
import { listen } from "./http.js";
import { standIn } from "./stand-in.js";

const { PARTNER_KEY_FILE, TESTNET_KEY_FILE, TESTNET_STATE = "testnet.json", ORIGINS = "http://localhost:8080", BEHIND_PROXY } = process.env;
const port = Number(process.argv[2] ?? 8787), origins = ORIGINS.split(","), read = (file) => readFileSync(file, "utf8").trim(), desks = {};
if (PARTNER_KEY_FILE) desks["/"] = desk({ key: read(PARTNER_KEY_FILE), origins });
if (TESTNET_KEY_FILE) desks["/testnet/"] = desk({ key: "none", origins, fetch: testnet() });
if (!Object.keys(desks).length) throw new Error("PARTNER_KEY_FILE has to name a file with a partner's key from partners.near-intents.org");

function testnet() {
  const { usdt, rpc } = networks[97], client = connect(97), money = { address: usdt, abi: moneyAbi };
  const wallet = createWalletClient({ account: privateKeyToAccount(read(TESTNET_KEY_FILE)), chain: chains[97], transport: http(rpc[0]) });
  return standIn({
    balanceOf: (who) => client.readContract({ ...money, functionName: "balanceOf", args: [who] }),
    pay: async (who, amount) => {
      const { status } = await client.waitForTransactionReceipt({ hash: await wallet.writeContract({ ...money, functionName: "mint", args: [who, amount] }) });
      if (status !== "success") throw new Error("not paid");
    },
    state: existsSync(TESTNET_STATE) ? JSON.parse(read(TESTNET_STATE)) : undefined,
    keep: (state) => { writeFileSync(`${TESTNET_STATE}.new`, JSON.stringify(state)); renameSync(`${TESTNET_STATE}.new`, TESTNET_STATE); },
  });
}

listen((request, who) => {
  const { pathname } = new URL(request.url), at = desks["/testnet/"] && pathname.startsWith("/testnet/") ? "/testnet/" : "/";
  if (!desks[at]) return new Response("{}", { status: 404 });
  return desks[at](at === "/" ? request : new Request(request.url.replace("/testnet/", "/"), request), who);
}, port, Boolean(BEHIND_PROXY));
console.log(`the desk is at http://127.0.0.1:${port}, for ${Object.keys(desks).map((at) => (at === "/" ? "BNB Chain" : "BNB Testnet, under /testnet")).join(" and ")}`);
