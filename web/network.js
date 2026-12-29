// BNB Chain, or its test network, where the dollars are play money and 1Click is a stand-in of ours. ?mainnet and ?testnet
// say which. Without either it is the one where a book can be kept: BNB Chain needs a server with a partner's key.
import networks from "../js/networks.json" with { type: "json" };

const asked = new URLSearchParams(location.search), real = networks[56];
export const testnet = asked.has("testnet") || !real.contract || (!real.server && !asked.has("mainnet"));
export const chainId = testnet ? 97 : 56, network = networks[chainId], both = Boolean(networks[56].contract && networks[97].contract);
