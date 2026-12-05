"use client";

import { State, TriggerKind } from "@cascade/shared";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { ActivityList, AdapterStatus } from "@/components/ActivityFeed";
import { CascadeChains } from "@/components/CascadeChains";
import { GraphLegend } from "@/components/graph/GraphLegend";
import { Icon } from "@/components/icons";
import { Amount, ButtonLink, Card, CardHeader, EmptyState, HeaderLink, KpiStrip, Notice, Page, PageHeader, TxLink } from "@/components/ui";
import { useCascade } from "@/lib/cascade";
import { commitmentLabel, formatUsdc, projectById } from "@/lib/format";
import { isLive } from "@/lib/snapshot";
import { tellStory } from "@/lib/story";

// The graph library is only needed here, in the browser: load it after the page shell.
const EcosystemGraph = dynamic(() => import("@/components/graph/EcosystemGraph").then((m) => m.EcosystemGraph), { ssr: false });

const usdc = (n: bigint) => formatUsdc(n).replace(" USDC", "");
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const Pending = () => <span aria-label="Loading" className="inline-block h-7 w-20 rounded bg-raised align-middle" />;

/** True once the viewport is at least `px` wide; false on the server and on a phone. */
function useMinWidth(px: number): boolean {
  const query = `(min-width: ${px}px)`;
  return useSyncExternalStore(
    (onChange) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", onChange);
      return () => m.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** The graph's links as sentences, for a screen too narrow to read the graph. */
function EcosystemList() {
  const { snapshot } = useCascade();
  if (!snapshot) return <p className="border-t border-rule px-5 py-4 text-sm text-muted">Loading the ecosystem…</p>;
  const name = (id: number) => projectById(snapshot, id)?.name ?? `project #${id}`;
  const rows = [
    ...snapshot.projects
      .filter((p) => p.dependencies.length)
      .map((p) => ({ key: `p${p.id}`, subject: p.name, verb: "depends on", object: p.dependencies.map(name).join(", "), mono: false })),
    ...snapshot.commitments
      .filter((c) => c.trigger.kind === TriggerKind.COMMITMENT_EXECUTED)
      .map((c) => ({
        key: `c${c.id}`,
        subject: commitmentLabel(snapshot, c.id),
        verb: "pays out after",
        object: commitmentLabel(snapshot, c.trigger.sourceCommitmentId),
        mono: true,
      })),
  ];
  if (!rows.length) return <p className="border-t border-rule px-5 py-4 text-sm text-muted">No links between projects yet.</p>;
  return (
    <ul className="divide-y divide-rule border-t border-rule">
      {rows.map((r) => (
        <li key={r.key} className="px-5 py-3 text-sm">
          <span className={`font-medium text-ink ${r.mono ? "font-mono" : ""}`}>{r.subject}</span>
          <span className="text-muted"> {r.verb} </span>
          <span className={`font-medium text-ink ${r.mono ? "font-mono" : ""}`}>{r.object}</span>
        </li>
      ))}
    </ul>
  );
}

/** Overview: what money is waiting, and what will release it. */
export default function Overview() {
  const { snapshot, snapshotError, displayState } = useCascade();
  const commitments = snapshot?.commitments ?? [];
  const live = commitments.filter((c) => {
    const s = displayState(c.id);
    return s !== undefined && isLive(s);
  });
  const escrowed = live.reduce((sum, c) => sum + c.amount, 0n);
  const openBounties = commitments.filter((c) => {
    const s = displayState(c.id);
    return c.condition.requiresClaim && (s === State.TRIGGERED || s === State.CLAIMED);
  }).length;
  const paid = commitments.filter((c) => displayState(c.id) === State.EXECUTED);
  const paidTotal = paid.reduce((sum, c) => sum + c.amount, 0n);
  const links = snapshot?.projects.reduce((n, p) => n + p.dependencies.length, 0) ?? 0;
  const story = snapshot ? tellStory(snapshot, displayState) : undefined;
  const wide = useMinWidth(640);

  return (
    <Page>
      <PageHeader
        title="Overview"
        description={story?.finding ?? (snapshotError ? "The chain can't be read right now." : "Reading the chain…")}
        actions={
          <ButtonLink href="/commitments/new" variant="secondary">
            <Icon name="plus" className="h-4 w-4" />
            New commitment
          </ButtonLink>
        }
      />

      {snapshotError && (
        <div className="mb-6">
          <Notice tone="red">
            Can&apos;t read the chain: {snapshotError.message}. Check that the RPC is reachable and the contracts are deployed.
          </Notice>
        </div>
      )}

      <KpiStrip
        items={[
          { label: "In escrow", lead: true, value: snapshot ? <Amount value={usdc(escrowed)} /> : <Pending />, hint: snapshot ? `Held by ${plural(live.length, "live commitment")}` : undefined },
          { label: "Paid to contributors", value: snapshot ? <Amount value={usdc(paidTotal)} /> : <Pending />, hint: snapshot ? (paid.length ? plural(paid.length, "payout") : "No payouts yet") : undefined },
          { label: "Open bounties", value: snapshot ? openBounties : <Pending />, hint: snapshot ? (openBounties ? "Waiting for a fix or a review" : "None triggered yet") : undefined },
          { label: "Projects", value: snapshot ? snapshot.projects.length : <Pending />, hint: snapshot ? plural(links, "dependency link") : undefined },
        ]}
      />

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader
            title="Cascades"
            description="Each step pays out in the same transaction as the step above it."
            actions={<HeaderLink href="/commitments">All commitments</HeaderLink>}
          />
          {snapshot && !commitments.length ? (
            <EmptyState
              title="No commitments yet"
              body="A maintainer escrows funds against an upstream release to start a cascade."
              action={<ButtonLink href="/commitments/new" variant="secondary">New commitment</ButtonLink>}
            />
          ) : (
            <CascadeChains />
          )}
        </Card>

        <NextStepCard story={story} />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card className="overflow-hidden">
          <CardHeader title="Ecosystem" description="Who depends on whom, and which commitments react to each other." actions={wide ? <GraphLegend /> : undefined} />
          {wide ? (
            <div className="relative h-[440px] border-t border-rule bg-raised">
              {!snapshot && !snapshotError && <div className="absolute inset-0 flex items-center justify-center text-sm text-muted">Loading the ecosystem…</div>}
              <EcosystemGraph />
            </div>
          ) : (
            <EcosystemList />
          )}
        </Card>

        <Card className="flex flex-col">
          <CardHeader
            title="Activity"
            actions={
              <>
                <AdapterStatus />
                <HeaderLink href="/activity">View all</HeaderLink>
              </>
            }
          />
          <ActivityList limit={6} />
        </Card>
      </div>
    </Page>
  );
}

/** The leading bounty's way to a payout: done, current, still to come. No numbers: position says the order. */
function Progress({ steps }: { steps: NonNullable<ReturnType<typeof tellStory>["progress"]> }) {
  return (
    <ol className="mt-5 space-y-3 rounded-md bg-raised px-4 py-4" aria-label="Progress">
      {steps.map((st) => (
        <li key={st.label} className="flex items-start gap-3 text-sm leading-5">
          <span
            aria-hidden
            className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition-colors duration-500 ${
              st.status === "done" ? "bg-positive text-white" : st.status === "current" ? "border-2 border-ink bg-sheet" : "border-[1.5px] border-control bg-sheet"
            }`}
          >
            {st.status === "done" && <Icon name="check" className="h-2.5 w-2.5" strokeWidth={3} />}
          </span>
          <span className={st.status === "todo" ? "text-muted" : "text-ink"}>
            {st.label}
            <span className="sr-only"> ({st.status === "done" ? "done" : st.status === "current" ? "next" : "to come"})</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

function NextStepCard({ story }: { story?: ReturnType<typeof tellStory> }) {
  const { snapshot, history } = useCascade();
  const next = story?.next;

  // The last payout, with every payout that rode in the same transaction.
  const executions = history?.logs.filter((l) => l.eventName === "CommitmentExecuted") ?? [];
  const last = executions[executions.length - 1];
  const sameTx = last ? executions.filter((l) => l.txHash === last.txHash) : [];
  const lastTotal = sameTx.reduce((s, l) => s + BigInt(l.args.amount), 0n);

  return (
    <Card className="flex flex-col">
      <CardHeader title="Next step" />
      <div className="flex flex-1 flex-col px-5 pb-5">
        {next ? (
          <>
            <p className="text-base leading-6 font-semibold text-ink">{next.title}</p>
            <p className="mt-1.5 text-sm leading-6 text-ink/80">{next.body}</p>
          </>
        ) : (
          <div className="space-y-2" aria-busy>
            <div className="h-6 w-40 rounded bg-raised" />
            <div className="h-4 w-full rounded bg-raised" />
            <div className="h-4 w-2/3 rounded bg-raised" />
          </div>
        )}

        {story?.progress && <Progress steps={story.progress} />}

        {last && (
          <div className="mt-5 rounded-md bg-raised px-4 py-3 text-sm">
            <p className="text-muted">Last payout</p>
            <p className="mt-0.5 text-ink">
              {sameTx.map((l) => commitmentLabel(snapshot, Number(l.args.id))).join(" + ")} paid{" "}
              <span className="font-medium tabular-nums">{formatUsdc(lastTotal)}</span>
              {sameTx.length > 1 ? " in one transaction" : ""}
            </p>
            <TxLink hash={last.txHash} className="mt-1" />
          </div>
        )}

        {next && (
          <div className="mt-auto flex flex-wrap items-center gap-x-5 gap-y-3 pt-6">
            <ButtonLink href={next.href}>
              {next.action}
              <Icon name="arrowRight" className="h-4 w-4" />
            </ButtonLink>
            {next.about !== undefined && (
              <Link href={`/commitments/${next.about}`} className="text-sm font-medium text-muted hover:text-ink">
                Open {commitmentLabel(snapshot, next.about)}
              </Link>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
