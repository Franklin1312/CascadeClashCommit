"use client";

import { ClaimStatus, State, TriggerKind, commitmentEngineAbi } from "@cascade/shared";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { ReactNode } from "react";
import { useAccount, useWriteContract } from "wagmi";
import { HistoryError } from "@/components/ActivityFeed";
import { ClaimForm, ClaimRow } from "@/components/claims";
import { Icon } from "@/components/icons";
import { TxStatus } from "@/components/TxStatus";
import {
  AddressText,
  Amount,
  Button,
  Card,
  CardHeader,
  DescList,
  DescRow,
  EmptyState,
  ExternalLink,
  Page,
  PageHeader,
  StateBadge,
  TxLink,
} from "@/components/ui";
import { useCascade } from "@/lib/cascade";
import { commitmentLabel, commitmentType, describeRule, evidenceLabel, formatDate, formatUsdc, projectById, repoPath, timeLeft } from "@/lib/format";
import { logsForCommitment, type ChainLog } from "@/lib/history";
import { isLive, type Commitment } from "@/lib/snapshot";
import { useTxFlow } from "@/lib/tx";

export default function CommitmentPage() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);
  const { address } = useAccount();
  const { snapshot, history, historyError, refresh, displayState, deployment, loading } = useCascade();
  const { writeContractAsync } = useWriteContract();
  const refundTx = useTxFlow();

  const c = snapshot?.commitments.find((x) => x.id === id);
  if (loading) return <Page><p className="text-sm text-muted">Loading the commitment…</p></Page>;
  if (!c)
    return (
      <Page>
        <Card>
          <div className="pt-5">
            <EmptyState title={`Commitment #${id} doesn't exist`} body={<Link href="/commitments" className="text-accent hover:underline">Back to commitments</Link>} />
          </div>
        </Card>
      </Page>
    );

  const label = commitmentLabel(snapshot, c.id);
  const owner = projectById(snapshot, c.ownerProject);
  const state = displayState(c.id);
  const rule = describeRule(snapshot, c);
  const logs = history ? logsForCommitment(history.logs, c.id) : [];
  const canClaim = c.condition.requiresClaim && (state === State.TRIGGERED || state === State.CLAIMED);
  const canRefund = state === State.EXPIRED && address?.toLowerCase() === c.funder.toLowerCase();
  const triggerLog = logs.find((l) => l.eventName === "CommitmentTriggered");
  const triggerEvent = triggerLog && history?.logs.find((l) => l.eventName === "EventAttested" && l.args.eventId === triggerLog.args.cause);
  const watchers = snapshot?.commitments.filter((x) => x.trigger.kind === TriggerKind.COMMITMENT_EXECUTED && x.trigger.sourceCommitmentId === c.id) ?? [];

  return (
    <Page>
      <PageHeader
        crumbs={[{ href: "/commitments", label: "Commitments" }, { label }]}
        title={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-mono">{label}</span>
            <span className="text-base font-normal text-muted">{commitmentType(c)}</span>
            <StateBadge state={state} />
          </span>
        }
        description={
          <>
            Owned by {owner?.name} · created {formatDate(c.createdAt)} by <AddressText address={c.funder} you={address} />
          </>
        }
      />

      <Card className="mb-6 px-5 py-5">
        <Lifecycle c={c} state={state} />
      </Card>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Rule" />
            <dl className="divide-y divide-rule border-t border-rule text-sm">
              <RuleRow tag="When">{rule.when.replace(/^When /, "")}</RuleRow>
              <RuleRow tag="If">{rule.cond.replace(/^if /, "")}</RuleRow>
              <RuleRow tag="Then">{rule.then.replace(/^then /, "").replace(/\.$/, "")}</RuleRow>
            </dl>
          </Card>

          {c.condition.requiresClaim && (
            <Card>
              <CardHeader
                title={`Claims${c.claims.length ? ` (${c.claims.length})` : ""}`}
                description={canClaim ? "Submit the pull request that fixes the migration." : undefined}
              />
              {canClaim && (
                <div className="border-y border-rule bg-raised px-5 py-4">
                  <ClaimForm c={c} />
                </div>
              )}
              {c.claims.length ? (
                <ul className="divide-y divide-rule">
                  {[...c.claims].reverse().map((cl) => (
                    <ClaimRow key={cl.idx} c={c} claim={cl} />
                  ))}
                </ul>
              ) : (
                <div className={canClaim ? "pt-5" : ""}>
                  <EmptyState
                    title="No claims yet"
                    body={state === State.ACTIVE ? "Claims open once an upstream event triggers this commitment." : "Be the first to submit a fix."}
                  />
                </div>
              )}
            </Card>
          )}

          <Card>
            <CardHeader title="History" />
            {logs.length ? (
              <ol className="px-5 pt-1 pb-5">
                {logs.map((l, i) => (
                  <HistoryItem key={l.key} log={l} last={i === logs.length - 1 && state !== State.EXPIRED} blockTime={history?.blockTimes[l.blockNumber.toString()]} />
                ))}
                {state === State.EXPIRED && (
                  <HistoryRow tone="bg-control" title="Expired" detail="Deadline passed without a payout. The funder can refund the escrow." last />
                )}
              </ol>
            ) : !history && historyError ? (
              <HistoryError error={historyError} onRetry={refresh} />
            ) : (
              <EmptyState title={history ? "No events yet" : "Loading the history…"} />
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <div className="border-b border-rule px-5 py-4">
              <div className="text-sm text-muted">{state === State.EXECUTED ? "Paid out" : state === State.REFUNDED ? "Refunded" : "In escrow"}</div>
              <div className="mt-1 text-[30px] leading-9 tabular-nums">
                <Amount value={formatUsdc(c.amount).replace(" USDC", "")} />
              </div>
            </div>
            <div className="px-5 py-1">
              <DescList>
                <DescRow term="Owner">
                  {owner ? (
                    <ExternalLink href={owner.repoUrl}>
                      {repoPath(owner.repoUrl)}
                    </ExternalLink>
                  ) : (
                    "–"
                  )}
                </DescRow>
                <DescRow term="Funder">
                  <AddressText address={c.funder} you={address} />
                </DescRow>
                {c.condition.requiresClaim && (
                  <DescRow term="Approvals">
                    {c.condition.approvalsRequired} of {owner?.maintainers.length ?? "?"} maintainers
                  </DescRow>
                )}
                <DescRow term="Deadline">
                  <div>{formatDate(c.condition.deadline)}</div>
                  {state !== undefined && isLive(state) && <div className="text-[13px] text-muted">{timeLeft(c.condition.deadline)}</div>}
                </DescRow>
                {triggerEvent && (
                  <DescRow term="Triggered by">
                    {/^https?:/.test(triggerEvent.args.evidenceURI) ? (
                      <ExternalLink href={triggerEvent.args.evidenceURI}>
                        Release
                      </ExternalLink>
                    ) : (
                      <span className="break-words text-muted" title={triggerEvent.args.evidenceURI}>
                        {evidenceLabel(triggerEvent.args.evidenceURI)}
                      </span>
                    )}
                  </DescRow>
                )}
                {c.executedRecipient && (
                  <DescRow term="Paid to">
                    <AddressText address={c.executedRecipient} you={address} />
                  </DescRow>
                )}
                {state === State.EXECUTED && <DescRow term="Cascade depth">{c.depth}</DescRow>}
              </DescList>
            </div>
            {canRefund && (
              <div className="space-y-2 border-t border-rule px-5 py-4">
                <Button
                  variant="secondary"
                  className="w-full"
                  disabled={refundTx.busy}
                  onClick={() =>
                    refundTx.run("Refund escrow", () =>
                      writeContractAsync({ address: deployment.commitmentEngine, abi: commitmentEngineAbi, functionName: "refund", args: [BigInt(c.id)] }),
                    )
                  }
                >
                  <Icon name="refund" className="h-4 w-4" />
                  Refund {formatUsdc(c.amount)}
                </Button>
                <TxStatus tx={refundTx} />
              </div>
            )}
          </Card>

          {(c.trigger.kind === TriggerKind.COMMITMENT_EXECUTED || watchers.length > 0) && (
            <Card>
              <CardHeader title="Cascade" description="Linked commitments run in the same transaction." />
              <ul className="divide-y divide-rule border-t border-rule text-sm">
                {c.trigger.kind === TriggerKind.COMMITMENT_EXECUTED && (
                  <CascadeLink id={c.trigger.sourceCommitmentId} relation="Runs after" />
                )}
                {watchers.map((w) => (
                  <CascadeLink key={w.id} id={w.id} relation="Triggers" />
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </Page>
  );
}

/** Funded → Triggered → (Claim submitted → Approved →) Paid, with Expired / Refunded as terminal states. Vertical on a phone. */
function Lifecycle({ c, state }: { c: Commitment; state?: number }) {
  const steps = c.condition.requiresClaim ? ["Funded", "Triggered", "Claim submitted", "Approved", "Paid"] : ["Funded", "Triggered", "Paid"];
  const last = steps.length - 1;
  // Index of the last completed step: "Funded" is complete as soon as the commitment exists.
  let reached = 0;
  if (state === State.EXECUTED) reached = last;
  else if (state === State.CLAIMED) reached = c.claims.some((cl) => cl.status === ClaimStatus.APPROVED) ? 3 : 2;
  else if (state === State.TRIGGERED) reached = 1;
  else if (state === State.EXPIRED || state === State.REFUNDED) reached = c.triggeredAt > 0 ? (c.claims.length && last > 2 ? 2 : 1) : 0;
  const ended = state === State.EXPIRED || state === State.REFUNDED;
  const all = ended ? [...steps.slice(0, reached + 1), state === State.EXPIRED ? "Expired" : "Refunded"] : steps;

  return (
    <ol className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-0" aria-label="Lifecycle">
      {all.map((s, i) => {
        const terminal = ended && i === all.length - 1;
        const done = !terminal && i <= reached;
        const current = !ended && state !== State.EXECUTED && i === reached + 1;
        return (
          <li key={s} className={`flex items-center ${i < all.length - 1 ? "sm:flex-1" : ""}`}>
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition-colors duration-500 ${
                  terminal ? "bg-pill-neutral text-muted" : done ? "bg-positive text-white" : current ? "border-2 border-ink bg-sheet" : "border-[1.5px] border-control bg-sheet"
                }`}
              >
                {terminal ? <Icon name="x" className="h-3 w-3" strokeWidth={2.5} /> : done ? <Icon name="check" className="h-3 w-3" strokeWidth={3} /> : null}
              </span>
              <span className={`text-sm whitespace-nowrap ${done || current || terminal ? "font-medium text-ink" : "text-muted"}`}>
                {s}
                <span className="sr-only">{done ? " (done)" : current ? " (next)" : ""}</span>
              </span>
            </div>
            {i < all.length - 1 && <span aria-hidden className={`mx-4 hidden h-0.5 flex-1 rounded-full sm:block ${i < reached ? "bg-positive" : "bg-line"}`} />}
          </li>
        );
      })}
    </ol>
  );
}

function RuleRow({ tag, children }: { tag: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[56px_1fr] gap-3 px-5 py-3.5">
      <dt className="font-semibold text-ink">{tag}</dt>
      <dd className="leading-6 text-ink">{children}</dd>
    </div>
  );
}

function CascadeLink({ id, relation }: { id: number; relation: string }) {
  const { snapshot, displayState } = useCascade();
  const c = snapshot?.commitments.find((x) => x.id === id);
  return (
    <li>
      <Link href={`/commitments/${id}`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-raised">
        <span>
          <span className="text-muted">{relation} </span>
          <span className="font-mono font-medium text-ink">{commitmentLabel(snapshot, id)}</span>
          {c && <span className="text-muted"> · {projectById(snapshot, c.ownerProject)?.name}</span>}
        </span>
        <StateBadge state={displayState(id)} />
      </Link>
    </li>
  );
}

function HistoryRow({ tone, title, detail, meta, last }: { tone: string; title: string; detail?: ReactNode; meta?: ReactNode; last?: boolean }) {
  return (
    <li className="relative flex gap-3.5 pb-5 last:pb-0">
      {!last && <span aria-hidden className="absolute top-[18px] bottom-0 left-[4px] w-px bg-line" />}
      <span aria-hidden className={`relative mt-[7px] h-[9px] w-[9px] shrink-0 rounded-full ${tone}`} />
      <div className="min-w-0 flex-1">
        <div className="text-sm leading-6 font-medium text-ink">{title}</div>
        {detail && <div className="text-sm text-muted">{detail}</div>}
        {meta && <div className="mt-0.5 flex flex-wrap items-center gap-3 text-[13px] text-muted">{meta}</div>}
      </div>
    </li>
  );
}

function HistoryItem({ log, blockTime, last }: { log: ChainLog; blockTime?: number; last: boolean }) {
  const { history } = useCascade();
  const a = log.args;
  const meta = (
    <>
      {blockTime && <span className="tabular-nums">{formatDate(blockTime)}</span>}
      <TxLink hash={log.txHash} />
    </>
  );
  const row = (tone: string, title: string, detail?: ReactNode) => <HistoryRow tone={tone} title={title} detail={detail} meta={meta} last={last} />;

  switch (log.eventName) {
    case "CommitmentCreated":
      return row("bg-idle", "Funded", `${formatUsdc(a.amount)} deposited into escrow`);
    case "CommitmentTriggered": {
      const ev = history?.logs.find((l) => l.eventName === "EventAttested" && l.args.eventId === a.cause);
      const detail = ev ? (
        /^https?:/.test(ev.args.evidenceURI) ? (
          <>
            By a signed upstream event · <ExternalLink href={ev.args.evidenceURI}>release</ExternalLink>
          </>
        ) : (
          `By a signed upstream event · ${evidenceLabel(ev.args.evidenceURI)}`
        )
      ) : (
        `By a cascade, depth ${a.depth}`
      );
      return row("bg-trigger", "Triggered", detail);
    }
    case "ClaimSubmitted":
      return row("bg-review", "Claim submitted", `Claim #${Number(a.claimIdx) + 1}`);
    case "ClaimApproved":
      return row("bg-review", "Claim approved", `Claim #${Number(a.claimIdx) + 1}`);
    case "ClaimRejected":
      return row("bg-control", "Claim rejected", `Claim #${Number(a.claimIdx) + 1}`);
    case "CommitmentExecuted":
      return row("bg-positive", "Paid", `${formatUsdc(a.amount)} released${Number(a.depth) > 0 ? ` · cascade depth ${a.depth}` : ""}`);
    case "CommitmentRefunded":
      return row("bg-control", "Refunded", formatUsdc(a.amount));
    default:
      return row("bg-control", String(log.eventName));
  }
}
