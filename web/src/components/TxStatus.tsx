"use client";

import type { TxState } from "@/lib/tx";
import { Icon, Spinner } from "./icons";
import { TxLink } from "./ui";

const STEP_TEXT = {
  signing: "Waiting for wallet signature",
  pending: "Submitted, waiting for confirmation",
  confirmed: "Confirmed",
} as const;

/** One transaction's progress: signing → pending (explorer link) → confirmed. Renders nothing while idle. */
export function TxStatus({ tx }: { tx: TxState }) {
  if (tx.phase === "idle") return null;

  if (tx.phase === "error") {
    return (
      <div className="flex items-start gap-2 rounded-md border border-transparent bg-pill-negative px-3 py-2 text-sm">
        <Icon name="alert" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-negative" />
        <div className="min-w-0 flex-1">
          <div className="font-medium text-pill-negative-ink">{tx.label} failed</div>
          <div className="break-words text-negative">{tx.error}</div>
        </div>
        <TxLink hash={tx.hash} />
      </div>
    );
  }

  const done = tx.phase === "confirmed";
  const progress = tx.phase === "signing" ? 1 : tx.phase === "pending" ? 2 : 3;
  return (
    <div className="rounded-md border border-line bg-raised px-3 py-2 text-sm">
      <div className="flex items-center gap-2">
        {done ? <Icon name="check" className="h-3.5 w-3.5 text-positive" /> : <Spinner className="h-3.5 w-3.5 text-muted" />}
        <span className="font-medium text-ink">{tx.label}</span>
        <span className="ml-auto">
          <TxLink hash={tx.hash} />
        </span>
      </div>
      <div className="mt-1.5 flex items-center gap-2">
        <div className="flex flex-1 gap-1">
          {[1, 2, 3].map((i) => (
            <span
              key={i}
              className={`h-1 flex-1 rounded-full transition-colors ${i <= progress ? (done ? "bg-positive" : "bg-ink") : "bg-line"}`}
            />
          ))}
        </div>
        <span className={`text-[13px] ${done ? "text-positive" : "text-muted"}`}>{STEP_TEXT[tx.phase]}</span>
      </div>
    </div>
  );
}
