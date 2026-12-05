import { ActionType, State, TriggerKind } from "@cascade/shared";
import { commitmentLabel, EVENT_LABEL, formatUsdc, projectById, repoPath } from "./format";
import { isLive, type Commitment, type Snapshot } from "./snapshot";

/**
 * The overview's model: commitments arranged as the cascades they form on-chain, and the one sentence
 * (plus the next step) that says what is waiting and what will move it. Pure: reads the snapshot and the
 * displayed (animated) states only.
 */

const MAX_DEPTH = 3; // CommitmentEngine.MAX_DEPTH

export type StateOf = (id: number) => number | undefined;

export interface ChainNode {
  c: Commitment;
  depth: number;
  children: ChainNode[];
}

export type ChainRoot =
  | { kind: "event"; projectId: number; eventType: number }
  /** Reacts to a commitment that does not exist yet (stage seed: C#1 waits for B's live commitment). */
  | { kind: "missing"; sourceId: number };

export interface Chain {
  key: string;
  root: ChainRoot;
  nodes: ChainNode[];
}

const watchersOf = (s: Snapshot, id: number) =>
  s.commitments.filter((c) => c.trigger.kind === TriggerKind.COMMITMENT_EXECUTED && c.trigger.sourceCommitmentId === id);

export function buildChains(s: Snapshot): Chain[] {
  const placed = new Set<number>();
  const grow = (c: Commitment, depth: number): ChainNode => {
    placed.add(c.id);
    const children =
      depth < MAX_DEPTH ? watchersOf(s, c.id).filter((w) => !placed.has(w.id)).map((w) => grow(w, depth + 1)) : [];
    return { c, depth, children };
  };

  const chains: Chain[] = [];
  const byEvent = new Map<string, Commitment[]>();
  for (const c of s.commitments) {
    if (c.trigger.kind !== TriggerKind.UPSTREAM_EVENT) continue;
    const key = `${c.trigger.projectId}:${c.trigger.eventType}`;
    byEvent.set(key, [...(byEvent.get(key) ?? []), c]);
  }
  for (const [key, subs] of byEvent) {
    const { projectId, eventType } = subs[0].trigger;
    chains.push({ key: `event-${key}`, root: { kind: "event", projectId, eventType }, nodes: subs.map((c) => grow(c, 0)) });
  }

  const missing = new Map<number, Commitment[]>();
  for (const c of s.commitments) {
    if (placed.has(c.id) || c.trigger.kind !== TriggerKind.COMMITMENT_EXECUTED) continue;
    if (s.commitments.some((x) => x.id === c.trigger.sourceCommitmentId)) continue;
    missing.set(c.trigger.sourceCommitmentId, [...(missing.get(c.trigger.sourceCommitmentId) ?? []), c]);
  }
  for (const [sourceId, subs] of missing) {
    chains.push({ key: `missing-${sourceId}`, root: { kind: "missing", sourceId }, nodes: subs.map((c) => grow(c, 1)) });
  }

  // Anything left reacts to a commitment that is itself only reachable through a loop: show it on its own.
  for (const c of s.commitments) {
    if (!placed.has(c.id)) chains.push({ key: `loose-${c.id}`, root: { kind: "missing", sourceId: c.trigger.sourceCommitmentId }, nodes: [grow(c, 1)] });
  }
  return chains;
}

export const flatten = (nodes: ChainNode[]): ChainNode[] => nodes.flatMap((n) => [n, ...flatten(n.children)]);

/** Escrow still held across a chain (commitments that can still pay). */
export function waitingIn(chain: Chain, stateOf: StateOf): bigint {
  return flatten(chain.nodes).reduce((sum, n) => {
    const st = stateOf(n.c.id);
    return st !== undefined && isLive(st) ? sum + n.c.amount : sum;
  }, 0n);
}

/**
 * What one approved claim on a bounty pays its contributor: the bounty plus every matching reward that
 * reacts to it (matches pay whoever their source paid), all in the same transaction.
 */
export function payoff(node: ChainNode, stateOf: StateOf): { total: bigint; matches: ChainNode[]; paid: boolean } {
  const paid = stateOf(node.c.id) === State.EXECUTED;
  const matches: ChainNode[] = [];
  const walk = (n: ChainNode) => {
    for (const ch of n.children) {
      if (ch.c.action.actionType !== ActionType.MATCH_CLAIMANT) continue;
      const st = stateOf(ch.c.id);
      if (paid ? st === State.EXECUTED : st === State.ACTIVE) {
        matches.push(ch);
        walk(ch);
      }
    }
  };
  walk(node);
  return { total: matches.reduce((s, m) => s + m.c.amount, node.c.amount), matches, paid };
}

export interface NextStep {
  title: string;
  body: string;
  href: string;
  action: string;
  /** Commitment the step is about, for a link to its page. */
  about?: number;
}

export type StepStatus = "done" | "current" | "todo";

export interface Story {
  finding: string;
  next: NextStep;
  /** Where the leading bounty is on its way to a payout. */
  progress?: { label: string; status: StepStatus }[];
}

/** Release → claim → approval (which pays everything in one transaction), for the bounty the story is about. */
function progressFor(s: Snapshot, node: ChainNode, stateOf: StateOf): Story["progress"] {
  const st = stateOf(node.c.id);
  const reached = st === State.EXECUTED ? 3 : st === State.CLAIMED ? 2 : st === State.TRIGGERED ? 1 : 0;
  const { total } = payoff(node, stateOf);
  const upstream = node.c.trigger.kind === TriggerKind.UPSTREAM_EVENT ? projectById(s, node.c.trigger.projectId)?.name : undefined;
  const owner = projectById(s, node.c.ownerProject)?.name ?? "The owner project";
  const labels = [
    `${upstream ? `${upstream}'s` : "The upstream"} release is signed and attested`,
    `A contributor submits a claim on ${commitmentLabel(s, node.c.id)}`,
    `${owner} approves: ${formatUsdc(total)} paid in one transaction`,
  ];
  return labels.map((label, i) => ({ label, status: i < reached ? "done" : i === reached ? "current" : "todo" }));
}

const list = (items: string[]) => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/** The one sentence under the overview's title, and the next step it drives. */
export function tellStory(s: Snapshot, stateOf: StateOf): Story {
  const chains = buildChains(s);
  const nodes = chains.flatMap((ch) => flatten(ch.nodes));
  const label = (id: number) => commitmentLabel(s, id);
  const ownerName = (c: Commitment) => projectById(s, c.ownerProject)?.name ?? `project #${c.ownerProject}`;
  const bounties = nodes.filter((n) => n.c.action.actionType === ActionType.RELEASE_BOUNTY);

  if (!s.commitments.length)
    return {
      finding: "No commitments yet. A maintainer escrows funds against an upstream release to start a cascade.",
      next: { title: "Create the first commitment", body: "Choose the upstream project to watch, the conditions and the escrow.", href: "/commitments/new", action: "New commitment" },
    };

  const inReview = bounties.find((n) => stateOf(n.c.id) === State.CLAIMED);
  if (inReview) {
    const { total, matches } = payoff(inReview, stateOf);
    const owner = projectById(s, inReview.c.ownerProject);
    const extra = matches.length ? `, and ${list(matches.map((m) => label(m.c.id)))} add${matches.length === 1 ? "s" : ""} ${formatUsdc(total - inReview.c.amount)} in the same transaction` : "";
    return {
      finding: `A claim on ${label(inReview.c.id)} is waiting for review. Approving it pays ${formatUsdc(total)} in one transaction.`,
      next: {
        title: "Review the claim",
        body: `${inReview.c.condition.approvalsRequired} of ${owner?.maintainers.length ?? "?"} ${ownerName(inReview.c)} maintainers must approve. The approval that completes it releases ${formatUsdc(inReview.c.amount)}${extra}.`,
        href: `/commitments/${inReview.c.id}`,
        action: "Review claim",
        about: inReview.c.id,
      },
      progress: progressFor(s, inReview, stateOf),
    };
  }

  const open = bounties.find((n) => stateOf(n.c.id) === State.TRIGGERED);
  if (open) {
    const { total } = payoff(open, stateOf);
    return {
      finding: `${label(open.c.id)} is open for claims: ${formatUsdc(total)} for the contributor whose fix ${ownerName(open.c)} approves.`,
      next: {
        title: `${label(open.c.id)} is open for claims`,
        body: "A contributor submits the pull request that fixes the migration, from the wallet that should be paid.",
        href: "/bounties",
        action: "Submit a claim",
        about: open.c.id,
      },
      progress: progressFor(s, open, stateOf),
    };
  }

  const waiting = chains.filter((ch) => ch.root.kind === "event" && waitingIn(ch, stateOf) > 0n);
  if (waiting.length) {
    const total = waiting.reduce((sum, ch) => sum + waitingIn(ch, stateOf), 0n);
    const projects = [...new Set(waiting.map((ch) => (ch.root.kind === "event" ? ch.root.projectId : 0)))];
    const first = projectById(s, projects[0]);
    const firstRoot = waiting[0].root;
    const event = firstRoot.kind === "event" ? (EVENT_LABEL[firstRoot.eventType] ?? "release") : "release";
    const armed = waiting.flatMap((ch) => ch.nodes.filter((n) => stateOf(n.c.id) === State.ACTIVE).map((n) => label(n.c.id)));
    const lead = waiting.flatMap((ch) => ch.nodes).find((n) => n.c.action.actionType === ActionType.RELEASE_BOUNTY && stateOf(n.c.id) === State.ACTIVE);
    return {
      finding:
        projects.length === 1
          ? `${formatUsdc(total)} waits on one ${event} from ${first?.name ?? "an upstream project"}.`
          : `${formatUsdc(total)} waits on upstream releases from ${projects.length} projects.`,
      next: {
        title: projects.length === 1 ? `Waiting for ${first?.name ?? "the upstream project"}` : "Waiting for an upstream release",
        body: `Publish a release tagged -critical${first ? ` on ${repoPath(first.repoUrl)}` : ""}, or simulate one. The adapter signs it and the oracle triggers ${list(armed) || "the waiting commitments"}.`,
        href: "/sandbox",
        action: "Simulate a release",
      },
      progress: lead ? progressFor(s, lead, stateOf) : undefined,
    };
  }

  const executed = s.commitments.filter((c) => stateOf(c.id) === State.EXECUTED);
  const paidBounty = [...bounties].reverse().find((n) => n.depth === 0 && stateOf(n.c.id) === State.EXECUTED);
  if (executed.length)
    return {
      finding: `${formatUsdc(executed.reduce((sum, c) => sum + c.amount, 0n))} paid out by ${executed.length} commitment${executed.length === 1 ? "" : "s"}. Nothing is waiting.`,
      next: {
        title: "Cascade complete",
        body: "Every commitment has run. Create another one, or redeploy for a fresh demo.",
        href: "/commitments/new",
        action: "New commitment",
      },
      progress: paidBounty ? progressFor(s, paidBounty, stateOf) : undefined,
    };

  return {
    finding: "No live commitments: the rest expired or were refunded.",
    next: { title: "Create a commitment", body: "Escrow funds against an upstream release.", href: "/commitments/new", action: "New commitment" },
  };
}
