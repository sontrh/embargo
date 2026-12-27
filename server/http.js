// Puts a desk behind a port of this computer.
import { createServer } from "node:http";

/** @param behindProxy  if there is a proxy in front, it is the one that knows who asks */
export const listen = (answer, port, behindProxy = false) => createServer(async (incoming, outgoing) => {
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of incoming) if ((size += chunk.length) < 10_000) chunks.push(chunk);
    const { method, url, headers } = incoming;
    const request = new Request(`http://desk${url}`, { method, headers: { origin: headers.origin ?? "" }, ...(method === "POST" && { body: Buffer.concat(chunks) }) });
    const who = (behindProxy && headers["x-forwarded-for"]?.split(",").at(-1).trim()) || incoming.socket.remoteAddress;
    const reply = await answer(request, who);
    outgoing.writeHead(reply.status, Object.fromEntries(reply.headers)).end(Buffer.from(await reply.arrayBuffer()));
  } catch {
    // Somebody hung up, or sent what is no question at all. The others are still waiting.
    if (outgoing.headersSent) outgoing.destroy();
    else outgoing.writeHead(400).end();
  }
}).listen(port, "127.0.0.1");
