// The visitor's wallet, through the interface that every browser wallet offers.
import { createWalletClient, custom, http, numberToHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bsc } from "viem/chains";
import { abi, connect, networks } from "../js/chain.js";
import { SIGNER } from "../js/oneclick.js";
import { short } from "./ui.js";

export const chainId = bsc.id, network = networks[chainId], client = connect(chainId), signer = network.signer ?? SIGNER;
export const place = { chainId, contract: network.contract };
export const read = (functionName, ...args) => client.readContract({ address: network.contract, abi, functionName, args });

let provider = window.ethereum, account;
const watchers = new Set();
window.addEventListener("eip6963:announceProvider", ({ detail }) => { provider ??= detail.provider; });
window.dispatchEvent(new Event("eip6963:requestProvider"));

const changed = (accounts) => {
  account = accounts[0]?.toLowerCase();
  watchers.forEach((watcher) => watcher(account));
};
export const address = () => account;
/** Tells when the visitor changes to another account. @returns a function that stops it */
export const onWallet = (watcher) => { watchers.add(watcher); return () => watchers.delete(watcher); };

/** The address in use, after asking for one if there is none yet. */
export async function connectWallet() {
  if (!provider) throw new Error("No wallet found in this browser. The practice week needs none.");
  if (!account) provider.on?.("accountsChanged", changed);
  changed(await provider.request({ method: "eth_requestAccounts" }));
  const wanted = numberToHex(chainId);
  if (await provider.request({ method: "eth_chainId" }) !== wanted) {
    try {
      await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: wanted }] });
    } catch (error) {
      if (error.code === 4001) throw error;
      await provider.request({ method: "wallet_addEthereumChain", params: [{
        chainId: wanted, chainName: network.name, nativeCurrency: { name: "BNB", symbol: "BNB", decimals: 18 }, rpcUrls: [network.rpc[0]], blockExplorerUrls: [network.explorer],
      }] });
    }
  }
  return account;
}

const wallet = () => createWalletClient({ account, chain: bsc, transport: custom(provider) });
export const signMessage = (message) => wallet().signMessage({ message });

async function settled(hash) {
  const receipt = await client.waitForTransactionReceipt({ hash, timeout: 120_000 });
  if (receipt.status !== "success") throw new Error("The transaction failed.");
  return receipt;
}
/** Send a call if a dry run says that it works, and wait until it is in a block. The chain moves on in between, so it
 *  takes some more gas along. */
export async function send({ address = network.contract, abi: of = abi, functionName, args, value }) {
  const what = { account, address, abi: of, functionName, args, value }, { request } = await client.simulateContract(what);
  return settled(await wallet().writeContract({ ...request, abi: of, gas: (await client.estimateContractGas(what) * 13n) / 10n }));
}
export const sendMoney = async (to, value) => settled(await wallet().sendTransaction({ to, value }));

/** What the book's own account pays for gas: a fifth more than usual, because a page must not wait. */
export const gasPrice = async () => ((await client.getGasPrice()) * 6n) / 5n;
/** The same from the book's own account, whose key is in this page. No wallet asks anything. */
export function accountWallet(key) {
  const own = privateKeyToAccount(key), sender = createWalletClient({ account: own, chain: bsc, transport: http(network.rpc[0]) });
  return {
    file: async (book, page) => {
      const { request } = await client.simulateContract({ account: own, address: network.contract, abi, functionName: "file", args: [BigInt(book), page] });
      return settled(await sender.writeContract({ ...request, abi, gasPrice: await gasPrice() }));
    },
    /** All of its BNB, less what sending it costs. */
    empty: async (to) => {
      const [has, price] = await Promise.all([client.getBalance({ address: own.address }), gasPrice()]), cost = 21_000n * price;
      if (has <= cost) throw new Error("There is nothing left to send.");
      return settled(await sender.sendTransaction({ to, value: has - cost, gas: 21_000n, gasPrice: price }));
    },
  };
}

export const link = (kind, value, text = short(value)) => Object.assign(document.createElement("a"), { href: `${network.explorer}/${kind}/${value}`, target: "_blank", rel: "noopener", textContent: text });
