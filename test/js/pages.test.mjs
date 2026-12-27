import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { privateKeyToAccount } from "viem/accounts";
import { addressOf, keysFrom, message, pointOf } from "../../js/key.js";
import { signatureOf, signedText } from "../../js/oneclick.js";
import { PAGE, read, write } from "../../js/pages.js";

const place = { chainId: 56, contract: "0x57Ee2Cb78e0cB5a24344466255F406AC9516305C", book: 3 };
const real = JSON.parse(readFileSync(new URL("../fixtures/quotes.json", import.meta.url)));
const said = { text: signedText(real.trade[0]), signature: signatureOf(real.trade[0]) };
const wallet = privateKeyToAccount(`0x${"5a".repeat(32)}`);

test("a wallet makes the same two keys every time", async () => {
  const words = message({ ...place, number: 1 }), keys = keysFrom(await wallet.signMessage({ message: words }));
  assert.deepEqual(keysFrom(await wallet.signMessage({ message: words })), keys);
  assert.notEqual(keys.account, keys.reader);
  const others = [{ number: 2 }, { chainId: 97 }, { contract: `0x${"11".repeat(20)}` }];
  for (const other of others) assert.notEqual(keysFrom(await wallet.signMessage({ message: message({ ...place, number: 1, ...other }) })).account, keys.account);
  assert.equal(message({ ...place, number: 1 }), message({ ...place, contract: place.contract.toLowerCase(), number: 1 }));

  const signature = await wallet.signMessage({ message: words }), last = parseInt(signature.slice(-2), 16);
  assert.deepEqual(keysFrom(signature.slice(0, -2) + (last - 27).toString(16).padStart(2, "0")), keys, "however the wallet writes the last byte");
  assert.throws(() => keysFrom(`${signature}00`), /ordinary account/);
  assert.match(addressOf(keys.account), /^0x[0-9a-f]{40}$/);
  assert.ok(pointOf(keys.reader).toHex());
});

test("a page can be read with its key, and looks like any other", () => {
  const reader = 12345n, page = write(said, reader, place), other = write({ text: "{}", signature: new Uint8Array(64) }, reader, place);
  assert.equal(page.length, PAGE);
  assert.equal(other.length, PAGE);
  assert.deepEqual(read(page, reader, place), said);
  assert.deepEqual(read(other, reader, place), { text: "{}", signature: new Uint8Array(64) });
  assert.notDeepEqual(write(said, reader, place), page, "the same words never look the same twice");
  // No byte stays the same from one page to the next, or shows how much is on it.
  const zeros = (bytes) => bytes.filter((byte) => byte === 0).length;
  assert.ok(zeros(other) < 30);
});

test("another key, book or byte gives nothing", () => {
  const page = write(said, 12345n, place);
  assert.equal(read(page, 12346n, place), undefined);
  for (const other of [{ book: 4 }, { chainId: 97 }, { contract: `0x${"11".repeat(20)}` }]) assert.equal(read(page, 12345n, { ...place, ...other }), undefined);
  for (const at of [0, 23, 24, 700, PAGE - 1]) assert.equal(read(page.map((byte, i) => (i === at ? byte ^ 1 : byte)), 12345n, place), undefined);
  assert.equal(read(new Uint8Array(PAGE), 12345n, place), undefined);
});

test("what does not fit is not cut short", () => {
  const signature = new Uint8Array(64), most = PAGE - 24 - 16 - 64;
  assert.equal(read(write({ text: "x".repeat(most), signature }, 1n, place), 1n, place).text.length, most);
  assert.throws(() => write({ text: "x".repeat(most + 1), signature }, 1n, place), /does not fit/);
  assert.throws(() => write({ text: "x", signature: new Uint8Array(63) }, 1n, place), /does not fit/);
  // The longest offer there can be: every number at its longest.
  assert.ok(said.text.length + 64 + 90 < PAGE - 40);
});
