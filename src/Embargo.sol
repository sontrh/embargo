// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Offer, OneClick} from "./OneClick.sol";
import {Stored} from "./lib/Stored.sol";

/// @title Trading records that open by themselves
/// @notice A trader picks a date and begins a book. Until then they trade in private, from an account on NEAR's
///         Confidential Intents that was made for this one book. Each trade is filed in here as a locked page before it is
///         made, with the price that 1Click signed for it. The key to the pages is locked until the date with drand's
///         timelock. Nobody can open the book before that, and nobody can keep it shut: not even the trader.
///
///         This contract is the notary. It keeps the seal, puts the time on each page, and makes sure that what is paid
///         in goes to that one account. It cannot read a page, so it takes whatever is filed. Which pages count is for
///         whoever reads the open book to work out: js/replay.js has the rules. It never holds money, it has no owner,
///         and nothing in it can be changed or taken back.
contract Embargo {
    using SafeERC20 for IERC20;

    struct Book {
        address keeper;
        uint32 begun; // when, in unix seconds
        uint64 round; // of drand. Its signature breaks the seal
        address account; // the private account. Confidential Intents knows it by this address
        address reader; // the address of the key that reads the pages
        address lock; // where the lock is stored
        uint256 key; // reads the pages. Zero until the book is open
        uint256 paidIn; // USDT, 18 decimals
        string name;
    }

    struct Payment {
        uint40 time;
        uint256 amount;
        address deposit; // 1Click's address for this one payment
    }

    struct Page {
        uint40 time;
        bytes text; // locked with the reader's key: see js/pages.js
    }

    /// @notice The reader's public key, 64 bytes, and the seal around its other half: see js/seal.js.
    uint256 public constant LOCK = 64 + 22_432;
    /// @notice Every page is this long. Nobody can tell a big trade from a small one, or from a page with nothing on it.
    uint256 public constant PAGE = 1280;

    /// @notice The key that 1Click signs its offers with.
    bytes32 public immutable signer;
    /// @notice USDT. On the test network it is play money.
    IERC20 public immutable usdt;

    /// @notice Addresses of 1Click's that a book has been paid through. Each is good for one payment.
    mapping(address deposit => bool) public used;

    struct Stamp {
        uint40 time;
        address at;
    }

    Book[] private _books;
    mapping(uint256 book => Payment[]) private _payments;
    mapping(uint256 book => Stamp[]) private _pages;

    event Begun(uint256 indexed book, address indexed keeper, uint64 indexed round, string name);
    event PaidIn(uint256 indexed book, uint256 amount, address deposit);
    event Filed(uint256 indexed book, uint256 page);
    event Opened(uint256 indexed book, uint256 key);

    error BadDate();
    error BadName();
    error BadAccount();
    error BadLock();
    error BadOffer();
    error BadPage();
    error UsedOffer();
    error NotYours();
    error TooSoon();
    error TooLate();
    error WrongKey();

    constructor(bytes32 signer_, IERC20 usdt_) {
        signer = signer_;
        usdt = usdt_;
    }

    // ── the trader ──

    /// @notice Begin a book. What is sent along goes on to the account, to pay the gas of its pages.
    /// @param round the round of drand that opens it
    /// @param lock whether it will really open cannot be checked in here, but by everybody else, from this moment on
    function begin(string calldata name, uint64 round, address account, bytes calldata lock)
        external
        payable
        returns (uint256 book)
    {
        uint256 date = timeOf(round);
        if (date <= block.timestamp || date > block.timestamp + 366 days) revert BadDate();
        if (bytes(name).length == 0 || bytes(name).length > 64) revert BadName();
        if (lock.length != LOCK) revert BadLock();
        address reader = address(uint160(uint256(keccak256(lock[:64]))));
        // The key that everybody gets must not be the one that moves the money.
        if (account == address(0) || account == reader) revert BadAccount();

        book = _books.length;
        _books.push(Book(msg.sender, uint32(block.timestamp), round, account, reader, Stored.put(lock), 0, 0, name));
        emit Begun(book, msg.sender, round, name);
        if (msg.value > 0) {
            (bool taken,) = account.call{value: msg.value}("");
            if (!taken) revert BadAccount();
        }
    }

    /// @notice Pay USDT into the private account of your book. Needs an approval of USDT.
    /// @param offer fresh, and made for this: to that account, and back to you if it fails
    function fund(uint256 book, Offer calldata offer) external {
        Book storage b = _books[book];
        if (msg.sender != b.keeper) revert NotYours();
        if (block.timestamp >= timeOf(b.round)) revert TooLate();
        (uint256 made, uint256 refund) = OneClick.read(signer, offer, b.account, msg.sender);
        if (block.timestamp > made + 20 minutes || refund < block.timestamp + 10 minutes) revert BadOffer();
        // What the book says was paid in is what has to arrive.
        if (offer.amountIn < 1 ether || offer.amountOut < offer.amountIn / 1000 * 999) revert BadOffer();
        if (used[offer.depositAddress]) revert UsedOffer();

        used[offer.depositAddress] = true;
        b.paidIn += offer.amountIn;
        _payments[book].push(Payment(uint40(block.timestamp), offer.amountIn, offer.depositAddress));
        emit PaidIn(book, offer.amountIn, offer.depositAddress);
        usdt.safeTransferFrom(msg.sender, offer.depositAddress, offer.amountIn);
    }

    /// @notice Put a page into the book. Nobody can read it before the date, and nobody can take it out again. The account
    ///         can do this as well as the trader, so that a trade does not have to wait for a wallet.
    function file(uint256 book, bytes calldata text) external {
        Book storage b = _books[book];
        if (msg.sender != b.keeper && msg.sender != b.account) revert NotYours();
        if (block.timestamp >= timeOf(b.round)) revert TooLate();
        if (text.length != PAGE) revert BadPage();
        _pages[book].push(Stamp(uint40(block.timestamp), Stored.put(text)));
        emit Filed(book, _pages[book].length - 1);
    }

    // ── anybody ──

    /// @notice Open the book, for good. Once the date has come its key is within everybody's reach, and it does not
    ///         matter who brings it. Before that nobody can, the trader included: a good week is no reason to stop early.
    function open(uint256 book, uint256 key) external {
        Book storage b = _books[book];
        if (block.timestamp < timeOf(b.round)) revert TooSoon();
        if (_addressOf(key) != b.reader) revert WrongKey();
        b.key = key;
        emit Opened(book, key);
    }

    // ── views ──

    function count() external view returns (uint256) {
        return _books.length;
    }

    /// @notice The books from `from` up to and without `to`, and how many pages each has.
    function books(uint256 from, uint256 to) external view returns (Book[] memory some, uint256[] memory filed) {
        (some, filed) = (new Book[](to - from), new uint256[](to - from));
        for (uint256 i; i < some.length; ++i) {
            (some[i], filed[i]) = (_books[from + i], _pages[from + i].length);
        }
    }

    function lockOf(uint256 book) external view returns (bytes memory) {
        return Stored.get(_books[book].lock);
    }

    function payments(uint256 book) external view returns (Payment[] memory) {
        return _payments[book];
    }

    /// @notice The pages from `from` up to and without `to`.
    function pages(uint256 book, uint256 from, uint256 to) external view returns (Page[] memory some) {
        some = new Page[](to - from);
        for (uint256 i; i < some.length; ++i) {
            Stamp storage page = _pages[book][from + i];
            some[i] = Page(page.time, Stored.get(page.at));
        }
    }

    /// @notice When drand signs this round. A round comes every three seconds.
    function timeOf(uint64 round) public pure returns (uint256) {
        return 1_692_803_367 + (uint256(round) - 1) * 3;
    }

    // ── inside ──

    /// @dev The address that belongs to a private key. secp256k1 has no precompile for this, but ecrecover, asked for
    ///      the signer of nothing with the curve's own base point, answers it. For a key of zero that is no address.
    function _addressOf(uint256 key) private pure returns (address) {
        uint256 x = 0x79BE667EF9DCBBAC55A06295CE870B07029BFCDB2DCE28D959F2815B16F81798;
        uint256 order = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141;
        if (key >= order) revert WrongKey();
        return ecrecover(0, 27, bytes32(x), bytes32(mulmod(key, x, order)));
    }
}
