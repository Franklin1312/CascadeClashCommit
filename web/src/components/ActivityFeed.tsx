"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useMemo } from "react";
import { useAdapterEvents, type StageEvent } from "@/lib/adapter";
import { useCascade } from "@/lib/cascade";
import { clockTime, commitmentLabel, evidenceLabel, formatUsdc, projectById, shortAddr } from "@/lib/format";
import type { ChainLog } from "@/lib/history";
import type { Snapshot } from "@/lib/snapshot";
import type { IconName } from "./icons";
import { ExternalLink, TxLink } from "./ui";

type Tone = "critical" | "trigger" | "success" | "claim" | "info" | "error" | "adapter";

interface FeedItem {
  key: string;
  ts: number;
  tone: Tone;
  icon: IconName;
  title: string;
  detail?: string;
  txHash?: string;
  links?: { href: string; label: string }[];
}

/** One status mark per row: the colour of what happened. Adapter pipeline stages are hollow (off-chain). */
const TONE: Record<Tone, string> = {
  critical: "bg-negative",
  trigger: "bg-trigger",
  claim: "bg-review",
  success: "bg-positive",
  info: "bg-idle",
  error: "bg-negative",
  adapter: "border-[1.5px] border-muted bg-sheet",
};

const isHttp = (u?: string) => !!u && /^https?:\/\//.test(u);

function adapterItem(e: StageEvent, s?: Snapshot): FeedItem {
  const project = e.projectId ? (projectById(s, Number(e.projectId))?.name ?? `project #${e.projectId}`) : "";
  const evidence = isHttp(e.evidenceURI) ? [{ href: e.evidenceURI!, label: "Release" }] : [];
  const base = { key: `adapter-${e.id}-${e.ts}`, ts: e.ts, txHash: e.txHash };
  switch (e.stage) {
    case "received":
      return {
        ...base,
        tone: "adapter",
        icon: e.source === "github" ? "github" : "wrench",
        title: e.source === "github" ? "Release webhook received" : "Simulated release received",
        detail: [project, e.version].filter(Boolean).join(" · "),
        links: evidence,
      };
    case "signed":
      return { ...base, tone: "adapter", icon: "pen", title: "Attestation signed", detail: "EIP-712, attester key" };
    case "tx_pending":
      return { ...base, tone: "adapter", icon: "clock", title: "Attestation submitted", detail: "Waiting for the next block" };
    case "confirmed":
      return {
        ...base,
        tone: "adapter",
        icon: "box",
        title: "Attestation confirmed",
        detail: e.triggered?.length
          ? `Triggered ${e.triggered.map((id) => commitmentLabel(s, Number(id))).join(", ")}`
          : "No commitments triggered",
      };
    case "error":
      return { ...base, tone: "error", icon: "alert", title: "Adapter error", detail: e.message };
  }
}

function chainItem(l: ChainLog, s: Snapshot | undefined, ts: number): FeedItem {
  const a = l.args;
  const label = a.id !== undefined ? commitmentLabel(s, Number(a.id)) : "";
  const base = { key: l.key, ts, txHash: l.txHash };
  switch (l.eventName) {
    case "EventAttested": {
      const p = projectById(s, Number(a.projectId))?.name ?? `project #${a.projectId}`;
      return {
        ...base,
        tone: "critical",
        icon: "alert",
        title: `Critical release attested for ${p}`,
        detail: isHttp(a.evidenceURI) ? undefined : evidenceLabel(String(a.evidenceURI)),
        links: isHttp(a.evidenceURI) ? [{ href: a.evidenceURI, label: "Evidence" }] : [],
      };
    }
    case "CommitmentCreated":
      return { ...base, tone: "info", icon: "lock", title: `${label} created`, detail: `${formatUsdc(a.amount)} escrowed` };
    case "CommitmentTriggered":
      return {
        ...base,
        tone: "trigger",
        icon: "activity",
        title: `${label} triggered`,
        detail: Number(a.depth) === 0 ? "By upstream event" : `By cascade, depth ${a.depth}`,
      };
    case "ClaimSubmitted":
      return {
        ...base,
        tone: "claim",
        icon: "pr",
        title: `Claim submitted on ${label}`,
        detail: `By ${shortAddr(a.claimant)}`,
        links: isHttp(a.prUrl) ? [{ href: a.prUrl, label: "Pull request" }] : [],
      };
    case "ClaimApproved":
      return { ...base, tone: "claim", icon: "check", title: `Claim on ${label} approved`, detail: `By ${shortAddr(a.maintainer)}` };
    case "ClaimRejected":
      return { ...base, tone: "info", icon: "x", title: `Claim on ${label} rejected`, detail: `By ${shortAddr(a.maintainer)}` };
    case "CommitmentExecuted":
      return {
        ...base,
        tone: "success",
        icon: "send",
        title: `${label} paid ${formatUsdc(a.amount)}`,
        detail: `To ${shortAddr(a.recipient)}${Number(a.depth) > 0 ? ` · cascade depth ${a.depth}` : ""}`,
      };
    case "CommitmentRefunded":
      return { ...base, tone: "info", icon: "refund", title: `${label} refunded`, detail: formatUsdc(a.amount) };
    case "ProjectRegistered":
      return { ...base, tone: "info", icon: "folder", title: `Project registered: ${a.name}` };
    case "DependencyAdded": {
      const up = projectById(s, Number(a.upstream))?.name ?? `#${a.upstream}`;
      const down = projectById(s, Number(a.downstream))?.name ?? `#${a.downstream}`;
      return { ...base, tone: "info", icon: "link", title: `${down} now depends on ${up}` };
    }
  }
}

/** Adapter stages (SSE) merged with on-chain events, newest first. */
function useActivityItems(limit: number): FeedItem[] {
  const { history, snapshot, queuedKeys, playedAt } = useCascade();
  const { events } = useAdapterEvents();
  return useMemo(() => {
    const chain = (history?.logs ?? [])
      .filter((l) => !queuedKeys.has(l.key)) // hold back until the cascade animation reaches it
      .map((l, i) => {
        const blockTs = history?.blockTimes[l.blockNumber.toString()];
        const ts = playedAt[l.key] ?? (blockTs ? blockTs * 1000 + l.logIndex : i);
        return chainItem(l, snapshot, ts);
      });
    const adapter = events.map((e) => adapterItem(e, snapshot));
    return [...chain, ...adapter].sort((a, b) => b.ts - a.ts).slice(0, limit);
  }, [history, snapshot, queuedKeys, playedAt, events, limit]);
}

export function ActivityList({ variant = "compact", limit = 60 }: { variant?: "compact" | "full"; limit?: number }) {
  const items = useActivityItems(limit);
  const { history, historyError, refresh } = useCascade();
  const failed = !history && historyError ? <HistoryError error={historyError} onRetry={refresh} /> : null;
  if (!items.length)
    return (
      failed ?? (
        <p className="mx-5 mb-5 rounded-md border border-dashed border-control px-4 py-4 text-sm text-muted">
          {history ? "No activity yet. Releases, claims and payouts appear here as they happen." : "Loading activity…"}
        </p>
      )
    );

  const full = variant === "full";
  return (
    <ul className={full ? "divide-y divide-rule border-t border-rule" : "pb-2"}>
      <AnimatePresence initial={false}>
        {items.map((it) => (
          <motion.li
            key={it.key}
            layout="position"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
            className={full ? "flex items-start gap-4 px-5 py-3.5" : "flex items-start gap-3 px-5 py-2.5"}
          >
            {full && <span className="hidden w-[72px] shrink-0 pt-0.5 text-sm text-muted tabular-nums sm:block">{clockTime(it.ts)}</span>}
            <span aria-hidden className={`mt-[7px] h-2 w-2 shrink-0 rounded-full ${TONE[it.tone]}`} />
            <div className="min-w-0 flex-1">
              <div className="text-sm leading-6 font-medium text-ink">{it.title}</div>
              {it.detail && <div className="truncate text-sm leading-5 text-muted">{it.detail}</div>}
              {(it.txHash || it.links?.length || !full) && (
                <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[13px] leading-5">
                  {!full && <span className="text-muted tabular-nums">{clockTime(it.ts)}</span>}
                  {full && <span className="text-muted tabular-nums sm:hidden">{clockTime(it.ts)}</span>}
                  <TxLink hash={it.txHash} />
                  {it.links?.map((lk) => (
                    <ExternalLink key={lk.href} href={lk.href}>
                      {lk.label}
                    </ExternalLink>
                  ))}
                </div>
              )}
            </div>
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  );
}

/** Inside the block that failed: what failed, why if we know, and a retry. Live events still arrive. */
export function HistoryError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const ranged = /block range|eth_getLogs/i.test(error.message);
  return (
    <div className="mx-5 mb-5 rounded-md bg-pill-negative px-4 py-3 text-sm leading-5 text-pill-negative-ink">
      <p className="font-medium">Couldn&apos;t read past events from the chain.</p>
      <p className="mt-0.5">
        {ranged
          ? "The RPC limits eth_getLogs to a few blocks per request, so history since the deploy block can't load. Use an RPC without that limit. New events still appear live."
          : "The RPC refused the log query. New events still appear live."}
      </p>
      <button type="button" onClick={onRetry} className="mt-2 font-medium underline underline-offset-2 hover:no-underline">
        Retry
      </button>
    </div>
  );
}

export function AdapterStatus() {
  const { connected } = useAdapterEvents();
  return (
    <span className="flex items-center gap-1.5 text-sm text-muted">
      <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${connected ? "bg-positive" : "bg-control"}`} />
      {connected ? "Live" : "Adapter offline"}
    </span>
  );
}
