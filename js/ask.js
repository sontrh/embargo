// The site's questions to our server, which passes them on to 1Click: see server/desk.js.
export async function ask(server, path, body) {
  const reply = await fetch(server + path, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000),
  });
  const answer = await reply.json().catch(() => ({}));
  if (!reply.ok) throw new Error(`1Click says: ${answer.message ?? `error ${reply.status}`}`);
  return answer;
}

/** What became of payments, by deposit address. Nothing for those that 1Click does not know. */
export async function statusesOf(server, deposits) {
  const parts = [];
  for (let i = 0; i < deposits.length; i += 100) parts.push(ask(server, "/status", { deposits: deposits.slice(i, i + 100) }));
  return new Map(Object.entries(Object.assign({}, ...(await Promise.all(parts)))));
}
