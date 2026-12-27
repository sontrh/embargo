// 1Click works with real money only. On BNB Testnet, and in the end-to-end test, this stands in for it: it signs offers
// at today's prices, keeps private accounts, sees play money come in and pays it out again. It answers as the real one
// does, so the desk in front of it cannot tell the difference.
import { base58 } from "@scure/base";
import { recoverMessageAddress, toHex } from "viem";
import { symbolOf } from "../js/oneclick.js";
import { pricesNow } from "../js/prices.js";
import { offer } from "../web/stand-in.js";

const NOBODY = `0x${"00".repeat(20)}`;
const must = (ok, words) => { if (!ok) throw new Error(words); };

/**
 * @param balanceOf  (address) => how much play money is there
 * @param pay        (address, amount) => sends it some
 * @param state      what was kept the last time: private accounts, and orders by their deposit address
 * @param keep       (state) => keeps it. Called after every change
 * @param prices     of one coin each, in dollars
 * @param takes      how many milliseconds it takes to carry something out
 * @returns a stand-in for `fetch`, for server/desk.js
 */
export function standIn({ balanceOf, pay, state = { has: {}, orders: {} }, keep = () => {}, prices = pricesNow, takes = 2500 }) {
  const { has, orders } = state, account = (who, asset) => BigInt(has[`${who} ${asset}`] ?? 0);
  const change = (who, asset, by) => { has[`${who} ${asset}`] = String(account(who, asset) + by); };
  const settle = (order, status) => { order.status = status; keep(state); };

  async function carryOut(order) {
    try {
      if (order.kind === "cash") await pay(order.keeper, BigInt(order.gets));
      else change(order.who, order.to, BigInt(order.gets));
      settle(order, "SUCCESS");
    } catch {
      change(order.who, order.from, BigInt(order.gives));
      settle(order, "REFUNDED");
    }
  }

  const answers = {
    "/v0/quote": async (q) => {
      const kind = q.depositType === "ORIGIN_CHAIN" ? "fund" : q.recipientType === "DESTINATION_CHAIN" ? "cash" : "trade";
      const [who, keeper] = kind === "fund" ? [q.recipient, q.refundTo] : [q.refundTo, kind === "cash" ? q.recipient : NOBODY];
      const answer = offer({ kind, account: who, keeper, from: symbolOf(q.originAsset), to: symbolOf(q.destinationAsset), amount: q.amount }, await prices(), Math.floor(Date.now() / 1000));
      const { depositAddress, amountIn, amountOut } = answer.quote, now = Date.now();
      // Offers that nobody took up are forgotten after a while, or they would pile up. The oldest come first.
      const waiting = Object.entries(orders).filter(([, { status }]) => status === "PENDING_DEPOSIT");
      waiting.forEach(([deposit, { kind, made }], i) => {
        if (i < waiting.length - 2000 || now - made > (kind === "fund" ? 72 : 1) * 3600e3) delete orders[deposit];
      });
      orders[depositAddress] = { kind, who, keeper, from: q.originAsset, to: q.destinationAsset, gives: amountIn, gets: amountOut, status: "PENDING_DEPOSIT", made: now };
      if (kind === "fund") keep(state); // it may be paid while we are switched off
      return { ...answer, quoteRequest: q };
    },
    "/v0/generate-intent": ({ signerId, depositAddress }) => {
      const order = orders[depositAddress];
      must(order, "no such order");
      return { intent: { standard: "erc191", payload: JSON.stringify({
        verifying_contract: "intents.far", signer_id: signerId, deadline: new Date(Date.now() + 600e3).toISOString(), nonce: "AAAA",
        intents: [{ intent: "transfer", receiver_id: depositAddress, tokens: { [`imt:${"51".repeat(32)}:${order.from}`]: order.gives } }],
      }) } };
    },
    "/v0/submit-intent": async ({ signedData: { payload, signature } }) => {
      const { signer_id: who, intents: [{ receiver_id: deposit }] } = JSON.parse(payload), order = orders[deposit], bytes = base58.decode(signature.replace("secp256k1:", ""));
      bytes[64] += 27;
      must(order?.who === who && (await recoverMessageAddress({ message: payload, signature: toHex(bytes) })).toLowerCase() === who, "not signed by the private account");
      must(order.status === "PENDING_DEPOSIT", "this was carried out already");
      must(account(who, order.from) >= BigInt(order.gives), "the private account does not have that much");
      change(who, order.from, -BigInt(order.gives));
      settle(order, "PROCESSING");
      setTimeout(carryOut, takes, order);
      return { intentHash: "x" };
    },
    "/v0/status": async (deposit) => {
      const order = orders[deposit];
      if (order?.kind === "fund" && order.status === "PENDING_DEPOSIT" && await balanceOf(deposit) >= BigInt(order.gives) && order.status === "PENDING_DEPOSIT") {
        change(order.who, order.to, BigInt(order.gets));
        settle(order, "SUCCESS");
      }
      return order && { status: order.status };
    },
  };
  // What was on its way when we were last switched off.
  for (const order of Object.values(orders)) if (order.status === "PROCESSING") carryOut(order);

  return async (url, { body }) => {
    const { pathname, searchParams } = new URL(url);
    try {
      const answer = await answers[pathname](body ? JSON.parse(body) : searchParams.get("depositAddress"));
      return answer ? Response.json(answer, { status: 201 }) : Response.json({ message: "no such order" }, { status: 404 });
    } catch (error) {
      return Response.json({ message: error.message }, { status: 400 });
    }
  };
}
