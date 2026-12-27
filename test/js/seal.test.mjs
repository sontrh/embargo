import assert from "node:assert/strict";
import { test } from "node:test";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { bls12_381 } from "@noble/curves/bls12-381.js";
import { hexToBytes, randomBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import ibe from "tlock-js/crypto/ibe.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes } from "@noble/hashes/utils.js";
import { BOX, locker, PUBLIC_KEY, roundAt, timeOf, uint64, unlock, verify } from "../../js/drand.js";
import { holds, open, ROWS, seal, SEAL } from "../../js/seal.js";

// Two rounds of drand's quicknet that everybody can look up: https://api.drand.sh/v2/beacons/quicknet/rounds/1000
const ROUND = 1000;
const SIGNATURE = hexToBytes("b44679b9a59af2ec876b1a6b1ad52ea9b1615fc3982b19576350f93447cb1125e342b73a8dd2bacbe47e4b6b63ed5e39");
const context = utf8ToBytes("a test"), secret = 0x1234567890abcdefn;

test("rounds and their times", () => {
  assert.equal(timeOf(1), 1692803367);
  assert.equal(roundAt(timeOf(1000)), 1000);
  assert.equal(roundAt(timeOf(1000) + 1), 1001);
  assert.equal(roundAt(0), 1);
});

test("drand's signature on a round, and no other", () => {
  assert.ok(verify(ROUND, SIGNATURE));
  assert.ok(!verify(ROUND + 1, SIGNATURE));
  assert.ok(!verify(ROUND, SIGNATURE.map((byte, i) => (i === 47 ? byte ^ 1 : byte))));
  assert.ok(!verify(ROUND, new Uint8Array(48)));
});

test("a box opens with the signature of its round", () => {
  const [message, salt] = [randomBytes(32), randomBytes(32)], [box] = locker(ROUND)([[message, salt]]);
  assert.equal(box.length, BOX);
  assert.deepEqual(unlock(SIGNATURE, box), message);
  assert.deepEqual(locker(ROUND)([[randomBytes(32), salt], [message, salt]])[1], box, "the same box for whoever makes it again");
  assert.throws(() => unlock(SIGNATURE, locker(ROUND + 1)([[message, salt]])[0]));
  for (const at of [100, 130, 159]) assert.throws(() => unlock(SIGNATURE, box.map((byte, i) => (i === at ? byte ^ 1 : byte))));
});

for (const [name, base] of [["secp256k1", secp256k1.Point.BASE], ["BLS12-381", bls12_381.G1.Point.BASE]]) {
  test(`a seal on ${name} holds, and opens on the day`, () => {
    const point = base.multiply(secret), sealed = seal({ base, secret, round: ROUND, context });
    assert.equal(sealed.length, SEAL);
    assert.equal(SEAL, 22_432);
    assert.ok(holds({ base, point, round: ROUND, context }, sealed));
    assert.equal(open({ base, point }, sealed, SIGNATURE), secret);

    assert.ok(!holds({ base, point: base.multiply(secret + 1n), round: ROUND, context }, sealed), "another number");
    assert.ok(!holds({ base, point, round: ROUND + 1, context }, sealed), "another date");
    assert.ok(!holds({ base, point, round: ROUND, context: utf8ToBytes("another") }, sealed), "another use");
    assert.ok(!holds({ base, point, round: ROUND, context }, sealed.subarray(1)), "another length");
  });
}

test("every byte of a seal matters", () => {
  const base = secp256k1.Point.BASE, point = base.multiply(secret), sealed = seal({ base, secret, round: ROUND, context });
  const row = 32 + 57 * (64 + BOX);
  for (const at of [0, 31, row, row + 31, row + 32, row + 63, row + 64, row + 170, row + 200, row + 64 + BOX - 1]) {
    assert.ok(!holds({ base, point, round: ROUND, context }, sealed.map((byte, i) => (i === at ? byte ^ 1 : byte))), `byte ${at}`);
  }
  // A single good row is enough on the day.
  const broken = sealed.map((byte, i) => (i >= 32 + (ROWS - 1) * (64 + BOX) ? byte : 0));
  assert.equal(open({ base, point }, broken, SIGNATURE), secret);
  assert.throws(() => open({ base, point }, new Uint8Array(SEAL), SIGNATURE), /does not open/);
});

test("somebody who seals another number is caught", () => {
  // They need a seal that fits the point of `secret` and gives `secret + 1`. Whatever they put into the boxes, the rows
  // that show the wrong half give them away, and they cannot choose which half is shown.
  const base = secp256k1.Point.BASE, lie = seal({ base, secret: secret + 1n, round: ROUND, context });
  assert.ok(!holds({ base, point: base.multiply(secret), round: ROUND, context }, lie));
});

test("our boxes are the ones of drand's own library", async () => {
  const [message, salt] = [randomBytes(32), randomBytes(32)], [box] = locker(ROUND)([[message, salt]]);
  const theirs = await ibe.decryptOnG2(Buffer.from(SIGNATURE), { U: Buffer.from(box.subarray(0, 96)), V: Buffer.from(box.subarray(96, 128)), W: Buffer.from(box.subarray(128)) });
  assert.deepEqual(Uint8Array.from(theirs), message, "ours, opened by theirs");
  const { U, V, W } = await ibe.encryptOnG2RFC9380(Buffer.from(PUBLIC_KEY, "hex"), Buffer.from(sha256(uint64(ROUND))), Buffer.from(message));
  assert.deepEqual(Uint8Array.from(unlock(SIGNATURE, concatBytes(U, V, W))), message, "theirs, opened by ours");
});
