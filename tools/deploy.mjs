#!/usr/bin/env node
// Puts the contract on BNB Chain and writes its address into js/networks.json. Run `forge build` first.
//
//   DEPLOYER_KEY_FILE=~/deployer.key node tools/deploy.mjs [--rpc URL] [--yes]
//
// Without --yes it only says what it would do and what that would cost.
import fs from "node:fs";
import { parseArgs } from "node:util";
import { createWalletClient, encodeDeployData, formatEther, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bsc } from "viem/chains";
import { connect, networks } from "../js/chain.js";
import { SIGNER } from "../js/oneclick.js";

const { values: options } = parseArgs({ options: { rpc: { type: "string" }, yes: { type: "boolean" } } });
const client = connect(bsc.id, options.rpc), account = privateKeyToAccount(fs.readFileSync(process.env.DEPLOYER_KEY_FILE, "utf8").trim());
const wallet = createWalletClient({ account, chain: bsc, transport: http(options.rpc ?? networks[bsc.id].rpc[0]) });
const { abi, bytecode } = JSON.parse(fs.readFileSync(new URL("../out/Embargo.sol/Embargo.json", import.meta.url)));
const contract = { abi, bytecode: bytecode.object, args: [`0x${SIGNER}`] };

const [has, gas, price] = await Promise.all([
  client.getBalance(account), client.estimateGas({ data: encodeDeployData(contract) }), client.getGasPrice(),
]);
console.log(`${account.address} has ${formatEther(has)} BNB. The contract costs about ${formatEther(gas * price)} BNB (${gas} gas).`);
if (!options.yes) process.exit(0);

const hash = await wallet.deployContract(contract), { status, contractAddress } = await client.waitForTransactionReceipt({ hash });
if (status !== "success") throw new Error(`the deployment failed: ${hash}`);
console.log("the contract is at", contractAddress, hash);
const file = new URL("../js/networks.json", import.meta.url);
fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(/"contract": "[^"]*"/, `"contract": "${contractAddress}"`));
