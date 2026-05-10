// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import "../../../contracts/Treasury.sol";
import "../../../contracts/GovernanceToken.sol";

contract TreasuryFuzzTest is Test {
    Treasury treasury;
    GovernanceToken token;

    uint256 constant ETH_PER_TOKEN = 1e15;

    function setUp() public {
        treasury = new Treasury();
        token    = new GovernanceToken(address(treasury));
        treasury.initialize(address(token));
        // No governance wired — testing treasury in isolation
    }

    // Any deposit >= 1 token mints exactly floor(eth / 1e15) tokens
    function testFuzz_depositMintsCorrectTokens(uint96 ethAmount) public {
        vm.assume(ethAmount >= ETH_PER_TOKEN);
        address user = makeAddr("user");
        vm.deal(user, ethAmount);

        vm.prank(user);
        treasury.deposit{value: ethAmount}();

        assertEq(token.balanceOf(user), uint256(ethAmount) / ETH_PER_TOKEN);
    }

    // withdraw always returns exactly tokenAmount * ETH_PER_TOKEN — never more, never less
    function testFuzz_withdrawReturnsExactETH(uint96 ethAmount) public {
        vm.assume(ethAmount >= ETH_PER_TOKEN);
        address user = makeAddr("user");
        vm.deal(user, ethAmount);

        vm.prank(user);
        treasury.deposit{value: ethAmount}();

        uint256 tokens = token.balanceOf(user);
        uint256 expectedETH = tokens * ETH_PER_TOKEN;
        uint256 balBefore = user.balance;

        vm.prank(user);
        treasury.withdraw(tokens);

        assertEq(user.balance - balBefore, expectedETH);
        assertEq(token.balanceOf(user), 0);
    }

    // ETH lost in a deposit → full-withdraw roundtrip is always < 1 token's worth (rounding dust)
    function testFuzz_roundtripDustLessThanOneToken(uint96 ethAmount) public {
        vm.assume(ethAmount >= ETH_PER_TOKEN);
        vm.assume(ethAmount <= 1_000_000 ether);
        address user = makeAddr("user");
        vm.deal(user, ethAmount);

        vm.prank(user);
        treasury.deposit{value: ethAmount}();

        uint256 tokens = token.balanceOf(user);
        vm.prank(user);
        treasury.withdraw(tokens);

        uint256 dust = ethAmount - user.balance;
        assertLt(dust, ETH_PER_TOKEN, "Lost >= 1 token worth of ETH");
    }

    // Withdrawing from user A never touches user B's tokens.
    // Use exact multiples of ETH_PER_TOKEN to avoid rounding dust making
    // the treasury appear underfunded.
    function testFuzz_withdrawOnlyBurnsCallerTokens(uint16 aliceTok, uint16 bobTok) public {
        vm.assume(aliceTok >= 1);
        vm.assume(bobTok   >= 1);

        address alice = makeAddr("alice");
        address bob   = makeAddr("bob");
        vm.deal(alice, uint256(aliceTok) * ETH_PER_TOKEN);
        vm.deal(bob,   uint256(bobTok)   * ETH_PER_TOKEN);

        vm.prank(alice); treasury.deposit{value: uint256(aliceTok) * ETH_PER_TOKEN}();
        vm.prank(bob);   treasury.deposit{value: uint256(bobTok)   * ETH_PER_TOKEN}();

        uint256 bobBefore = token.balanceOf(bob);

        vm.prank(alice);
        treasury.withdraw(aliceTok);

        assertEq(token.balanceOf(bob), bobBefore);
    }

    // deposit then partial withdraw: remaining balance is correct
    function testFuzz_partialWithdraw(uint96 ethAmount, uint8 withdrawFraction) public {
        vm.assume(ethAmount >= ETH_PER_TOKEN * 10);
        vm.assume(withdrawFraction >= 1 && withdrawFraction <= 9);
        address user = makeAddr("user");
        vm.deal(user, ethAmount);

        vm.prank(user);
        treasury.deposit{value: ethAmount}();

        uint256 total  = token.balanceOf(user);
        uint256 amount = (total * withdrawFraction) / 10;
        vm.assume(amount > 0);

        vm.prank(user);
        treasury.withdraw(amount);

        assertEq(token.balanceOf(user), total - amount);
    }

    // Depositing below 1 token always reverts
    function testFuzz_tooSmallDepositReverts(uint96 ethAmount) public {
        vm.assume(ethAmount > 0 && ethAmount < ETH_PER_TOKEN);
        address user = makeAddr("user");
        vm.deal(user, ethAmount);

        vm.prank(user);
        vm.expectRevert("Deposit too small (min 0.001 ETH)");
        treasury.deposit{value: ethAmount}();
    }

    // Withdrawing more tokens than you own always reverts
    function testFuzz_withdrawMoreThanBalanceReverts(uint96 ethAmount, uint8 extra) public {
        vm.assume(ethAmount >= ETH_PER_TOKEN);
        vm.assume(extra >= 1);
        address user = makeAddr("user");
        vm.deal(user, ethAmount);

        vm.prank(user);
        treasury.deposit{value: ethAmount}();

        uint256 balance = token.balanceOf(user);

        vm.prank(user);
        vm.expectRevert(abi.encodeWithSignature("InsufficientTokens()"));
        treasury.withdraw(balance + extra);
    }
}
