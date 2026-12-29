// What the end-to-end test needs: a copy of BNB Chain with the real USDT on it, our contract, our server, and behind it
// the stand-in for 1Click.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createWalletClient, encodeAbiParameters, erc20Abi, http, keccak256, parseEther, toHex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { bsc } from "viem/chains";
import { connect, USDT } from "../../js/chain.js";
import { pricesNow } from "../../js/prices.js";
import { desk } from "../../server/desk.js";
import { listen } from "../../server/http.js";
import { standIn } from "../../server/stand-in.js";
import { SIGNER } from "../../web/stand-in.js";

const FORK = process.env.BSC_RPC_URL ?? "https://bsc-rpc.publicnode.com", KEY = "not a real key";
export const pause = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

export async function setStage(port, origin) {
  const rpc = `http://127.0.0.1:${port}`, began = Date.now(), folder = fs.mkdtempSync(path.join(os.tmpdir(), "embargo-"));
  const anvil = spawn("anvil", ["--fork-url", FORK, "--fork-block-number=-5", "--port", String(port), "--chain-id", "56", "--hardfork", "prague", "--block-time", "1", "--disable-min-priority-fee", "--block-base-fee-per-gas", "50000000", "--silent"], { stdio: "inherit" });
  let server;
  process.on("exit", () => { anvil.kill(); server?.close(); fs.rmSync(folder, { recursive: true, force: true }); });
  const client = connect(56, rpc), log = (...words) => console.log(`${((Date.now() - began) / 1000).toFixed(0).padStart(4)}s`, ...words);
  // Until the copy has made a block of its own, it asks the public node for the newest one, and that node may not have it yet.
  for (let tries = 0, first; ; tries++) {
    try {
      const now = await client.getBlockNumber({ cacheTime: 0 });
      if (now > (first ??= now)) break;
      if (tries > 60) throw new Error("the copy of the chain makes no blocks");
    } catch (error) { if (tries > 60) throw error; }
    await pause(0.5);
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
  const { contractAddress: contract } = await client.waitForTransactionReceipt({ hash: await deployer.wallet.deployContract({ abi, bytecode: bytecode.object, args: [`0x${SIGNER}`, USDT] }) });
  log("contract", contract);

  // ── the stand-in ──
  const prices = await pricesNow(), oneClick = standIn({ balanceOf, pay: give, prices: async () => prices });
  const checked = async (url, options) => {
    assert.equal(options.headers["X-API-Key"], KEY);
    return oneClick(url, options);
  };
  server = listen(desk({ key: KEY, origins: [origin], fetch: checked }), port + 1);

  const settings = JSON.parse(fs.readFileSync(new URL("../../js/networks.json", import.meta.url))), networks = path.join(folder, "networks.json");
  Object.assign(settings["56"], { rpc: [rpc], contract, server: `http://127.0.0.1:${port + 1}`, signer: SIGNER });
  fs.writeFileSync(networks, JSON.stringify(settings));
  return { client, contract, person, balanceOf, networks, log };
}
