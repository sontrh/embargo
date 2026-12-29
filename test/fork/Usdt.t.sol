// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {Embargo} from "src/Embargo.sol";
import {Offer} from "src/OneClick.sol";
import {Desk} from "test/Embargo.t.sol";
import {LiveChain} from "test/support/LiveChain.sol";

/// The same payment on a copy of BNB Chain, with the real USDT.
contract UsdtForkTest is Desk, LiveChain {
    function test_realUsdtArrives() public {
        copy(vm.envOr("BSC_RPC_URL", string("https://bsc-rpc.publicnode.com")));
        IERC20Metadata real = IERC20Metadata(0x55d398326f99059fF775485246999027B3197955);
        embargo = new Embargo(SIGNER, real);
        assertEq(real.symbol(), "USDT");
        (uint256 made,) = _read(_offer(1));
        vm.warp(made + 30);
        deal(address(real), keeper, 1500 ether);
        vm.prank(keeper);
        real.approve(address(embargo), 1000 ether);

        uint256 id = _begin();
        Offer memory offer = _offer(1);
        uint256 before = real.balanceOf(offer.depositAddress);
        vm.prank(keeper);
        uint256 gas = gasleft();
        embargo.fund(id, offer);
        emit log_named_uint("gas to pay in", gas - gasleft());
        assertEq(real.balanceOf(offer.depositAddress) - before, 1000 ether);
        assertEq(real.balanceOf(keeper), 500 ether);

        vm.prank(account);
        gas = gasleft();
        embargo.file(id, _page(7));
        emit log_named_uint("gas for a page", gas - gasleft());
    }
}
