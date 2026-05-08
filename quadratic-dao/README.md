# QuadraticDAO — Trustless Treasury with Quadratic Voting

A shared ETH treasury controlled entirely by its members. No single person can spend the money alone.
Members deposit ETH, receive soulbound voting tokens, create spending proposals, vote on them —
and after a timelock delay the money moves automatically.

**Live demo:** https://frontend-oyb2pyx7a-ivanku4inkatop-1030s-projects.vercel.app

---

## What Makes It Original

**Quadratic voting + soulbound tokens + timelock**

| Mechanism | What it does | Why it matters |
|---|---|---|
| Quadratic voting | Vote power = √(token balance) | A whale with 100 tokens gets 10 votes; 25 members with 4 tokens each get 50 votes. Community beats money. |
| Soulbound tokens | Non-transferable ERC20 | You earn votes by contributing ETH, not buying them on the market. |
| Timelock | 24h delay after a proposal passes | Nobody can drain the treasury in a single block, even with a supermajority. |
| Execution window | 48h window to execute | Stale proposals expire; the DAO must stay engaged. |

---

## Architecture

```
┌──────────────┐      deposit/withdraw ETH       ┌──────────────────┐
│   Frontend   │ ──────────────────────────────►  │    Treasury.sol  │
│  (index.html)│                                  │  holds ETH       │
│  ethers.js   │ ◄── mint/burn QDAO tokens ──────  └──────┬───────────┘
│  MetaMask    │                                          │ release(to, amt)
└──────┬───────┘                                          │ (only Governance)
       │  propose / vote / queue / execute       ┌────────▼──────────┐
       └──────────────────────────────────────►   │  Governance.sol   │
                                                  │  quadratic voting │
                                                  │  timelock logic   │
                                                  └────────┬──────────┘
                                                           │ balanceOf
                                                  ┌────────▼──────────┐
                                                  │ GovernanceToken   │
                                                  │  soulbound ERC20  │
                                                  └───────────────────┘
```

**Proposal lifecycle:**
```
CREATED → [voting period 3 days] → DEFEATED  (forVotes ≤ againstVotes or quorum not met)
                                 → QUEUED    (passes vote)
                                   → [timelock 24h]
                                   → EXECUTABLE (48h window)
                                   → EXECUTED  (funds sent)
                                   → EXPIRED   (window missed)
```

---

## Deployment

| Contract | Network | Address | Verified |
|---|---|---|---|
| Treasury | Sepolia | `0x4deE65ef6336dBe5bbc991745703729174D0b71f` | [Etherscan](https://sepolia.etherscan.io/address/0x4deE65ef6336dBe5bbc991745703729174D0b71f#code) |
| GovernanceToken | Sepolia | `0x9E4fEd7762a1F8DF361716616bB84D3d4957D897` | [Etherscan](https://sepolia.etherscan.io/address/0x9E4fEd7762a1F8DF361716616bB84D3d4957D897#code) |
| Governance | Sepolia | `0x257C3BB4795a269Fc6930F736175Ab25c294bccE` | [Etherscan](https://sepolia.etherscan.io/address/0x257C3BB4795a269Fc6930F736175Ab25c294bccE#code) |

_Update this table after deploying with `npm run deploy:sepolia`._

---

## Setup — Local Development

### Prerequisites
- Node.js ≥ 18
- MetaMask browser extension
- Sepolia testnet ETH ([faucet](https://sepoliafaucet.com))

### Install & run

```bash
git clone <your-repo-url>
cd quadratic-dao
npm install

# Run tests
npm test

# Run coverage report
npm run coverage

# Compile contracts
npm run compile
```

### Deploy to Sepolia

1. Copy `.env.example` to `.env` and fill in:
   ```
   SEPOLIA_RPC_URL=https://rpc.sepolia.org
   PRIVATE_KEY=0x...
   ETHERSCAN_API_KEY=...
   ```

2. Deploy:
   ```bash
   npm run deploy:sepolia
   ```

3. Verify contracts (addresses printed by deploy script):
   ```bash
   npx hardhat verify --network sepolia <TREASURY_ADDR> "<DEPLOYER_ADDR>"
   npx hardhat verify --network sepolia <TOKEN_ADDR> "<TREASURY_ADDR>"
   npx hardhat verify --network sepolia <GOVERNANCE_ADDR> "<TOKEN_ADDR>" "<TREASURY_ADDR>"
   ```

4. Update `frontend/config.js` with the deployed addresses.

5. Open `frontend/index.html` in a browser (or deploy to Vercel).

---

## Frontend

Single `index.html` — no build step required. Uses:
- **ethers.js v6** (CDN) for blockchain interaction
- **MetaMask** for wallet connection
- Shows pending / confirmed / failed transaction states via toast notifications

To deploy to Vercel:
```bash
npx vercel frontend/
```

---

## Testing

```bash
npm test
```

Tests cover:
- GovernanceToken: mint/burn access control, soulbound transfers
- Treasury: deposit, withdraw, access control on release
- Governance: sqrt/quadratic voting power, propose validation, full lifecycle
- **Failure cases:** double voting, unauthorized actions, timelock enforcement, execution window expiry
- **Quadratic mechanism test:** proves 25 small holders beat 1 whale

---

## Known Limitations

- **No delegation:** tokens can't be delegated, so inactive members can block quorum.
- **Fixed token price:** 1 token = 0.001 ETH. A real DAO would use a dynamic bonding curve.
- **No proposal cancellation:** the proposer should be able to cancel before voting closes.
- **No on-chain description storage beyond events:** large descriptions are expensive in calldata.
- **QUORUM_VOTES = 3:** intentionally low for testnet demos. Production would need ≥ 10–20% of total supply.

## What We Learned

- The checks-effects-interactions pattern prevents reentrancy — `p.executed = true` before calling Treasury.
- Soulbound tokens require overriding `_update()` in OpenZeppelin v5 (not `_transfer`).
- Integer square root (Babylonian method) works fine on-chain and is cheap enough for voting.
- Hardhat's `time.increase()` helper is essential for testing timelocks without waiting real days.
- Quadratic voting is elegant in theory but requires soulbound tokens to be meaningful in practice.

## Conclusion

QuadraticDAO demonstrates that a trustless, permissionless governance system can replace a bank account + committee with ~300 lines of Solidity. The quadratic voting mechanic is the key creative element: it makes wealth-based capture expensive without eliminating it entirely, which mirrors how real democratic systems work.

---

## AI Tool Usage

Claude (claude-sonnet-4) was used to:
- Draft initial contract structure and review security patterns (reentrancy guards, access control)
- Generate the test suite scaffold; all test cases were reviewed and extended manually
- Suggest the soulbound token approach for preventing vote-buying
- Write the frontend HTML/CSS/JS template

All design decisions (quadratic voting, timelock parameters, soulbound approach) were made by the team. All code was reviewed, understood, and can be explained line-by-line during the presentation.
