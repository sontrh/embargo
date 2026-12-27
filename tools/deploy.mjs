#!/usr/bin/env node
// Puts the contract on BNB Chain and writes its address into js/networks.json. Run `forge build` first.
//
//   DEPLOYER_KEY_FILE=~/deployer.key node tools/deploy.mjs [--testnet] [--rpc URL] [--yes]
//
// Without --yes it only says what it would do and what that would cost. --testnet puts it on BNB Testnet, with play money
// that anybody can make, and with the key of our stand-in for 1Click: see server/stand-in.js.
import fs from "node:fs";
import { parseArgs } from "node:util";
import { createWalletClient, encodeDeployData, formatEther, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { chains, connect, networks } from "../js/chain.js";
import { SIGNER } from "../js/oneclick.js";
import { SIGNER as STAND_IN } from "../web/stand-in.js";

const { values: options } = parseArgs({ options: { testnet: { type: "boolean" }, rpc: { type: "string" }, yes: { type: "boolean" } } });
const chainId = options.testnet ? 97 : 56, network = networks[chainId], client = connect(chainId, options.rpc);
const account = privateKeyToAccount(fs.readFileSync(process.env.DEPLOYER_KEY_FILE, "utf8").trim());
const wallet = createWalletClient({ account, chain: chains[chainId], transport: http(options.rpc ?? network.rpc[0]) });
const compiled = (name, file = name) => {
  const { abi, bytecode } = JSON.parse(fs.readFileSync(new URL(`../out/${file}.sol/${name}.json`, import.meta.url)));
  return { abi, bytecode: bytecode.object };
};
async function deploy(contract) {
  const hash = await wallet.deployContract(contract), { status, contractAddress } = await client.waitForTransactionReceipt({ hash });
  if (status !== "success") throw new Error(`the deployment failed: ${hash}`);
  return contractAddress;
}

const money = compiled("PlayMoney", "Money"), embargo = (usdt) => ({ ...compiled("Embargo"), args: [`0x${options.testnet ? STAND_IN : SIGNER}`, usdt] });
const [has, gas, price] = await Promise.all([
  client.getBalance(account), client.estimateGas({ data: encodeDeployData(embargo(networks[56].usdt)) }), client.getGasPrice(),
]);
console.log(`${account.address} has ${formatEther(has)} BNB. The contract costs about ${formatEther(gas * price)} BNB (${gas} gas).`);
if (!options.yes) process.exit(0);

if (!network.usdt) network.usdt = await deploy(money);
network.contract = await deploy(embargo(network.usdt));
if (options.testnet) network.signer = STAND_IN;
console.log("the contract is at", network.contract, "and takes the money at", network.usdt);
fs.writeFileSync(new URL("../js/networks.json", import.meta.url), JSON.stringify(networks, null, 2) + "\n");
