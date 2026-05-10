// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import "../../../contracts/Treasury.sol";
import "../../../contracts/GovernanceToken.sol";
import "../../../contracts/Governance.sol";

contract GovernanceFuzzTest is Test {
    Treasury treasury;
    GovernanceToken token;
    Governance governance;

    uint256 constant ETH_PER_TOKEN  = 1e15;
    uint256 constant VOTING_PERIOD  = 3 days;
    uint256 constant TIMELOCK_DELAY = 1 days;

    function setUp() public {
        treasury   = new Treasury();
        token      = new GovernanceToken(address(treasury));
        treasury.initialize(address(token));
        governance = new Governance(address(token), payable(address(treasury)));
        treasury.setGovernance(address(governance));
    }

    // sqrt(x) is always the correct integer floor square root:
    //   result^2 <= x  AND  (result+1)^2 > x
    function testFuzz_sqrtIsFloorSquareRoot(uint128 x) public view {
        uint256 result = governance.sqrt(uint256(x));
        assertLe(result * result, uint256(x), "result^2 > x");
        if (result < type(uint64).max) {
            assertGt((result + 1) * (result + 1), uint256(x), "(result+1)^2 <= x");
        }
    }

    // sqrt is monotone: if a <= b then sqrt(a) <= sqrt(b)
    function testFuzz_sqrtIsMonotone(uint64 a, uint64 b) public view {
        vm.assume(a <= b);
        assertLe(governance.sqrt(a), governance.sqrt(b));
    }

    // Voting power is always <= token balance (sqrt(n) <= n for n >= 1)
    function testFuzz_votingPowerNeverExceedsBalance(uint96 ethAmount) public {
        vm.assume(ethAmount >= ETH_PER_TOKEN);
        vm.assume(ethAmount <= 1_000_000 ether);
        address user = makeAddr("user");
        vm.deal(user, ethAmount);

        vm.prank(user);
        treasury.deposit{value: ethAmount}();

        uint256 bal   = token.balanceOf(user);
        uint256 power = governance.votingPower(user);
        assertLe(power, bal, "votingPower > balance");
    }

    // Any address with zero tokens can never create a proposal
    function testFuzz_nonHolderCannotPropose(address caller) public {
        vm.assume(token.balanceOf(caller) == 0);
        vm.assume(caller != address(0));

        vm.prank(caller);
        vm.expectRevert(abi.encodeWithSignature("NotTokenHolder()"));
        governance.propose(payable(makeAddr("recipient")), 1 ether, "Bad");
    }

    // A voter can never vote twice on the same proposal regardless of support value
    function testFuzz_noDoubleVote(bool first, bool second) public {
        address alice = makeAddr("alice");
        vm.deal(alice, 1 ether);
        vm.prank(alice);
        treasury.deposit{value: ETH_PER_TOKEN * 4}();

        address recipient = makeAddr("recipient");
        vm.deal(address(treasury), 1 ether);

        vm.prank(alice);
        uint256 id = governance.propose(payable(recipient), 0.001 ether, "Prop");

        vm.prank(alice);
        governance.vote(id, first);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSignature("AlreadyVoted()"));
        governance.vote(id, second);
    }

    // Distributed tokens always produce >= as many votes as concentrated tokens
    // (the core anti-whale property: sum(sqrt(xi)) >= sqrt(sum(xi)))
    function testFuzz_distributionBeatsConcentration(
        uint8 memberCount,
        uint32 tokensEach
    ) public view {
        vm.assume(memberCount >= 2 && memberCount <= 50);
        vm.assume(tokensEach >= 1 && tokensEach <= 10_000);

        uint256 total           = uint256(memberCount) * tokensEach;
        uint256 whaleVotes      = governance.sqrt(total);
        uint256 coalitionVotes  = uint256(memberCount) * governance.sqrt(tokensEach);

        assertGe(coalitionVotes, whaleVotes, "Coalition lost to whale");
    }

    // Voting after deadline always reverts
    function testFuzz_voteAfterDeadlineReverts(uint32 delay) public {
        vm.assume(delay >= 1);
        address alice = makeAddr("alice");
        vm.deal(alice, 1 ether);
        vm.prank(alice);
        treasury.deposit{value: ETH_PER_TOKEN * 4}();

        address recipient = makeAddr("recipient");
        vm.prank(alice);
        uint256 id = governance.propose(payable(recipient), 0.001 ether, "Late");

        vm.warp(block.timestamp + VOTING_PERIOD + delay);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSignature("VotingClosed()"));
        governance.vote(id, true);
    }

    // forVotes + againstVotes after any vote equals the voter's sqrt(balance) exactly
    function testFuzz_voteAccumulatesCorrectly(uint96 ethAmount, bool support) public {
        vm.assume(ethAmount >= ETH_PER_TOKEN);
        vm.assume(ethAmount <= 10_000 ether);

        address alice     = makeAddr("alice");
        address recipient = makeAddr("recipient");
        vm.deal(alice, ethAmount);
        vm.prank(alice);
        treasury.deposit{value: ethAmount}();

        uint256 power = governance.votingPower(alice);

        vm.prank(alice);
        uint256 id = governance.propose(payable(recipient), 1, "Acc");

        vm.prank(alice);
        governance.vote(id, support);

        (,,,,,, uint256 forVotes, uint256 againstVotes,,) = governance.getProposal(id);

        if (support) {
            assertEq(forVotes,     power, "forVotes mismatch");
            assertEq(againstVotes, 0,     "againstVotes should be 0");
        } else {
            assertEq(againstVotes, power, "againstVotes mismatch");
            assertEq(forVotes,     0,     "forVotes should be 0");
        }
    }
}
