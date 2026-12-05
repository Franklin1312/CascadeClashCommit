"use client";

import { State } from "@cascade/shared";
import { useState } from "react";
import { CommitmentsTable } from "@/components/CommitmentsTable";
import { Icon } from "@/components/icons";
import { ButtonLink, Card, EmptyState, Page, PageHeader } from "@/components/ui";
import { useCascade } from "@/lib/cascade";
import { formatUsdc } from "@/lib/format";
import { isLive } from "@/lib/snapshot";

const FILTERS: { key: string; label: string; match: (s?: number) => boolean }[] = [
  { key: "all", label: "All", match: () => true },
  { key: "active", label: "Active", match: (s) => s === State.ACTIVE },
  { key: "triggered", label: "Triggered", match: (s) => s === State.TRIGGERED },
  { key: "review", label: "In review", match: (s) => s === State.CLAIMED },
  { key: "executed", label: "Executed", match: (s) => s === State.EXECUTED },
  { key: "closed", label: "Expired or refunded", match: (s) => s === State.EXPIRED || s === State.REFUNDED },
];

export default function CommitmentsPage() {
  const { snapshot, displayState } = useCascade();
  const [filter, setFilter] = useState("all");
  const all = [...(snapshot?.commitments ?? [])].reverse();
  const active = FILTERS.find((f) => f.key === filter)!;
  const rows = all.filter((c) => active.match(displayState(c.id)));
  const held = rows.filter((c) => {
    const s = displayState(c.id);
    return s !== undefined && isLive(s);
  });
  const heldTotal = held.reduce((s, c) => s + c.amount, 0n);

  return (
    <Page>
      <PageHeader
        title="Commitments"
        description="Every WHEN / IF / THEN rule on-chain, with the escrow it holds and where it is in its lifecycle."
        actions={
          <ButtonLink href="/commitments/new">
            <Icon name="plus" className="h-4 w-4" />
            New commitment
          </ButtonLink>
        }
      />

      <Card>
        <div role="tablist" aria-label="Filter by state" className="flex gap-5 overflow-x-auto border-b border-line px-5">
          {FILTERS.map((f) => {
            const count = all.filter((c) => f.match(displayState(c.id))).length;
            const on = f.key === filter;
            return (
              <button
                key={f.key}
                role="tab"
                aria-selected={on}
                onClick={() => setFilter(f.key)}
                className={`-mb-px flex shrink-0 items-center gap-1.5 border-b-2 py-3 text-sm whitespace-nowrap transition-colors ${
                  on ? "border-ink font-medium text-ink" : "border-transparent text-muted hover:text-ink"
                }`}
              >
                {f.label}
                <span className={`tabular-nums ${on ? "text-ink" : "text-muted"}`}>{count}</span>
              </button>
            );
          })}
        </div>
        {rows.length > 0 && (
          <p className="px-5 pt-3 pb-1 text-[13px] text-muted tabular-nums">
            {rows.length} commitment{rows.length === 1 ? "" : "s"}
            {held.length ? ` · ${formatUsdc(heldTotal)} held in escrow` : ""}
          </p>
        )}
        <CommitmentsTable
          commitments={rows}
          empty={
            <div className="pt-5">
              <EmptyState
                title={filter === "all" ? "No commitments yet" : `No ${active.label.toLowerCase()} commitments`}
                body={filter === "all" ? "Commitments you and other maintainers create appear here." : undefined}
              />
            </div>
          }
        />
      </Card>
    </Page>
  );
}
