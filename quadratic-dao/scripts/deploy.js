const hre = require("hardhat");

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  console.log("Deploying with:", deployer.address);
  console.log("Balance:", hre.ethers.formatEther(await hre.ethers.provider.getBalance(deployer.address)), "ETH\n");

  // 1. Deploy Treasury (no args needed now)
  const Treasury = await hre.ethers.getContractFactory("Treasury");
  const treasury = await Treasury.deploy();
  await treasury.waitForDeployment();
  const treasuryAddr = await treasury.getAddress();
  console.log("Treasury deployed to:", treasuryAddr);

  // 2. Deploy GovernanceToken (needs treasury address)
  const GovernanceToken = await hre.ethers.getContractFactory("GovernanceToken");
  const token = await GovernanceToken.deploy(treasuryAddr);
  await token.waitForDeployment();
  const tokenAddr = await token.getAddress();
  console.log("GovernanceToken deployed to:", tokenAddr);

  // 3. Initialize Treasury with token
  await (await treasury.initialize(tokenAddr)).wait();
  console.log("Treasury initialized with token");

  // 4. Deploy Governance
  const Governance = await hre.ethers.getContractFactory("Governance");
  const governance = await Governance.deploy(tokenAddr, treasuryAddr);
  await governance.waitForDeployment();
  const governanceAddr = await governance.getAddress();
  console.log("Governance deployed to:", governanceAddr);

  // 5. Wire Governance into Treasury
  await (await treasury.setGovernance(governanceAddr)).wait();
  console.log("Treasury governance set to Governance contract");

  console.log("\n✅ Deployment complete!");
  console.log("─────────────────────────────────────────────");
  console.log("Network:         ", hre.network.name);
  console.log("Treasury:        ", treasuryAddr);
  console.log("GovernanceToken: ", tokenAddr);
  console.log("Governance:      ", governanceAddr);
  console.log("─────────────────────────────────────────────");
  console.log("\nVerify commands:");
  console.log(`npx hardhat verify --network ${hre.network.name} ${treasuryAddr}`);
  console.log(`npx hardhat verify --network ${hre.network.name} ${tokenAddr} "${treasuryAddr}"`);
  console.log(`npx hardhat verify --network ${hre.network.name} ${governanceAddr} "${tokenAddr}" "${treasuryAddr}"`);
  console.log("\nUpdate frontend/config.js with these addresses!");
}

main().catch((err) => { console.error(err); process.exit(1); });