// ─── Global state ─────────────────────────────────────────────────────────────
let provider, signer, userAddress;
let treasuryContract, tokenContract, governanceContract;

// ─── Wallet connect ───────────────────────────────────────────────────────────
document.getElementById("connectBtn").addEventListener("click", async () => {
  if (!window.ethereum) {
    toast("MetaMask not found — please install it.", "error"); return;
  }
  try {
    await window.ethereum.request({ method: "eth_requestAccounts" });
    await initContracts();
  } catch (e) {
    toast(e.message || "Connection rejected", "error");
  }
});

async function initContracts() {
  provider    = new ethers.BrowserProvider(window.ethereum);
  signer      = await provider.getSigner();
  userAddress = await signer.getAddress();

  const network = await provider.getNetwork();
  if ("0x" + network.chainId.toString(16) !== CONFIG.network.chainId) {
    toast(`Please switch to ${CONFIG.network.name}`, "error");
    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: CONFIG.network.chainId }],
      });
    } catch {}
    return;
  }

  treasuryContract   = new ethers.Contract(CONFIG.contracts.treasury,   TREASURY_ABI,   signer);
  tokenContract      = new ethers.Contract(CONFIG.contracts.token,      TOKEN_ABI,      signer);
  governanceContract = new ethers.Contract(CONFIG.contracts.governance, GOVERNANCE_ABI, signer);

  const btn = document.getElementById("connectBtn");
  btn.classList.add("connected");
  document.getElementById("connectLabel").textContent =
    userAddress.slice(0, 6) + "…" + userAddress.slice(-4);

  await refreshStats();
  await loadProposals();
  toast("Wallet connected ✓", "success");
}

// ─── Stats refresh ────────────────────────────────────────────────────────────
async function refreshStats() {
  if (!provider) return;
  try {
    const [bal, tokens, count, power] = await Promise.all([
      treasuryContract.balance(),
      tokenContract.balanceOf(userAddress),
      governanceContract.proposalCount(),
      governanceContract.votingPower(userAddress),
    ]);
    document.getElementById("treasuryBalance").textContent =
      parseFloat(ethers.formatEther(bal)).toFixed(4) + " ETH";
    document.getElementById("myTokens").textContent = tokens.toString();
    document.getElementById("myPower").textContent  = power.toString();
    document.getElementById("proposalCount").textContent = count.toString();
  } catch (e) {
    console.error("Stats error:", e);
  }
}

// ─── Auto-connect if wallet already approved ──────────────────────────────────
window.addEventListener("load", async () => {
  if (window.ethereum) {
    const accounts = await window.ethereum.request({ method: "eth_accounts" });
    if (accounts.length) initContracts();
    window.ethereum.on("accountsChanged", () => location.reload());
    window.ethereum.on("chainChanged",    () => location.reload());
  }
});
