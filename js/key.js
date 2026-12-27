// One signature of the trader's wallet makes both keys of a book, and can make them again on another computer.
//   account  moves the money. It never leaves the browser.
//   reader   reads the pages. This one goes under the seal, and on the date everybody gets it.
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { bytesToNumberBE, numberToBytesBE } from "@noble/curves/utils.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { privateKeyToAddress } from "viem/accounts";

const { Point } = secp256k1, order = Point.Fn.ORDER;

/** What the wallet signs. `number` counts the trader's books, so that each has keys of its own. */
export const message = ({ chainId, contract, number }) =>
  `This makes the keys of my Embargo book number ${number}.\n\nContract: ${contract.toLowerCase()}\nChain: ${chainId}\n\n` +
  `Whoever has this signature can take the money that the book trades with. Sign it only on the Embargo site.`;

export function keysFrom(signature) {
  const bytes = hexToBytes(signature.slice(2));
  // Wallets write the last byte in two ways. A wallet that is a contract signs in a way of its own.
  if (bytes.length !== 65) throw new Error("This wallet signs in a way that cannot make a key. Use an ordinary account.");
  const make = (name) => 1n + (bytesToNumberBE(hkdf(sha256, bytes.subarray(0, 64), utf8ToBytes("embargo"), utf8ToBytes(name), 48)) % (order - 1n));
  return { account: make("account"), reader: make("reader") };
}

export const pointOf = (key) => Point.BASE.multiply(key);
export const toHex = (key) => `0x${key.toString(16).padStart(64, "0")}`;
export const addressOf = (key) => privateKeyToAddress(toHex(key)).toLowerCase();
export const toBytes = (key) => numberToBytesBE(key, 32);
