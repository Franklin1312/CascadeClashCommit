#!/usr/bin/env node
// Cross-platform wrapper around `forge script` (no bash needed on Windows).
// Usage: node scripts/forge-script.mjs <Deploy|Seed|Scenario> [anvil|sepolia]
// Chain defaults to $CHAIN from the root .env (or "anvil").
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { loadRootEnv, root } from "./load-env.mjs";

loadRootEnv();

// Extra flags after the chain pass straight to forge, e.g. `pnpm deploy:sepolia --resume` (verify later).
const [name, chainArg, ...extra] = process.argv.slice(2);
if (!name) {
  console.error("usage: node scripts/forge-script.mjs <Deploy|Seed|Scenario> [anvil|sepolia]");
  process.exit(1);
}
const chain = chainArg ?? process.env.CHAIN ?? "anvil";
if (!["anvil", "sepolia"].includes(chain)) {
  console.error(`unknown chain "${chain}" (expected anvil|sepolia)`);
  process.exit(1);
}

const scriptPath = join(root, "contracts", "script", `${name}.s.sol`);
if (!existsSync(scriptPath)) {
  console.error(`contracts/script/${name}.s.sol does not exist yet (built in Phase 2).`);
  process.exit(1);
}

const rpc = chain === "sepolia" ? process.env.SEPOLIA_RPC_URL : process.env.ANVIL_RPC_URL ?? "http://127.0.0.1:8545";
if (!rpc || rpc.includes("<")) {
  console.error("SEPOLIA_RPC_URL is not set in .env (or still has the placeholder)");
  process.exit(1);
}

// --slow: wait for each receipt before sending the next tx. Scripts mix senders whose txs depend on each
// other (e.g. registerProject by the deployer, then addDependency by a maintainer), which must not reorder.
const args = ["script", `script/${name}.s.sol:${name}`, "--rpc-url", rpc, "--broadcast", "--slow", "-vv"];

// Sepolia deploys are verified on Etherscan. VERIFY=false skips it (verify later; see docs/RUNBOOK.md).
if (chain === "sepolia" && name === "Deploy" && process.env.VERIFY !== "false") {
  const key = process.env.ETHERSCAN_API_KEY ?? "";
  if (!key || key.startsWith("<")) {
    console.error("ETHERSCAN_API_KEY is not set: needed for --verify. Set it in .env, or run with VERIFY=false.");
    process.exit(1);
  }
  args.push("--verify");
}
args.push(...extra);

const run = (cmd, cmdArgs, cwd) =>
  spawnSync(cmd, cmdArgs, { cwd, stdio: "inherit", env: process.env, shell: process.platform === "win32" }).status ?? 1;

const status = run("forge", args, join(root, "contracts"));
if (status !== 0) process.exit(status);

// Keep shared/ (ABIs + addresses index) in sync with what was just deployed / seeded.
process.exit(run("node", [join(root, "scripts", "sync-shared.mjs")], root));
