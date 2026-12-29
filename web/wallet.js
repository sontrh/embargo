// The visitor's wallet, through the interface that every browser wallet offers.
import { createWalletClient, custom, http, numberToHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { abi, chains, connect } from "../js/chain.js";
import { SIGNER } from "../js/oneclick.js";
import { chainId, network, testnet } from "./network.js";
import { fromLastTime, pickWallet, several } from "./pick-wallet.js";
import { short, toast } from "./ui.js";

export { network };
export const client = connect(chainId), signer = network.signer ?? SIGNER;
export const place = { chainId, contract: network.contract };
export const read = (functionName, ...args) => client.readContract({ address: network.contract, abi, functionName, args });

let provider, account, shown = "", met = Promise.resolve();
const watchers = new Set();

/** The accounts that the wallet shows us, the one in use first. It says the same more than once. */
function changed(accounts) {
  if (accounts.join() === shown) return;
  shown = accounts.join();
  account = accounts[0]?.toLowerCase();
  watchers.forEach((watcher) => watcher(account));
}

/** A question to the wallet. */
const ask = (method, params) => provider.request({ method, params }).catch((error) => {
  throw error.code === -32002 ? new Error("Your wallet still waits for an answer to an earlier question. Open it.") : error;
});
/** From now on the page talks to this wallet, and does not listen to another any more. */
function use(wallet) {
  if (wallet === provider) return;
  provider = wallet;
  provider?.on?.("accountsChanged", (accounts) => wallet === provider && changed(accounts));
}
/** Some wallets do not know every network. The next click asks which one to take again. */
function letGo(error) {
  if (!error.code || error.code === 4001) throw error;
  provider = undefined;
  changed([]);
  throw new Error(`This wallet does not come over to ${network.name}: ${error.message}`);
}
// A wallet that knows this page from an earlier visit says so without asking anybody.
fromLastTime((wallet) => {
  use(wallet);
  met = ask("eth_accounts").then(changed, () => {});
});
/** Once the wallet has said whether it knows this page. Nobody waits long for that. */
export const greeted = () => Promise.race([met, new Promise((resolve) => setTimeout(resolve, 1000))]);
export const address = () => account;
/** Tells when the visitor changes to another account. @returns a function that stops it */
export const onWallet = (watcher) => { watchers.add(watcher); return () => watchers.delete(watcher); };

/** The address in use, after asking for one if there is none yet. */
export async function connectWallet() {
  if (!account && several() || !provider) use(await pickWallet());
  if (!provider) throw new Error("No wallet found in this browser. On a phone, open this page inside your wallet's app. The practice week needs none.");
  if (!account && provider.networkFirst) await comeOver();
  changed(await ask("eth_requestAccounts"));
  await comeOver();
  return account;
}
/** Not every wallet has more than one account. */
const oneAccount = (error) => { if (![4200, -32601, -32004].includes(error.code)) throw error; };
/** Lets the visitor pick another account, or another wallet. A wallet shows a page only the accounts that were picked for
 *  it, so switching over in the wallet is not enough. MetaMask offers the same ones as before. */
export async function chooseWallet() {
  const before = provider, was = account;
  if (several()) use(await pickWallet());
  try {
    if (provider === before) await ask("wallet_requestPermissions", [{ eth_accounts: {} }]).catch(oneAccount);
    changed(await ask("eth_requestAccounts"));
  } catch (error) {
    use(before);
    throw error;
  }
  if (account === was) toast(`It is still ${short(account)}. In your wallet's window, press the account to pick another.`);
  return account;
}

/** Asks the wallet to come over to our network, if it is on another. */
async function comeOver() {
  const wanted = numberToHex(chainId);
  if (await ask("eth_chainId") === wanted) return;
  try {
    await ask("wallet_switchEthereumChain", [{ chainId: wanted }]);
  } catch (error) {
    if (error.code === 4001) throw error;
    // The words of the public list at chainid.network. About any others, wallets warn their owner.
    const [chainName, symbol] = testnet ? ["BNB Smart Chain Testnet", "tBNB"] : ["BNB Smart Chain Mainnet", "BNB"];
    await ask("wallet_addEthereumChain", [{ chainId: wanted, chainName, nativeCurrency: { name: symbol, symbol, decimals: 18 }, rpcUrls: [network.rpc[0]], blockExplorerUrls: [network.explorer] }]).catch(letGo);
  }
}

/** Without this, a wallet that is out of gas says so in words that nobody understands. */
async function canPay(price, value = 0n, gas = 21_000n) {
  if (await client.getBalance({ address: account }) <= value + gas * price) throw new Error(testnet ? "This wallet has too little test BNB for that. How to get some: docs.bnbchain.org/bnb-smart-chain/developers/faucet" : "This wallet has too little BNB for that.");
}

const wallet = () => createWalletClient({ account, chain: chains[chainId], transport: custom(provider) });
export const signMessage = (message) => wallet().signMessage({ message });

/** Two blocks more than needed: a public node is many machines, and the next question may go to one that is behind. */
async function settled(hash) {
  const receipt = await client.waitForTransactionReceipt({ hash, confirmations: 3, timeout: 120_000 });
  if (receipt.status !== "success") throw new Error("The transaction failed.");
  return receipt;
}
/** What gas costs: the network's own price, and a fifth more so that nothing has to wait. */
export const gasPrice = async () => ((await client.getGasPrice()) * 6n) / 5n;
/** On BNB Chain the wallet sets the price of gas. On the test network MetaMask would offer ten times what it costs. */
const offered = (price) => testnet && { gasPrice: price };
/** Send a call if a dry run says that it works, and wait until it is in a block. The chain moves on in between, so it
 *  takes some more gas along. */
export async function send({ address = network.contract, abi: of = abi, functionName, args, value }) {
  const what = { account, address, abi: of, functionName, args, value };
  await comeOver();
  const price = await gasPrice();
  await canPay(price, value);
  const { request } = await client.simulateContract(what), gas = (await client.estimateContractGas(what) * 13n) / 10n;
  await canPay(price, value, gas);
  return settled(await wallet().writeContract({ ...request, abi: of, gas, ...offered(price) }));
}
export async function sendMoney(to, value) {
  await comeOver();
  const price = await gasPrice();
  await canPay(price, value);
  return settled(await wallet().sendTransaction({ to, value, ...offered(price) }));
}

/** The same from the book's own account, whose key is in this page. No wallet asks anything. */
export function accountWallet(key) {
  const own = privateKeyToAccount(key), sender = createWalletClient({ account: own, chain: chains[chainId], transport: http(network.rpc[0]) });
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
