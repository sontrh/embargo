import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { base58 } from "@scure/base";
import { hashMessage, keccak256, toBytes } from "viem";
import { publicKeyToAddress } from "viem/accounts";
import { COINS, fits, genuine, request, signatureOf, signedText, signIntent, symbolOf, toOffer } from "../../js/oneclick.js";
import { offer, SIGNER as STAND_IN } from "../../web/stand-in.js";

const real = JSON.parse(readFileSync(new URL("../fixtures/quotes.json", import.meta.url)));
const { account, keeper } = real, key = keccak256(toBytes("test account"));

test("1Click's signature fits every recorded offer, and nothing else", () => {
  for (const answer of [...real.fund, ...real.trade, ...real.cash]) {
    const text = signedText(answer), signature = signatureOf(answer);
    assert.ok(genuine(text, signature));
    assert.ok(!genuine(text.replace('"amount":"', '"amount":"1'), signature));
    assert.ok(!genuine(text, signature.map((byte, i) => (i === 40 ? byte ^ 1 : byte))));
    assert.ok(!genuine(text, signature.subarray(1)));
    assert.ok(!genuine(text, signature, "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a"));
  }
});

test("a book asks for three things", () => {
  const all = { account, keeper, amount: "1000000000000000000" };
  const fund = request({ kind: "fund", ...all }), trade = request({ kind: "trade", ...all, from: "ZEC", to: "BNB" }), cash = request({ kind: "cash", ...all });
  const short = ({ depositType, refundTo, refundType, recipient, recipientType }) => [depositType, refundTo, refundType, recipient, recipientType];
  assert.deepEqual(short(fund), ["ORIGIN_CHAIN", keeper, "ORIGIN_CHAIN", account, "CONFIDENTIAL_INTENTS"]);
  assert.deepEqual(short(trade), ["CONFIDENTIAL_INTENTS", account, "CONFIDENTIAL_INTENTS", account, "CONFIDENTIAL_INTENTS"]);
  assert.deepEqual(short(cash), ["CONFIDENTIAL_INTENTS", account, "CONFIDENTIAL_INTENTS", keeper, "DESTINATION_CHAIN"]);
  assert.deepEqual([trade.originAsset, trade.destinationAsset], [COINS.ZEC.asset, COINS.BNB.asset]);
  const left = request({ kind: "cash", ...all, from: "ZEC" }); // what was left inside after the date
  assert.deepEqual([short(left), left.originAsset, left.destinationAsset], [short(cash), COINS.ZEC.asset, COINS.USDT.asset]);
  for (const each of [fund, trade, cash]) assert.deepEqual([each.slippageTolerance, each.swapType, each.dry], [0, "EXACT_INPUT", false]);
  for (const [name, { asset }] of Object.entries(COINS)) assert.equal(symbolOf(asset), name);

  for (const wrong of [
    { kind: "steal" }, { kind: "toString" }, { kind: "trade" }, { kind: "trade", from: "BNB", to: "BNB" }, { kind: "fund", to: "BNB" }, { kind: "fund", from: "BNB" }, { kind: "cash", to: "BNB" },
    { kind: "cash", from: "BNB", to: "BNB" }, { kind: "trade", from: "BNB", to: "PEPE" }, { kind: "trade", from: "constructor", to: "BNB" }, { kind: "fund", amount: "0" },
    { kind: "fund", amount: "1.5" }, { kind: "fund", amount: "-1" }, { kind: "fund", amount: `1${"0".repeat(39)}` }, { kind: "fund", account: "0x12" }, { kind: "fund", keeper: keeper.toUpperCase() },
  ]) assert.throws(() => request({ ...all, ...wrong }), /^Error: not /, JSON.stringify(wrong));
});

test("an offer has to be for what was asked", () => {
  const asked = (kind, { quoteRequest: q }) => ({ kind, account, keeper, from: symbolOf(q.originAsset), to: symbolOf(q.destinationAsset), amount: q.amount });
  for (const kind of ["fund", "trade", "cash"]) for (const answer of real[kind]) {
    const question = asked(kind, answer), thief = `0x${"66".repeat(20)}`;
    assert.ok(fits(answer, question));
    for (const other of [{ amount: `${question.amount}0` }, { account: thief }, ...(kind === "trade" ? [{ to: "DOGE" }] : [{ keeper: thief }])]) assert.ok(!fits(answer, { ...question, ...other }), JSON.stringify(other));
  }
});

test("a genuine offer for a thief does not pass for ours", () => {
  const ours = { kind: "cash", account, keeper, amount: String(10n ** 20n) }, thief = `0x${"66".repeat(20)}`;
  const theirs = offer({ ...ours, keeper: thief }, { USDT: 1 }, 1_800_000_000), good = (answer) => genuine(signedText(answer), signatureOf(answer), STAND_IN) && fits(answer, ours);
  assert.ok(good(offer(ours, { USDT: 1 }, 1_800_000_000)));
  assert.ok(!good(theirs));
  // The same with our question written over it, and theirs hidden in the offer.
  assert.ok(!good({ ...theirs, quoteRequest: request(ours) }));
  assert.ok(!good({ ...theirs, quoteRequest: request(ours), quote: { ...theirs.quote, recipient: thief } }));
});

test("the offer for the contract", () => {
  const offer = toOffer(real.fund[1]);
  assert.equal(offer.amountIn, 1000n * 10n ** 18n);
  assert.equal(offer.depositAddress, real.fund[1].quote.depositAddress);
  assert.match(offer.r + offer.s, /^0x[0-9a-f]{64}0x[0-9a-f]{64}$/);
  assert.equal(base58.encode(Uint8Array.from(Buffer.from((offer.r + offer.s.slice(2)).slice(2), "hex"))), real.fund[1].signature.slice(8));
  assert.ok(Object.values(offer).every((value) => value !== undefined));
});

test("signs the payment in the offer, and no other", async () => {
  const { payload } = real.intent.intent, offer = real.trade[0], signed = await signIntent(payload, key, offer);
  assert.equal(signed.payload, payload);
  assert.equal(signed.standard, "erc191");
  // NEAR gets the address back from the signature. So do we.
  const bytes = base58.decode(signed.signature.replace("secp256k1:", ""));
  assert.equal(bytes.length, 65);
  const point = secp256k1.Signature.fromBytes(bytes.subarray(0, 64)).addRecoveryBit(bytes[64]).recoverPublicKey(Buffer.from(hashMessage(payload).slice(2), "hex"));
  assert.equal(publicKeyToAddress(`0x${point.toHex(false)}`).toLowerCase(), account);

  const refused = (change) => {
    const it = JSON.parse(payload);
    change(it, it.intents[0]);
    return assert.rejects(signIntent(JSON.stringify(it), key, offer), /Nothing was signed/);
  };
  const [token] = Object.keys(JSON.parse(payload).intents[0].tokens);
  await refused((it) => { it.signer_id = keeper; });
  await refused((it) => { it.verifying_contract = "intents.near"; });
  await refused((it, one) => { it.intents.push(one); });
  await refused((it, one) => { one.intent = "ft_withdraw"; });
  await refused((it, one) => { one.receiver_id = keeper; });
  await refused((it, one) => { one.tokens[token] = "300000000000000000001"; });
  await refused((it, one) => { one.tokens = { [`${token}x`]: one.tokens[token] }; });
  await refused((it, one) => { one.tokens = { [token.replace("imt:", "nep:")]: one.tokens[token] }; });
  await refused((it, one) => { one.tokens["imt:x:nep141:bnb.omdep.near"] = "1"; });
  await refused((it, one) => { one.notification = "x"; });
  await assert.rejects(signIntent(payload, key, real.trade[1]), /Nothing was signed/);
  await assert.rejects(signIntent(payload, keccak256(toBytes("test keeper")), offer), /Nothing was signed/);
});
