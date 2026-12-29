// The site's questions to our server, which passes them on to 1Click: see server/desk.js.
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import known from "./answers.json" with { type: "json" };

export async function ask(server, path, body) {
  const reply = await fetch(server + path, {
    // As plain text, a browser sends it to another site without asking there first whether it may.
    method: "POST", body: JSON.stringify(body), signal: AbortSignal.timeout(30_000),
  }).catch(() => { throw new Error("The server in front of 1Click does not answer. Try again in a minute."); });
  const answer = await reply.json().catch(() => ({}));
  if (!reply.ok) throw new Error(`1Click says: ${inDollars(answer.message ?? `error ${reply.status}`)}`);
  return answer;
}
/** 1Click names the least amount in the smallest unit of USDT, and nobody can read that. */
const inDollars = (message) => message.replace(/\d{16,}/g, (units) => `$${Math.ceil(units / 1e16) / 100}`);

/** What became of payments, by deposit address. Nothing for those that 1Click does not know. */
export async function statusesOf(server, deposits) {
  const parts = [];
  for (let i = 0; i < deposits.length; i += 100) parts.push(ask(server, "/status", { deposits: deposits.slice(i, i + 100) }));
  return new Map(Object.entries(Object.assign({}, ...(await Promise.all(parts)))));
}

/**
 * What 1Click told us about our own books on BNB Chain, for a page without a server: it tells only its partners. The
 * deposit addresses are hashed, so that the file says nothing about a book that is still sealed.
 * @returns nothing if we have not asked about each of them
 */
export function toldUs(deposits, { date, answers } = known) {
  const statuses = new Map(deposits.map((deposit) => [deposit, answers[bytesToHex(sha256(utf8ToBytes(deposit)))]]));
  return deposits.length && [...statuses.values()].every(Boolean) ? { date, statuses } : undefined;
}
