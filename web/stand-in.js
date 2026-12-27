// The practice's own 1Click. It answers as the real one does and signs with a key of its own. The prices are Binance's
// of a real week. At the real 1Click a private swap cost between 0.2% and 0.5% in December 2026; here all cost the same.
import { ed25519 } from "@noble/curves/ed25519.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, randomBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { base58 } from "@scure/base";
import { formatUnits, getAddress } from "viem";
import { COINS, request, signedText } from "../js/oneclick.js";

const secret = sha256(utf8ToBytes("the 1Click of the practice"));
export const SIGNER = bytesToHex(ed25519.getPublicKey(secret));
const COST = 0.003;

/**
 * @param question  what a book asks: see js/oneclick.js
 * @param prices    of one coin each, in dollars
 * @param time      when it is asked, unix seconds
 */
export function offer(question, prices, time) {
  const { kind, account, keeper, from = "USDT", to = "USDT", amount } = question, quoteRequest = request({ kind, account, keeper, from, to, amount });
  const worth = Number(formatUnits(BigInt(amount), COINS[from].decimals)) * prices[from], gets = kind === "trade" ? worth * (1 - COST) : worth;
  const amountOut = kind === "trade" ? BigInt(Math.round(gets / prices[to] * 1e6)) * 10n ** BigInt(COINS[to].decimals) / 1_000_000n : BigInt(amount);
  const at = (seconds) => new Date((time + seconds) * 1000).toISOString(), deadline = at(3 * 86_400 + (kind === "fund" ? 7200 : 600));
  const quote = {
    amountIn: amount, amountInFormatted: formatUnits(BigInt(amount), COINS[from].decimals), amountInUsd: worth.toFixed(12), minAmountIn: amount,
    amountOut: String(amountOut), amountOutFormatted: formatUnits(amountOut, COINS[to].decimals), amountOutUsd: gets.toFixed(12), minAmountOut: String(amountOut),
    timeEstimate: kind === "fund" ? 35 : 10, refundFee: kind === "fund" ? "10052543302687000" : "0", withdrawFee: kind === "cash" ? "10052543302687000" : "0",
    deadline, timeWhenInactive: deadline, depositAddress: kind === "fund" ? getAddress(`0x${bytesToHex(randomBytes(20))}`) : bytesToHex(randomBytes(32)),
  };
  const answer = { quote, quoteRequest, timestamp: at(0) };
  const words = utf8ToBytes(base58.encode(sha256(utf8ToBytes(signedText(answer)))));
  return { ...answer, signature: `ed25519:${base58.encode(ed25519.sign(words, secret))}` };
}
