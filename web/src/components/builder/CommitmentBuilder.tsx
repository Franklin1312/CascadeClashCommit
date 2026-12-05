"use client";

import { ActionType, EventType, Severity, TriggerKind, commitmentEngineAbi, mockUsdcAbi } from "@cascade/shared";
import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useAccount, useReadContract, useWriteContract } from "wagmi";
import { BountyEstimator } from "@/components/builder/BountyEstimator";
import { Icon } from "@/components/icons";
import { TxStatus } from "@/components/TxStatus";
import { Button, Card, CardHeader, Hint, Label, Notice, inputCls } from "@/components/ui";
import { useCascade } from "@/lib/cascade";
import { commitmentLabel, describeRule, formatUsdc, parseUsdc, projectById, SEVERITY_LABEL, type RuleDraft } from "@/lib/format";
import { isMaintainerOf } from "@/lib/snapshot";
import { useTxFlow } from "@/lib/tx";

const DEADLINES = [
  { label: "1 hour", s: 3600 },
  { label: "1 day", s: 86_400 },
  { label: "3 days", s: 3 * 86_400 },
  { label: "7 days", s: 7 * 86_400 },
  { label: "30 days", s: 30 * 86_400 },
];

const TYPES = [
  {
    action: ActionType.RELEASE_BOUNTY,
    title: "Migration bounty",
    body: "When an upstream project ships a critical release, pay the contributor whose fix your maintainers approve.",
  },
  {
    action: ActionType.MATCH_CLAIMANT,
    title: "Matching reward",
    body: "When another commitment pays out, automatically pay the same contributor from your escrow.",
  },
];

/** Type → When / If / Then → summary → approve USDC → createCommitment. */
export function CommitmentBuilder() {
  const { address } = useAccount();
  const { snapshot, deployment } = useCascade();
  const { writeContractAsync } = useWriteContract();
  const approveTx = useTxFlow();
  const createTx = useTxFlow();

  const myProjects = useMemo(() => snapshot?.projects.filter((p) => isMaintainerOf(p, address)) ?? [], [snapshot, address]);

  const [owner, setOwner] = useState<number>(0);
  const [triggerKind, setTriggerKind] = useState<number>(TriggerKind.UPSTREAM_EVENT);
  const [upstream, setUpstream] = useState<number>(0);
  const [source, setSource] = useState<number>(0);
  const [minSeverity, setMinSeverity] = useState<number>(Severity.HIGH);
  const [approvals, setApprovals] = useState<number>(1);
  const [deadlineS, setDeadlineS] = useState<number>(7 * 86_400);
  const [actionType, setActionType] = useState<number>(ActionType.RELEASE_BOUNTY);
  const [amountStr, setAmountStr] = useState("500");
  const [createdId, setCreatedId] = useState<number>();

  // Sensible defaults once data arrives.
  useEffect(() => {
    if (!owner && myProjects[0]) setOwner(myProjects[0].id);
  }, [myProjects, owner]);
  const ownerProject = snapshot?.projects.find((p) => p.id === owner);
  useEffect(() => {
    if (!snapshot || upstream) return;
    const dep = ownerProject?.dependencies[0] ?? snapshot.projects.find((p) => p.id !== owner)?.id;
    if (dep) setUpstream(dep);
  }, [snapshot, ownerProject, owner, upstream]);
  useEffect(() => {
    if (ownerProject) setApprovals((a) => Math.min(Math.max(a, ownerProject.threshold), ownerProject.maintainers.length));
  }, [ownerProject]);
  // The action decides the trigger kind and the claim requirement (contract rules).
  useEffect(() => {
    setTriggerKind(actionType === ActionType.MATCH_CLAIMANT ? TriggerKind.COMMITMENT_EXECUTED : TriggerKind.UPSTREAM_EVENT);
  }, [actionType]);
  useEffect(() => {
    if (!source && snapshot?.commitments.length) {
      const other = snapshot.commitments.find((c) => c.ownerProject !== owner) ?? snapshot.commitments[0];
      setSource(other.id);
    }
  }, [snapshot, owner, source]);

  const requiresClaim = actionType === ActionType.RELEASE_BOUNTY;
  const amount = parseUsdc(amountStr);
  const draft: RuleDraft = {
    ownerProject: owner,
    trigger: {
      kind: triggerKind,
      projectId: triggerKind === TriggerKind.UPSTREAM_EVENT ? upstream : 0,
      eventType: triggerKind === TriggerKind.UPSTREAM_EVENT ? EventType.CRITICAL_RELEASE : EventType.NONE,
      sourceCommitmentId: triggerKind === TriggerKind.COMMITMENT_EXECUTED ? source : 0,
    },
    condition: {
      minSeverity: triggerKind === TriggerKind.UPSTREAM_EVENT ? minSeverity : Severity.LOW,
      requiresClaim,
      approvalsRequired: requiresClaim ? approvals : 0,
      deadline: 0, // fixed at submission (onCreate: now + deadlineS); the preview shows it relatively
    },
    action: { actionType },
    amount: amount ?? 0n,
  };
  const preview = describeRule(snapshot, draft, DEADLINES.find((d) => d.s === deadlineS)?.label ?? `${deadlineS} seconds`);

  const { data: balance } = useReadContract({
    address: deployment.mockUSDC,
    abi: mockUsdcAbi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    query: { enabled: !!address, refetchInterval: 4_000 },
  });
  const { data: allowance, refetch: refetchAllowance } = useReadContract({
    address: deployment.mockUSDC,
    abi: mockUsdcAbi,
    functionName: "allowance",
    args: address ? [address, deployment.commitmentEngine] : undefined,
    query: { enabled: !!address },
  });

  const problem = !address
    ? "Connect a maintainer wallet to create a commitment."
    : !myProjects.length
      ? "This wallet doesn't maintain any registered project."
      : !amount || amount === 0n
        ? "Enter an escrow amount."
        : balance !== undefined && amount > balance
          ? `Not enough USDC: this wallet holds ${formatUsdc(balance)}. Mint test USDC in Sandbox.`
          : triggerKind === TriggerKind.UPSTREAM_EVENT && !upstream
            ? "Choose the upstream project."
            : triggerKind === TriggerKind.COMMITMENT_EXECUTED && !source
              ? "Choose the commitment to react to."
              : undefined;

  const needsApproval = !!amount && (allowance ?? 0n) < amount;

  async function onApprove() {
    if (!amount) return;
    const r = await approveTx.run(`Approve ${formatUsdc(amount)}`, () =>
      writeContractAsync({ address: deployment.mockUSDC, abi: mockUsdcAbi, functionName: "approve", args: [deployment.commitmentEngine, amount] }),
    );
    if (r) await refetchAllowance();
  }

  async function onCreate() {
    if (!amount) return;
    const deadline = BigInt(Math.floor(Date.now() / 1000) + deadlineS);
    const r = await createTx.run("Create commitment", () =>
      writeContractAsync({
        address: deployment.commitmentEngine,
        abi: commitmentEngineAbi,
        functionName: "createCommitment",
        args: [
          BigInt(owner),
          {
            kind: draft.trigger.kind,
            projectId: BigInt(draft.trigger.projectId),
            eventType: draft.trigger.eventType,
            sourceCommitmentId: BigInt(draft.trigger.sourceCommitmentId),
          },
          { ...draft.condition, deadline },
          { actionType, streamId: 0n },
          amount,
        ],
      }),
    );
    if (r) {
      // CommitmentCreated(id indexed, ...): topic[1] = id
      const log = r.logs.find((l) => l.address.toLowerCase() === deployment.commitmentEngine.toLowerCase());
      if (log?.topics[1]) setCreatedId(Number(BigInt(log.topics[1])));
      await refetchAllowance();
    }
  }

  const busy = approveTx.busy || createTx.busy;

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_360px]">
      {/* Sections lay out against the card's width, not the viewport's: with the app sidebar and the summary
          column, the card is only ~340–600px wide on 1024–1280px screens. */}
      <Card className="@container/builder">
        <Section title="Type" description="What this commitment pays for.">
          <div className="grid gap-3 @sm:grid-cols-2">
            {TYPES.map((t) => {
              const on = actionType === t.action;
              return (
                <button
                  key={t.action}
                  type="button"
                  onClick={() => setActionType(t.action)}
                  className={`flex flex-col rounded-lg border p-3.5 text-left transition-colors ${
                    on ? "border-ink bg-raised outline outline-1 -outline-offset-2 outline-ink" : "border-line hover:border-control"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-ink">{t.title}</span>
                    <span className={`flex h-4 w-4 items-center justify-center rounded-full border ${on ? "border-ink bg-ink" : "border-control"}`}>
                      {on && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                    </span>
                  </div>
                  <p className="mt-1 text-sm leading-5 text-muted">{t.body}</p>
                </button>
              );
            })}
          </div>
        </Section>

        <Section title="Owner" description="Only maintainers of this project can create its commitments.">
          <Label htmlFor="owner">Project</Label>
          <select id="owner" className={inputCls} value={owner} onChange={(e) => setOwner(Number(e.target.value))} disabled={!myProjects.length}>
            {!myProjects.length && <option value={0}>No project maintained by this wallet</option>}
            {myProjects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Section>

        <Section tag="When" title="Trigger" description="The event that arms this commitment.">
          {triggerKind === TriggerKind.UPSTREAM_EVENT ? (
            <div className="grid gap-4 @lg:grid-cols-2">
              <div>
                <Label htmlFor="upstream">Upstream project</Label>
                <select id="upstream" className={inputCls} value={upstream} onChange={(e) => setUpstream(Number(e.target.value))}>
                  {snapshot?.projects
                    .filter((p) => p.id !== owner)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <Label htmlFor="event">Event</Label>
                <select id="event" className={inputCls} value={EventType.CRITICAL_RELEASE} disabled>
                  <option value={EventType.CRITICAL_RELEASE}>Publishes a critical release</option>
                </select>
                <Hint>Detected from GitHub releases and signed by the oracle.</Hint>
              </div>
            </div>
          ) : (
            <div>
              <Label htmlFor="source">Commitment to react to</Label>
              <select id="source" className={inputCls} value={source} onChange={(e) => setSource(Number(e.target.value))}>
                {snapshot?.commitments.map((c) => (
                  <option key={c.id} value={c.id}>
                    {commitmentLabel(snapshot, c.id)} · {projectById(snapshot, c.ownerProject)?.name} · {formatUsdc(c.amount)}
                  </option>
                ))}
              </select>
              <Hint>Runs in the same transaction as that commitment&apos;s payout.</Hint>
            </div>
          )}
        </Section>

        <Section tag="If" title="Conditions" description="What must be true before funds move.">
          <div className="grid gap-4 @sm:grid-cols-2 @md:grid-cols-3">
            <div>
              <Label htmlFor="severity">Minimum severity</Label>
              <select
                id="severity"
                className={inputCls}
                value={minSeverity}
                onChange={(e) => setMinSeverity(Number(e.target.value))}
                disabled={triggerKind !== TriggerKind.UPSTREAM_EVENT}
              >
                {[0, 1, 2, 3].map((s) => (
                  <option key={s} value={s}>
                    {SEVERITY_LABEL[s]} or higher
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="approvals">Maintainer approvals</Label>
              <select
                id="approvals"
                className={inputCls}
                value={approvals}
                onChange={(e) => setApprovals(Number(e.target.value))}
                disabled={!requiresClaim || !ownerProject}
              >
                {!requiresClaim && <option>Not required</option>}
                {requiresClaim && !ownerProject && <option>Pick an owner first</option>}
                {requiresClaim &&
                  ownerProject &&
                  Array.from({ length: ownerProject.maintainers.length - ownerProject.threshold + 1 }, (_, i) => ownerProject.threshold + i).map((n) => (
                    <option key={n} value={n}>
                      {n} of {ownerProject.maintainers.length}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <Label htmlFor="deadline">Deadline</Label>
              <select id="deadline" className={inputCls} value={deadlineS} onChange={(e) => setDeadlineS(Number(e.target.value))}>
                {DEADLINES.map((d) => (
                  <option key={d.s} value={d.s}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <Hint>
            {requiresClaim
              ? "A contributor submits their pull request as a claim; it pays out once enough maintainers approve. Unused escrow can be refunded after the deadline."
              : "No claim is needed: it pays out automatically when triggered. Unused escrow can be refunded after the deadline."}
          </Hint>
        </Section>

        <Section tag="Then" title="Payout" description="Deposited into escrow now, released by the contract.">
          <div className="max-w-xs">
            <Label htmlFor="amount">Escrow amount</Label>
            <div className="relative">
              <input id="amount" className={`${inputCls} pr-14 tabular-nums`} value={amountStr} onChange={(e) => setAmountStr(e.target.value)} inputMode="decimal" />
              <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted">USDC</span>
            </div>
            <Hint>Wallet balance: {balance !== undefined ? formatUsdc(balance) : "–"}</Hint>
          </div>
          <BountyEstimator escrowAmount={amount} />
        </Section>
      </Card>

      <div className="space-y-4 lg:sticky lg:top-6">
        <Card>
          <CardHeader title="Summary" />
          <div className="space-y-3 px-5 pt-1 pb-4 text-sm leading-5">
            <SummaryRow tag="When">{preview.when.replace(/^When /, "")}</SummaryRow>
            <SummaryRow tag="If">{preview.cond.replace(/^if /, "")}</SummaryRow>
            <SummaryRow tag="Then">{preview.then.replace(/^then /, "").replace(/\.$/, "")}</SummaryRow>
          </div>
          <div className="flex items-baseline justify-between border-t border-rule px-5 py-3">
            <span className="text-sm text-muted">Deposit</span>
            <span className="text-base font-semibold tabular-nums">{amount ? formatUsdc(amount) : "–"}</span>
          </div>
        </Card>

        <Card>
          <CardHeader title="Fund and create" description="Two wallet transactions." />
          <div className="space-y-3 px-5 pt-1 pb-5">
            <ol className="space-y-2 text-sm">
              <Step done={!problem && !needsApproval} active={!problem && needsApproval}>
                Allow the engine to move {amount ? formatUsdc(amount) : "the escrow"}
              </Step>
              <Step done={createdId !== undefined} active={!problem && !needsApproval && createdId === undefined}>
                Create the commitment and deposit escrow
              </Step>
            </ol>

            {problem && <Notice tone="amber">{problem}</Notice>}

            {createdId !== undefined ? (
              <Notice tone="green">
                <span className="font-medium">{commitmentLabel(snapshot, createdId)} created.</span>{" "}
                <Link href={`/commitments/${createdId}`} className="font-medium underline underline-offset-2">
                  View commitment
                </Link>
              </Notice>
            ) : needsApproval ? (
              <Button className="w-full" disabled={!!problem || busy} onClick={onApprove}>
                Approve {amount ? formatUsdc(amount) : ""}
              </Button>
            ) : (
              <Button className="w-full" disabled={!!problem || busy} onClick={onCreate}>
                Create commitment
              </Button>
            )}

            <TxStatus tx={approveTx} />
            <TxStatus tx={createTx} />
          </div>
        </Card>
      </div>
    </div>
  );
}

function Section({ tag, title, description, children }: { tag?: string; title: string; description: string; children: ReactNode }) {
  return (
    <fieldset className="grid gap-4 border-b border-rule px-5 py-6 last:border-b-0 @2xl/builder:grid-cols-[200px_minmax(0,1fr)]">
      <div>
        {/* The rule reads as a sentence down the page: When, If, Then. */}
        <legend className="text-base font-semibold text-ink">{tag ?? title}</legend>
        <p className="mt-1 text-sm leading-5 text-muted">{tag ? `${title}: ${description.charAt(0).toLowerCase()}${description.slice(1)}` : description}</p>
      </div>
      <div className="@container min-w-0">{children}</div>
    </fieldset>
  );
}

function SummaryRow({ tag, children }: { tag: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[44px_1fr] gap-2">
      <span className="font-semibold text-ink">{tag}</span>
      <span className="text-ink">{children}</span>
    </div>
  );
}

/** One of the two wallet transactions: done, next, or waiting. Marked by state, not numbered. */
function Step({ done, active, children }: { done: boolean; active: boolean; children: ReactNode }) {
  return (
    <li className="flex items-start gap-2.5">
      <span
        aria-hidden
        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
          done ? "bg-positive text-white" : active ? "border-2 border-ink bg-sheet" : "border-[1.5px] border-control bg-sheet"
        }`}
      >
        {done && <Icon name="check" className="h-2.5 w-2.5" strokeWidth={3} />}
      </span>
      <span className={done ? "text-muted" : active ? "text-ink" : "text-muted"}>
        {children}
        <span className="sr-only">{done ? " (done)" : active ? " (next)" : ""}</span>
      </span>
    </li>
  );
}
