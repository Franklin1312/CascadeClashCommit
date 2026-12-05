"use client";

import { State, mockUsdcAbi } from "@cascade/shared";
import Link from "next/link";
import { useAccount, useReadContract } from "wagmi";
import { ClaimForm } from "@/components/claims";
import { Icon } from "@/components/icons";
import { Card, CardHeader, EmptyState, Page, PageHeader, Pill, StateBadge } from "@/components/ui";
import { useCascade } from "@/lib/cascade";
import { CLAIM_STATUS, commitmentLabel, describeRule, formatUsdc, projectById, repoPath, timeLeft } from "@/lib/format";

const usdc = (n: bigint) => formatUsdc(n).replace(" USDC", "");

export default function BountiesPage() {
  const { address } = useAccount();
  const { snapshot, displayState, deployment } = useCascade();
  const { data: balance } = useReadContract({
    address: deployment.mockUSDC,
    abi: mockUsdcAbi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    query: { enabled: !!address, refetchInterval: 3_000 },
  });

  const me = address?.toLowerCase();
  const open =
    snapshot?.commitments.filter((c) => {
      const s = displayState(c.id);
      return c.condition.requiresClaim && (s === State.TRIGGERED || s === State.CLAIMED);
    }) ?? [];
  // Bounties that exist but haven't fired: what opens here next.
  const waiting = snapshot?.commitments.filter((c) => c.condition.requiresClaim && displayState(c.id) === State.ACTIVE) ?? [];
  const waitingTotal = waiting.reduce((s, c) => s + c.amount, 0n);
  const mine = snapshot?.commitments.flatMap((c) => c.claims.filter((cl) => me && cl.claimant.toLowerCase() === me).map((cl) => ({ c, cl }))) ?? [];
  const earned = snapshot?.commitments.filter((c) => me && c.executedRecipient?.toLowerCase() === me) ?? [];
  const earnedTotal = earned.reduce((s, c) => s + c.amount, 0n);

  return (
    <Page>
      <PageHeader
        title="Open bounties"
        description="Commitments that have been triggered and pay for an approved fix. Submit your pull request as a claim."
        actions={
          address ? (
            <p className="text-sm text-muted">
              Your balance <span className="ml-1 font-medium text-ink tabular-nums">{formatUsdc(balance ?? 0n)}</span>
            </p>
          ) : undefined
        }
      />

      <div className="space-y-4">
        {!open.length && (
          <Card>
            <CardHeader title="Open now" />
            <EmptyState
              title="No open bounties"
              body="A bounty opens here as soon as a signed upstream event triggers one of the commitments below."
            />
          </Card>
        )}
        {open.map((c) => {
          const owner = projectById(snapshot, c.ownerProject);
          const rule = describeRule(snapshot, c);
          return (
            <Card key={c.id}>
              <div className="flex flex-wrap items-start justify-between gap-4 px-5 py-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/commitments/${c.id}`} className="font-mono text-base font-semibold text-ink hover:text-accent">
                      {commitmentLabel(snapshot, c.id)}
                    </Link>
                    <span className="text-sm text-muted">{owner?.name}</span>
                    <StateBadge state={displayState(c.id)} />
                  </div>
                  <p className="mt-1 text-sm text-muted">{rule.when}.</p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted">
                    {owner && (
                      <a href={owner.repoUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 hover:text-ink">
                        <Icon name="github" className="h-3.5 w-3.5" />
                        {repoPath(owner.repoUrl)}
                      </a>
                    )}
                    <span className="flex items-center gap-1">
                      <Icon name="clock" className="h-3.5 w-3.5" />
                      {timeLeft(c.condition.deadline)}
                    </span>
                    <span className="flex items-center gap-1">
                      <Icon name="pr" className="h-3.5 w-3.5" />
                      {c.claims.length} claim{c.claims.length === 1 ? "" : "s"}
                    </span>
                    <span className="flex items-center gap-1">
                      <Icon name="check" className="h-3.5 w-3.5" />
                      {c.condition.approvalsRequired} approval{c.condition.approvalsRequired === 1 ? "" : "s"} needed
                    </span>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-2xl leading-8 font-semibold tabular-nums">{formatUsdc(c.amount)}</div>
                  <div className="text-[13px] text-muted">Bounty</div>
                </div>
              </div>
              <div className="border-t border-line bg-raised px-5 py-4">
                <ClaimForm c={c} />
              </div>
            </Card>
          );
        })}

        {waiting.length > 0 && (
          <Card>
            <CardHeader
              title="Waiting for a trigger"
              description={`${formatUsdc(waitingTotal)} in escrow opens as bounties when these conditions are met.`}
            />
            <ul className="divide-y divide-rule border-t border-rule">
              {waiting.map((c) => (
                <li key={c.id}>
                  <Link href={`/commitments/${c.id}`} className="flex items-start justify-between gap-4 px-5 py-3 transition-colors hover:bg-raised">
                    <div className="min-w-0">
                      <span className="font-mono text-sm font-medium text-ink">{commitmentLabel(snapshot, c.id)}</span>
                      <span className="text-sm text-muted"> · {projectById(snapshot, c.ownerProject)?.name}</span>
                      <p className="mt-0.5 text-sm text-ink">{describeRule(snapshot, c).when}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-sm font-medium text-ink tabular-nums">
                        {usdc(c.amount)}
                        <span className="ml-1 text-[13px] font-normal text-muted">USDC</span>
                      </div>
                      <div className="text-[13px] text-muted tabular-nums">{timeLeft(c.condition.deadline)}</div>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>

      {address && (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader title="Your claims" />
            {mine.length ? (
              <ul className="divide-y divide-rule text-sm">
                {mine.map(({ c, cl }) => (
                  <li key={`${c.id}-${cl.idx}`} className="flex items-center justify-between gap-3 px-5 py-3">
                    <div className="min-w-0">
                      <Link href={`/commitments/${c.id}`} className="font-mono font-medium text-ink hover:text-accent">
                        {commitmentLabel(snapshot, c.id)}
                      </Link>
                      <div className="truncate text-[13px] text-muted">{cl.prUrl.replace(/^https:\/\/github\.com\//, "")}</div>
                    </div>
                    <Pill tone={CLAIM_STATUS[cl.status].tone}>{CLAIM_STATUS[cl.status].label}</Pill>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="No claims submitted" />
            )}
          </Card>
          <Card>
            <CardHeader title="Payouts" actions={earned.length ? <span className="text-sm font-medium tabular-nums">{formatUsdc(earnedTotal)}</span> : undefined} />
            {earned.length ? (
              <ul className="divide-y divide-rule text-sm">
                {earned.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-3 px-5 py-3">
                    <div>
                      <Link href={`/commitments/${c.id}`} className="font-mono font-medium text-ink hover:text-accent">
                        {commitmentLabel(snapshot, c.id)}
                      </Link>
                      <span className="text-muted"> · {projectById(snapshot, c.ownerProject)?.name}</span>
                      {c.depth > 0 && <div className="text-[13px] text-muted">Via cascade (depth {c.depth})</div>}
                    </div>
                    <span className="font-medium text-positive tabular-nums">+{formatUsdc(c.amount)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="No payouts yet" />
            )}
          </Card>
        </div>
      )}
    </Page>
  );
}
