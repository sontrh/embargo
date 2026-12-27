// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {Test} from "forge-std/Test.sol";
import {Embargo} from "src/Embargo.sol";
import {Offer, OneClick} from "src/OneClick.sol";
import {PlayMoney} from "test/support/Money.sol";

/// Offers in here are 1Click's own, recorded by test/fixtures/quotes.mjs. The clock is set back to when they were made.
abstract contract Desk is Test {
    using Strings for uint256;

    bytes32 internal constant SIGNER = 0x0cb7e949e3871ecf284a50b8e774ab29b3f7b2363e398cef1df2e94457b7e943;
    uint256 internal constant READER = uint256(keccak256("the reader's key"));

    Embargo internal embargo;
    PlayMoney internal usdt;
    address internal keeper;
    address internal account;
    uint64 internal round;
    string internal json;

    function setUp() public {
        json = vm.readFile(_file());
        (keeper, account) = (vm.parseJsonAddress(json, ".keeper"), vm.parseJsonAddress(json, ".account"));
        assertEq(account, vm.addr(uint256(keccak256("test account"))));
        embargo = new Embargo(_signer());
        usdt = PlayMoney(address(embargo.USDT()));
        vm.etch(address(usdt), address(new PlayMoney()).code);
        usdt.mint(keeper, 1_000_000 ether);
        (uint256 made,) = _read(_offer(0));
        vm.warp(made + 30);
        round = uint64((block.timestamp + 7 days - 1_692_803_367) / 3 + 1);
        vm.prank(keeper);
        usdt.approve(address(embargo), type(uint256).max);
    }

    function _file() internal view virtual returns (string memory) {
        return "test/fixtures/quotes.json";
    }

    function _signer() internal view virtual returns (bytes32) {
        return SIGNER;
    }

    function _read(Offer memory offer) internal view returns (uint256 made, uint256 refund) {
        return OneClick.read(_signer(), offer, account, keeper);
    }

    function _lock(uint256 key) internal returns (bytes memory) {
        (uint256 x, uint256 y) = (vm.createWallet(key).publicKeyX, vm.createWallet(key).publicKeyY);
        bytes memory seal = new bytes(22_432);
        for (uint256 i = 32; i <= seal.length; i += 32) {
            bytes32 word = keccak256(abi.encode(i));
            assembly {
                mstore(add(seal, i), word)
            }
        }
        return abi.encodePacked(x, y, seal);
    }

    function _begin() internal returns (uint256) {
        bytes memory lock = _lock(READER);
        vm.prank(keeper);
        return embargo.begin("A week of my trading", round, account, lock);
    }

    function _page(uint8 fill) internal pure returns (bytes memory text) {
        text = new bytes(1280);
        for (uint256 i; i < text.length; ++i) {
            text[i] = bytes1(fill);
        }
    }

    function _offer(uint256 i) internal view returns (Offer memory o) {
        string memory at = string.concat(".fund[", i.toString(), "]");
        string memory quote = string.concat(at, ".quote.");
        o.amountIn = vm.parseUint(_text(quote, "amountIn"));
        o.amountInFormatted = _text(quote, "amountInFormatted");
        o.amountInUsd = _text(quote, "amountInUsd");
        o.amountOut = vm.parseUint(_text(quote, "amountOut"));
        o.amountOutFormatted = _text(quote, "amountOutFormatted");
        o.amountOutUsd = _text(quote, "amountOutUsd");
        o.deadline = _text(quote, "deadline");
        o.depositAddress = vm.parseJsonAddress(json, string.concat(quote, "depositAddress"));
        o.refundFee = _text(quote, "refundFee");
        o.timeEstimate = vm.parseJsonUint(json, string.concat(quote, "timeEstimate"));
        o.timeWhenInactive = _text(quote, "timeWhenInactive");
        o.timestamp = _text(at, ".timestamp");
        o.withdrawFee = _text(quote, "withdrawFee");
        (o.r, o.s) = _signature(_text(at, ".signature"));
    }

    function _text(string memory path, string memory name) private view returns (string memory) {
        string memory whole = string.concat(path, name);
        return vm.keyExistsJson(json, whole) ? vm.parseJsonString(json, whole) : "";
    }

    /// "ed25519:" and then base58.
    function _signature(string memory value) private pure returns (bytes32 r, bytes32 s) {
        bytes memory letters = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
        bytes memory c = bytes(value);
        bytes memory out = new bytes(64);
        for (uint256 i = 8; i < c.length; ++i) {
            uint256 carry;
            while (letters[carry] != c[i]) ++carry;
            for (uint256 j = 64; j > 0; --j) {
                carry += uint256(uint8(out[j - 1])) * 58;
                out[j - 1] = bytes1(uint8(carry));
                carry >>= 8;
            }
        }
        return abi.decode(out, (bytes32, bytes32));
    }
}

contract EmbargoTest is Desk {
    // ── beginning ──

    function test_aBookBegins() public {
        bytes memory lock = _lock(READER);
        vm.deal(keeper, 1 ether);
        vm.expectEmit();
        emit Embargo.Begun(0, keeper, round, "A week of my trading");
        vm.prank(keeper);
        uint256 id = embargo.begin{value: 0.002 ether}("A week of my trading", round, account, lock);

        assertEq(id, 0);
        assertEq(embargo.count(), 1);
        (Embargo.Book[] memory books, uint256[] memory filed) = embargo.books(0, 1);
        Embargo.Book memory b = books[0];
        assertEq(b.keeper, keeper);
        assertEq(b.round, round);
        assertEq(b.begun, block.timestamp);
        assertEq(b.account, account);
        assertEq(b.reader, vm.addr(READER));
        assertEq(b.key, 0);
        assertEq(b.paidIn, 0);
        assertEq(b.name, "A week of my trading");
        assertEq(filed[0], 0);
        assertEq(embargo.lockOf(0), lock);
        assertEq(account.balance, 0.002 ether, "gas money for the pages");
        assertEq(address(embargo).balance, 0);
    }

    function test_theDateIsWithinAYear() public {
        bytes memory lock = _lock(READER);
        uint64 now_ = uint64((block.timestamp - 1_692_803_367) / 3 + 1);
        assertLe(embargo.timeOf(now_), block.timestamp);
        vm.expectRevert(Embargo.BadDate.selector);
        embargo.begin("a", now_, account, lock);
        embargo.begin("a", now_ + 1, account, lock);

        uint64 last = uint64((block.timestamp + 366 days - 1_692_803_367) / 3 + 1);
        embargo.begin("a", last, account, lock);
        vm.expectRevert(Embargo.BadDate.selector);
        embargo.begin("a", last + 1, account, lock);
    }

    function test_namesAndLocksHaveTheirLength() public {
        bytes memory lock = _lock(READER);
        vm.expectRevert(Embargo.BadName.selector);
        embargo.begin("", round, account, lock);
        string memory sixtyFour = "0123456789012345678901234567890123456789012345678901234567890123";
        embargo.begin(sixtyFour, round, account, lock);
        vm.expectRevert(Embargo.BadName.selector);
        embargo.begin(string.concat(sixtyFour, "4"), round, account, lock);
        vm.expectRevert(Embargo.BadLock.selector);
        embargo.begin("a", round, account, bytes.concat(lock, hex"00"));
        vm.expectRevert(Embargo.BadLock.selector);
        embargo.begin("a", round, account, "");
    }

    function test_theKeyForEverybodyMustNotMoveTheMoney() public {
        bytes memory lock = _lock(READER);
        address reader = vm.addr(READER);
        vm.expectRevert(Embargo.BadAccount.selector);
        embargo.begin("a", round, reader, lock);
        vm.expectRevert(Embargo.BadAccount.selector);
        embargo.begin("a", round, address(0), lock);
    }

    function test_gasMoneyThatCannotArriveStopsTheBook() public {
        bytes memory lock = _lock(READER);
        vm.deal(address(this), 1 ether);
        vm.expectRevert(Embargo.BadAccount.selector);
        embargo.begin{value: 1}("a", round, address(usdt), lock);
        embargo.begin("a", round, address(usdt), lock);
    }

    // ── paying in ──

    function test_moneyGoesToThePrivateAccount() public {
        uint256 id = _begin();
        for (uint256 i; i < 4; ++i) {
            Offer memory offer = _offer(i);
            uint256 before = usdt.balanceOf(keeper);
            vm.expectEmit();
            emit Embargo.PaidIn(id, offer.amountIn, offer.depositAddress);
            vm.prank(keeper);
            embargo.fund(id, offer);
            assertEq(usdt.balanceOf(offer.depositAddress), offer.amountIn);
            assertEq(before - usdt.balanceOf(keeper), offer.amountIn);
            assertTrue(embargo.used(offer.depositAddress));
        }
        Embargo.Payment[] memory payments = embargo.payments(id);
        assertEq(payments.length, 4);
        assertEq(payments[1].amount, 1000 ether);
        assertEq(payments[1].time, block.timestamp);
        assertEq(payments[1].deposit, _offer(1).depositAddress);
        (Embargo.Book[] memory books,) = embargo.books(id, id + 1);
        assertEq(books[0].paidIn, 251_025 ether + 1);
        assertEq(usdt.balanceOf(address(embargo)), 0);
    }

    function test_onlyTheTraderPaysIn() public {
        uint256 id = _begin();
        Offer memory offer = _offer(0);
        vm.expectRevert(Embargo.NotYours.selector);
        embargo.fund(id, offer);
        vm.expectRevert(Embargo.NotYours.selector);
        vm.prank(account);
        embargo.fund(id, offer);
    }

    function test_anOfferIsGoodOnce() public {
        uint256 id = _begin();
        uint256 other = _begin();
        Offer memory offer = _offer(0);
        vm.startPrank(keeper);
        embargo.fund(id, offer);
        vm.expectRevert(Embargo.UsedOffer.selector);
        embargo.fund(id, offer);
        vm.expectRevert(Embargo.UsedOffer.selector);
        embargo.fund(other, offer);
    }

    function test_anOfferForAnotherAccountIsNotSigned() public {
        bytes memory lock = _lock(READER);
        vm.prank(keeper);
        uint256 id = embargo.begin("a", round, address(0xACC), lock);
        Offer memory offer = _offer(0);
        vm.expectRevert(OneClick.NotSigned.selector);
        vm.prank(keeper);
        embargo.fund(id, offer);
    }

    function test_anOfferThatPaysSomebodyElseBackIsNotSigned() public {
        bytes memory lock = _lock(READER);
        address other = makeAddr("other");
        usdt.mint(other, 20 ether);
        vm.startPrank(other);
        usdt.approve(address(embargo), 20 ether);
        uint256 id = embargo.begin("a", round, account, lock);
        Offer memory offer = _offer(0);
        vm.expectRevert(OneClick.NotSigned.selector);
        embargo.fund(id, offer);
    }

    function test_nothingInAnOfferCanBeChanged() public {
        uint256 id = _begin();
        vm.startPrank(keeper);
        for (uint256 i; i < 15; ++i) {
            Offer memory o = _offer(0);
            if (i == 0) o.amountIn -= 1;
            if (i == 1) o.amountInFormatted = "20.00";
            if (i == 2) o.amountInUsd = "20.0";
            if (i == 3) o.amountOut += 1;
            if (i == 4) o.amountOutFormatted = "21.0";
            if (i == 5) o.amountOutUsd = "21.0";
            if (i == 6) o.deadline = "2027-12-30T03:55:49.516Z";
            if (i == 7) o.depositAddress = keeper;
            if (i == 8) o.refundFee = "";
            if (i == 9) o.timeEstimate += 1;
            if (i == 10) o.timeWhenInactive = "2027-12-30T03:55:49.516Z";
            if (i == 11) o.timestamp = "2026-12-27T02:30:59.040Z";
            if (i == 12) o.withdrawFee = "1";
            if (i == 13) o.r ^= bytes32(uint256(1));
            if (i == 14) o.s ^= bytes32(uint256(1));
            vm.expectRevert(OneClick.NotSigned.selector);
            embargo.fund(id, o);
        }
        embargo.fund(id, _offer(0));
    }

    function test_noWordsCanBeSlippedIn() public {
        uint256 id = _begin();
        Offer memory o = _offer(0);
        o.withdrawFee = '0","x":"';
        vm.expectRevert(OneClick.BadText.selector);
        vm.prank(keeper);
        embargo.fund(id, o);
    }

    function test_anOfferGetsOld() public {
        uint256 id = _begin();
        (uint256 made,) = _read(_offer(0));
        vm.startPrank(keeper);
        vm.warp(made + 20 minutes + 1);
        vm.expectRevert(Embargo.BadOffer.selector);
        embargo.fund(id, _offer(0));
        vm.warp(made + 20 minutes);
        embargo.fund(id, _offer(0));
    }

    function test_noMoneyAfterTheDate() public {
        bytes memory lock = _lock(READER);
        uint64 soon = uint64((block.timestamp + 60 - 1_692_803_367) / 3 + 2);
        uint256 date = embargo.timeOf(soon);
        vm.startPrank(keeper);
        uint256 id = embargo.begin("a", soon, account, lock);
        vm.warp(date);
        vm.expectRevert(Embargo.TooLate.selector);
        embargo.fund(id, _offer(0));
        vm.warp(date - 1);
        embargo.fund(id, _offer(0));
    }

    // ── pages ──

    function test_pagesStayInOrderWithTheirTimes() public {
        uint256 id = _begin();
        for (uint8 i; i < 5; ++i) {
            skip(1 minutes);
            vm.expectEmit();
            emit Embargo.Filed(id, i);
            vm.prank(i % 2 == 0 ? keeper : account);
            embargo.file(id, _page(i));
        }
        Embargo.Page[] memory pages = embargo.pages(id, 1, 4);
        assertEq(pages.length, 3);
        for (uint8 i; i < 3; ++i) {
            assertEq(pages[i].text, _page(i + 1));
            assertEq(pages[i].time, block.timestamp - (3 - i) * 1 minutes);
        }
        (, uint256[] memory filed) = embargo.books(id, id + 1);
        assertEq(filed[0], 5);
        assertEq(embargo.pages(id, 5, 5).length, 0);
    }

    function test_onlyTheTraderAndTheAccountFile() public {
        uint256 id = _begin();
        vm.expectRevert(Embargo.NotYours.selector);
        embargo.file(id, _page(1));
        address reader = vm.addr(READER);
        vm.expectRevert(Embargo.NotYours.selector);
        vm.prank(reader);
        embargo.file(id, _page(1));
    }

    function test_allPagesAreTheSameSize() public {
        uint256 id = _begin();
        vm.startPrank(keeper);
        vm.expectRevert(Embargo.BadPage.selector);
        embargo.file(id, new bytes(1279));
        vm.expectRevert(Embargo.BadPage.selector);
        embargo.file(id, new bytes(1281));
        vm.expectRevert(Embargo.BadPage.selector);
        embargo.file(id, "");
        embargo.file(id, new bytes(1280));
    }

    function test_noPageOnceTheKeyIsOut() public {
        uint256 id = _begin();
        uint256 date = embargo.timeOf(round);
        vm.startPrank(keeper);
        vm.warp(date - 1);
        embargo.file(id, _page(1));
        vm.warp(date);
        vm.expectRevert(Embargo.TooLate.selector);
        embargo.file(id, _page(2));
    }

    // ── the date ──

    function test_nobodyOpensItEarly() public {
        uint256 id = _begin();
        uint256 date = embargo.timeOf(round);
        vm.warp(date - 1);
        vm.expectRevert(Embargo.TooSoon.selector);
        embargo.open(id, READER);
        vm.expectRevert(Embargo.TooSoon.selector);
        vm.prank(keeper);
        embargo.open(id, READER);
    }

    function test_anybodyOpensItOnTheDate() public {
        uint256 id = _begin();
        vm.warp(embargo.timeOf(round));
        vm.expectEmit();
        emit Embargo.Opened(id, READER);
        vm.prank(makeAddr("anybody"));
        embargo.open(id, READER);
        (Embargo.Book[] memory books,) = embargo.books(id, id + 1);
        assertEq(books[0].key, READER);
    }

    function test_onlyTheRightKeyOpensIt(uint256 key) public {
        uint256 id = _begin();
        vm.warp(embargo.timeOf(round));
        vm.assume(key != READER);
        vm.expectRevert(Embargo.WrongKey.selector);
        embargo.open(id, key);
    }

    /// Any key opens its own book: the address is worked out the way everybody else does it.
    function test_everyKeyFindsItsAddress(uint256 key) public {
        key = bound(key, 1, 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364140);
        bytes memory lock = _lock(key);
        uint256 id = embargo.begin("a", round, account, lock);
        vm.warp(embargo.timeOf(round));
        uint256 order = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141;
        if (key <= type(uint256).max - order) {
            // The same key, written another way.
            vm.expectRevert(Embargo.WrongKey.selector);
            embargo.open(id, key + order);
        }
        vm.expectRevert(Embargo.WrongKey.selector);
        embargo.open(id, 0);
        embargo.open(id, key);
    }

    /// Two dates that drand itself gives: https://api.drand.sh/v2/beacons/quicknet/info
    function test_roundsHaveDrandsTimes() public view {
        assertEq(embargo.timeOf(1), 1_692_803_367);
        assertEq(embargo.timeOf(1000), 1_692_803_367 + 2997);
    }
}

/// Offers that 1Click would not make, signed with a key of our own by test/fixtures/own.mjs.
contract OwnOfferTest is Desk {
    function _file() internal pure override returns (string memory) {
        return "test/fixtures/own.json";
    }

    function _signer() internal view override returns (bytes32) {
        return vm.parseJsonBytes32(json, ".signer");
    }

    function _fund(uint256 which, bytes4 failure) private {
        uint256 id = _begin();
        Offer memory offer = _offer(which);
        if (failure != 0) vm.expectRevert(failure);
        vm.prank(keeper);
        embargo.fund(id, offer);
    }

    function test_anotherKeyIsAnotherSigner() public {
        _fund(0, 0);
        embargo = new Embargo(SIGNER);
        _fund(0, OneClick.NotSigned.selector);
    }

    function test_atLeastADollar() public {
        _fund(1, Embargo.BadOffer.selector);
        _fund(2, 0);
    }

    function test_whatIsPaidInHasToArrive() public {
        _fund(3, Embargo.BadOffer.selector);
        _fund(4, 0);
    }

    function test_thereIsTimeLeftToPay() public {
        _fund(5, Embargo.BadOffer.selector);
        _fund(6, 0);
    }
}
