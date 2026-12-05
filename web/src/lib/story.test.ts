import { ActionType, EventType, State, TriggerKind } from "@cascade/shared";
import { describe, expect, it } from "vitest";
import type { Commitment, Project, Snapshot } from "./snapshot";
import { buildChains, flatten, payoff, tellStory, waitingIn, type StateOf } from "./story";

const USDC = 1_000_000n;
const ZERO = "0x0000000000000000000000000000000000000000" as const;

function project(id: number, name: string, dependencies: number[] = []): Project {
  return { id, name, repoUrl: `https://github.com/demo/${name.toLowerCase().replace(" ", "-")}`, maintainers: [ZERO, ZERO], threshold: 1, dependencies };
}

function commitment(id: number, ownerProject: number, over: Partial<Commitment> & { on?: number; after?: number; usdc: number; match?: boolean }): Commitment {
  const { on, after, usdc, match, ...rest } = over;
  return {
    id,
    ownerProject,
    funder: ZERO,
    trigger:
      after !== undefined
        ? { kind: TriggerKind.COMMITMENT_EXECUTED, projectId: 0, eventType: 0, sourceCommitmentId: after }
        : { kind: TriggerKind.UPSTREAM_EVENT, projectId: on ?? 1, eventType: EventType.CRITICAL_RELEASE, sourceCommitmentId: 0 },
    condition: { minSeverity: 2, requiresClaim: !match, approvalsRequired: 1, deadline: 2_000_000_000 },
    action: { actionType: match ? ActionType.MATCH_CLAIMANT : ActionType.RELEASE_BOUNTY, streamId: 0n },
    amount: BigInt(usdc) * USDC,
    state: State.ACTIVE,
    depth: 0,
    pendingClaims: 0,
    triggerKey: "0x00",
    cause: "0x00",
    createdAt: 0,
    triggeredAt: 0,
    executedAt: 0,
    claims: [],
    ...rest,
  };
}

/** The Sepolia demo: B#1 (500) waits on Library A's critical release; C#1 (250) matches B#1's payout. */
function demo(): Snapshot {
  return {
    blockNumber: 1n,
    projects: [project(1, "Library A"), project(2, "Project B", [1]), project(3, "Project C", [1])],
    commitments: [commitment(1, 2, { on: 1, usdc: 500 }), commitment(2, 3, { after: 1, usdc: 250, match: true })],
  };
}

const states = (m: Record<number, number>): StateOf => (id) => m[id];

describe("buildChains", () => {
  it("roots a bounty at its upstream event and hangs the match under it", () => {
    const [chain, ...rest] = buildChains(demo());
    expect(rest).toEqual([]);
    expect(chain.root).toEqual({ kind: "event", projectId: 1, eventType: EventType.CRITICAL_RELEASE });
    expect(flatten(chain.nodes).map((n) => [n.c.id, n.depth])).toEqual([
      [1, 0],
      [2, 1],
    ]);
  });

  it("groups commitments whose source does not exist yet under a missing root", () => {
    const s = demo();
    s.commitments = [commitment(2, 3, { after: 9, usdc: 250, match: true })];
    const chains = buildChains(s);
    expect(chains).toHaveLength(1);
    expect(chains[0].root).toEqual({ kind: "missing", sourceId: 9 });
    expect(chains[0].nodes[0].depth).toBe(1);
  });

  it("stops at the engine's maximum depth of 3", () => {
    const s = demo();
    s.commitments = [
      commitment(1, 2, { on: 1, usdc: 100 }),
      commitment(2, 3, { after: 1, usdc: 10, match: true }),
      commitment(3, 3, { after: 2, usdc: 10, match: true }),
      commitment(4, 3, { after: 3, usdc: 10, match: true }),
      commitment(5, 3, { after: 4, usdc: 10, match: true }),
    ];
    const chains = buildChains(s);
    expect(flatten(chains[0].nodes).map((n) => n.depth)).toEqual([0, 1, 2, 3]);
    // The fifth is past the depth limit: it is still shown, on its own.
    expect(chains.flatMap((ch) => flatten(ch.nodes)).map((n) => n.c.id)).toContain(5);
  });

  it("places every commitment exactly once, even in a loop", () => {
    const s = demo();
    s.commitments = [commitment(1, 2, { after: 2, usdc: 10, match: true }), commitment(2, 3, { after: 1, usdc: 10, match: true })];
    const ids = buildChains(s).flatMap((ch) => flatten(ch.nodes)).map((n) => n.c.id);
    expect(ids.sort()).toEqual([1, 2]);
  });
});

describe("payoff and waitingIn", () => {
  it("adds active matches to the bounty: 500 + 250 = 750", () => {
    const [chain] = buildChains(demo());
    const p = payoff(chain.nodes[0], states({ 1: State.ACTIVE, 2: State.ACTIVE }));
    expect(p.total).toBe(750n * USDC);
    expect(p.matches.map((m) => m.c.id)).toEqual([2]);
    expect(p.paid).toBe(false);
    expect(waitingIn(chain, states({ 1: State.ACTIVE, 2: State.ACTIVE }))).toBe(750n * USDC);
  });

  it("leaves out a match that expired before the bounty paid", () => {
    const [chain] = buildChains(demo());
    expect(payoff(chain.nodes[0], states({ 1: State.TRIGGERED, 2: State.EXPIRED })).total).toBe(500n * USDC);
  });

  it("counts only matches that executed once the bounty has paid", () => {
    const [chain] = buildChains(demo());
    const p = payoff(chain.nodes[0], states({ 1: State.EXECUTED, 2: State.EXECUTED }));
    expect(p).toMatchObject({ total: 750n * USDC, paid: true });
    expect(waitingIn(chain, states({ 1: State.EXECUTED, 2: State.EXECUTED }))).toBe(0n);
  });
});

describe("tellStory", () => {
  it("with nothing on-chain, asks for the first commitment", () => {
    const s = demo();
    s.commitments = [];
    expect(tellStory(s, states({})).next.href).toBe("/commitments/new");
  });

  it("before the release, says what waits on whom and points at the sandbox", () => {
    const story = tellStory(demo(), states({ 1: State.ACTIVE, 2: State.ACTIVE }));
    expect(story.finding).toBe("750 USDC waits on one critical release from Library A.");
    expect(story.next).toMatchObject({ href: "/sandbox", action: "Simulate a release" });
    expect(story.progress?.map((p) => p.status)).toEqual(["current", "todo", "todo"]);
    expect(story.progress?.[2].label).toBe("Project B approves: 750 USDC paid in one transaction");
  });

  it("once triggered, sends contributors to the bounties", () => {
    const story = tellStory(demo(), states({ 1: State.TRIGGERED, 2: State.ACTIVE }));
    expect(story.finding).toBe("B#1 is open for claims: 750 USDC for the contributor whose fix Project B approves.");
    expect(story.next.href).toBe("/bounties");
    expect(story.progress?.map((p) => p.status)).toEqual(["done", "current", "todo"]);
  });

  it("with a claim in review, links to the commitment and names the match", () => {
    const story = tellStory(demo(), states({ 1: State.CLAIMED, 2: State.ACTIVE }));
    expect(story.next).toMatchObject({ href: "/commitments/1", action: "Review claim", about: 1 });
    expect(story.next.body).toContain("C#1 adds 250 USDC in the same transaction");
  });

  it("after the payout, reports what was paid", () => {
    const story = tellStory(demo(), states({ 1: State.EXECUTED, 2: State.EXECUTED }));
    expect(story.finding).toBe("750 USDC paid out by 2 commitments. Nothing is waiting.");
    expect(story.progress?.every((p) => p.status === "done")).toBe(true);
  });

  it("with everything expired, says nothing is live", () => {
    const story = tellStory(demo(), states({ 1: State.EXPIRED, 2: State.REFUNDED }));
    expect(story.finding).toBe("No live commitments: the rest expired or were refunded.");
  });
});
