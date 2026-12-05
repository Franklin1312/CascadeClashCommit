import { State } from "@cascade/shared";
import { STATE_META } from "@/lib/format";

/** Legend for the graph card header: each swatch is the mark it explains. */
export function GraphLegend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted">
      {[State.ACTIVE, State.TRIGGERED, State.CLAIMED, State.EXECUTED].map((s) => (
        <span key={s} className="flex items-center gap-1.5">
          <span className={`h-2 w-2 rounded-full ${STATE_META[s].dot}`} />
          {STATE_META[s].label}
        </span>
      ))}
      <span className="flex items-center gap-1.5">
        <svg width="20" height="4" aria-hidden>
          <line x1="0" y1="2" x2="20" y2="2" stroke="#8dbcc7" strokeWidth="2" strokeDasharray="6 5" />
        </svg>
        Reacts to
      </span>
    </div>
  );
}
