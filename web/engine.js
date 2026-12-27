// The practice page's chain: the contract of src/, the very same bytecode, run by an EVM inside the page. Only the USDT
// is play money. It sits at the address of the real one.
import { Common, Hardfork, Mainnet } from "@ethereumjs/common";
import { createEVM } from "@ethereumjs/evm";
import { bytesToHex, decodeErrorResult, decodeFunctionResult, encodeAbiParameters, encodeFunctionData, parseAbi } from "viem";
import { abi as own, USDT } from "../js/chain.js";
import { createAccount, createAddressFromString, createBlock, hexToBytes } from "./ethereumjs.js";

export const CHAIN = 56;
const abi = [...own, ...parseAbi(["function mint(address to, uint256 amount)", "function approve(address, uint256) returns (bool)", "function balanceOf(address) view returns (uint256)"])];

export class Town {
  /** @param code  as hex: Embargo's creation code, and the play money as it runs  @param signer  who signs the offers */
  static async open(code, signer, time) {
    const town = new Town();
    town.evm = await createEVM({ common: new Common({ chain: { ...Mainnet, chainId: CHAIN }, hardfork: Hardfork.Prague }) });
    town.time = time;
    await town.evm.stateManager.putCode(createAddressFromString(USDT), hexToBytes(code.playMoney));
    town.embargo = (await town.run({ data: code.embargo + encodeAbiParameters([{ type: "bytes32" }, { type: "address" }], [signer, USDT]).slice(2) })).created;
    return town;
  }

  async run({ from = "0x" + "e0".repeat(20), to, data }) {
    const caller = createAddressFromString(from);
    if (!await this.evm.stateManager.getAccount(caller)) await this.evm.stateManager.putAccount(caller, createAccount({ balance: 0n, nonce: 0n }));
    const result = await this.evm.runCall({
      caller, to: to && createAddressFromString(to), data: hexToBytes(data), gasLimit: 40_000_000n, block: createBlock(this.time),
    });
    const { exceptionError, returnValue, executionGasUsed } = result.execResult;
    if (exceptionError) throw Object.assign(new Error(exceptionError.error), { data: bytesToHex(returnValue) });
    return { data: bytesToHex(returnValue), gas: Number(executionGasUsed), created: result.createdAddress?.toString() };
  }

  /** Call a contract. A refusal throws an error whose message is the contract's own word for it. */
  async call(to, functionName, args = [], from) {
    try {
      const { data, gas } = await this.run({ from, to, data: encodeFunctionData({ abi, functionName, args }) });
      return { result: decodeFunctionResult({ abi, functionName, data }), gas };
    } catch (error) {
      if (!error.data || error.data === "0x") throw error;
      throw new Error(decodeErrorResult({ abi, data: error.data }).errorName);
    }
  }

  read = async (functionName, ...args) => (await this.call(this.embargo, functionName, args)).result;
  write = (from, functionName, ...args) => this.call(this.embargo, functionName, args, from);
  money = (from, functionName, ...args) => this.call(USDT, functionName, args, from);
}
