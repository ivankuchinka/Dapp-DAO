// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/**
 * @title GovernanceToken
 * @notice Voting token for QuadraticDAO. Minted 1:1 with ETH deposited into the treasury.
 *         Tokens are non-transferable (soulbound) to prevent vote-buying.
 *         Burning tokens lets members withdraw their proportional share of ETH.
 */
contract GovernanceToken is ERC20 {
    address public immutable treasury;

    error OnlyTreasury();
    error NonTransferable();

    modifier onlyTreasury() {
        if (msg.sender != treasury) revert OnlyTreasury();
        _;
    }

    constructor(address _treasury) ERC20("QuadraticDAO Vote", "QDAO") {
        treasury = _treasury;
    }

    /// @notice Mint tokens when ETH is deposited. Only Treasury can call.
    function mint(address to, uint256 amount) external onlyTreasury {
        _mint(to, amount);
    }

    /// @notice Burn tokens when ETH is withdrawn. Only Treasury can call.
    function burn(address from, uint256 amount) external onlyTreasury {
        _burn(from, amount);
    }

    /// @notice Tokens are soulbound — transfers are blocked.
    ///         Members vote with tokens they earned, not tokens they bought.
    function _update(address from, address to, uint256 amount) internal override {
        // Allow minting (from == address(0)) and burning (to == address(0))
        if (from != address(0) && to != address(0)) revert NonTransferable();
        super._update(from, to, amount);
    }
}
