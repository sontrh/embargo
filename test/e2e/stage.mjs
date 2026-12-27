// What the end-to-end test needs: a copy of BNB Chain with the real USDT on it, our contract, our server, and behind it
// a stand-in for 1Click that keeps private accounts, takes money in and pays it out on the copy.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { base58 } from "@scure/base";
import { createWalletClient, encodeAbiParameters, erc20Abi, http, keccak256, parseEther, recoverMessageAddress, toHex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { bsc } from "viem/chains";
import { connect, USDT } from "../../js/chain.js";
import { symbolOf } from "../../js/oneclick.js";
import { pricesNow } from "../../js/prices.js";
import { desk } from "../../server/desk.js";
import { listen } from "../../server/http.js";
import { offer, SIGNER } from "../../web/stand-in.js";

const FORK = process.env.BSC_RPC_URL ?? "https://bsc-rpc.publicnode.com", KEY = "not a real key";
export const pause = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

export async function setStage(port, origin) {
  const rpc = `http://127.0.0.1:${port}`, began = Date.now(), folder = fs.mkdtempSync(path.join(os.tmpdir(), "embargo-"));
  const anvil = spawn("anvil", ["--fork-url", FORK, "--port", String(port), "--chain-id", "56", "--hardfork", "prague", "--block-time", "1", "--disable-min-priority-fee", "--block-base-fee-per-gas", "50000000", "--silent"], { stdio: "inherit" });
  let server;
  process.on("exit", () => { anvil.kill(); server?.close(); fs.rmSync(folder, { recursive: true, force: true }); });
  const client = connect(56, rpc), log = (...words) => console.log(`${((Date.now() - began) / 1000).toFixed(0).padStart(4)}s`, ...words);
  for (let tries = 0; ; tries++) {
    try { await client.getBlockNumber(); break; } catch (error) { if (tries > 60) throw error; await pause(0.5); }
  }
  const balanceOf = (who) => client.readContract({ address: USDT, abi: erc20Abi, functionName: "balanceOf", args: [who] });
  const slot = (who) => keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [who, 1n]));
  const give = async (who, amount) => client.request({ method: "anvil_setStorageAt", params: [USDT, slot(who), toHex(await balanceOf(who) + amount, { size: 32 })] });
  const person = async (bnb, usdt = "0") => {
    const account = privateKeyToAccount(generatePrivateKey());
    await client.request({ method: "anvil_setBalance", params: [account.address, toHex(parseEther(bnb))] });
    await give(account.address, parseEther(usdt));
    return { account, wallet: createWalletClient({ account, chain: bsc, transport: http(rpc) }) };
  };

  const deployer = await person("5"), { abi, bytecode } = JSON.parse(fs.readFileSync(new URL("../../out/Embargo.sol/Embargo.json", import.meta.url)));
  const { contractAddress: contract } = await client.waitForTransactionReceipt({ hash: await deployer.wallet.deployContract({ abi, bytecode: bytecode.object, args: [`0x${SIGNER}`] }) });
  log("contract", contract);

  // ── the stand-in ──
  const prices = await pricesNow(), has = new Map(), orders = new Map(), asked = [];
  const account = (who, asset) => has.get(`${who} ${asset}`) ?? 0n, change = (who, asset, by) => has.set(`${who} ${asset}`, account(who, asset) + by);
  const answers = {
    "/v0/quote": (q) => {
      const kind = q.depositType === "ORIGIN_CHAIN" ? "fund" : q.recipientType === "DESTINATION_CHAIN" ? "cash" : "trade";
      const [who, keeper] = kind === "fund" ? [q.recipient, q.refundTo] : [q.refundTo, kind === "cash" ? q.recipient : `0x${"00".repeat(20)}`];
      const answer = offer({ kind, account: who, keeper, from: symbolOf(q.originAsset), to: symbolOf(q.destinationAsset), amount: q.amount }, prices, Math.floor(Date.now() / 1000));
      answer.quoteRequest = q;
      orders.set(answer.quote.depositAddress, { ...answer, kind, who, keeper, status: "PENDING_DEPOSIT" });
      return answer;
    },
    "/v0/generate-intent": ({ signerId, depositAddress }) => ({ intent: { standard: "erc191", payload: JSON.stringify({
      verifying_contract: "intents.far", signer_id: signerId, deadline: new Date(Date.now() + 600e3).toISOString(), nonce: "AAAA",
      intents: [{ intent: "transfer", receiver_id: depositAddress, tokens: { [`imt:${"51".repeat(32)}:${orders.get(depositAddress).quoteRequest.originAsset}`]: orders.get(depositAddress).quote.amountIn } }],
    }) } }),
    "/v0/submit-intent": async ({ signedData: { payload, signature } }) => {
      const { signer_id: who, intents: [{ receiver_id: deposit }] } = JSON.parse(payload), order = orders.get(deposit), bytes = base58.decode(signature.replace("secp256k1:", ""));
      bytes[64] += 27;
      assert.equal((await recoverMessageAddress({ message: payload, signature: toHex(bytes) })).toLowerCase(), who, "signed by the private account");
      assert.equal(order.who, who);
      const { originAsset, destinationAsset } = order.quoteRequest, [gives, gets] = [BigInt(order.quote.amountIn), BigInt(order.quote.amountOut)];
      assert.ok(account(who, originAsset) >= gives, "it has that much");
      change(who, originAsset, -gives);
      order.status = "PROCESSING";
      setTimeout(async () => {
        if (order.kind === "cash") await give(order.keeper, gets);
        else change(who, destinationAsset, gets);
        order.status = "SUCCESS";
      }, 2500);
      return { intentHash: "x" };
    },
    "/v0/status": async (deposit) => {
      const order = orders.get(deposit);
      if (order?.kind === "fund" && order.status !== "SUCCESS" && await balanceOf(deposit) >= BigInt(order.quote.amountIn)) {
        order.status = "SUCCESS";
        change(order.who, order.quoteRequest.destinationAsset, BigInt(order.quote.amountOut));
      }
      return order && { status: order.status };
    },
  };
  const standIn = async (url, { headers, body }) => {
    const { pathname, searchParams } = new URL(url);
    assert.equal(headers["X-API-Key"], KEY);
    asked.push(pathname);
    try {
      const answer = await answers[pathname](body ? JSON.parse(body) : searchParams.get("depositAddress"));
      return answer ? Response.json(answer, { status: 201 }) : Response.json({ message: "no such order" }, { status: 404 });
    } catch (error) { return Response.json({ message: error.message }, { status: 400 }); }
  };
  server = listen(desk({ key: KEY, origins: [origin], fetch: standIn }), port + 1);

  const settings = JSON.parse(fs.readFileSync(new URL("../../js/networks.json", import.meta.url))), networks = path.join(folder, "networks.json");
  Object.assign(settings["56"], { rpc: [rpc], contract, server: `http://127.0.0.1:${port + 1}`, signer: SIGNER });
  fs.writeFileSync(networks, JSON.stringify(settings));
  return { client, contract, person, balanceOf, networks, log, asked, orders, prices };
}
