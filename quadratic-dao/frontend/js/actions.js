// ─── Deposit ──────────────────────────────────────────────────────────────────
async function doDeposit() {
  if (!signer) { toast("Connect wallet first", "error"); return; }
  const eth = parseFloat(document.getElementById("depositAmt").value);
  if (!eth || eth < 0.001) { toast("Minimum deposit: 0.001 ETH", "error"); return; }
  try {
    toast("Confirm transaction in MetaMask…", "pending");
    const tx = await treasuryContract.deposit({ value: ethers.parseEther(eth.toString()) });
    toast("Transaction sent, waiting…", "pending");
    await tx.wait();
    toast(`Deposited ${eth} ETH ✓`, "success");
    await refreshStats();
  } catch (e) {
    if (e.code === 4001 || e.code === "ACTION_REJECTED") {
      toast("Transaction rejected", "error");
    } else {
      toast(e.reason || e.message || "Transaction failed", "error");
    }
  }
}

// ─── Withdraw ─────────────────────────────────────────────────────────────────
async function doWithdraw() {
  if (!signer) { toast("Connect wallet first", "error"); return; }
  const amt = parseInt(document.getElementById("withdrawAmt").value);
  if (!amt || amt < 1) { toast("Enter a valid token amount", "error"); return; }
  try {
    toast("Confirm transaction in MetaMask…", "pending");
    const tx = await treasuryContract.withdraw(BigInt(amt));
    toast("Withdrawing…", "pending");
    await tx.wait();
    toast(`Withdrew ${amt * 0.001} ETH ✓`, "success");
    await refreshStats();
  } catch (e) {
    if (e.code === 4001 || e.code === "ACTION_REJECTED") {
      toast("Transaction rejected", "error");
    } else {
      toast(e.reason || e.message || "Withdraw failed", "error");
    }
  }
}

// ─── Propose ──────────────────────────────────────────────────────────────────
async function doPropose() {
  if (!signer) { toast("Connect wallet first", "error"); return; }
  const recipient = document.getElementById("propRecipient").value.trim();
  const amountETH = document.getElementById("propAmount").value.trim();
  const desc      = document.getElementById("propDesc").value.trim();
  if (!ethers.isAddress(recipient)) { toast("Invalid recipient address", "error"); return; }
  if (!amountETH || parseFloat(amountETH) <= 0) { toast("Amount must be > 0", "error"); return; }
  if (!desc) { toast("Description is required", "error"); return; }
  try {
    const amountWei = ethers.parseEther(amountETH);
    toast("Confirm transaction in MetaMask…", "pending");
    const tx = await governanceContract.propose(recipient, amountWei, desc);
    toast("Proposal submitting…", "pending");
    await tx.wait();
    toast("Proposal created ✓", "success");
    document.getElementById("propRecipient").value = "";
    document.getElementById("propAmount").value    = "";
    document.getElementById("propDesc").value      = "";
    await refreshStats();
    await loadProposals();
  } catch (e) {
    if (e.code === 4001) {
      toast("Transaction rejected", "error");
    } else {
      toast(e.reason || e.message || "Proposal failed", "error");
    }
  }
}

// ─── Vote ─────────────────────────────────────────────────────────────────────
async function doVote(id, support) {
  try {
    toast("Confirm vote in MetaMask…", "pending");
    const tx = await governanceContract.vote(id, support);
    toast("Vote casting…", "pending");
    await tx.wait();
    toast(`Voted ${support ? "FOR" : "AGAINST"} ✓`, "success");
    await loadProposals();
    await refreshStats();
  } catch (e) {
    if (e.code === 4001 || e.code === "ACTION_REJECTED") {
      toast("Transaction rejected", "error");
    } else {
      toast(e.reason || e.message || "Vote failed", "error");
    }
  }
}

// ─── Queue ────────────────────────────────────────────────────────────────────
async function doQueue(id) {
  try {
    toast("Queueing proposal…", "pending");
    const tx = await governanceContract.queue(id);
    await tx.wait();
    toast("Proposal queued ✓", "success");
    await loadProposals();
  } catch (e) {
    if (e.code === 4001 || e.code === "ACTION_REJECTED") {
      toast("Transaction rejected", "error");
    } else {
      toast(e.reason || e.message || "Queue failed", "error");
    }
  }
}

// ─── Execute ──────────────────────────────────────────────────────────────────
async function doExecute(id) {
  try {
    toast("Executing proposal…", "pending");
    const tx = await governanceContract.execute(id);
    await tx.wait();
    toast("Proposal executed — ETH sent ✓", "success");
    await loadProposals();
    await refreshStats();
  } catch (e) {
    if (e.code === 4001 || e.code === "ACTION_REJECTED") {
      toast("Transaction rejected", "error");
    } else {
      toast(e.reason || e.message || "Execution failed", "error");
    }
  }
}
