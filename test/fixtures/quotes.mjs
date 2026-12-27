// Records real offers of 1Click's for a book, to test with. They are never paid, and run out by themselves.
// Offers for private accounts need a partner's key: PARTNER_KEY_FILE=~/partner.txt node test/fixtures/quotes.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { keccak256, toBytes } from "viem";
import { privateKeyToAddress } from "viem/accounts";
import { genuine, request, signatureOf, signedText } from "../../js/oneclick.js";

const secret = readFileSync(process.env.PARTNER_KEY_FILE, "utf8").trim();
const [account, keeper] = ["test account", "test keeper"].map((name) => privateKeyToAddress(keccak256(toBytes(name))).toLowerCase());

async function ask(path, body) {
  const reply = await fetch(`https://1click.chaindefuser.com/v0/${path}`, {
    method: "POST", headers: { "content-type": "application/json", "X-API-Key": secret }, body: JSON.stringify(body),
  });
  const text = await reply.text();
  if (text.includes(secret)) throw new Error("the key is in an answer");
  if (!reply.ok) throw new Error(`${reply.status} ${text}`);
  return JSON.parse(text);
}
const offer = (kind, amount, from, to) => ask("quote", request({ kind, account, keeper, amount, from, to }));
const units = (n) => `${n}000000000000000000`;

const fund = await Promise.all([units(20), units(1000), "5000000000000000001", units(250000)].map((n) => offer("fund", n)));
const bought = await offer("trade", units(300), "USDT", "BNB");
const trade = [bought, ...await Promise.all([
  offer("trade", bought.quote.amountOut, "BNB", "USDT"), offer("trade", units(200), "USDT", "ZEC"), offer("trade", "1000000", "BTC", "NEAR"),
])];
const cash = [await offer("cash", units(1100))];
const intent = await ask("generate-intent", { type: "swap_transfer", standard: "erc191", signerId: account, depositAddress: bought.quote.depositAddress });

for (const [kind, list] of Object.entries({ fund, trade, cash })) for (const answer of list) {
  const text = signedText(answer);
  console.log(kind, answer.quote.amountInFormatted, "→", answer.quote.amountOutFormatted, text.length, "characters, signature fits:", genuine(text, signatureOf(answer)));
}
console.log(JSON.stringify(intent));
writeFileSync(new URL("quotes.json", import.meta.url), JSON.stringify({ account, keeper, fund, trade, cash, intent }, null, 1));
