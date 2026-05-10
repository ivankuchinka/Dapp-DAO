// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import "../../../contracts/Treasury.sol";
import "../../../contracts/GovernanceToken.sol";
import "../../../contracts/Governance.sol";

/// @notice Foundry invariant handler.
///         Foundry calls its public functions in any random order.
///         Each function sets up valid preconditions so the fuzzer explores
///         real state transitions rather than reverting immediately.
contract Handler is Test {
    Treasury       public treasury;
    GovernanceToken public token;
    Governance     public governance;

    uint256 constant ETH_PER_TOKEN = 1e15;
    uint256 constant MAX_ACTORS    = 5;

    // ── Accounting exposed for invariant assertions ───────────────────────────
    uint256 public totalTokensMinted;   // total tokens ever minted via deposit
    uint256 public totalTokensBurned;   // total tokens ever burned via withdraw
    uint256 public totalETHReleased;    // total ETH released through governance (wei)

    // ── Internal bookkeeping ──────────────────────────────────────────────────
    address[] public actors;

    // For invariant_hasVotedIsMonotone
    address[] private _voters;
    uint256[] private _votedOn;

    // For invariant_executedFlagIsTerminal
    mapping(uint256 => bool) private _everExecuted;

    constructor(Treasury _t, GovernanceToken _tk, Governance _g) {
        treasury   = _t;
        token      = _tk;
        governance = _g;

        for (uint256 i = 0; i < MAX_ACTORS; i++) {
            actors.push(makeAddr(string(abi.encodePacked("actor", i))));
        }
    }

    // ── Actions ───────────────────────────────────────────────────────────────

    function deposit(uint256 actorIdx, uint256 tokenAmt) external {
        address actor = actors[actorIdx % MAX_ACTORS];
        tokenAmt = bound(tokenAmt, 1, 100);
        uint256 ethAmt = tokenAmt * ETH_PER_TOKEN;

        vm.deal(actor, actor.balance + ethAmt);
        vm.prank(actor);
        treasury.deposit{value: ethAmt}();

        totalTokensMinted += tokenAmt;
    }

    function withdraw(uint256 actorIdx, uint256 tokenAmt) external {
        address actor   = actors[actorIdx % MAX_ACTORS];
        uint256 balance = token.balanceOf(actor);
        if (balance == 0) return;

        tokenAmt = bound(tokenAmt, 1, balance);

        vm.prank(actor);
        treasury.withdraw(tokenAmt);

        totalTokensBurned += tokenAmt;
    }

    function propose(uint256 actorIdx, uint256 amount) external {
        address actor = actors[actorIdx % MAX_ACTORS];
        if (token.balanceOf(actor) == 0) return;

        // Amount may exceed treasury — that's intentional (tests the failure path at execute)
        amount = bound(amount, 1, 100 ether);
        address recipient = actors[(actorIdx + 1) % MAX_ACTORS];

        vm.prank(actor);
        governance.propose(payable(recipient), amount, "Handler proposal");
    }

    function vote(uint256 actorIdx, uint256 proposalId, bool support) external {
        address actor = actors[actorIdx % MAX_ACTORS];
        uint256 count = governance.proposalCount();
        if (count == 0) return;

        proposalId = (proposalId % count) + 1;
        if (governance.hasVoted(proposalId, actor)) return;
        if (governance.votingPower(actor) == 0) return;

        (,,,, uint256 deadline,,,,,) = governance.getProposal(proposalId);
        if (block.timestamp > deadline) return;

        vm.prank(actor);
        governance.vote(proposalId, support);

        _voters.push(actor);
        _votedOn.push(proposalId);
    }

    function queue(uint256 proposalId) external {
        uint256 count = governance.proposalCount();
        if (count == 0) return;
        proposalId = (proposalId % count) + 1;

        (,,,, uint256 deadline, uint256 execTime,,,bool executed,) = governance.getProposal(proposalId);
        if (executed) return;
        if (execTime != 0) return; // already queued

        if (block.timestamp <= deadline) vm.warp(deadline + 1);

        try governance.queue(proposalId) {} catch {}
    }

    function execute(uint256 proposalId) external {
        uint256 count = governance.proposalCount();
        if (count == 0) return;
        proposalId = (proposalId % count) + 1;

        (,,,,,uint256 execTime,,, bool executed,) = governance.getProposal(proposalId);
        if (executed) return;
        if (execTime == 0) return;  // not queued

        if (block.timestamp < execTime) vm.warp(execTime + 1);
        // Stay inside execution window — don't warp past it
        if (block.timestamp > execTime + 2 days) return;

        uint256 balBefore = address(treasury).balance;
        try governance.execute(proposalId) {
            uint256 released = balBefore > address(treasury).balance
                ? balBefore - address(treasury).balance
                : 0;
            totalETHReleased += released;
            _everExecuted[proposalId] = true;
        } catch {}
    }

    function warpForward(uint256 secs) external {
        secs = bound(secs, 0, 7 days);
        vm.warp(block.timestamp + secs);
    }

    // ── View helpers for invariant contracts ──────────────────────────────────

    function wasExecuted(uint256 id) external view returns (bool) {
        return _everExecuted[id];
    }

    function getVoters() external view returns (address[] memory) {
        return _voters;
    }

    function getVotedOn() external view returns (uint256[] memory) {
        return _votedOn;
    }
}
