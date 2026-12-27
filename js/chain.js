// Reading the contract, for the site and for the bot. Only views: free nodes do not keep old logs.
import { createPublicClient, fallback, http, parseAbi } from "viem";
import { bsc, bscTestnet } from "viem/chains";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { concatBytes, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { addressOf } from "./key.js";
import { read as readPage } from "./pages.js";
import { holds, open, SEAL } from "./seal.js";
import networks from "./networks.json" with { type: "json" };

export { networks };
export const USDT = networks[56].usdt, chains = { 56: bsc, 97: bscTestnet };

const OFFER = "(uint256 amountIn, string amountInFormatted, string amountInUsd, uint256 amountOut, string amountOutFormatted, string amountOutUsd, string deadline, address depositAddress, string refundFee, uint256 timeEstimate, string timeWhenInactive, string timestamp, string withdrawFee, bytes32 r, bytes32 s)";
const BOOK = "(address keeper, uint32 begun, uint64 round, address account, address reader, address lock, uint256 key, uint256 paidIn, string name)";

export const abi = parseAbi([
  "function count() view returns (uint256)",
  `function books(uint256 from, uint256 to) view returns (${BOOK}[] some, uint256[] filed)`,
  "function lockOf(uint256 book) view returns (bytes)",
  "function payments(uint256 book) view returns ((uint40 time, uint256 amount, address deposit)[])",
  "function pages(uint256 book, uint256 from, uint256 to) view returns ((uint40 time, bytes text)[])",
  "function signer() view returns (bytes32)",
  "function begin(string name, uint64 round, address account, bytes lock) payable returns (uint256 book)",
  `function fund(uint256 book, ${OFFER} offer)`,
  "function file(uint256 book, bytes text)",
  "function open(uint256 book, uint256 key)",
  "event Begun(uint256 indexed book, address indexed keeper, uint64 indexed round, string name)",
  "error BadDate()", "error BadName()", "error BadAccount()", "error BadLock()", "error BadOffer()", "error BadPage()", "error UsedOffer()",
  "error NotYours()", "error TooSoon()", "error TooLate()", "error WrongKey()", "error NotSigned()", "error BadText()", "error CannotStore()",
]);
export const moneyAbi = parseAbi([
  "function balanceOf(address) view returns (uint256)", "function allowance(address, address) view returns (uint256)", "function approve(address, uint256) returns (bool)",
  "function mint(address to, uint256 amount)", // the test network's play money
]);

export function connect(chainId = 56, url) {
  const transport = url ? http(url) : fallback(networks[chainId].rpc.map((each) => http(each, { timeout: 12_000 })));
  return createPublicClient({ chain: chains[chainId], transport, batch: { multicall: true }, pollingInterval: 1_000 });
}

const plain = (book, number, filed) => ({ ...book, number, filed: Number(filed), round: Number(book.round), account: book.account.toLowerCase(), keeper: book.keeper.toLowerCase() });

/** @param read  (functionName, ...args) => result, from a chain or from the one in the practice page */
export async function readBooks(read, newest = 200) {
  const count = Number(await read("count")), from = Math.max(0, count - newest);
  const [some, filed] = await read("books", BigInt(from), BigInt(count));
  return some.map((book, i) => plain(book, from + i, filed[i])).reverse();
}

/** Everything about one book. Its pages come locked: see pages.js. */
export async function readBook(read, number) {
  const at = BigInt(number), [[[found], [filed]], lock, payments] = await Promise.all([read("books", at, at + 1n), read("lockOf", at), read("payments", at)]);
  const book = plain(found, number, filed), parts = [];
  for (let from = 0; from < book.filed; from += 50) parts.push(read("pages", at, BigInt(from), BigInt(Math.min(from + 50, book.filed))));
  return {
    ...book, lock: hexToBytes(lock.slice(2)),
    payments: payments.map(({ time, amount, deposit }) => ({ time: Number(time), amount, deposit })),
    pages: (await Promise.all(parts)).flat().map(({ time, text }) => ({ time: Number(time), locked: hexToBytes(text.slice(2)) })),
  };
}

/** What a seal is made for: one trader's book about one account, in one contract. Copied anywhere else, it does not hold. */
export const contextOf = ({ chainId, contract, keeper, account }) =>
  utf8ToBytes(["embargo", chainId, contract, keeper, account].join(" ").toLowerCase());

const { Point } = secp256k1;
/** A lock for `begin`: the reader's public key, and the seal around its secret half. */
export const lockWith = (point, seal) => concatBytes(point.toBytes(false).subarray(1), seal);
export const pointIn = (lock) => Point.fromBytes(concatBytes(Uint8Array.of(4), lock.subarray(0, 64)));
export const sealIn = (lock) => lock.subarray(64, 64 + SEAL);

/** Will this book open by itself on its date? Whoever wants to know works it out themselves. */
export function willOpen({ lock, round, keeper, account }, { chainId, contract }) {
  try {
    return holds({ base: Point.BASE, point: pointIn(lock), round, context: contextOf({ chainId, contract, keeper, account }) }, sealIn(lock));
  } catch {
    return false;
  }
}

/** The reader's key, out of the seal. `signature` is that of the book's round, from drand. */
export const breakSeal = ({ lock }, signature) => open({ base: Point.BASE, point: pointIn(lock) }, sealIn(lock), signature);

/** The pages in clear. One that cannot be read keeps its time and nothing else. */
export const pagesWith = (key, { pages, number }, { chainId, contract }) =>
  pages.map(({ time, locked }) => ({ time, ...readPage(locked, key, { chainId, contract, book: number }) }));

export const isReader = (key, { reader }) => addressOf(key) === reader.toLowerCase();
