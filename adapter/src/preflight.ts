// `pnpm preflight`: one ✅/⚠️/❌ checklist for the CHAIN in the root .env.
// Run it before deploying (keys, RPC, gas budget, Etherscan) and again before going on stage
// (contracts live, attester registered, repos registered, wallets funded, adapter healthy).
// Read-only: it never sends a transaction.
import {
  ANVIL_DEV_ADDRESSES,
  CASCADE_CHAINS,
  CHAIN_IDS,
  State,
  commitmentEngineAbi,
  enumName,
  eventOracleAbi,
  getDeployment,
  getSeed,
  hasDeployment,
  isAnvilDevAddress,
  mockUsdcAbi,
  oracleDomainSeparator,
  projectRegistryAbi,
  type ChainName,
  type Deployment,
} from "@cascade/shared";
import { config as loadEnv } from "dotenv";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createPublicClient, formatEther, formatGwei, http, isAddress, parseEther, type Address, type Hex } from "viem";
import { privateKeyToAddress } from "viem/accounts";
import { loadConfig } from "./config";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
loadEnv({ path: join(root, ".env") });
const env = process.env;

type Level = "ok" | "warn" | "fail";
const ICON: Record<Level, string> = { ok: "✅", warn: "⚠️ ", fail: "❌" };
const rows: { level: Level; label: string; detail: string }[] = [];
const add = (level: Level, label: string, detail = "") => rows.push({ level, label, detail });

/** Trimmed env value, or undefined when empty or still an .env.example placeholder. */
const val = (name: string) => {
  const t = env[name]?.trim();
  return t && !t.includes("<") ? t : undefined;
};

const chain = (env.CHAIN ?? "anvil") as ChainName;
const isAnvil = chain === "anvil";
const chainId = CHAIN_IDS[chain];
const eth = (wei: bigint) => `${Number(formatEther(wei)).toFixed(4)} ETH`;

/** Address for a role's key (Anvil falls back to its dev account, like the scripts do). */
function roleAddress(name: string, devIndex: number, required: boolean): Address | undefined {
  const v = val(name);
  if (!v) {
    if (isAnvil) return ANVIL_DEV_ADDRESSES[devIndex];
    add(required ? "fail" : "warn", name, required ? "not set" : "not set (optional)");
    return undefined;
  }
  if (!/^0x[0-9a-fA-F]{64}$/.test(v)) {
    add("fail", name, "not a 0x-prefixed 32-byte hex private key");
    return undefined;
  }
  const a = privateKeyToAddress(v as Hex);
  if (!isAnvil && isAnvilDevAddress(a)) {
    add("fail", name, `${a} is a PUBLIC Anvil dev account: generate a fresh key (cast wallet new)`);
    return undefined;
  }
  return a;
}

async function main() {
  if (!chainId) {
    add("fail", "CHAIN", `must be anvil|sepolia, got "${chain}"`);
    return;
  }

  // ── Config + keys ─────────────────────────────────────────────────────────
  const placeholder = { chainId } as Deployment;
  try {
    loadConfig(env, (id) => (hasDeployment(id) ? getDeployment(id) : placeholder));
    add("ok", "adapter config", "keys, secrets and RPC URL accepted");
  } catch (err) {
    add("fail", "adapter config", (err as Error).message);
  }

  const deployer = roleAddress("DEPLOYER_PRIVATE_KEY", 0, true);
  const attesterAddrEnv = val("ATTESTER_ADDRESS");
  const attester =
    attesterAddrEnv && isAddress(attesterAddrEnv) ? (attesterAddrEnv as Address) : roleAddress("ATTESTER_PRIVATE_KEY", 1, true);
  const relayer = roleAddress("RELAYER_PRIVATE_KEY", 2, true);
  const bMaint = roleAddress("B_MAINTAINER_PRIVATE_KEY", 3, true);
  const contributor = roleAddress("CONTRIBUTOR_PRIVATE_KEY", 4, false);
  const cMaint = roleAddress("C_MAINTAINER_PRIVATE_KEY", 5, true);
  roleAddress("A_MAINTAINER_PRIVATE_KEY", 6, true);

  const b2 = val("B_MAINTAINER_2") ?? (isAnvil ? ANVIL_DEV_ADDRESSES[7] : undefined);
  if (!b2 || !isAddress(b2)) add("fail", "B_MAINTAINER_2", "not set to an address");
  else if (!isAnvil && isAnvilDevAddress(b2)) add("fail", "B_MAINTAINER_2", "PUBLIC Anvil dev account: anyone could approve B's claims");

  const actors = [
    ["B maintainer", bMaint],
    ["C maintainer", cMaint],
    ["contributor", contributor],
  ] as const;
  const seen = new Map<string, string>();
  for (const [role, a] of actors) {
    if (!a) continue;
    const prev = seen.get(a.toLowerCase());
    if (prev) add("fail", "demo wallets", `${prev} and ${role} share ${a}: use three different wallets`);
    seen.set(a.toLowerCase(), role);
  }

  // ── GitHub ────────────────────────────────────────────────────────────────
  const REPO_RE = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/;
  const repos = (["REPO_A_URL", "REPO_B_URL", "REPO_C_URL"] as const).map((n) => [n, val(n)] as const);
  for (const [n, url] of repos) {
    if (url && REPO_RE.test(url)) continue;
    if (isAnvil && !url) continue; // seed defaults to cascade-demo/* on Anvil
    add(isAnvil ? "warn" : "fail", n, url ? `"${url}" is not https://github.com/<owner>/<repo>` : "not set");
  }
  if (!isAnvil && !val("GITHUB_WEBHOOK_SECRET")) add("fail", "GITHUB_WEBHOOK_SECRET", "not set: real releases would be rejected (503)");
  if (!isAnvil && !val("DEMO_SECRET")) add("warn", "DEMO_SECRET", "not set: the simulate fallback is disabled");

  // ── RPC ───────────────────────────────────────────────────────────────────
  const rpcUrl = isAnvil ? (val("ANVIL_RPC_URL") ?? "http://127.0.0.1:8545") : val("SEPOLIA_RPC_URL");
  if (!rpcUrl) {
    add("fail", "RPC", "SEPOLIA_RPC_URL not set");
    return;
  }
  const client = createPublicClient({ chain: CASCADE_CHAINS[chain], transport: http(rpcUrl, { timeout: 10_000, retryCount: 1 }) });
  let gasPrice: bigint;
  try {
    const [got, gp] = await Promise.all([client.getChainId(), client.getGasPrice()]);
    if (got !== chainId) {
      add("fail", "RPC", `${rpcUrl.replace(/\/v2\/.+$/, "/v2/…")} is chain ${got}, expected ${chainId}`);
      return;
    }
    gasPrice = gp;
    add("ok", "RPC", `chain ${got} · gas ${Number(formatGwei(gp)).toFixed(2)} gwei`);
  } catch (err) {
    add("fail", "RPC", `unreachable: ${(err as Error).message.split("\n")[0]}`);
    return;
  }
  const balance = (a: Address) => client.getBalance({ address: a });

  // ── Before deploy ─────────────────────────────────────────────────────────
  if (!hasDeployment(chainId)) {
    add("warn", "deployment", `none for chain ${chainId} yet: run pnpm deploy:${isAnvil ? "local" : "sepolia"}`);
    if (!isAnvil) {
      if (env.VERIFY === "false") add("warn", "ETHERSCAN_API_KEY", "VERIFY=false: verify the contracts later");
      else if (!val("ETHERSCAN_API_KEY")) add("fail", "ETHERSCAN_API_KEY", "not set (Deploy runs with --verify)");
      if (deployer) {
        // Deploy + seed ≈ 9M gas; seed tops up each demo wallet + relayer to SEED_ETH_TOPUP_WEI.
        const topUp = BigInt(val("SEED_ETH_TOPUP_WEI") ?? parseEther("0.02").toString());
        const wallets = [bMaint, cMaint, contributor, relayer, roleAddress("A_MAINTAINER_PRIVATE_KEY", 6, false)].filter(
          (a): a is Address => !!a,
        );
        const short = await Promise.all(wallets.map(async (a) => ((await balance(a)) < topUp ? topUp - (await balance(a)) : 0n)));
        const need = (gasPrice * 9_000_000n * 15n) / 10n + short.reduce((x, y) => x + y, 0n);
        const have = await balance(deployer);
        add(have >= need ? "ok" : "fail", "deployer gas", `${deployer} has ${eth(have)}, deploy + seed needs ≈ ${eth(need)} at today's gas`);
      }
    }
    return;
  }

  // ── After deploy ──────────────────────────────────────────────────────────
  const d = getDeployment(chainId);
  const codes = await Promise.all(
    [d.mockUSDC, d.projectRegistry, d.eventOracle, d.commitmentEngine].map((a) => client.getCode({ address: a })),
  );
  if (codes.some((c) => !c || c === "0x")) {
    add("fail", "contracts", `shared/addresses/${chainId}.json points at empty addresses (chain reset?): redeploy`);
    return;
  }
  add("ok", "contracts", `deployed at block ${d.deployBlock} · engine ${d.commitmentEngine}`);

  const [engine, domain] = await Promise.all([
    client.readContract({ address: d.eventOracle, abi: eventOracleAbi, functionName: "engine" }),
    client.readContract({ address: d.eventOracle, abi: eventOracleAbi, functionName: "domainSeparator" }),
  ]);
  add(engine === d.commitmentEngine ? "ok" : "fail", "oracle → engine", engine === d.commitmentEngine ? "wired" : `oracle points at ${engine}`);
  add(
    domain === oracleDomainSeparator(chainId, d.eventOracle) ? "ok" : "fail",
    "EIP-712 domain",
    domain === oracleDomainSeparator(chainId, d.eventOracle) ? "matches shared/" : "mismatch: rebuild + sync-shared",
  );
  if (attester) {
    const ok = await client.readContract({ address: d.eventOracle, abi: eventOracleAbi, functionName: "isAttester", args: [attester] });
    add(ok ? "ok" : "fail", "attester", ok ? `${attester} registered` : `${attester} is NOT an attester on this oracle`);
  }
  if (relayer) {
    const b = await balance(relayer);
    const min = isAnvil ? 1n : parseEther("0.01");
    add(b >= min ? "ok" : b > 0n ? "warn" : "fail", "relayer gas", `${relayer} has ${eth(b)}${isAnvil ? "" : " (≈150k gas per attestation)"}`);
  }

  const seed = getSeed(chainId);
  if (!seed) {
    add("warn", "seed", `not seeded yet: run pnpm seed`);
  } else {
    const repoA = repos[0][1] ?? "https://github.com/cascade-demo/library-a";
    const idA = await client.readContract({ address: d.projectRegistry, abi: projectRegistryAbi, functionName: "projectIdByRepo", args: [repoA] });
    add(
      idA === BigInt(seed.libraryA) ? "ok" : "fail",
      "Library A repo",
      idA === BigInt(seed.libraryA)
        ? `${repoA} registered as project ${idA}: its releases trigger the cascade`
        : `${repoA} is not the registered Library A repo (REPO_A_URL changed after seeding?)`,
    );

    const count = await client.readContract({ address: d.commitmentEngine, abi: commitmentEngineAbi, functionName: "commitmentCount" });
    const stateOf = (id: number) =>
      client.readContract({ address: d.commitmentEngine, abi: commitmentEngineAbi, functionName: "currentState", args: [BigInt(id)] });
    const c1 = await stateOf(seed.c1);
    add(c1 === State.ACTIVE ? "ok" : "warn", "C#1", `id ${seed.c1} is ${enumName(State, c1)}${c1 === State.ACTIVE ? "" : ": reset for a fresh run"}`);
    if (BigInt(seed.b1) <= count) {
      const b1 = await stateOf(seed.b1);
      add(b1 === State.ACTIVE ? "ok" : "warn", "B#1", `id ${seed.b1} is ${enumName(State, b1)}${b1 === State.ACTIVE ? "" : ": reset for a fresh run"}`);
    } else if (BigInt(seed.b1) === count + 1n) {
      add("ok", "B#1", `not created yet: build it live in /commitments/new (it will get id ${seed.b1})`);
      if (bMaint) {
        const usdc = await client.readContract({ address: d.mockUSDC, abi: mockUsdcAbi, functionName: "balanceOf", args: [bMaint] });
        add(usdc >= 500_000_000n ? "ok" : "fail", "B maintainer USDC", `${Number(usdc) / 1e6} USDC (needs 500 for the live deposit)`);
      }
    } else {
      add("fail", "B#1", `another commitment took id ${seed.b1}: C#1 now watches the wrong one. Redeploy + seed`);
    }

    if (!isAnvil) {
      for (const [role, a] of actors) {
        if (!a) continue;
        const b = await balance(a);
        add(b >= parseEther("0.003") ? "ok" : "warn", `${role} gas`, `${a} has ${eth(b)}`);
      }
    }
  }

  // ── Web + adapter ─────────────────────────────────────────────────────────
  const webEnv = join(root, "web", ".env.local");
  const webVars = existsSync(webEnv)
    ? Object.fromEntries(
        readFileSync(webEnv, "utf8")
          .split(/\r?\n/)
          .map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/))
          .filter((m): m is RegExpMatchArray => !!m)
          .map((m) => [m[1], m[2]]),
      )
    : {};
  const webChain = webVars.NEXT_PUBLIC_CHAIN || "anvil";
  if (!existsSync(webEnv)) {
    add(
      isAnvil ? "ok" : "warn",
      "web chain",
      isAnvil ? "no web/.env.local: local web defaults to anvil" : "no web/.env.local: local web would use anvil (hosted web: set NEXT_PUBLIC_CHAIN=sepolia there)",
    );
  } else {
    add(webChain === chain ? "ok" : "fail", "web chain", `web/.env.local NEXT_PUBLIC_CHAIN=${webChain}${webChain === chain ? "" : `, adapter CHAIN=${chain}`}`);
  }
  const adapterUrl = env.PREFLIGHT_ADAPTER_URL || webVars.NEXT_PUBLIC_ADAPTER_URL || "http://localhost:8787";
  try {
    const res = await fetch(`${adapterUrl}/health`, { signal: AbortSignal.timeout(4_000) });
    const h = (await res.json()) as { ok?: boolean; chainId?: number; checks?: Record<string, boolean>; webhook?: string };
    const failed = Object.entries(h.checks ?? {}).filter(([, v]) => !v).map(([k]) => k);
    if (h.chainId !== chainId) add("fail", "adapter", `${adapterUrl} serves chain ${h.chainId}, expected ${chainId}`);
    else add(h.ok ? "ok" : "fail", "adapter", h.ok ? `${adapterUrl} healthy · webhook ${h.webhook}` : `${adapterUrl} failing: ${failed.join(", ")}`);
  } catch {
    add("warn", "adapter", `${adapterUrl}/health unreachable (start it with pnpm dev, or set PREFLIGHT_ADAPTER_URL)`);
  }
}

main()
  .catch((err) => add("fail", "preflight", (err as Error).message))
  .finally(() => {
    console.log(`\nCascade preflight · CHAIN=${chain}${chainId ? ` (${chainId})` : ""}\n`);
    for (const r of rows) console.log(`  ${ICON[r.level]} ${r.label.padEnd(22)} ${r.detail}`);
    const fails = rows.filter((r) => r.level === "fail").length;
    const warns = rows.filter((r) => r.level === "warn").length;
    console.log(`\n  ${fails ? `${fails} ❌ to fix` : "no blockers"}${warns ? ` · ${warns} ⚠️ to review` : ""}\n`);
    process.exit(fails ? 1 : 0);
  });
