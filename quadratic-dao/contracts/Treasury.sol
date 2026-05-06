// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./GovernanceToken.sol";

/**
 * @title Treasury
 * @notice Holds the DAO's ETH. Members deposit ETH to receive voting tokens.
 *         ETH can only leave via a Governance-approved and timelocked proposal.
 *         Members may withdraw their proportional share by burning tokens.
 */
contract Treasury {
    GovernanceToken public governanceToken;
    address public governance; // set once via setGovernance()
    address private _admin;    // deployer, for one-time setup only

    uint256 public constant ETH_PER_TOKEN = 1e15; // 1 token per 0.001 ETH

    bool private _tokenInitialized;
    bool private _governanceSet;

    event Deposited(address indexed member, uint256 ethAmount, uint256 tokensIssued);
    event Withdrawn(address indexed member, uint256 ethAmount, uint256 tokensBurned);
    event FundsReleased(address indexed to, uint256 amount);

    error OnlyGovernance();
    error OnlyAdmin();
    error ZeroDeposit();
    error InsufficientTokens();
    error TransferFailed();
    error ZeroWithdraw();

    modifier onlyGovernance() {
        if (msg.sender != governance) revert OnlyGovernance();
        _;
    }

    constructor() {
        _admin = msg.sender;
    }

    /// @notice Set the GovernanceToken. Called once by deploy script.
    function initialize(address _token) external {
        require(msg.sender == _admin, "OnlyAdmin");
        require(!_tokenInitialized, "Already initialized");
        governanceToken = GovernanceToken(_token);
        _tokenInitialized = true;
    }

    /// @notice Set the Governance contract. Called once after Governance is deployed.
    function setGovernance(address _governance) external {
        require(msg.sender == _admin, "OnlyAdmin");
        require(!_governanceSet, "Already set");
        governance = _governance;
        _governanceSet = true;
    }

    /// @notice Deposit ETH and receive voting tokens.
    function deposit() external payable {
        if (msg.value == 0) revert ZeroDeposit();
        uint256 tokens = msg.value / ETH_PER_TOKEN;
        require(tokens > 0, "Deposit too small (min 0.001 ETH)");
        governanceToken.mint(msg.sender, tokens);
        emit Deposited(msg.sender, msg.value, tokens);
    }

    /// @notice Burn tokens and receive proportional ETH back.
    function withdraw(uint256 tokenAmount) external {
        if (tokenAmount == 0) revert ZeroWithdraw();
        if (governanceToken.balanceOf(msg.sender) < tokenAmount) revert InsufficientTokens();
        uint256 ethAmount = tokenAmount * ETH_PER_TOKEN;
        require(address(this).balance >= ethAmount, "Treasury underfunded");
        governanceToken.burn(msg.sender, tokenAmount);
        (bool ok, ) = msg.sender.call{value: ethAmount}("");
        if (!ok) revert TransferFailed();
        emit Withdrawn(msg.sender, ethAmount, tokenAmount);
    }

    /// @notice Release ETH — only Governance can call this.
    function release(address payable to, uint256 amount) external onlyGovernance {
        require(address(this).balance >= amount, "Insufficient treasury balance");
        (bool ok, ) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
        emit FundsReleased(to, amount);
    }

    function balance() external view returns (uint256) {
        return address(this).balance;
    }

    receive() external payable {}
}
