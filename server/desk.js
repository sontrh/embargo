// Stands between the site and 1Click. 1Click gives prices for private accounts to its partners only, so somebody has to
// hold a partner's key, and that cannot be a web page. This adds the key. It asks for the three things a book needs,
// and for what became of them, and for nothing else. It cannot move money: everything that does is signed in the
// trader's browser.
import { request as shape } from "../js/oneclick.js";

const ONECLICK = "https://1click.chaindefuser.com/v0";
const PER_MINUTE = 60, MOST = 100, DAY = 86_400_000;
const FINAL = ["SUCCESS", "REFUNDED", "FAILED"];
const ADDRESS = /^0x[0-9a-f]{40}$/, DEPOSIT = /^(0x[0-9a-fA-F]{40}|[0-9a-f]{64})$/, SIGNATURE = /^secp256k1:[1-9A-HJ-NP-Za-km-z]{60,100}$/;

class Refusal extends Error {}
const must = (ok, words) => { if (!ok) throw new Refusal(words); };

/** What we ask 1Click for each question of the site. */
const questions = {
  "/offer": (body) => {
    try { return ["/quote", shape(body)]; } catch (error) { throw new Refusal(error.message); }
  },
  "/intent": ({ account, deposit }) => {
    must(ADDRESS.test(account) && DEPOSIT.test(deposit), "not an address");
    return ["/generate-intent", { type: "swap_transfer", standard: "erc191", signerId: account, depositAddress: deposit }];
  },
  "/submit": ({ payload, signature }) => {
    must(typeof payload === "string" && payload.length < 4000 && SIGNATURE.test(signature), "not a signed intent");
    return ["/submit-intent", { type: "swap_transfer", signedData: { standard: "erc191", payload, signature } }];
  },
};

/** @param {{key: string, origins: string[], fetch?: typeof fetch}} options  origins: the sites that may ask */
export function desk({ key, origins, fetch = globalThis.fetch }) {
  let minute = 0, asked = new Map(), today = 0, final = new Map();
  const tooMany = (who) => {
    const now = Math.floor(Date.now() / 60_000);
    if (now !== minute) [minute, asked] = [now, new Map()];
    asked.set(who, (asked.get(who) ?? 0) + 1);
    return asked.get(who) > PER_MINUTE;
  };
  const ask = (path, body) => fetch(ONECLICK + path, {
    method: body ? "POST" : "GET", headers: { "X-API-Key": key, ...(body && { "content-type": "application/json" }) },
    ...(body && { body: JSON.stringify(body) }), signal: AbortSignal.timeout(20_000),
  });

  /** What became of some payments, in 1Click's one word for each. A word that will not change is remembered for a day. */
  async function statusOf(deposits) {
    const now = Math.floor(Date.now() / DAY), words = {}, left = [...new Set(deposits)];
    if (now !== today) [today, final] = [now, new Map()];
    await Promise.all(Array.from({ length: 8 }, async () => {
      for (let deposit; (deposit = left.pop());) {
        let word = final.get(deposit);
        if (!word) {
          const reply = await ask(`/status?depositAddress=${deposit}`);
          word = reply.ok ? (await reply.json()).status : undefined;
          if (FINAL.includes(word)) final.set(deposit, word);
        }
        if (typeof word === "string") words[deposit] = word;
      }
    }));
    return words;
  }

  /** @param {Request} request  @param {string} who  asks: their internet address, kept for a minute and never written down */
  return async function answer(request, who) {
    const origin = request.headers.get("origin"), headers = { "content-type": "application/json", vary: "origin" };
    if (origins.includes(origin)) headers["access-control-allow-origin"] = origin;
    const say = (status, body) => new Response(JSON.stringify(body), { status, headers });
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: { ...headers, "access-control-allow-headers": "content-type", "access-control-max-age": "86400" } });
    }
    const { pathname } = new URL(request.url);
    if (request.method !== "POST" || !(pathname === "/status" || Object.hasOwn(questions, pathname))) return say(404, { message: "nothing here" });
    if (tooMany(who)) return say(429, { message: "too many questions, wait a minute" });
    let deposits, question;
    try {
      const text = await request.text();
      must(text.length < 9000, "too long");
      const body = JSON.parse(text);
      if (pathname === "/status") {
        ({ deposits } = body);
        must(Array.isArray(deposits) && deposits.length <= MOST && deposits.every((each) => DEPOSIT.test(each)), "not a list of addresses");
      } else question = questions[pathname](body);
    } catch (error) {
      return say(400, { message: error instanceof Refusal ? error.message : "not understood" });
    }
    try {
      if (deposits) return say(200, await statusOf(deposits));
      let reply = await ask(...question), text = await reply.text();
      // Now and then 1Click stumbles over its own bridge. A moment later it works.
      if (question[0] === "/quote" && (reply.status >= 500 || /deposit address is not included/i.test(text))) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        reply = await ask(...question);
        text = await reply.text();
      }
      // Our key has no business in an answer. Should it ever be in one, it stops here.
      return new Response(text.replaceAll(key, ""), { status: reply.status, headers });
    } catch {
      return say(502, { message: "1Click does not answer" });
    }
  };
}
