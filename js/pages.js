// A page of a book: what 1Click signed, word for word, and its signature. Locked with the reader's key, and always
// 1,280 bytes long, so that nobody can tell from outside what kind of page it is.
import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes, randomBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { toBytes } from "./key.js";

export const PAGE = 1280;
const [NONCE, TAG, SIGNATURE] = [24, 16, 64];
const ROOM = PAGE - NONCE - TAG;

const cipher = (reader, { chainId, contract, book }, nonce) =>
  xchacha20poly1305(hkdf(sha256, toBytes(reader), utf8ToBytes("embargo page"), utf8ToBytes(`${chainId} ${contract.toLowerCase()} ${book}`), 32), nonce);

/** @param {{chainId: number, contract: string, book: number|bigint}} place a page is good for one book only */
export function write({ text, signature }, reader, place) {
  const words = concatBytes(signature, utf8ToBytes(text)), page = new Uint8Array(ROOM), nonce = randomBytes(NONCE);
  if (signature.length !== SIGNATURE || words.length > ROOM) throw new Error("this does not fit on a page");
  page.set(words);
  return concatBytes(nonce, cipher(reader, place, nonce).encrypt(page));
}

/** @returns {{text: string, signature: Uint8Array} | undefined} nothing, if it was not written with this key */
export function read(page, reader, place) {
  try {
    const plain = cipher(reader, place, page.subarray(0, NONCE)).decrypt(page.subarray(NONCE));
    const text = new TextDecoder("utf-8", { fatal: true }).decode(plain.subarray(SIGNATURE)).replace(/\0+$/, "");
    return { text, signature: plain.slice(0, SIGNATURE) };
  } catch {
    return undefined;
  }
}
