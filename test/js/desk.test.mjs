import assert from "node:assert/strict";
import { once } from "node:events";
import net from "node:net";
import { test } from "node:test";
import { request as shape } from "../../js/oneclick.js";
import { desk } from "../../server/desk.js";
import { listen } from "../../server/http.js";

const key = "a.partner.key", home = "https://our.site", [account, keeper] = [`0x${"a1".repeat(20)}`, `0x${"b2".repeat(20)}`], deposit = "0f".repeat(32);
let asked;
const oneClick = async (url, options) => {
  asked.push({ url, ...options, body: options.body && JSON.parse(options.body) });
  return new Response(`{"echo":"${options.headers["X-API-Key"]}"}`, { status: 201 });
};
const open = (fetch = oneClick) => { asked = []; return desk({ key, origins: [home], fetch }); };
const ask = (path, body, { origin = home, method = body ? "POST" : "GET" } = {}) =>
  new Request(`https://desk${path}`, { method, headers: { origin }, ...(body && { body: typeof body === "string" ? body : JSON.stringify(body) }) });

test("passes on the three things a book asks for, with the key", async () => {
  const answer = open(), offer = { kind: "trade", account, keeper, from: "USDT", to: "BNB", amount: "5" };
  assert.equal((await answer(ask("/offer", offer), "me")).status, 201);
  const { deadline, ...sent } = asked[0].body, { deadline: _, ...wanted } = shape(offer);
  assert.deepEqual(sent, wanted);
  assert.ok(Date.parse(deadline) > Date.now());
  assert.equal(asked[0].url, "https://1click.chaindefuser.com/v0/quote");
  assert.equal(asked[0].headers["X-API-Key"], key);

  await answer(ask("/intent", { account, deposit }), "me");
  assert.deepEqual(asked[1].body, { type: "swap_transfer", standard: "erc191", signerId: account, depositAddress: deposit });
  const signature = `secp256k1:${"2".repeat(87)}`;
  await answer(ask("/submit", { payload: "{}", signature }), "me");
  assert.deepEqual(asked[2].body, { type: "swap_transfer", signedData: { standard: "erc191", payload: "{}", signature } });
});

test("tells what became of payments, one word each, and remembers what is final", async () => {
  const [done, back, moving, unknown] = ["aa", "bb", "cc", "dd"].map((each) => each.repeat(32)), words = { [done]: "SUCCESS", [back]: "REFUNDED", [moving]: "PROCESSING" };
  const answer = open(async (url, { headers }) => {
    const { pathname, searchParams } = new URL(url), deposit = searchParams.get("depositAddress");
    asked.push(deposit);
    assert.deepEqual([pathname, headers["X-API-Key"]], ["/v0/status", key]);
    return words[deposit] ? Response.json({ status: words[deposit], quoteResponse: "everything about it" }) : Response.json({ message: "who?" }, { status: 404 });
  });
  const go = async (deposits) => (await answer(ask("/status", { deposits }), "me")).json();
  assert.deepEqual(await go([done, back, moving, unknown, done]), words);
  assert.equal(asked.length, 4);
  words[moving] = "SUCCESS";
  assert.deepEqual(await go([done, back, moving]), words);
  assert.deepEqual(asked.slice(4), [moving]);
  assert.deepEqual(await go([]), {});
});

test("never hands out the key", async () => {
  const reply = await open()(ask("/intent", { account, deposit }), "me");
  assert.equal(await reply.text(), '{"echo":""}');
  assert.ok(![...reply.headers].flat().some((value) => value.includes(key)));
});

test("asks 1Click for nothing else", async () => {
  const answer = open();
  const offer = { kind: "trade", account, keeper, from: "USDT", to: "BNB", amount: "5" };
  for (const [path, body, status] of [
    ["/offer", { ...offer, kind: "steal" }, 400], ["/offer", { ...offer, to: "PEPE" }, 400], ["/offer", { ...offer, account: "x" }, 400], ["/offer", "not json", 400], ["/offer", "null", 400], ["/offer", "", 400],
    ["/intent", { account, deposit: "../account" }, 400], ["/intent", { account: `${account}00`, deposit }, 400], ["/intent", {}, 400],
    ["/submit", { payload: "{}", signature: "ed25519:abc" }, 400], ["/submit", { payload: "x".repeat(5000), signature: `secp256k1:${"2".repeat(87)}` }, 400], ["/submit", { payload: 5, signature: `secp256k1:${"2".repeat(87)}` }, 400],
    ["/status", { deposits: ["0x12"] }, 400], ["/status", {}, 400], ["/status", { deposits: [`${deposit}&x=1`] }, 400], ["/status", { deposits: Array(101).fill(deposit) }, 400], ["/status", undefined, 404],
    ["/quote", offer, 404], ["/", undefined, 404], ["/offer", undefined, 404], ["/toString", undefined, 404], ["/offer", "x".repeat(9500), 400],
  ]) {
    const reply = await answer(body === "" ? new Request(`https://desk${path}`, { method: "POST", headers: { origin: home }, body }) : ask(path, body), "me");
    assert.equal(reply.status, status, `${path} ${JSON.stringify(body)?.slice(0, 60)}`);
  }
  assert.equal(asked.length, 0);
  // What we send is ours to say: extra wishes are left out.
  await answer(ask("/offer", { ...offer, slippageTolerance: 9999, appFees: [{ recipient: "me", fee: 100 }], recipient: keeper }), "me");
  assert.deepEqual([asked[0].body.slippageTolerance, asked[0].body.appFees, asked[0].body.recipient], [0, undefined, account]);
});

test("other sites cannot read the answers", async () => {
  const answer = open();
  assert.equal((await answer(ask("/intent", { account, deposit }), "me")).headers.get("access-control-allow-origin"), home);
  assert.equal((await answer(ask("/intent", { account, deposit }, { origin: "https://other.site" }), "me")).headers.get("access-control-allow-origin"), null);
  const before = await answer(ask("/offer", undefined, { method: "OPTIONS" }), "me");
  assert.deepEqual([before.status, before.headers.get("access-control-allow-origin"), before.headers.get("access-control-allow-headers")], [204, home, "content-type"]);
});

test("nobody asks more than sixty times a minute", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 600_000 });
  const answer = open(), go = async (who) => (await answer(ask("/intent", { account, deposit }), who)).status;
  for (let i = 0; i < 60; i++) assert.equal(await go("me"), 201);
  assert.equal(await go("me"), 429);
  assert.equal(await go("you"), 201);
  t.mock.timers.tick(60_000);
  assert.equal(await go("me"), 201);
});

test("says so when 1Click does not answer", async () => {
  for (const question of [["/intent", { account, deposit }], ["/status", { deposits: [deposit] }]]) {
    const reply = await open(async () => { throw new TypeError("fetch failed"); })(ask(...question), "me");
    assert.equal(reply.status, 502);
    assert.deepEqual(await reply.json(), { message: "1Click does not answer" });
  }
});

test("asks once more when 1Click stumbles, but never sends a signature twice", async () => {
  let tries = 0;
  const stumbling = open(async () => (++tries === 1 ? Response.json({ message: "Deposit address is not included in quote response" }, { status: 400 }) : Response.json({ quote: "fine" }, { status: 201 })));
  const reply = await stumbling(ask("/offer", { kind: "trade", account, keeper, from: "USDT", to: "BNB", amount: "5" }), "me");
  assert.deepEqual([reply.status, tries, await reply.json()], [201, 2, { quote: "fine" }]);

  tries = 0;
  const down = open(async () => { tries++; return new Response("{}", { status: 503 }); });
  await down(ask("/submit", { payload: "{}", signature: `secp256k1:${"2".repeat(87)}` }), "me");
  assert.equal(tries, 1);
});

test("stays up when somebody hangs up or sends nonsense", async () => {
  const server = listen(open(), 0);
  await once(server, "listening");
  const { port } = server.address(), say = async (words) => {
    const socket = net.connect(port, "127.0.0.1").on("error", () => {});
    socket.write(words);
    await new Promise((resolve) => setTimeout(resolve, 100));
    socket.destroy();
  };
  await say('POST /offer HTTP/1.1\r\nhost: x\r\ncontent-length: 500\r\n\r\n{"kind"');
  await say("TRACE / HTTP/1.1\r\nhost: x\r\n\r\n");
  const reply = await fetch(`http://127.0.0.1:${port}/intent`, { method: "POST", headers: { origin: home }, body: JSON.stringify({ account, deposit }) });
  assert.equal(reply.status, 201);
  assert.equal(reply.headers.get("access-control-allow-origin"), home);
  server.closeAllConnections();
  server.close();
});
