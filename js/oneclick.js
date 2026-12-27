// 1Click, the service in front of NEAR's Confidential Intents: what a book may ask it for, and what it puts its
// signature under. https://docs.near-intents.org
import { ed25519 } from "@noble/curves/ed25519.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { base58 } from "@scure/base";
import { privateKeyToAccount } from "viem/accounts";

/** The key that 1Click signs its offers with. */
export const SIGNER = "0cb7e949e3871ecf284a50b8e774ab29b3f7b2363e398cef1df2e94457b7e943";

/** What a book trades. Bitcoin is Coinbase's cbBTC, the form of it that costs least to swap. */
export const COINS = {
  USDT: { name: "Dollars", decimals: 18, asset: "nep141:bnb-0x55d398326f99059ff775485246999027b3197955.omdep.near" },
  BNB: { name: "BNB", decimals: 18, asset: "nep141:bnb.omdep.near" },
  BTC: { name: "Bitcoin", decimals: 8, asset: "nep141:base-0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf.omft.near" },
  ETH: { name: "Ether", decimals: 18, asset: "nep141:eth.omft.near" },
  SOL: { name: "Solana", decimals: 9, asset: "nep141:sol.omft.near" },
  ZEC: { name: "Zcash", decimals: 8, asset: "nep141:zec.omft.near" },
  DOGE: { name: "Dogecoin", decimals: 8, asset: "nep141:doge.omft.near" },
  NEAR: { name: "Near", decimals: 24, asset: "nep141:wrap.near" },
};
const symbols = new Map(Object.entries(COINS).map(([symbol, { asset }]) => [asset, symbol]));
export const symbolOf = (asset) => symbols.get(asset);

const [CHAIN, PRIVATE, OUT] = ["ORIGIN_CHAIN", "CONFIDENTIAL_INTENTS", "DESTINATION_CHAIN"];

/**
 * The three things that a book does with money, as 1Click wants to be asked. Nothing else gets through here.
 *   fund   the trader's USDT on BNB Chain → the private account
 *   trade  one coin → another, inside the private account
 *   cash   the private account's money → the trader, as USDT on BNB Chain. A book knows only dollars that go home. What
 *          was left inside after its date may be any coin
 */
export function request({ kind, account, keeper, from = "USDT", to = "USDT", amount }) {
  for (const address of [account, keeper]) if (!/^0x[0-9a-f]{40}$/.test(address)) throw new Error("not an address, in small letters");
  if (!/^[1-9]\d{0,38}$/.test(amount)) throw new Error("not an amount");
  if (!Object.hasOwn(COINS, from) || !Object.hasOwn(COINS, to)) throw new Error("not a coin we trade");
  if (kind === "trade" ? from === to : to !== "USDT" || (kind === "fund" && from !== "USDT")) throw new Error("not a pair");
  const routes = {
    fund: { depositType: CHAIN, refundTo: keeper, refundType: CHAIN, recipient: account, recipientType: PRIVATE },
    trade: { depositType: PRIVATE, refundTo: account, refundType: PRIVATE, recipient: account, recipientType: PRIVATE },
    cash: { depositType: PRIVATE, refundTo: account, refundType: PRIVATE, recipient: keeper, recipientType: OUT },
  };
  if (!Object.hasOwn(routes, kind)) throw new Error("not something a book does");
  return {
    dry: false, swapType: "EXACT_INPUT", slippageTolerance: 0, originAsset: COINS[from].asset, destinationAsset: COINS[to].asset, amount, ...routes[kind],
    deadline: new Date(Date.now() + (kind === "fund" ? 2 * 3600e3 : 600e3)).toISOString(),
  };
}

/**
 * The text under 1Click's signature: what was asked and what is offered, as one object, its keys in order. What was asked
 * has the last word, so that nothing in the offer can speak in its place.
 */
export function signedText({ quoteRequest: q, quote, timestamp }) {
  const all = {
    ...quote, timestamp, dry: q.dry, swapType: q.swapType, slippageTolerance: q.slippageTolerance, originAsset: q.originAsset, depositType: q.depositType,
    destinationAsset: q.destinationAsset, amount: q.amount, refundTo: q.refundTo, refundType: q.refundType, recipient: q.recipient,
    recipientType: q.recipientType,
  };
  return JSON.stringify(Object.fromEntries(Object.keys(all).filter((k) => all[k] !== undefined).sort().map((k) => [k, all[k]])));
}

export const signatureOf = ({ signature }) => base58.decode(signature.replace("ed25519:", ""));

/** Has 1Click signed this text? */
export function genuine(text, signature, signer = SIGNER) {
  try {
    const key = ed25519.Point.fromHex(signer).toBytes();
    return ed25519.verify(signature, utf8ToBytes(base58.encode(sha256(utf8ToBytes(text)))), key);
  } catch {
    return false;
  }
}

/**
 * Is this an offer for what was asked? Whoever stands between a book and 1Click could hand over a genuine one that was
 * made for somebody else, and the money would go there.
 */
export function fits({ quote, quoteRequest }, question) {
  const { deadline, ...asked } = request(question);
  return Object.entries(asked).every(([name, value]) => quoteRequest[name] === value) && quote.amountIn === asked.amount && quote.minAmountOut === quote.amountOut;
}

/** An offer the way Embargo.fund takes it: only what the contract does not know already. */
export function toOffer(answer) {
  const { quote, timestamp } = answer, signature = signatureOf(answer), hex = (bytes) => `0x${bytesToHex(bytes)}`;
  return {
    amountIn: BigInt(quote.amountIn), amountInFormatted: quote.amountInFormatted, amountInUsd: quote.amountInUsd,
    amountOut: BigInt(quote.amountOut), amountOutFormatted: quote.amountOutFormatted, amountOutUsd: quote.amountOutUsd,
    deadline: quote.deadline, depositAddress: quote.depositAddress, refundFee: quote.refundFee ?? "", timeEstimate: BigInt(quote.timeEstimate),
    timeWhenInactive: quote.timeWhenInactive, timestamp, withdrawFee: quote.withdrawFee ?? "",
    r: hex(signature.subarray(0, 32)), s: hex(signature.subarray(32)),
  };
}

/**
 * Signs what 1Click hands us to sign, after reading it: one transfer, of what the offer says, to the address in the
 * offer. Anything else is refused.
 */
export async function signIntent(payload, key, { quote, quoteRequest }) {
  const owner = privateKeyToAccount(key), { signer_id, verifying_contract, intents } = JSON.parse(payload);
  const [{ intent, receiver_id, tokens, ...more }, ...others] = intents, [[token, amount], ...rest] = Object.entries(tokens);
  const fits = signer_id === owner.address.toLowerCase() && verifying_contract === "intents.far" && intent === "transfer"
    && receiver_id === quote.depositAddress && token.startsWith("imt:") && token.endsWith(`:${quoteRequest.originAsset}`)
    && amount === quote.amountIn && !others.length && !rest.length && !Object.keys(more).length;
  if (!fits) throw new Error("1Click asked for a signature under something else. Nothing was signed.");
  const signature = hexToBytes((await owner.signMessage({ message: payload })).slice(2));
  signature[64] -= 27; // Ethereum counts from 27, NEAR from 0
  return { standard: "erc191", payload, signature: `secp256k1:${base58.encode(signature)}` };
}
