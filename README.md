# Cascade

**Programmable incident response for the open-source supply chain.** *If-this-then-that for open-source funding, enforced by smart contracts.*

Projects publish escrow-backed **WHEN / IF / THEN** commitments. A signed GitHub release event triggers them on-chain, and the execution of one commitment can **cascade** into others in the same transaction.

Spec: [docs/PS-BLK-01-MVP-Design.md](docs/PS-BLK-01-MVP-Design.md) · Build plan: [docs/BUILD_PROMPT.md](docs/BUILD_PROMPT.md)

## Layout

```
contracts/   Foundry project (src, test, script); OZ v5 + forge-std as git submodules
adapter/     Event adapter (Hono): GitHub webhook → EIP-712 attestation → EventOracle
web/         Next.js (App Router) frontend
shared/      Enums, EIP-712 types, ABIs, deployed addresses: the single source of truth
scripts/     Cross-platform Node helpers (no bash required on Windows)
docs/        Design doc, build prompt, runbook
```

## Prerequisites

- Node 20+ and pnpm 9 (`npm i -g pnpm@9`)
- Foundry (`forge`, `anvil`, `cast`) on `PATH`. On Windows, unzip the `win32_amd64` release into `%USERPROFILE%\.foundry\bin` and add that folder to `PATH`.

## Setup

```bash
git clone --recurse-submodules <repo>     # or: git submodule update --init --recursive
pnpm install
cp .env.example .env                       # Anvil defaults work out of the box
cp web/.env.example web/.env.local
pnpm build:contracts
```

## Scripts

| Command | What it does |
|---|---|
| `pnpm dev` | adapter (:8787) + web (:3000) |
| `pnpm build:contracts` | `forge build` + regenerate `shared/abi` and `shared/addresses/index.ts` |
| `pnpm test` | `forge test` + adapter/shared vitest |
| `pnpm anvil` | local chain 31337 |
| `pnpm deploy:local` / `deploy:sepolia` | deploy + wire contracts, write `shared/addresses/<chainId>.json` |
| `pnpm seed` | register Library A / Project B / Project C, deps, commitments |
| `pnpm scenario` | full end-to-end story on Anvil (offline backup demo) |
| `pnpm preflight` | read-only ✅/⚠️/❌ checklist for `CHAIN`: keys, RPC, gas budget, contracts, attester, repos, balances, adapter health |
| `pnpm webhook:forward` | forward your smee.io channel (`SMEE_URL`) to the local adapter's `/webhooks/github` |

**Sepolia, GitHub webhook, hosting, stage checklist, reset and fallbacks: see [docs/RUNBOOK.md](docs/RUNBOOK.md).**

## Event adapter (`adapter/`, port 8787)

| Endpoint | Purpose |
|---|---|
| `POST /webhooks/github` | GitHub `release` webhook. Verifies `X-Hub-Signature-256`; a `published` release is CRITICAL if its tag ends in `-critical` or its title/body contains `[critical]`. The repo must be registered in ProjectRegistry. Answers 202, then streams progress. |
| `POST /simulate` | Header `x-demo-secret`. Body (optional) `{ "projectId": 1, "severity": "CRITICAL", "version": "v2.0.0-critical" }`. Same signer + relayer path, `evidenceURI = simulated://…`. Waits for confirmation, returns the tx hash + triggered ids. |
| `GET /events` | Server-Sent Events (`event: stage`): `received → signed → tx_pending → confirmed` (or `error`), replaying the last 100. |
| `GET /health` | Live self-checks: oracle deployed, attester registered, EIP-712 domain matches the contract, relayer has gas. |

The attester key only signs, and the relayer key only pays gas. The two must differ.

```bash
curl -X POST localhost:8787/simulate -H "x-demo-secret: anvil-demo"
```

Offline demo in two terminals: `pnpm anvil`, then `pnpm deploy:local && pnpm seed && pnpm scenario`.
Seed refuses to run twice on one deployment: redeploy for a fresh run (Anvil addresses are deterministic on a fresh node).

## Web app (`web/`, port 3000)

| Route | Who | What |
|---|---|---|
| `/` | everyone (projector) | Overview: escrow/bounty/payout stats, ecosystem graph (nodes change colour and pulse step by step during a cascade), live activity, latest commitments |
| `/commitments` | all | All commitments as a table, filterable by lifecycle state |
| `/commitments/new` | maintainer | Guided builder: type (migration bounty / matching reward), then When / If / Then, summary, *Approve* → *Create commitment* |
| `/commitments/[id]` | all | Lifecycle tracker, rule, claims with live GitHub PR status, Approve / Reject (owner project's maintainers only), history with evidence links, refund after deadline |
| `/bounties` | contributor | Triggered bounties, *Submit claim* with a PR URL, your claims, payouts, balance |
| `/activity` | all | Full event log: adapter stages and on-chain events |
| `/sandbox` | presenter | Simulate a critical release (same signer as the webhook), MockUSDC faucet, Anvil test accounts, adapter health, contracts, reset steps |

The pre-redesign routes `/builder`, `/contributor` and `/demo` redirect to `/commitments/new`, `/bounties` and `/sandbox`.

On Anvil, no browser extension is needed: **Anvil test accounts** (on `/sandbox`, or in the *Connect wallet* modal) connect a public, unlocked dev account and Anvil signs its transactions, so they're real transactions through the real contracts. Use one browser profile or window per role. The connection survives page reloads.

**Stage flow (B's rule built live)**, verified end to end with B maintainer, contributor and C maintainer wallets:

```bash
pnpm anvil                                     # terminal 1
pnpm deploy:local && SEED_CREATE_B1=false pnpm seed
pnpm dev                                       # terminal 2: adapter + web
```

1. **B maintainer**: `/commitments/new` (defaults are B's rule: Library A critical ≥ High, 1 approval, 500 USDC), then *Approve*, then *Create*. B#1 appears on the graph. C#1 was armed by the seed to watch it.
2. Publish a `-critical` release on library-a, or on `/sandbox` press *Publish simulated critical release*. B turns amber (Triggered).
3. **Contributor**: `/bounties`, paste the PR URL, then *Submit claim*. B turns blue (In review, contract state CLAIMED).
4. **B maintainer**: open B#1, then *Approve and release*. In one transaction B turns green, then C turns amber, then green, about 0.7 s apart on screen. The contributor holds 750 USDC.

Fast reset between rehearsals: right after seeding, run `cast rpc evm_snapshot` and note the id. To reset, run `cast rpc evm_revert <id>`, take a new snapshot (a revert consumes it), and restart the adapter so its feed buffer is empty.
