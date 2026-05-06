// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./GovernanceToken.sol";
import "./Treasury.sol";

/**
 * @title Governance
 * @notice QuadraticDAO's governance engine.
 *
 * QUADRATIC VOTING MECHANIC
 * ─────────────────────────
 * A member's voting power = sqrt(tokenBalance).
 * This means a whale with 100 tokens gets 10 votes, while
 * 100 members with 1 token each contribute 100 votes total.
 * Cost to dominate scales quadratically → wealth buys less power.
 *
 * PROPOSAL LIFECYCLE
 * ──────────────────
 * 1. Any token holder creates a proposal (ETH amount + recipient + description).
 * 2. Voting is open for VOTING_PERIOD (3 days by default).
 * 3. If FOR votes > AGAINST votes AND total votes ≥ QUORUM_VOTES → proposal passes.
 * 4. A TIMELOCK_DELAY (24 hours) must elapse before execution.
 * 5. Anyone may execute a passed + timelocked proposal.
 * 6. A EXECUTION_WINDOW (48 hours) exists; stale proposals expire.
 */
contract Governance {
    GovernanceToken public immutable token;
    Treasury public immutable treasury;

    // ─── Configuration ────────────────────────────────────────────────────────
    uint256 public constant VOTING_PERIOD   = 3 days;
    uint256 public constant TIMELOCK_DELAY  = 1 days;
    uint256 public constant EXECUTION_WINDOW = 2 days;
    /// @notice Quorum: at least this many quadratic-vote-units must participate.
    uint256 public constant QUORUM_VOTES    = 3; // intentionally low for testnet demos

    // ─── Data structures ──────────────────────────────────────────────────────
    enum ProposalState { Active, Defeated, Queued, Executed, Expired }

    struct Proposal {
        uint256 id;
        address proposer;
        address payable recipient;
        uint256 amount;           // ETH in wei
        string  description;
        uint256 votingDeadline;   // timestamp after which voting closes
        uint256 executionTime;    // earliest timestamp the proposal can be executed (set when queued)
        uint256 forVotes;         // sum of sqrt(balance) of FOR voters
        uint256 againstVotes;     // sum of sqrt(balance) of AGAINST voters
        bool    executed;
        bool    cancelled;
        mapping(address => bool) hasVoted;
    }

    uint256 public proposalCount;
    mapping(uint256 => Proposal) public proposals;

    // ─── Events ───────────────────────────────────────────────────────────────
    event ProposalCreated(
        uint256 indexed id,
        address indexed proposer,
        address recipient,
        uint256 amount,
        string  description,
        uint256 votingDeadline
    );
    event VoteCast(
        uint256 indexed proposalId,
        address indexed voter,
        bool    support,
        uint256 votingPower,
        uint256 tokenBalance
    );
    event ProposalQueued(uint256 indexed id, uint256 executionTime);
    event ProposalExecuted(uint256 indexed id);
    event ProposalCancelled(uint256 indexed id);

    // ─── Errors ───────────────────────────────────────────────────────────────
    error NotTokenHolder();
    error VotingClosed();
    error AlreadyVoted();
    error ProposalNotActive();
    error NotQueued();
    error TimelockNotExpired();
    error ExecutionWindowPassed();
    error AlreadyExecuted();
    error VotingStillOpen();
    error QuorumNotReached();
    error ProposalDefeated();

    // ─── Constructor ──────────────────────────────────────────────────────────
    constructor(address _token, address payable _treasury) {
        token    = GovernanceToken(_token);
        treasury = Treasury(_treasury);
    }

    // ─── View helpers ─────────────────────────────────────────────────────────

    /// @notice Integer square root (Babylonian method). Used for quadratic voting.
    function sqrt(uint256 x) public pure returns (uint256) {
        if (x == 0) return 0;
        uint256 z = (x + 1) / 2;
        uint256 y = x;
        while (z < y) {
            y = z;
            z = (x / z + z) / 2;
        }
        return y;
    }

    /// @notice Voting power of an address = sqrt(token balance).
    function votingPower(address account) public view returns (uint256) {
        return sqrt(token.balanceOf(account));
    }

    /// @notice Current state of a proposal.
    function state(uint256 id) public view returns (ProposalState) {
        Proposal storage p = proposals[id];
        if (p.executed)   return ProposalState.Executed;
        if (p.cancelled)  return ProposalState.Defeated; // treat cancelled as defeated

        if (block.timestamp <= p.votingDeadline) return ProposalState.Active;

        // Voting closed — evaluate result
        bool passed = p.forVotes > p.againstVotes &&
                      (p.forVotes + p.againstVotes) >= QUORUM_VOTES;

        if (!passed) return ProposalState.Defeated;

        // Passed — check timelock / execution window
        if (p.executionTime == 0) return ProposalState.Queued; // not yet queued on-chain
        if (block.timestamp < p.executionTime) return ProposalState.Queued;
        if (block.timestamp > p.executionTime + EXECUTION_WINDOW) return ProposalState.Expired;

        return ProposalState.Queued; // ready to execute (executionTime <= now <= window end)
    }

    /// @notice Returns proposal voting data (avoids struct mapping limitation in public getter).
    function getProposal(uint256 id) external view returns (
        address proposer,
        address recipient,
        uint256 amount,
        string memory description,
        uint256 votingDeadline,
        uint256 executionTime,
        uint256 forVotes,
        uint256 againstVotes,
        bool    executed,
        bool    cancelled
    ) {
        Proposal storage p = proposals[id];
        return (
            p.proposer, p.recipient, p.amount, p.description,
            p.votingDeadline, p.executionTime, p.forVotes, p.againstVotes,
            p.executed, p.cancelled
        );
    }

    function hasVoted(uint256 proposalId, address voter) external view returns (bool) {
        return proposals[proposalId].hasVoted[voter];
    }

    // ─── Core actions ─────────────────────────────────────────────────────────

    /**
     * @notice Create a spending proposal.
     * @param recipient  Address that will receive the ETH.
     * @param amount     Wei to send.
     * @param description  Human-readable explanation (stored on-chain for transparency).
     */
    function propose(
        address payable recipient,
        uint256 amount,
        string calldata description
    ) external returns (uint256) {
        if (token.balanceOf(msg.sender) == 0) revert NotTokenHolder();
        require(amount > 0, "Amount must be > 0");
        require(recipient != address(0), "Invalid recipient");
        require(bytes(description).length > 0, "Description required");

        proposalCount++;
        uint256 id = proposalCount;
        Proposal storage p = proposals[id];
        p.id             = id;
        p.proposer       = msg.sender;
        p.recipient      = recipient;
        p.amount         = amount;
        p.description    = description;
        p.votingDeadline = block.timestamp + VOTING_PERIOD;

        emit ProposalCreated(id, msg.sender, recipient, amount, description, p.votingDeadline);
        return id;
    }

    /**
     * @notice Cast a vote. Power = sqrt(your token balance).
     * @param proposalId  Proposal to vote on.
     * @param support     true = FOR, false = AGAINST.
     */
    function vote(uint256 proposalId, bool support) external {
        Proposal storage p = proposals[proposalId];

        if (block.timestamp > p.votingDeadline) revert VotingClosed();
        if (p.votingDeadline == 0)               revert ProposalNotActive();
        if (p.hasVoted[msg.sender])              revert AlreadyVoted();

        uint256 power = votingPower(msg.sender);
        require(power > 0, "No voting power (deposit ETH first)");

        p.hasVoted[msg.sender] = true;

        if (support) {
            p.forVotes += power;
        } else {
            p.againstVotes += power;
        }

        emit VoteCast(proposalId, msg.sender, support, power, token.balanceOf(msg.sender));
    }

    /**
     * @notice Queue a passed proposal for execution after the timelock.
     *         Anyone can call this once voting has closed and the proposal has passed.
     */
    function queue(uint256 proposalId) external {
        Proposal storage p = proposals[proposalId];

        if (block.timestamp <= p.votingDeadline) revert VotingStillOpen();

        bool passed = p.forVotes > p.againstVotes &&
                      (p.forVotes + p.againstVotes) >= QUORUM_VOTES;
        if (!passed) revert ProposalDefeated();
        require(!p.executed && !p.cancelled, "Already finalised");
        require(p.executionTime == 0, "Already queued");

        p.executionTime = block.timestamp + TIMELOCK_DELAY;
        emit ProposalQueued(proposalId, p.executionTime);
    }

    /**
     * @notice Execute a queued proposal after the timelock has elapsed.
     *         Anyone may call; the Treasury releases funds to the recipient.
     */
    function execute(uint256 proposalId) external {
        Proposal storage p = proposals[proposalId];

        if (p.executed)            revert AlreadyExecuted();
        if (p.executionTime == 0)  revert NotQueued();
        if (block.timestamp < p.executionTime) revert TimelockNotExpired();
        if (block.timestamp > p.executionTime + EXECUTION_WINDOW) revert ExecutionWindowPassed();

        p.executed = true;
        treasury.release(p.recipient, p.amount);

        emit ProposalExecuted(proposalId);
    }
}
