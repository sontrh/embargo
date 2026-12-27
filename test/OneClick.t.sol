// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {OneClick} from "src/OneClick.sol";
import {Stored} from "src/lib/Stored.sol";

contract OneClickTest is Test {
    /// As the scure library for JavaScript writes them.
    function test_base58() public pure {
        assertEq(string(OneClick._base58(0)), "11111111111111111111111111111111");
        assertEq(string(OneClick._base58(bytes32(uint256(1)))), "11111111111111111111111111111112");
        assertEq(
            string(OneClick._base58(0x0000abababababababababababababababababababababababababababababab)),
            "11bQ6PnPGdxf4fnoorSn1WM221zEU4AnUHpS8At39vi"
        );
        assertEq(
            string(OneClick._base58(0x00ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff)),
            "14uQeVj5tqViQh7yWWGStvkEG1Zmhx6uasJtWCJziofL"
        );
        assertEq(string(OneClick._base58(bytes32(type(uint256).max))), "JEKNVnkbo3jma5nREBBJCDoXFVeKkD56V3xKrvRmWxFG");
        assertEq(string(OneClick._base58(bytes32(uint256(1) << 248))), "4uQeVj5tqViQh7yWWGStvkEG1Zmhx6uasJtWCJziofM");
    }

    /// Every day of 140 years follows the day before.
    function test_days() public pure {
        uint8[12] memory length = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
        uint256 date;
        for (uint256 year = 1970; year < 2110; ++year) {
            bool leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
            for (uint256 month = 1; month <= 12; ++month) {
                uint256 last = length[month - 1] + (month == 2 && leap ? 1 : 0);
                for (uint256 day = 1; day <= last; ++day) {
                    // The first and the last days are where it can go wrong.
                    if (day < 3 || day > 27) assertEq(OneClick._time(_write(year, month, day, 0, 0, 0)), date);
                    date += 1 days;
                }
            }
        }
    }

    function test_hours() public pure {
        assertEq(OneClick._time("2026-12-27T02:30:59.040Z"), 1_798_338_659);
        assertEq(OneClick._time("2028-02-29T23:59:59.999Z"), 1_835_481_599);
    }

    function test_onlyTimes() public {
        string[4] memory wrong = [
            "2026-12-27T02:30:59Z",
            "2026-12-27T02:30:59.0400Z",
            "2026-1x-27T02:30:59.040Z",
            "2026-12-27T02:30:5 .040Z"
        ];
        for (uint256 i; i < 4; ++i) {
            vm.expectRevert(OneClick.BadText.selector);
            this.time(wrong[i]);
        }
    }

    function time(string memory value) external pure returns (uint256) {
        return OneClick._time(value);
    }

    // ── storing ──

    function test_storedBytesComeBack(bytes memory data) public {
        assertEq(Stored.get(Stored.put(data)), data);
    }

    function test_storedAsCodeThatDoesNothing() public {
        address at = Stored.put(hex"6001600155");
        assertEq(at.code, hex"006001600155");
        (bool ok, bytes memory answer) = at.call("");
        assertTrue(ok);
        assertEq(answer.length, 0);
    }

    function test_noMoreThanCodeCanHold() public {
        assertEq(Stored.get(Stored.put(new bytes(24_575))).length, 24_575);
        vm.expectRevert(Stored.CannotStore.selector);
        this.put(new bytes(24_576));
    }

    function put(bytes memory data) external returns (address) {
        return Stored.put(data);
    }

    function _write(uint256 year, uint256 month, uint256 day, uint256 h, uint256 m, uint256 s)
        private
        pure
        returns (string memory)
    {
        return string.concat(
            vm.toString(year),
            "-",
            _two(month),
            "-",
            _two(day),
            string.concat("T", _two(h), ":", _two(m), ":", _two(s), ".000Z")
        );
    }

    function _two(uint256 n) private pure returns (string memory) {
        return n < 10 ? string.concat("0", vm.toString(n)) : vm.toString(n);
    }
}
