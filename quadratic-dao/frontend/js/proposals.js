// ─── Proposal state labels ────────────────────────────────────────────────────
const STATES       = ["Active", "Defeated", "Queued", "Executed", "Expired"];
const STATE_BADGES = ["badge-active", "badge-defeated", "badge-queued", "badge-executed", "badge-expired"];
const STATE_EMOJIS = ["🟣", "🔴", "🟡", "🟢", "⚫"];

// ─── Load all proposals ───────────────────────────────────────────────────────
async function loadProposals() {
  if (!governanceContract) {
    document.getElementById("proposalsList").innerHTML =
      '<div class="empty">Connect wallet to load proposals</div>';
    return;
  }
  const count = Number(await governanceContract.proposalCount());
  if (count === 0) {
    document.getElementById("proposalsList").innerHTML =
      '<div class="empty">No proposals yet — create the first one!</div>';
    return;
  }
  const list = document.getElementById("proposalsList");
  list.innerHTML = '<div class="empty" style="padding:16px">Loading…</div>';

  const cards = [];
  for (let i = count; i >= 1; i--) {
    cards.push(await renderProposal(i));
  }
  list.innerHTML = cards.join("");
}

// ─── Render a single proposal card ───────────────────────────────────────────
async function renderProposal(id) {
  const [
    proposer, recipient, amount, description,
    votingDeadline, executionTime,
    forVotes, againstVotes, executed, cancelled
  ] = await governanceContract.getProposal(id);

  const stateIdx = Number(await governanceContract.state(id));
  const voted    = userAddress ? await governanceContract.hasVoted(id, userAddress) : false;

  const totalVotes = Number(forVotes) + Number(againstVotes);
  const forPct     = totalVotes > 0 ? Math.round(Number(forVotes) / totalVotes * 100) : 50;

  const now      = Math.floor(Date.now() / 1000);
  const deadline = Number(votingDeadline);
  const timeLeft = deadline - now;
  const timeStr  = timeLeft > 0
    ? `Voting ends in ${fmtTime(timeLeft)}`
    : `Voting ended ${fmtTime(-timeLeft)} ago`;

  const canVote    = stateIdx === 0 && !voted && userAddress;
  const isQueued   = stateIdx === 2;
  const canExecute = isQueued && executionTime > 0 && now >= Number(executionTime);

  return `
<div class="proposal-card">
  <div class="proposal-header">
    <div>
      <div class="proposal-id">#${id} · by ${proposer.slice(0, 8)}…</div>
      <div class="proposal-desc">${escHtml(description)}</div>
    </div>
    <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px;">
      <span class="badge ${STATE_BADGES[stateIdx]}">${STATE_EMOJIS[stateIdx]} ${STATES[stateIdx]}</span>
      <span class="proposal-amount">${parseFloat(ethers.formatEther(amount)).toFixed(4)} ETH</span>
    </div>
  </div>

  <div class="addr">→ ${recipient}</div>

  <div class="vote-bar-wrap" style="margin-top:12px;">
    <div class="vote-bar">
      <div class="vote-bar-fill" style="width:${forPct}%"></div>
    </div>
    <div class="vote-counts">
      <span style="color:var(--green)">FOR ${forVotes} votes</span>
      <span style="color:var(--muted);font-size:0.65rem">${timeStr}</span>
      <span style="color:var(--red)">AGAINST ${againstVotes} votes</span>
    </div>
  </div>

  <div class="proposal-footer">
    ${canVote ? `
      <button class="btn btn-green" onclick="doVote(${id}, true)">👍 Vote FOR</button>
      <button class="btn btn-red"   onclick="doVote(${id}, false)">👎 Vote AGAINST</button>
    ` : ""}
    ${voted ? `<span class="addr">✓ You voted</span>` : ""}
    ${isQueued && !canExecute ? `<button class="btn btn-outline" disabled style="opacity:.5">⏳ Timelock in progress</button>` : ""}
    ${isQueued && canExecute  ? `<button class="btn btn-green" onclick="doExecute(${id})">⚡ Execute</button>` : ""}
    ${stateIdx === 0 && deadline < now ? `<button class="btn btn-outline" onclick="doQueue(${id})">🔒 Queue Proposal</button>` : ""}
  </div>
</div>`;
}

// ─── Utilities ────────────────────────────────────────────────────────────────
let toastTimer;
function toast(msg, type = "info") {
  const el = document.getElementById("toast");
  el.className = `show ${type}`;
  el.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 5000);
}

function fmtTime(s) {
  if (s < 60)    return `${s}s`;
  if (s < 3600)  return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

function escHtml(s) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
