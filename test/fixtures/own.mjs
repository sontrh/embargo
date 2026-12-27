// Writes own.json: offers that 1Click would not make, signed with a key of our own. Needs quotes.json.
import { readFileSync, writeFileSync } from "node:fs";
import { ed25519 } from "@noble/curves/ed25519.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { base58 } from "@scure/base";
import { signedText } from "../../js/oneclick.js";

export const secret = sha256(utf8ToBytes("not 1Click's key"));
export const signer = bytesToHex(ed25519.getPublicKey(secret));
/** The same answer with other words in its offer, signed by us. */
export function sign(answer, changes = {}, timestamp = answer.timestamp) {
  const changed = { ...answer, timestamp, quote: { ...answer.quote, ...changes } };
  if (changes.amountIn) changed.quoteRequest = { ...answer.quoteRequest, amount: changes.amountIn };
  const message = utf8ToBytes(base58.encode(sha256(utf8ToBytes(signedText(changed)))));
  return { ...changed, signature: `ed25519:${base58.encode(ed25519.sign(message, secret))}` };
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const { account, keeper, fund: [real] } = JSON.parse(readFileSync(new URL("quotes.json", import.meta.url)));
  const units = (n) => String(BigInt(Math.round(n * 1000)) * 10n ** 15n), made = Date.parse(real.timestamp);
  // The contract is asked 30 seconds after the offer was made. The money comes back 3 days before `deadline`.
  const back = (minutes, seconds) => new Date(Math.floor(made / 1000) * 1000 + 3 * 86400e3 + minutes * 60e3 + (30 + seconds) * 1e3).toISOString();
  const fund = [
    sign(real),
    sign(real, { amountIn: "999999999999999999", minAmountIn: "999999999999999999", amountOut: "999999999999999999", minAmountOut: "999999999999999999" }),
    sign(real, { amountIn: units(1), minAmountIn: units(1), amountOut: units(1), minAmountOut: units(1) }),
    sign(real, { amountOut: String(BigInt(units(19.98)) - 1n), minAmountOut: String(BigInt(units(19.98)) - 1n) }),
    sign(real, { amountOut: units(19.98), minAmountOut: units(19.98) }),
    sign(real, { deadline: back(10, -1) }),
    sign(real, { deadline: back(10, 0) }),
  ];
  writeFileSync(new URL("own.json", import.meta.url), JSON.stringify({ account, keeper, signer: `0x${signer}`, fund }, null, 1));
}
