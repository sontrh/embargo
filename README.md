<p align="center">
  <img src="web/logo.svg" alt="Embargo logo: a page of black bars with a red clock on it" width="140">
</p>

<h1 align="center">Embargo</h1>

<p align="center"><strong>Trade in private. The record opens by itself, on a date set in advance, good or bad.</strong></p>

<p align="center">
  <a href="https://github.com/sontrh/embargo/actions/workflows/ci.yml"><img src="https://github.com/sontrh/embargo/actions/workflows/ci.yml/badge.svg" alt="ci"></a>
</p>

<p align="center">
  <img src="docs/story.jpg" alt="How it works, in four pictures. 1: Set a date, and begin a book. 2: Trade in private, BNB Chain gets locked pages. 3: Anybody can check today that it will open. 4: It opens by itself, good or bad." width="860">
</p>

Embargo is for traders who want to be believed. You trade on [Confidential Intents](https://docs.near-intents.org), where nobody can see it. Every trade is filed on BNB Chain as a locked page, with the price that 1Click signed for it. The key to the pages is sealed until a date you choose at the start. On that date the whole book opens. Nobody can open it before, and nobody can keep it shut, not even you.

**[Read the first real book](https://sontrh.github.io/embargo/?mainnet#/book/0)**: 20 USDT on BNB Chain, four trades with the real 1Click. It opened by itself on 29 December 2026. [A second one](https://sontrh.github.io/embargo/?mainnet#/book/1) is sealed until 18 January 2027.

**[Trade the practice week](https://sontrh.github.io/embargo/#/practice)**: a real week of prices in a minute and a half, against two rivals, with the real contract in your browser. No wallet, no money.

**[Watch the film](https://youtu.be/ky_LBnNICeI)** (1:54).

An entry for the [BNB Privacy Hackathon](https://www.hackquest.io/hackathons/BNB-Privacy-Hackathon), NEAR Intents track, confidential DeFi.

## Contents

- [The problem](#the-problem)
- [How it works](#how-it-works)
- [What it adds to confidential intents](#what-it-adds-to-confidential-intents)
- [Which trades count](#which-trades-count)
- [Who sees what](#who-sees-what)
- [The seal that opens by itself](#the-seal-that-opens-by-itself)
- [What it costs](#what-it-costs)
- [Try it](#try-it)
- [Tests](#tests)
- [What works today](#what-works-today)
- [Limits](#limits)
- [What is new](#what-is-new)
- [Deployment](#deployment)
- [Layout](#layout)
- [License](#license)

## The problem

A trader who wants to manage other people's money, win a contest or run a treasury has to show a record. There are two ways, and both are bad:

- **Trade in the open.** Every wallet on BNB Chain can be watched. Bots copy a good trader, or buy in front of them, until there is nothing left to be good at.
- **Trade in private and tell people afterwards.** Then nobody has to believe it. The good weeks get shown and the bad ones do not. Confidential Intents keep a trade private, and the price of that is that you have only your word for how well you did.

Big funds in the US live with a compromise: they show what they hold, [up to 45 days late](https://www.davispolk.com/insights/client-update/investment-advisers-and-investment-companies-oppose-rulemaking-petition), and fight to keep the delay because earlier would invite others to trade ahead of them. It works because the law makes them publish. On a chain nobody can make you. So Embargo has you promise before the first trade, in a way you cannot take back.

## How it works

```
your wallet      --begin(name, date, seal)-------->  Embargo           the key to your pages, sealed until the date
your wallet      --fund(signed offer)------------->  Embargo --USDT->  1Click --> your private account
your browser     --"a price for 100 USDT in ZEC?"->  1Click            answers with a price, and signs it
private account  --file(locked page)-------------->  Embargo           the signed price, unread, with the time on it
your browser     --signed intent------------------>  1Click            the trade itself, out of sight
private account  --USDT--------------------------->  your wallet       before the date, again with a page
                        ~ the date comes: drand publishes a number, and that number is the key to the seal ~
anybody          --reads the pages, checks 1Click's signatures, works out the result-->  a record
```

1. **Begin a book.** Give it a name and a date. Your wallet signs one sentence, and your browser makes two keys of it. One moves the money and never leaves the browser. The other only reads the pages, and that one goes under seal.
2. **Pay in.** USDT goes from your wallet to a private account made for this one book. The contract reads 1Click's signed offer to make sure that it goes there and nowhere else.
3. **Trade.** USDT, BNB, BTC, ETH, SOL, ZEC, DOGE and NEAR. First comes a firm price from 1Click, then its page goes on the chain, and only then the trade is made. All pages have the same length, and the private account files them itself, so your wallet does not ask you every time.
4. **Bring it home.** Only what is back in your wallet by the date counts.
5. **The book opens.** Whoever looks first breaks the seal in their own browser. The page shows every trade, what it earned, and why some do not count.

Books with the same date form one edition and are ranked together. That is a trading contest in which nobody can copy the leader, because until the end nobody knows who leads.

## What it adds to confidential intents

Confidential Intents hide a trade. Embargo makes a hidden trade into evidence.

It rests on a detail that is there for another purpose. 1Click [signs every offer](https://docs.near-intents.org/integration/distribution-channels/1click-api/verify-quote-signature) with an Ed25519 key, so that its partners can tell that nobody changed it on the way. The signature covers the account, both coins, both amounts, what they are worth in dollars, and the time to the millisecond. Filed at once and unread, it proves later what was traded, when, and at which price. The contract itself checks the same signature for each payment into a book, with an Ed25519 verifier in Solidity ([src/lib/Ed25519.sol](src/lib/Ed25519.sol)).

So the trades stay as private as Confidential Intents make them until the date, and are as public as a trade on a DEX after it. The date is the only thing you choose, and you choose it before you know how it will go.

## Which trades count

The contract cannot read a page, so it takes whatever is filed. Whoever opens the book goes through it by these rules, in [js/replay.js](js/replay.js):

| A trade counts if | because |
|---|---|
| 1Click signed its price, for this account, with a coin on the list | anybody can write down a trade that never was |
| the page was filed within two minutes of the price | otherwise you wait to see how it goes, and file only the good ones. In two minutes a price moves by 0.06% (BNB) to 0.13% (ZEC) as a rule<sup>1</sup>, and a trade costs more than that |
| the book had the money for it, from what was paid in and the trades before | a profit cannot be brought in from the side |
| the price was not more than 2% better than the market | a friend could sell you something far too cheap |
| 1Click says that it was carried out | a price that was filed and not used is not a trade |

<sub>1. The median of all two-minute stretches of 30 days on Binance, up to 27 December 2026.</sub>

The result is what came home less what was paid in. What is still inside on the date counts as lost. That is harsh, and it leaves nothing to argue about. The money itself stays the trader's: the desk sends it home at any time after the date, and the book stays as it is.

Lines that do not count stay in the book, struck out, with the reason beside them.

## Who sees what

| | Before the date, everybody | Before the date, the trader | After the date, everybody |
|---|---|---|---|
| Which wallet, and how much was paid in | yes | yes | yes |
| How many pages were filed, and when | yes | yes | yes |
| Coins, amounts, prices | no | yes | yes |
| Whether it is going well | no | yes | yes |
| Whether the seal will open | yes, anybody can check it | yes | it has |
| The key that moves the money | no | yes, only they do | no |

1Click sees the trades of its customers as they happen. See [Limits](#limits).

## The seal that opens by itself

Sealing something until a date is easy: [drand](https://drand.love), a beacon run together by many independent organisations, publishes a signature every three seconds, and one can encrypt to a signature that does not exist yet ([tlock](https://eprint.iacr.org/2023/189)). The hard part is that nobody can look inside before the date. The trader could have sealed nonsense, and we would find out when it is too late.

So the seal shows that it holds the right key. The key `k`, whose public half `K` is known, is torn in two a hundred times, `a + b = k`, and both halves go into boxes that drand's round will open. A hash over all of it then decides which half of each pair has to be put on show. Whoever looks makes the box of the shown half again and works out the public point of the other from `K`. If a pair is wrong, that shows with a chance of one half. To get a seal through that will not open, all hundred have to go unnoticed: one try in 2^100. On the date, a single pair is enough to put `k` together.

It is the old [cut-and-choose of Camenisch and Damgård](https://eprint.iacr.org/1999/008), with drand as the one who can open. A seal is 22,432 bytes. It takes a browser 3 to 5 seconds to make and about 2 to check, and the page of each book does the check for you. If a seal will not open, the page says so in red on the first day.

There is no zero-knowledge circuit and no trusted setup, and nothing here uses BN254, which the Ethereum Foundation [asked projects to move away from](https://blog.ethereum.org/2026/12/06/bn254-security-warning) in December 2026.

## What it costs

On BNB Chain, at the 0.05 gwei of December 2026:

| | Gas | BNB |
|---|---|---|
| Begin a book, with its seal | 5.1 million | 0.00026 |
| Pay in | 0.6 million | 0.00003 |
| File a page | 0.5 million | 0.00003 |

A swap between two coins cost 0.2% to 0.5% at 1Click when we measured it on 27 December 2026, and getting in and out again is part of the record like everything else. Embargo takes nothing.

## Try it

**[The practice week](https://sontrh.github.io/embargo/#/practice)** needs nothing but a browser. You get $1,000 of play money and a real week, 6 to 13 October 2025. Two rivals trade by simple rules. The page runs the contract of `src/` in an EVM of its own, the seals are real, and they wait for a real number of drand. Only 1Click is a stand-in. At the end you can try to open a book early, or to file a trade that you made up afterwards.

**[On BNB Testnet](https://sontrh.github.io/embargo/?testnet#/begin)** you need a wallet and a little test BNB, and the page gives you play dollars. The contract, the seals, drand and the way of a trade are the real ones. 1Click only works with real money, so there our server stands in for it: it signs offers at today's prices, keeps the private accounts, and pays out play money. When that server is not running, the page says so, and you can still read every book.

**With real money**, on BNB Chain: the contract is there, and [the first real book](https://sontrh.github.io/embargo/?mainnet#/book/0) has been kept and is open. Reading and checking it needs nothing but a browser. To keep one yourself, run the site with [a server](server) that has a partner's key: 1Click gives those out, and we do not run a public server with ours. That is why the public site starts on the test network.

To run it on your own machine:

```sh
git clone --recursive https://github.com/sontrh/embargo && cd embargo
npm ci && forge build && npm run build   # the site is in dist/
npm run e2e                              # needs a browser: npx playwright-core install chromium
```

1Click gives private prices to its partners only, so the site needs a small server that adds a partner's key to its questions. It is in [server/](server), it passes on the three questions a book needs and nothing else, and it never sees a key of the trader's:

```sh
PARTNER_KEY_FILE=~/near-partner.txt ORIGINS=http://localhost:8080 node server/start.mjs
```

With `TESTNET_KEY_FILE`, a wallet that has some test BNB, it stands in for 1Click on BNB Testnet as well, under `/testnet`.

## Tests

```sh
forge test --no-match-path "test/fork/*"   # the contracts
npm test                                   # the JavaScript
forge test --match-path "test/fork/*"      # with the real USDT, on a copy of BNB Chain
npm run e2e                                # in a real browser
```

- **The contracts**, 41 tests. They run on offers that the real 1Click signed for us in December 2026, and on altered copies of them: any field changed, words slipped in, another account. The Ed25519 verifier also goes through Google's [Wycheproof](https://github.com/C2SP/wycheproof) collection, which was made to break such code, and a hundred signatures by Node.
- **The JavaScript**, 47 tests: the seal, the pages, the counting rules, the server, the answers of 1Click's, and the stand-in for it. What we encrypt to drand opens with drand's own [tlock-js](https://github.com/drand/tlock-js), and the other way round.
- **End to end**, two of them. One plays the practice week. The other lives through a whole book on a copy of BNB Chain with the real USDT: begun, paid into, traded with, brought home, and read by a stranger without a wallet after a real round of drand has come. The wallet in it treats the page as MetaMask does.
- **Do the tests notice?** The contracts were broken on purpose in 63 ways, one at a time: a date that can be in the past, an offer for another account, a signature that is not looked at. The tests caught every one.

## What works today

| | |
|---|---|
| The practice week | works, in any browser |
| Books on BNB Testnet | work, from the first page to the open book, with a stand-in for 1Click whose answers have the form of the real one |
| With the real 1Click, on BNB Chain | works. [A book](https://sontrh.github.io/embargo/?mainnet#/book/0) of 20 USDT went through four trades and home again, and [opened by itself](#deployment). Of our first nine trades eight went through, some in seconds, some in eight minutes. One did not find its price again within ten minutes, and the money came back |

## Limits

- **It has not been audited.** Use sums that you can lose.
- **1Click sees everything.** It carries out the trades, it screens them, and it can be made to tell others about them. Until the date the trades are hidden from the public, not from 1Click.
- **That a trade was carried out is 1Click's word, and we pass it on.** 1Click tells the state of a private trade only to the partner that asked for its price, and does not sign the answer. The prices need no trust in us, but this does. If our server cannot be asked, the page says so and takes the trades as filed.
- **Our server stands in between.** 1Click prices private accounts for its partners only, so every trade and the way home go through the [small server](server/desk.js) that holds our partner's key. It sees what you ask, and it can stay silent. It cannot send your money anywhere else: the page signs only for an offer that 1Click has signed for this account, this wallet and this amount. If the server were gone for good, the money would still be yours: anybody can get a partner's key and run the same server, and your wallet's signature opens the same desk.
- **One person can have ten wallets**, begin ten books, and show you the best one. No contract can prevent that. A book is worth something when it was announced before it did well, and its page lists all other books of the same wallet.
- **The number of pages and their times are public.** They tell how busy a trader is, and nothing else.
- **On the date everything is out for good:** coins, amounts, times. If that hurts your strategy, choose a later date.
- **The date does not wait.** If 1Click is down when you want to bring your money home, the money is safe but the record is not.
- **It leans on drand.** If drand stopped for good, books that are still shut would stay shut. The money does not depend on it.
- **Your keys are your wallet's signature.** The site asks twice at the start, and refuses wallets that sign differently each time. Lose the wallet and you lose the private account too.
- **If 1Click changes its key**, payments into books need a new contract. Old books stay readable.

## What is new

People have tried to make trading records believable before:

- **Prove a number.** [Obscura](https://blog.horizen.io/trade-with-proof-not-trust-how-obscura-is-making-reputation-private-and-verifiable), [Proof of Alpha](https://minaprotocol.com/blog/proof-of-alpha) and [EdgeProof](https://devpost.com/software/edgeproof) prove a result, or that it is above some mark, and keep the trades hidden.
- **Leave a fingerprint.** [vtr-core](https://github.com/BausBank/vtr-core) and others put a hash of every decision on a chain, so that nobody can change it afterwards.

In all of them the trader decides afterwards whether there is anything to show. A bad month simply never comes up. In Embargo that decision is made once, before the first trade, and the book opens without the trader. This is what makes the good books worth something.

We know of no other use of Confidential Intents where what is hidden comes out by itself, and none that turns 1Click's signature into evidence.

**Built on others' ideas:** [verifiable encryption](https://eprint.iacr.org/1999/008) by cut-and-choose, [verifiable timed signatures](https://eprint.iacr.org/2020/1563), and [tlock](https://eprint.iacr.org/2023/189). All of the code was written for this hackathon, in December 2026.

## Deployment

| | BNB Chain | BNB Testnet |
|---|---|---|
| `Embargo` | [`0xe607…56dc`](https://bscscan.com/address/0xe60716ac2538acfbf7108f118aadc7e32ae056dc) | [`0x2b20…413f`](https://testnet.bscscan.com/address/0x2b20d8f16c06a25454346f5c64dde16653d1413f) |
| USDT | [Tether's](https://bscscan.com/address/0x55d398326f99059fF775485246999027B3197955) | [play money](https://testnet.bscscan.com/address/0xa31c43ddb8881c6a21ec16c6821b6c243f563333) |
| Its offers are signed by | 1Click | [our stand-in](server/stand-in.js) |

**[The first real book](https://sontrh.github.io/embargo/?mainnet#/book/0)** was kept on 29 December 2026 with 20 USDT, from the site, with the real 1Click:

| | |
|---|---|
| 03:26 UTC, begun, with a seal until 04:11 | [`0xe02f…928e`](https://bscscan.com/tx/0xe02faeae547eefb8eb338fd18af5f05b39e5daad6cb001b6dd75946a77ae928e) |
| 03:42, 20 USDT go to a private account at Confidential Intents | [`0x348b…8b24`](https://bscscan.com/tx/0x348bc21eefa02a4ff85ff01afea9bd9476148b0560e688e32e7a3b0d80c18b24) |
| 03:43 to 03:54, four pages: ZEC and BNB are bought, and sold again | [`0xd026…a4e8`](https://bscscan.com/tx/0xd026780ccbb9897e62df9490e6a11b8f5b1b3c63a00b3560175c8c6411f4a4e8) [`0x908e…29ee`](https://bscscan.com/tx/0x908ea55a905765410aa928ff224853a98cc4677e955045bb9e7ed27b420a29ee) [`0x8588…a7fb`](https://bscscan.com/tx/0x8588da02b13ccdb8ae2a379f055a111acd2d76e14c6e5119e365f2fbff8ba7fb) [`0x0521…3854`](https://bscscan.com/tx/0x0521470aad793d273dafad2959530d7133c182c0f487a09d2f05405b13623854) |
| 03:55, the last page: the money goes home | [`0x8b44…a72e`](https://bscscan.com/tx/0x8b44e84527c18b9f29935f339e9e97eceafa066ed7a90d6bf69a4d10766fa72e) |
| 03:55, 19.87 USDT are back in the wallet | [`0x45c7…5f86`](https://bscscan.com/tx/0x45c77cf4f5f48a03985992ab47bf577c9cbc28d2602530ee706d04f059445f86) |
| 04:11, the book opens, and everybody can read it | [read it](https://sontrh.github.io/embargo/?mainnet#/book/0) |

Until 04:11 the chain showed that a book was kept, how much went in and when a page was filed, but not what was traded. 1Click tells only its partners what became of a private trade. For our own books we asked it, and the page says so and uses [its answers](js/answers.json). In that file the trades are hashed, so it gives nothing away about a sealed book. What went in and what came home is on the chain.

**[A second real book](https://sontrh.github.io/embargo/?mainnet#/book/1)** has been kept since, with another 20 USDT. It opens on 18 January 2027 at noon UTC, in the week of the judging. What is in it nobody can read before, and the page checks for you that it will open.

Three books are on the test network. [First night on testnet](https://sontrh.github.io/embargo/#/book/0) opened by itself on 29 December 2026, thirteen minutes after it began. [Two weeks in Zcash](https://sontrh.github.io/embargo/#/book/1) and [A little of everything](https://sontrh.github.io/embargo/#/book/2) belong to two different wallets, and both open on 18 January 2027 at noon UTC. All three are ours, and were kept from the public site.

Two books were lived through on 27 December 2026, from the site, in a real browser, on [an earlier copy](https://testnet.bscscan.com/address/0x8d6f6750ce5860d0b07b8dc0c1ceab34c091da4b) of the same contract:

| | "First night on testnet" | "A bad night on testnet" |
|---|---|---|
| Begun | [`0x0435…26a9`](https://testnet.bscscan.com/tx/0x0435cfccf5d12daebabe695cf7793caf06b9f32dd95fd1f3ed2f2cf2cfb826a9) | [`0x614f…e14b`](https://testnet.bscscan.com/tx/0x614f2f84c439a8821de7bff834730f86d8842571598d1490a22314266555e14b) |
| Paid in | $400, [`0x8bf0…2118`](https://testnet.bscscan.com/tx/0x8bf08dd4ec5e2716405208e38db4edb6d0fc8428f61f66bf3d527e0465002118) | $300, [`0xd45f…40a8`](https://testnet.bscscan.com/tx/0xd45fd4e813855bb2b51f249641dbdfc6ff0d19db4617562face8618891d140a8) |
| First page | [`0x1267…7842`](https://testnet.bscscan.com/tx/0x1267e989339df53b85e2472a25e20d1cdcd09865da64238e4e63d536a3c17842) | [`0xed69…d680`](https://testnet.bscscan.com/tx/0xed69639840bf59370924cb5e86796fddc54dc7b4d501e4c0befa69cbf149d680) |
| What happened | Two coins bought and sold again, and everything came home | The connection broke in the middle of a trade, the server was switched off and on again, and $200 were still in Zcash when the date came |
| What the open book says | Loses 0.6% | Loses 66.7%. One line was "priced and filed, but never carried out", and does not count |

## Layout

| | |
|---|---|
| `src/Embargo.sol` | the notary: seals, payments, pages and their times |
| `src/OneClick.sol` | puts one of 1Click's offers together again, and checks its signature |
| `src/lib/` | Ed25519, and long texts stored as code |
| `js/` | the seal, the pages, the counting rules and chain access, used by the site, the server and the tests |
| `server/` | adds a partner's key to the site's questions to 1Click, and stands in for it on the test network |
| `tools/` | puts the contract on the chain |
| `web/` | the site: no framework, no tracking |

## License

[MIT](LICENSE). [OpenZeppelin Contracts](https://github.com/OpenZeppelin/openzeppelin-contracts), [viem](https://viem.sh), [noble](https://paulmillr.com/noble/) and [forge-std](https://github.com/foundry-rs/forge-std) are MIT, and the EVM in the page is [EthereumJS](https://github.com/ethereumjs/ethereumjs-monorepo) (MPL-2.0). The fonts are under the [SIL Open Font License](web/fonts/OFL.txt), and one of them under the [Apache License](web/fonts/APACHE-2.0.txt). Prices in the practice week and in the charts are from Binance.
