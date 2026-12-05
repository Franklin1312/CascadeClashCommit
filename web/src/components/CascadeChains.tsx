"use client";

import { ActionType, Severity, State } from "@cascade/shared";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { useAccount } from "wagmi";
import { useCascade } from "@/lib/cascade";
import { commitmentLabel, commitmentType, EVENT_LABEL, formatDate, formatUsdc, projectById, repoPath, SEVERITY_LABEL, STATE_META, timeLeft } from "@/lib/format";
import { isLive } from "@/lib/snapshot";
import { buildChains, flatten, payoff, waitingIn, type Chain, type ChainNode, type StateOf } from "@/lib/story";
import { Icon } from "./icons";
import { AddressText, StateBadge } from "./ui";

/** One step of the logo's staircase per cascade level. */
const STEP = 28;
const MAX_INDENT = STEP * 3;

/** Bar fill: teal while escrow is held, green once paid, grey when it can no longer pay. */
function barColour(state?: number): string {
  if (state === State.EXECUTED) return "var(--color-positive)";
  if (state !== undefined && isLive(state)) return "var(--color-accent)";
  return "var(--color-control)";
}

const unit = (amount: bigint) => formatUsdc(amount).replace(" USDC", "");

/**
 * The cascade: a signed release at the top, each commitment one step down with a bar as long as its escrow, and
 * what one approval pays at the foot. Drawn from the displayed state, so it replays the cascade step by step.
 */
export function CascadeChains() {
  const { snapshot, displayState } = useCascade();
  if (!snapshot) return <ChainsSkeleton />;
  const chains = buildChains(snapshot);
  if (!chains.length) return null;
  const max = snapshot.commitments.reduce((m, c) => (c.amount > m ? c.amount : m), 1n);
  return (
    <div className="divide-y divide-rule">
      {chains.map((ch) => (
        <ChainView key={ch.key} chain={ch} max={max} stateOf={displayState} />
      ))}
    </div>
  );
}

function ChainView({ chain, max, stateOf }: { chain: Chain; max: bigint; stateOf: StateOf }) {
  const { snapshot } = useCascade();
  const waiting = waitingIn(chain, stateOf);
  const all = flatten(chain.nodes);
  const paid = all.filter((n) => stateOf(n.c.id) === State.EXECUTED).reduce((s, n) => s + n.c.amount, 0n);
  const root = chain.root;
  const upstream = root.kind === "event" ? projectById(snapshot, root.projectId) : undefined;

  return (
    <div className="px-5 py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <div className="min-w-0">
          <p className="text-base leading-6 font-medium text-ink">
            {root.kind === "event"
              ? `When ${upstream?.name ?? `project #${root.projectId}`} publishes a ${EVENT_LABEL[root.eventType] ?? "release"}`
              : `When commitment #${root.sourceId} executes`}
          </p>
          <p className="text-sm text-muted">
            {root.kind === "event" && upstream ? (
              <a href={upstream.repoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-ink">
                <Icon name="github" className="h-3.5 w-3.5" />
                {repoPath(upstream.repoUrl)}
              </a>
            ) : (
              `Commitment #${root.kind === "missing" ? root.sourceId : ""} has not been created yet`
            )}
          </p>
        </div>
        <p className="text-sm text-muted tabular-nums">
          {waiting > 0n ? (
            <>
              <span className="font-medium text-ink">{formatUsdc(waiting)}</span> waiting
            </>
          ) : paid > 0n ? (
            <>
              <span className="font-medium text-ink">{formatUsdc(paid)}</span> paid
            </>
          ) : (
            "Nothing waiting"
          )}
        </p>
      </div>

      <ol className="mt-4 space-y-4">
        {chain.nodes.map((n) => (
          <Fragment key={n.c.id}>
            <Steps node={n} max={max} stateOf={stateOf} />
            <Payoff node={n} stateOf={stateOf} />
          </Fragment>
        ))}
      </ol>
    </div>
  );
}

function Steps({ node, max, stateOf }: { node: ChainNode; max: bigint; stateOf: StateOf }) {
  return (
    <>
      <Step node={node} max={max} stateOf={stateOf} />
      {node.children.map((ch) => (
        <Steps key={ch.c.id} node={ch} max={max} stateOf={stateOf} />
      ))}
    </>
  );
}

function Step({ node, max, stateOf }: { node: ChainNode; max: bigint; stateOf: StateOf }) {
  const { snapshot } = useCascade();
  const { address } = useAccount();
  const { c, depth } = node;
  const state = stateOf(c.id);
  const owner = projectById(snapshot, c.ownerProject);
  const indent = depth * STEP;
  // Every bar shares one scale: the full track less the deepest indent.
  const frac = Math.max(Number((c.amount * 10_000n) / max) / 10_000, 0.03);

  let terms: ReactNode;
  if (state === State.EXECUTED) terms = c.executedRecipient ? <>Paid to <AddressText address={c.executedRecipient} you={address} /></> : "Paid";
  else if (state === State.EXPIRED) terms = `Expired ${formatDate(c.condition.deadline)}; the funder can refund it`;
  else if (state === State.REFUNDED) terms = "Refunded to the funder";
  else if (c.action.actionType === ActionType.RELEASE_BOUNTY) {
    const sev = c.condition.minSeverity > Severity.LOW ? `Severity ${SEVERITY_LABEL[c.condition.minSeverity]} or above. ` : "";
    terms = `${sev}Pays the contributor whose claim ${c.condition.approvalsRequired} of ${owner?.maintainers.length ?? "?"} maintainers approve · ${timeLeft(c.condition.deadline)}`;
  } else if (c.action.actionType === ActionType.MATCH_CLAIMANT)
    terms = `Pays the same contributor as ${commitmentLabel(snapshot, c.trigger.sourceCommitmentId)}, automatically · ${timeLeft(c.condition.deadline)}`;
  else terms = commitmentType(c);

  return (
    <li style={{ paddingLeft: indent }} data-commitment={commitmentLabel(snapshot, c.id)} data-state={state !== undefined ? STATE_META[state].key : "NONE"}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Link href={`/commitments/${c.id}`} className="font-mono text-sm font-medium text-ink hover:text-accent">
          {commitmentLabel(snapshot, c.id)}
        </Link>
        <span className="text-sm text-muted">
          {owner?.name} · {commitmentType(c)}
        </span>
        <StateBadge state={state} />
        <span className="ml-auto text-sm font-medium tabular-nums text-ink">
          {unit(c.amount)}
          <span className="ml-1 text-[13px] font-normal text-muted">USDC</span>
        </span>
      </div>
      <div
        aria-hidden
        className="mt-2 h-2.5 rounded-[2px] transition-[background-color] duration-500"
        style={{ width: `calc((100% + ${indent}px - ${MAX_INDENT}px) * ${frac})`, background: barColour(state) }}
      />
      <p className="mt-1.5 text-sm leading-5 text-muted">{terms}</p>
    </li>
  );
}

/** What one approval pays the contributor, when matching rewards ride on a bounty. */
function Payoff({ node, stateOf }: { node: ChainNode; stateOf: StateOf }) {
  const { snapshot } = useCascade();
  if (node.c.action.actionType !== ActionType.RELEASE_BOUNTY) return null;
  const { total, matches, paid } = payoff(node, stateOf);
  if (!matches.length) return null;
  const parts = [node, ...matches].map((n) => `${unit(n.c.amount)} from ${projectById(snapshot, n.c.ownerProject)?.name ?? "?"}`).join(" + ");
  const deepest = Math.max(...matches.map((m) => m.depth));
  return (
    <li style={{ paddingLeft: (deepest + 1) * STEP }}>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1 rounded-md bg-accent-pale px-4 py-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-accent-ink">
            {paid ? "Paid to one contributor, in one transaction" : `One approved claim on ${commitmentLabel(snapshot, node.c.id)} pays its contributor`}
          </p>
          <p className="text-sm text-accent-ink/80 tabular-nums">{parts}</p>
        </div>
        <p className="text-2xl leading-8 font-semibold tabular-nums text-accent-ink">
          {unit(total)}
          <span className="ml-1 text-sm font-normal">USDC</span>
        </p>
      </div>
    </li>
  );
}

function ChainsSkeleton() {
  return (
    <div className="space-y-5 px-5 py-5" aria-busy>
      {[0, 1].map((i) => (
        <div key={i} style={{ paddingLeft: i * STEP }}>
          <div className="h-5 w-48 rounded bg-raised" />
          <div className="mt-2 h-2.5 rounded-[2px] bg-raised" style={{ width: `${70 - i * 30}%` }} />
          <div className="mt-2 h-4 w-72 rounded bg-raised" />
        </div>
      ))}
    </div>
  );
}
