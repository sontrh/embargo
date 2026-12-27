// BNB Chain, or its test network, where the dollars are play money and 1Click is a stand-in of ours. The test network is
// at ?testnet. As long as there is nothing of ours on BNB Chain, it is everywhere.
import networks from "../js/networks.json" with { type: "json" };

export const testnet = new URLSearchParams(location.search).has("testnet") || !networks[56].contract;
export const chainId = testnet ? 97 : 56, network = networks[chainId], both = Boolean(networks[56].contract && networks[97].contract);
