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
- Foundry — required for fuzz and invariant tests (see below)

### 1. Install Foundry

Foundry is a separate toolchain for Solidity testing. Install it once on your machine:

**Linux / macOS / Git Bash (Windows):**
```bash
curl -L https://foundry.paradigm.xyz | bash
foundryup
```

**Windows (PowerShell):**
```powershell
(Invoke-WebRequest -Uri https://foundry.paradigm.xyz -UseBasicParsing).Content | bash
```
> After installation, **open a new terminal** so `forge` is available in your PATH.

Verify it works:
```bash
forge --version
```

### 2. Clone and install dependencies

```bash
git clone <your-repo-url>
cd quadratic-dao
npm install
```

### 3. Run tests

```bash
# Hardhat unit tests (46 tests)
npm test

# Coverage report — opens coverage/index.html
npm run coverage

# Foundry fuzz tests (15 tests × 1000 random inputs)
npm run test:fuzz

# Foundry invariant tests (7 invariants × 10 000 random call sequences)
npm run test:invariant

# Run everything at once
npm run test:all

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

No build step required — plain HTML, CSS, and JS files served directly in the browser.

### File structure

```
frontend/
├── index.html          ← HTML markup only (header, stats, forms, proposal list)
├── config.js           ← contract addresses and ABIs for all three contracts
├── css/
│   └── styles.css      ← all styles: design tokens, layout, cards, buttons, badges, toast
└── js/
    ├── app.js          ← global state, wallet connection, stats refresh, auto-connect
    ├── actions.js      ← all write transactions (deposit, withdraw, propose, vote, queue, execute)
    └── proposals.js    ← proposal loading, card rendering, toast, time formatting
```

### How the pieces connect

```
index.html
  │
  ├── <link> css/styles.css         visual layer — no logic
  │
  ├── <script> ethers.js (CDN)      blockchain library
  ├── <script> config.js            CONTRACT_ADDRESSES + ABIs
  │
  ├── <script> js/proposals.js      defines: loadProposals(), renderProposal(),
  │                                          toast(), fmtTime(), escHtml()
  ├── <script> js/actions.js        defines: doDeposit(), doWithdraw(), doPropose(),
  │                                          doVote(), doQueue(), doExecute()
  └── <script> js/app.js            defines: provider, signer, *Contract globals
                                             initContracts(), refreshStats()
                                             wallet connect listener + auto-connect
```

> Scripts are loaded in this order intentionally — `app.js` depends on globals defined in `proposals.js` and `actions.js`.

### Responsibility of each file

| File | What it does |
|---|---|
| `index.html` | Pure markup — no inline scripts or styles. Declares the DOM structure that JS reads and writes. |
| `css/styles.css` | Design tokens (colours, radius, fonts), layout grid, all component styles (cards, buttons, badges, toast, vote bar). |
| `config.js` | Single source of truth for deployed contract addresses and ABIs. Update this file after each new deployment. |
| `js/app.js` | Holds `provider`, `signer`, `userAddress` and the three contract instances as module-level globals. Handles MetaMask connection, network check, and stats panel updates. |
| `js/actions.js` | One function per blockchain action. Each function validates input, calls the contract, shows toast feedback, and refreshes UI on success. |
| `js/proposals.js` | Fetches all proposals from chain and renders them as HTML cards. Also contains shared utilities: `toast()`, `fmtTime()`, `escHtml()`. |

### Tech stack

| Layer | Technology |
|---|---|
| Blockchain interaction | ethers.js v6 (loaded from CDN) |
| Wallet | MetaMask (`window.ethereum`) |
| Styling | Plain CSS with custom properties — no framework |
| Fonts | Google Fonts: Syne (UI) + Space Mono (data/code) |
| Build | None — open `index.html` directly in browser |

### Deploy to Vercel

```bash
npx vercel frontend/
```

---

## Testing

The project has three layers of testing.

### Prerequisites

Install [Foundry](https://book.getfoundry.sh/getting-started/installation) for fuzz and invariant tests:

```bash
curl -L https://foundry.paradigm.xyz | bash
foundryup
```

> **Windows users:** after running `foundryup`, open a new terminal before running any `forge` commands.

---

### Layer 1 — Unit tests (Hardhat)

46 tests covering all contracts, error paths, and the full proposal lifecycle.

```bash
npm test
```

What is covered:
- GovernanceToken: mint/burn access control, soulbound transfer blocking
- Treasury: deposit math, withdraw, access guards on `initialize`/`setGovernance`/`release`
- Governance: quadratic voting power (`sqrt`), propose validation, full lifecycle (propose → vote → queue → execute), all revert paths
- **Quadratic mechanism:** proves 9 members with 4 tokens each (18 votes) beat 1 whale with 100 tokens (10 votes)

---

### Layer 2 — Coverage report (Hardhat)

```bash
npm run coverage
```

Generates an HTML report in `coverage/index.html`.

Current results:

| Contract | Statements | Branches | Functions | Lines |
|---|---|---|---|---|
| Governance.sol | 98.25% | 92% | 100% | 100% |
| GovernanceToken.sol | 100% | 100% | 100% | 100% |
| Treasury.sol | 100% | 85.7% | 100% | 100% |
| **All files** | **98.82%** | **90.7%** | **100%** | **100%** |

---

### Layer 3 — Fuzz tests (Foundry)

Foundry generates **1000 random inputs** per test and checks mathematical properties hold for all of them.

```bash
npm run test:fuzz
```

Properties proven across 1000 random inputs each:

| Test | Property |
|---|---|
| `testFuzz_depositMintsCorrectTokens` | tokens always = `eth / 0.001` exactly |
| `testFuzz_withdrawReturnsExactETH` | ETH returned always = `tokens × 0.001` exactly |
| `testFuzz_roundtripDustLessThanOneToken` | deposit → full withdraw never loses more than 0.001 ETH |
| `testFuzz_withdrawOnlyBurnsCallerTokens` | Alice withdrawing never changes Bob's balance |
| `testFuzz_partialWithdraw` | partial withdrawals leave correct remainder |
| `testFuzz_tooSmallDepositReverts` | any deposit below 0.001 ETH always reverts |
| `testFuzz_withdrawMoreThanBalanceReverts` | withdrawing more than owned always reverts |
| `testFuzz_sqrtIsFloorSquareRoot` | `result² ≤ x < (result+1)²` for any `uint128` |
| `testFuzz_sqrtIsMonotone` | if `a ≤ b` then `sqrt(a) ≤ sqrt(b)` always |
| `testFuzz_votingPowerNeverExceedsBalance` | `votingPower ≤ balance` always |
| `testFuzz_nonHolderCannotPropose` | any address with 0 tokens always reverts on `propose` |
| `testFuzz_noDoubleVote` | second vote always reverts regardless of `true`/`false` combination |
| `testFuzz_distributionBeatsConcentration` | coalition always gets ≥ votes as single whale with same total tokens |
| `testFuzz_voteAfterDeadlineReverts` | any delay past deadline always causes revert |
| `testFuzz_voteAccumulatesCorrectly` | vote tallies always equal exactly `sqrt(balance)` |

---

### Layer 4 — Invariant tests (Foundry)

Foundry calls contract functions in **random order** (200 sequences × 50 calls = 10,000 total) and checks that global rules never break regardless of the sequence.

```bash
npm run test:invariant
```

Invariants verified:

| Invariant | Rule |
|---|---|
| `invariant_treasurySolvency` | `treasury.balance + released ≥ totalSupply × 0.001 ETH` at all times |
| `invariant_supplyEqualsMintsMinusBurns` | `totalSupply == tokens minted − tokens burned` — no tokens appear from nowhere |
| `invariant_executedFlagIsTerminal` | once `proposal.executed == true`, it stays `true` forever |
| `invariant_hasVotedNeverFlips` | once `hasVoted[voter]` is `true`, it never returns to `false` |
| `invariant_tokenNonTransferable` | `token.transfer()` always reverts between users under any state |
| `invariant_voteCountsSane` | `forVotes` and `againstVotes` never reach implausibly large values |
| `invariant_totalSupplyNonNegative` | supply never underflows |

---

### Run everything at once

```bash
npm run test:all
```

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
