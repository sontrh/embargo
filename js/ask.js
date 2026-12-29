// The site's questions to our server, which passes them on to 1Click: see server/desk.js.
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
