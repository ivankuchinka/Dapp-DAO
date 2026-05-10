const { expect } = require("chai");
const { ethers }  = require("hardhat");
const { time }    = require("@nomicfoundation/hardhat-network-helpers");

const ETH_PER_TOKEN  = ethers.parseEther("0.001");
const VOTING_PERIOD  = 3 * 24 * 60 * 60;
const TIMELOCK_DELAY = 1 * 24 * 60 * 60;
const EXECUTION_WINDOW = 2 * 24 * 60 * 60;

async function deployAll() {
  const [owner, alice, bob, carol, recipient] = await ethers.getSigners();

  const Treasury = await ethers.getContractFactory("Treasury");
  const treasury = await Treasury.deploy();

  const GovernanceToken = await ethers.getContractFactory("GovernanceToken");
  const token = await GovernanceToken.deploy(await treasury.getAddress());

  await treasury.initialize(await token.getAddress());

  const Governance = await ethers.getContractFactory("Governance");
  const governance = await Governance.deploy(
    await token.getAddress(),
    await treasury.getAddress()
  );

  // Wire governance into treasury
  await treasury.setGovernance(await governance.getAddress());

  return { treasury, token, governance, owner, alice, bob, carol, recipient };
}

// ─── GovernanceToken ──────────────────────────────────────────────────────────

describe("GovernanceToken", function () {
  it("mints tokens only from treasury", async function () {
    const { token, alice } = await deployAll();
    await expect(token.connect(alice).mint(alice.address, 10))
      .to.be.revertedWithCustomError(token, "OnlyTreasury");
  });

  it("burns tokens only from treasury", async function () {
    const { token, alice } = await deployAll();
    await expect(token.connect(alice).burn(alice.address, 1))
      .to.be.revertedWithCustomError(token, "OnlyTreasury");
  });

  it("blocks token transfers (soulbound)", async function () {
    const { token, treasury, alice, bob } = await deployAll();
    await treasury.connect(alice).deposit({ value: ETH_PER_TOKEN * 5n });
    await expect(token.connect(alice).transfer(bob.address, 1))
      .to.be.revertedWithCustomError(token, "NonTransferable");
  });

  it("allows minting and burning through treasury", async function () {
    const { token, treasury, alice } = await deployAll();
    await treasury.connect(alice).deposit({ value: ETH_PER_TOKEN * 10n });
    expect(await token.balanceOf(alice.address)).to.equal(10n);
    await treasury.connect(alice).withdraw(5n);
    expect(await token.balanceOf(alice.address)).to.equal(5n);
  });
});

// ─── Treasury ─────────────────────────────────────────────────────────────────

describe("Treasury", function () {
  it("mints tokens proportional to ETH deposited", async function () {
    const { treasury, token, alice } = await deployAll();
    await treasury.connect(alice).deposit({ value: ETH_PER_TOKEN * 7n });
    expect(await token.balanceOf(alice.address)).to.equal(7n);
  });

  it("reverts on zero deposit", async function () {
    const { treasury, alice } = await deployAll();
    await expect(treasury.connect(alice).deposit({ value: 0n }))
      .to.be.revertedWithCustomError(treasury, "ZeroDeposit");
  });

  it("reverts on deposit too small for 1 token", async function () {
    const { treasury, alice } = await deployAll();
    await expect(treasury.connect(alice).deposit({ value: ethers.parseEther("0.0005") }))
      .to.be.revertedWith("Deposit too small (min 0.001 ETH)");
  });

  it("lets members withdraw ETH by burning tokens", async function () {
    const { treasury, alice } = await deployAll();
    await treasury.connect(alice).deposit({ value: ETH_PER_TOKEN * 10n });
    const balBefore = await ethers.provider.getBalance(alice.address);
    const tx = await treasury.connect(alice).withdraw(5n);
    const receipt = await tx.wait();
    const gasUsed = receipt.gasUsed * receipt.gasPrice;
    const balAfter = await ethers.provider.getBalance(alice.address);
    expect(balAfter).to.be.closeTo(balBefore + ETH_PER_TOKEN * 5n, gasUsed);
  });

  it("reverts withdraw when insufficient tokens", async function () {
    const { treasury, alice } = await deployAll();
    await treasury.connect(alice).deposit({ value: ETH_PER_TOKEN * 2n });
    await expect(treasury.connect(alice).withdraw(10n))
      .to.be.revertedWithCustomError(treasury, "InsufficientTokens");
  });

  it("reverts release from non-governance address", async function () {
    const { treasury, alice, recipient } = await deployAll();
    await expect(treasury.connect(alice).release(recipient.address, 1n))
      .to.be.revertedWithCustomError(treasury, "OnlyGovernance");
  });

  it("returns correct treasury balance", async function () {
    const { treasury, alice, bob } = await deployAll();
    expect(await treasury.balance()).to.equal(0n);

    await treasury.connect(alice).deposit({ value: ETH_PER_TOKEN * 10n });
    expect(await treasury.balance()).to.equal(ETH_PER_TOKEN * 10n);

    await treasury.connect(bob).deposit({ value: ETH_PER_TOKEN * 5n });
    expect(await treasury.balance()).to.equal(ETH_PER_TOKEN * 15n);

    await treasury.connect(alice).withdraw(5n);
    expect(await treasury.balance()).to.equal(ETH_PER_TOKEN * 10n);
  });
});

// ─── Governance — voting power ────────────────────────────────────────────────

describe("Governance – quadratic voting power", function () {
  it("sqrt(0) = 0", async function () {
    const { governance } = await deployAll();
    expect(await governance.sqrt(0n)).to.equal(0n);
  });
  it("sqrt(1) = 1", async function () {
    const { governance } = await deployAll();
    expect(await governance.sqrt(1n)).to.equal(1n);
  });
  it("sqrt(100) = 10", async function () {
    const { governance } = await deployAll();
    expect(await governance.sqrt(100n)).to.equal(10n);
  });
  it("sqrt(99) = 9 (floor)", async function () {
    const { governance } = await deployAll();
    expect(await governance.sqrt(99n)).to.equal(9n);
  });
  it("votingPower reflects sqrt(balance)", async function () {
    const { governance, treasury, alice } = await deployAll();
    await treasury.connect(alice).deposit({ value: ETH_PER_TOKEN * 25n });
    expect(await governance.votingPower(alice.address)).to.equal(5n);
  });
});

// ─── Governance — propose ─────────────────────────────────────────────────────

describe("Governance – propose", function () {
  it("allows token holders to create proposals", async function () {
    const { governance, treasury, alice, recipient } = await deployAll();
    await treasury.connect(alice).deposit({ value: ETH_PER_TOKEN });
    await expect(
      governance.connect(alice).propose(recipient.address, ethers.parseEther("0.001"), "Grant")
    ).to.emit(governance, "ProposalCreated");
  });

  it("rejects proposals from non-token-holders", async function () {
    const { governance, alice, recipient } = await deployAll();
    await expect(
      governance.connect(alice).propose(recipient.address, 1n, "Unauthorized")
    ).to.be.revertedWithCustomError(governance, "NotTokenHolder");
  });

  it("rejects proposals with zero amount", async function () {
    const { governance, treasury, alice, recipient } = await deployAll();
    await treasury.connect(alice).deposit({ value: ETH_PER_TOKEN });
    await expect(
      governance.connect(alice).propose(recipient.address, 0n, "Zero amount")
    ).to.be.revertedWith("Amount must be > 0");
  });

  it("rejects proposals with empty description", async function () {
    const { governance, treasury, alice, recipient } = await deployAll();
    await treasury.connect(alice).deposit({ value: ETH_PER_TOKEN });
    await expect(
      governance.connect(alice).propose(recipient.address, 1n, "")
    ).to.be.revertedWith("Description required");
  });
});

// ─── Governance — voting ──────────────────────────────────────────────────────

describe("Governance – voting", function () {
  async function setupProposal() {
    const ctx = await deployAll();
    const { governance, treasury, alice, bob, carol, recipient } = ctx;
    await treasury.connect(alice).deposit({ value: ETH_PER_TOKEN * 4n });
    await treasury.connect(bob  ).deposit({ value: ETH_PER_TOKEN * 9n });
    await treasury.connect(carol).deposit({ value: ETH_PER_TOKEN     });
    const tx = await governance.connect(alice).propose(
      recipient.address, ethers.parseEther("0.001"), "Test proposal"
    );
    const receipt = await tx.wait();
    const event = receipt.logs.find(l => l.fragment?.name === "ProposalCreated");
    const proposalId = event.args.id;
    return { ...ctx, proposalId };
  }

  it("records FOR votes with quadratic power", async function () {
    const { governance, alice, proposalId } = await setupProposal();
    await governance.connect(alice).vote(proposalId, true);
    const [,,,,,,forVotes] = await governance.getProposal(proposalId);
    expect(forVotes).to.equal(2n); // sqrt(4) = 2
  });

  it("records AGAINST votes with quadratic power", async function () {
    const { governance, bob, proposalId } = await setupProposal();
    await governance.connect(bob).vote(proposalId, false);
    const [,,,,,,,againstVotes] = await governance.getProposal(proposalId);
    expect(againstVotes).to.equal(3n); // sqrt(9) = 3
  });

  it("prevents double voting", async function () {
    const { governance, alice, proposalId } = await setupProposal();
    await governance.connect(alice).vote(proposalId, true);
    await expect(governance.connect(alice).vote(proposalId, true))
      .to.be.revertedWithCustomError(governance, "AlreadyVoted");
  });

  it("prevents voting after deadline", async function () {
    const { governance, alice, proposalId } = await setupProposal();
    await time.increase(VOTING_PERIOD + 1);
    await expect(governance.connect(alice).vote(proposalId, true))
      .to.be.revertedWithCustomError(governance, "VotingClosed");
  });
});

// ─── Governance — full lifecycle ──────────────────────────────────────────────

describe("Governance – full lifecycle (propose → vote → queue → execute)", function () {
  it("executes a passing proposal after timelock", async function () {
    const { governance, treasury, alice, bob, recipient } = await deployAll();

    await treasury.connect(alice).deposit({ value: ETH_PER_TOKEN * 9n }); // power 3
    await treasury.connect(bob  ).deposit({ value: ETH_PER_TOKEN * 4n }); // power 2

    const amount = ETH_PER_TOKEN * 2n;
    const tx = await governance.connect(alice).propose(recipient.address, amount, "Pay developer");
    const receipt = await tx.wait();
    const proposalId = receipt.logs.find(l => l.fragment?.name === "ProposalCreated").args.id;

    await governance.connect(alice).vote(proposalId, true);
    await governance.connect(bob  ).vote(proposalId, true);
    await time.increase(VOTING_PERIOD + 1);

    await expect(governance.queue(proposalId)).to.emit(governance, "ProposalQueued");
    await expect(governance.execute(proposalId))
      .to.be.revertedWithCustomError(governance, "TimelockNotExpired");

    await time.increase(TIMELOCK_DELAY + 1);

    const balBefore = await ethers.provider.getBalance(recipient.address);
    await expect(governance.execute(proposalId)).to.emit(governance, "ProposalExecuted");
    const balAfter = await ethers.provider.getBalance(recipient.address);
    expect(balAfter - balBefore).to.equal(amount);
  });

  it("defeats a proposal where AGAINST > FOR", async function () {
    const { governance, treasury, alice, bob, recipient } = await deployAll();
    await treasury.connect(alice).deposit({ value: ETH_PER_TOKEN });
    await treasury.connect(bob  ).deposit({ value: ETH_PER_TOKEN * 9n });

    const tx = await governance.connect(alice).propose(recipient.address, 1n, "Bad proposal");
    const receipt = await tx.wait();
    const proposalId = receipt.logs.find(l => l.fragment?.name === "ProposalCreated").args.id;

    await governance.connect(alice).vote(proposalId, true);  // power 1
    await governance.connect(bob  ).vote(proposalId, false); // power 3
    await time.increase(VOTING_PERIOD + 1);

    await expect(governance.queue(proposalId))
      .to.be.revertedWithCustomError(governance, "ProposalDefeated");
  });

  it("cannot execute a proposal twice", async function () {
    const { governance, treasury, alice, recipient } = await deployAll();
    await treasury.connect(alice).deposit({ value: ETH_PER_TOKEN * 9n });

    const tx = await governance.connect(alice).propose(
      recipient.address, ETH_PER_TOKEN, "Double execute test"
    );
    const receipt = await tx.wait();
    const proposalId = receipt.logs.find(l => l.fragment?.name === "ProposalCreated").args.id;

    await governance.connect(alice).vote(proposalId, true);
    await time.increase(VOTING_PERIOD + 1);
    await governance.queue(proposalId);
    await time.increase(TIMELOCK_DELAY + 1);
    await governance.execute(proposalId);

    await expect(governance.execute(proposalId))
      .to.be.revertedWithCustomError(governance, "AlreadyExecuted");
  });

  it("expires after execution window passes", async function () {
    const { governance, treasury, alice, recipient } = await deployAll();
    await treasury.connect(alice).deposit({ value: ETH_PER_TOKEN * 9n });

    const tx = await governance.connect(alice).propose(
      recipient.address, ETH_PER_TOKEN, "Stale proposal"
    );
    const receipt = await tx.wait();
    const proposalId = receipt.logs.find(l => l.fragment?.name === "ProposalCreated").args.id;

    await governance.connect(alice).vote(proposalId, true);
    await time.increase(VOTING_PERIOD + 1);
    await governance.queue(proposalId);
    await time.increase(TIMELOCK_DELAY + EXECUTION_WINDOW + 1);

    await expect(governance.execute(proposalId))
      .to.be.revertedWithCustomError(governance, "ExecutionWindowPassed");
  });

  it("quadratic voting: coalition of small holders beats a whale", async function () {
    // Whale: 100 tokens → sqrt(100) = 10 votes
    // 9 coalition members × 4 tokens each → 9 × sqrt(4) = 9 × 2 = 18 votes
    // Coalition wins despite whale having 100 tokens vs 36 total coalition tokens
    const { governance, treasury, recipient } = await deployAll();
    const signers = await ethers.getSigners();

    const whale     = signers[1];
    const coalition = signers.slice(2, 11); // 9 members — safely within Hardhat's 20 accounts

    await treasury.connect(whale).deposit({ value: ETH_PER_TOKEN * 100n }); // power 10
    for (const member of coalition) {
      await treasury.connect(member).deposit({ value: ETH_PER_TOKEN * 4n }); // power 2 each
    }

    const tx = await governance.connect(coalition[0]).propose(
      recipient.address, ETH_PER_TOKEN, "Coalition proposal"
    );
    const receipt = await tx.wait();
    const proposalId = receipt.logs.find(l => l.fragment?.name === "ProposalCreated").args.id;

    await governance.connect(whale).vote(proposalId, false); // 10 against
    for (const member of coalition) {
      await governance.connect(member).vote(proposalId, true); // 2 each = 18 total
    }

    const [,,,,,,forVotes, againstVotes] = await governance.getProposal(proposalId);
    expect(forVotes).to.equal(18n);    // 9 × sqrt(4)
    expect(againstVotes).to.equal(10n); // sqrt(100)
    expect(forVotes).to.be.gt(againstVotes); // coalition wins
  });

  it("returns Expired state when execution window passes", async function () {
    const { governance, treasury, alice, recipient } = await deployAll();
    await treasury.connect(alice).deposit({ value: ETH_PER_TOKEN * 9n });

    const tx = await governance.connect(alice).propose(
      recipient.address, ETH_PER_TOKEN, "Test expired state"
    );
    const receipt = await tx.wait();
    const proposalId = receipt.logs.find(l => l.fragment?.name === "ProposalCreated").args.id;

    await governance.connect(alice).vote(proposalId, true);
    await time.increase(VOTING_PERIOD + 1);
    await governance.queue(proposalId);
    await time.increase(TIMELOCK_DELAY + EXECUTION_WINDOW + 1);

    expect(await governance.state(proposalId)).to.equal(4); // Expired
  });

  it("returns Queued state when ready to execute", async function () {
    const { governance, treasury, alice, recipient } = await deployAll();
    await treasury.connect(alice).deposit({ value: ETH_PER_TOKEN * 9n });

    const tx = await governance.connect(alice).propose(
      recipient.address, ETH_PER_TOKEN, "Test queued state"
    );
    const receipt = await tx.wait();
    const proposalId = receipt.logs.find(l => l.fragment?.name === "ProposalCreated").args.id;

    await governance.connect(alice).vote(proposalId, true);
    await time.increase(VOTING_PERIOD + 1);
    await governance.queue(proposalId);
    await time.increase(TIMELOCK_DELAY + 1);

    expect(await governance.state(proposalId)).to.equal(2); // Queued (ready to execute)
  });

  it("checks hasVoted returns correct status", async function () {
    const { governance, treasury, alice, bob, recipient } = await deployAll();
    await treasury.connect(alice).deposit({ value: ETH_PER_TOKEN * 4n });
    await treasury.connect(bob).deposit({ value: ETH_PER_TOKEN * 4n });

    const tx = await governance.connect(alice).propose(
      recipient.address, ETH_PER_TOKEN, "Test hasVoted"
    );
    const receipt = await tx.wait();
    const proposalId = receipt.logs.find(l => l.fragment?.name === "ProposalCreated").args.id;

    expect(await governance.hasVoted(proposalId, alice.address)).to.equal(false);
    await governance.connect(alice).vote(proposalId, true);
    expect(await governance.hasVoted(proposalId, alice.address)).to.equal(true);
    expect(await governance.hasVoted(proposalId, bob.address)).to.equal(false);
  });
});

// ─── Treasury – missing branch coverage ───────────────────────────────────────

describe("Treasury – additional branch coverage", function () {
  it("reverts on zero withdraw", async function () {
    const { treasury } = await deployAll();
    await expect(treasury.withdraw(0n))
      .to.be.revertedWithCustomError(treasury, "ZeroWithdraw");
  });

  it("reverts when initialize called twice", async function () {
    const { treasury, token } = await deployAll();
    await expect(treasury.initialize(await token.getAddress()))
      .to.be.revertedWith("Already initialized");
  });

  it("reverts when setGovernance called twice", async function () {
    const { treasury, governance } = await deployAll();
    await expect(treasury.setGovernance(await governance.getAddress()))
      .to.be.revertedWith("Already set");
  });

  it("reverts when non-admin calls initialize", async function () {
    const { alice } = await deployAll();
    const Treasury = await ethers.getContractFactory("Treasury");
    const fresh = await Treasury.deploy();
    await expect(fresh.connect(alice).initialize(alice.address))
      .to.be.revertedWith("OnlyAdmin");
  });

  it("reverts when non-admin calls setGovernance", async function () {
    const { alice } = await deployAll();
    const Treasury = await ethers.getContractFactory("Treasury");
    const fresh = await Treasury.deploy();
    await expect(fresh.connect(alice).setGovernance(alice.address))
      .to.be.revertedWith("OnlyAdmin");
  });
});

// ─── Governance – missing branch coverage ─────────────────────────────────────

describe("Governance – additional branch coverage", function () {
  it("rejects proposal with zero address recipient", async function () {
    const { governance, treasury, alice } = await deployAll();
    await treasury.connect(alice).deposit({ value: ETH_PER_TOKEN });
    await expect(
      governance.connect(alice).propose(ethers.ZeroAddress, 1n, "Bad recipient")
    ).to.be.revertedWith("Invalid recipient");
  });

  it("state() returns Active while voting is open", async function () {
    const { governance, treasury, alice, recipient } = await deployAll();
    await treasury.connect(alice).deposit({ value: ETH_PER_TOKEN });
    const tx = await governance.connect(alice).propose(recipient.address, 1n, "Active test");
    const receipt = await tx.wait();
    const id = receipt.logs.find(l => l.fragment?.name === "ProposalCreated").args.id;
    expect(await governance.state(id)).to.equal(0); // Active
  });

  it("state() returns Defeated when quorum not met", async function () {
    const { governance, treasury, alice, recipient } = await deployAll();
    await treasury.connect(alice).deposit({ value: ETH_PER_TOKEN }); // 1 token → power 1
    const tx = await governance.connect(alice).propose(recipient.address, 1n, "Quorum test");
    const receipt = await tx.wait();
    const id = receipt.logs.find(l => l.fragment?.name === "ProposalCreated").args.id;
    await governance.connect(alice).vote(id, true); // 1 vote < QUORUM_VOTES(3)
    await time.increase(VOTING_PERIOD + 1);
    expect(await governance.state(id)).to.equal(1); // Defeated
  });

  it("state() returns Queued when passed but queue() not yet called", async function () {
    const { governance, treasury, alice, recipient } = await deployAll();
    await treasury.connect(alice).deposit({ value: ETH_PER_TOKEN * 9n }); // power 3
    const tx = await governance.connect(alice).propose(recipient.address, 1n, "Pre-queue test");
    const receipt = await tx.wait();
    const id = receipt.logs.find(l => l.fragment?.name === "ProposalCreated").args.id;
    await governance.connect(alice).vote(id, true);
    await time.increase(VOTING_PERIOD + 1);
    expect(await governance.state(id)).to.equal(2); // Queued (executionTime == 0)
  });

  it("state() returns Queued while timelock is ticking", async function () {
    const { governance, treasury, alice, recipient } = await deployAll();
    await treasury.connect(alice).deposit({ value: ETH_PER_TOKEN * 9n });
    const tx = await governance.connect(alice).propose(recipient.address, 1n, "Timelock test");
    const receipt = await tx.wait();
    const id = receipt.logs.find(l => l.fragment?.name === "ProposalCreated").args.id;
    await governance.connect(alice).vote(id, true);
    await time.increase(VOTING_PERIOD + 1);
    await governance.queue(id);
    // Timelock not yet elapsed
    expect(await governance.state(id)).to.equal(2); // Queued
  });

  it("state() returns Executed after execution", async function () {
    const { governance, treasury, alice, recipient } = await deployAll();
    await treasury.connect(alice).deposit({ value: ETH_PER_TOKEN * 9n });
    const amount = ETH_PER_TOKEN;
    const tx = await governance.connect(alice).propose(recipient.address, amount, "Exec state test");
    const receipt = await tx.wait();
    const id = receipt.logs.find(l => l.fragment?.name === "ProposalCreated").args.id;
    await governance.connect(alice).vote(id, true);
    await time.increase(VOTING_PERIOD + 1);
    await governance.queue(id);
    await time.increase(TIMELOCK_DELAY + 1);
    await governance.execute(id);
    expect(await governance.state(id)).to.equal(3); // Executed
  });

  it("queue() reverts while voting is still open", async function () {
    const { governance, treasury, alice, recipient } = await deployAll();
    await treasury.connect(alice).deposit({ value: ETH_PER_TOKEN * 9n });
    const tx = await governance.connect(alice).propose(recipient.address, 1n, "Early queue");
    const receipt = await tx.wait();
    const id = receipt.logs.find(l => l.fragment?.name === "ProposalCreated").args.id;
    await expect(governance.queue(id))
      .to.be.revertedWithCustomError(governance, "VotingStillOpen");
  });

  it("queue() reverts when called a second time", async function () {
    const { governance, treasury, alice, recipient } = await deployAll();
    await treasury.connect(alice).deposit({ value: ETH_PER_TOKEN * 9n });
    const tx = await governance.connect(alice).propose(recipient.address, 1n, "Double queue");
    const receipt = await tx.wait();
    const id = receipt.logs.find(l => l.fragment?.name === "ProposalCreated").args.id;
    await governance.connect(alice).vote(id, true);
    await time.increase(VOTING_PERIOD + 1);
    await governance.queue(id);
    await expect(governance.queue(id))
      .to.be.revertedWith("Already queued");
  });

  it("execute() reverts when proposal has not been queued", async function () {
    const { governance, treasury, alice, recipient } = await deployAll();
    await treasury.connect(alice).deposit({ value: ETH_PER_TOKEN * 9n });
    const tx = await governance.connect(alice).propose(recipient.address, 1n, "Not queued");
    const receipt = await tx.wait();
    const id = receipt.logs.find(l => l.fragment?.name === "ProposalCreated").args.id;
    await governance.connect(alice).vote(id, true);
    await time.increase(VOTING_PERIOD + 1);
    // skip queue() — go straight to execute()
    await expect(governance.execute(id))
      .to.be.revertedWithCustomError(governance, "NotQueued");
  });
});
