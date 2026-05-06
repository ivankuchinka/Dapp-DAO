// ─── UPDATE THESE AFTER DEPLOYMENT ───────────────────────────────────────────
const CONFIG = {
  network: {
    chainId: "0xaa36a7", // Sepolia = 11155111
    name: "Sepolia",
    rpcUrl: "https://rpc.sepolia.org",
    explorerUrl: "https://sepolia.etherscan.io",
  },
  contracts: {
    treasury:   "0x0000000000000000000000000000000000000000", // TODO: replace after deploy
    token:      "0x0000000000000000000000000000000000000000", // TODO: replace after deploy
    governance: "0x0000000000000000000000000000000000000000", // TODO: replace after deploy
  },
};

// ─── ABIs (trimmed to used functions) ────────────────────────────────────────
const TREASURY_ABI = [
  "function deposit() payable",
  "function withdraw(uint256 tokenAmount)",
  "function balance() view returns (uint256)",
  "function ETH_PER_TOKEN() view returns (uint256)",
];

const TOKEN_ABI = [
  "function balanceOf(address) view returns (uint256)",
  "function totalSupply() view returns (uint256)",
];

const GOVERNANCE_ABI = [
  "function proposalCount() view returns (uint256)",
  "function propose(address recipient, uint256 amount, string description) returns (uint256)",
  "function vote(uint256 proposalId, bool support)",
  "function queue(uint256 proposalId)",
  "function execute(uint256 proposalId)",
  "function getProposal(uint256 id) view returns (address proposer, address recipient, uint256 amount, string description, uint256 votingDeadline, uint256 executionTime, uint256 forVotes, uint256 againstVotes, bool executed, bool cancelled)",
  "function hasVoted(uint256 proposalId, address voter) view returns (bool)",
  "function votingPower(address account) view returns (uint256)",
  "function state(uint256 id) view returns (uint8)",
  "function VOTING_PERIOD() view returns (uint256)",
  "function TIMELOCK_DELAY() view returns (uint256)",
  "function QUORUM_VOTES() view returns (uint256)",
  "event ProposalCreated(uint256 indexed id, address indexed proposer, address recipient, uint256 amount, string description, uint256 votingDeadline)",
  "event VoteCast(uint256 indexed proposalId, address indexed voter, bool support, uint256 votingPower, uint256 tokenBalance)",
  "event ProposalQueued(uint256 indexed id, uint256 executionTime)",
  "event ProposalExecuted(uint256 indexed id)",
];
