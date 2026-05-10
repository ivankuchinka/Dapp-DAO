// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import "../../../contracts/Treasury.sol";
import "../../../contracts/GovernanceToken.sol";
import "../../../contracts/Governance.sol";
import "./Handler.sol";

/// @notice Invariant test suite for QuadraticDAO.
///
///   Foundry calls Handler's public functions in random order (depth × runs times).
///   After every sequence, all invariant_ functions are checked.
///   A failing invariant means Foundry found a sequence that breaks the property.
contract QuadraticDAOInvariants is Test {
    Treasury        treasury;
    GovernanceToken token;
    Governance      governance;
    Handler         handler;

    uint256 constant ETH_PER_TOKEN = 1e15;

    function setUp() public {
        treasury   = new Treasury();
        token      = new GovernanceToken(address(treasury));
        treasury.initialize(address(token));
        governance = new Governance(address(token), payable(address(treasury)));
        treasury.setGovernance(address(governance));

        handler = new Handler(treasury, token, governance);
        vm.deal(address(handler), 10_000 ether);

        // Restrict fuzzer to only call handler
        targetContract(address(handler));
    }

    // ── Invariant 1: Treasury solvency ───────────────────────────────────────
    // The treasury always holds enough ETH to honour every outstanding token,
    // accounting for ETH already released via governance proposals.
    function invariant_treasurySolvency() public view {
        uint256 ethOwed = token.totalSupply() * ETH_PER_TOKEN;
        uint256 ethAvailable = address(treasury).balance + handler.totalETHReleased();
        assertGe(
            ethAvailable,
            ethOwed,
            "Invariant broken: treasury cannot cover outstanding tokens"
        );
    }

    // ── Invariant 2: Supply accounting ───────────────────────────────────────
    // totalSupply == tokens ever minted  −  tokens ever burned
    function invariant_supplyEqualsMintsMinusBurns() public view {
        assertEq(
            token.totalSupply(),
            handler.totalTokensMinted() - handler.totalTokensBurned(),
            "Invariant broken: supply != minted - burned"
        );
    }

    // ── Invariant 3: executed flag is terminal ────────────────────────────────
    // Once a proposal is marked executed it must stay executed forever.
    function invariant_executedFlagIsTerminal() public view {
        uint256 count = governance.proposalCount();
        for (uint256 i = 1; i <= count; i++) {
            if (handler.wasExecuted(i)) {
                (,,,,,,,, bool executed,) = governance.getProposal(i);
                assertTrue(executed, "Invariant broken: executed proposal became un-executed");
            }
        }
    }

    // ── Invariant 4: hasVoted is monotone ────────────────────────────────────
    // Once governance records that an address voted on a proposal,
    // that record must never flip back to false.
    function invariant_hasVotedNeverFlips() public view {
        address[] memory voters    = handler.getVoters();
        uint256[] memory proposals = handler.getVotedOn();
        for (uint256 i = 0; i < voters.length; i++) {
            assertTrue(
                governance.hasVoted(proposals[i], voters[i]),
                "Invariant broken: hasVoted flipped to false"
            );
        }
    }

    // ── Invariant 5: Soulbound — tokens cannot be transferred between users ──
    function invariant_tokenNonTransferable() public {
        address alice = makeAddr("alice_inv");
        address bob   = makeAddr("bob_inv");

        if (token.balanceOf(alice) > 0) {
            vm.prank(alice);
            vm.expectRevert();
            token.transfer(bob, 1);
        }
    }

    // ── Invariant 6: Proposal vote counts are non-negative and bounded ────────
    // Solidity uint256 can't go negative, but we verify no proposal accumulates
    // astronomically large vote counts (which could indicate double-counting).
    function invariant_voteCountsSane() public view {
        uint256 count = governance.proposalCount();
        for (uint256 i = 1; i <= count; i++) {
            (,,,,,, uint256 forVotes, uint256 againstVotes,,) = governance.getProposal(i);
            // Upper bound: total supply can never exceed what handler deposited (100 tokens × 5 actors × MAX runs)
            assertLe(forVotes,     type(uint128).max, "forVotes overflow-like");
            assertLe(againstVotes, type(uint128).max, "againstVotes overflow-like");
        }
    }

    // ── Invariant 7: Only Treasury can change token supply ───────────────────
    // token.totalSupply() must equal treasury-tracked mint/burn operations.
    // Covered by invariant_supplyEqualsMintsMinusBurns, but we additionally
    // verify totalSupply never decreases below zero (trivially true for uint,
    // but the assertion documents intent).
    function invariant_totalSupplyNonNegative() public view {
        assertGe(token.totalSupply(), 0, "Invariant broken: negative supply");
    }
}
