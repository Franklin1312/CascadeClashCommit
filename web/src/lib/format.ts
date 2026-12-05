import { ActionType, EventType, Severity, State, TriggerKind, USDC_DECIMALS, enumName } from "@cascade/shared";
import { formatUnits, parseUnits } from "viem";
import type { Commitment, Project, Snapshot } from "./snapshot";

export function formatUsdc(amount: bigint): string {
  const s = formatUnits(amount, USDC_DECIMALS);
  const [whole, frac = ""] = s.split(".");
  const pretty = Number(whole).toLocaleString("en-US");
  return `${frac && Number(frac) !== 0 ? `${pretty}.${frac.slice(0, 2).padEnd(2, "0")}` : pretty} USDC`;
}

export function parseUsdc(input: string): bigint | undefined {
  if (!/^\d+(\.\d{0,6})?$/.test(input.trim())) return undefined;
  return parseUnits(input.trim(), USDC_DECIMALS);
}

export const shortAddr = (a?: string) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "");
export const shortHash = (h?: string) => (h ? `${h.slice(0, 10)}…${h.slice(-6)}` : "");

export interface StateMeta {
  /** Contract enum name, stable for data-* attributes. */
  key: string;
  label: string;
  /** Pale pill pair. */
  badge: string;
  /** Solid status mark. */
  dot: string;
  border: string;
  /** Same colour as `dot`, for SVG and inline styles. */
  hex: string;
}

export const STATE_META: Record<number, StateMeta> = {
  [State.ACTIVE]: { key: "ACTIVE", label: "Active", badge: "bg-pill-neutral text-pill-neutral-ink", dot: "bg-idle", border: "border-control", hex: "#8b9093" },
  [State.TRIGGERED]: { key: "TRIGGERED", label: "Triggered", badge: "bg-pill-trigger text-pill-trigger-ink", dot: "bg-trigger", border: "border-trigger", hex: "#a86f0c" },
  [State.CLAIMED]: { key: "CLAIMED", label: "In review", badge: "bg-pill-review text-pill-review-ink", dot: "bg-review", border: "border-review", hex: "#2f70bb" },
  [State.EXECUTED]: { key: "EXECUTED", label: "Executed", badge: "bg-pill-positive text-pill-positive-ink", dot: "bg-positive", border: "border-positive", hex: "#1e7b4f" },
  [State.EXPIRED]: { key: "EXPIRED", label: "Expired", badge: "bg-pill-neutral text-muted", dot: "bg-control", border: "border-control", hex: "#cbcfd1" },
  [State.REFUNDED]: { key: "REFUNDED", label: "Refunded", badge: "bg-pill-neutral text-muted", dot: "bg-control", border: "border-control", hex: "#cbcfd1" },
};

export const CLAIM_STATUS: Record<number, { label: string; tone: "amber" | "green" | "red" }> = {
  0: { label: "Pending review", tone: "amber" },
  1: { label: "Approved", tone: "green" },
  2: { label: "Rejected", tone: "red" },
};

export function commitmentType(c: { action: { actionType: number } }): string {
  if (c.action.actionType === ActionType.RELEASE_BOUNTY) return "Migration bounty";
  if (c.action.actionType === ActionType.MATCH_CLAIMANT) return "Matching reward";
  return String(enumName(ActionType, c.action.actionType));
}

/** Compact WHEN → THEN for tables. */
export function shortRule(s: Snapshot | undefined, c: Commitment): { when: string; then: string } {
  let when: string;
  if (c.trigger.kind === TriggerKind.UPSTREAM_EVENT) {
    const up = projectById(s, c.trigger.projectId)?.name ?? `project #${c.trigger.projectId}`;
    when = `${up} ${EVENT_LABEL[c.trigger.eventType] ?? "event"}`;
    if (c.condition.minSeverity > Severity.LOW) when += ` (≥ ${SEVERITY_LABEL[c.condition.minSeverity]})`;
  } else {
    const src = s?.commitments.some((x) => x.id === c.trigger.sourceCommitmentId);
    when = src ? `${commitmentLabel(s, c.trigger.sourceCommitmentId)} executes` : `commitment #${c.trigger.sourceCommitmentId} executes`;
  }
  const then =
    c.action.actionType === ActionType.RELEASE_BOUNTY
      ? "pay approved contributor"
      : c.action.actionType === ActionType.MATCH_CLAIMANT
        ? `match ${commitmentLabel(s, c.trigger.sourceCommitmentId)}'s payout`
        : String(enumName(ActionType, c.action.actionType)).toLowerCase();
  return { when, then };
}

/** Short label for non-URL evidence, e.g. "simulated://project/1/releases/v1.2-critical" → "Simulated release v1.2-critical". */
export function evidenceLabel(uri: string): string {
  if (uri.startsWith("simulated://")) return `Simulated release ${uri.split("/").pop()}`;
  return uri;
}

export function clockTime(ms: number): string {
  return new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export const SEVERITY_LABEL: Record<number, string> = { 0: "Low", 1: "Medium", 2: "High", 3: "Critical" };
export const EVENT_LABEL: Record<number, string> = {
  [EventType.CRITICAL_RELEASE]: "critical release",
  [EventType.BREAKING_RELEASE]: "breaking release",
  [EventType.MAINTAINER_INACTIVE]: "maintainer-inactive signal",
};

/** "Library A" → "A", "Project B" → "B", "Fancy Lib" → "FL". */
export function projectShort(p?: Project): string {
  if (!p) return "?";
  const words = p.name.trim().split(/\s+/);
  const last = words[words.length - 1];
  if (last.length <= 2) return last.toUpperCase();
  return words.map((w) => w[0]).join("").toUpperCase();
}

export function projectById(s: Snapshot | undefined, id: number): Project | undefined {
  return s?.projects.find((p) => p.id === id);
}

/** Human label used in the spec: B#1 = the first commitment owned by Project B. */
export function commitmentLabel(s: Snapshot | undefined, id: number): string {
  const c = s?.commitments.find((x) => x.id === id);
  if (!s || !c) return `#${id}`;
  const ordinal = s.commitments.filter((x) => x.ownerProject === c.ownerProject && x.id <= id).length;
  return `${projectShort(projectById(s, c.ownerProject))}#${ordinal}`;
}

export function repoPath(url: string): string {
  return url.replace(/^https?:\/\/(www\.)?github\.com\//, "");
}

export function formatDate(unix: number): string {
  return new Date(unix * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function timeLeft(deadline: number, now = Date.now() / 1000): string {
  const s = Math.floor(deadline - now);
  if (s <= 0) return "expired";
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d > 0 ? `${d}d ${h}h left` : h > 0 ? `${h}h ${m}m left` : `${m}m left`;
}

export interface RuleDraft {
  ownerProject: number;
  trigger: { kind: number; projectId: number; eventType: number; sourceCommitmentId: number };
  condition: { minSeverity: number; requiresClaim: boolean; approvalsRequired: number; deadline: number };
  action: { actionType: number };
  amount: bigint;
}

/**
 * Plain-English WHEN / IF / THEN sentence (builder preview + detail page).
 * `within` (e.g. "7 days") describes a draft whose deadline is only fixed when it is created; it keeps the
 * builder's prerendered HTML free of clock times, which would never match the browser's.
 */
export function describeRule(
  s: Snapshot | undefined,
  r: RuleDraft | Commitment,
  within?: string,
): { when: string; cond: string; then: string } {
  const owner = projectById(s, r.ownerProject);
  const ownerName = owner?.name ?? (r.ownerProject ? `project #${r.ownerProject}` : "the owner project");
  let when: string;
  if (r.trigger.kind === TriggerKind.UPSTREAM_EVENT) {
    const up = projectById(s, r.trigger.projectId)?.name ?? `project #${r.trigger.projectId}`;
    when = `When ${up} publishes a ${EVENT_LABEL[r.trigger.eventType] ?? String(enumName(EventType, r.trigger.eventType))}`;
    if (r.condition.minSeverity > Severity.LOW) when += ` (severity ≥ ${SEVERITY_LABEL[r.condition.minSeverity]})`;
  } else {
    const src = s?.commitments.find((c) => c.id === r.trigger.sourceCommitmentId);
    when = src ? `When ${commitmentLabel(s, src.id)} is executed` : `When commitment #${r.trigger.sourceCommitmentId} is executed`;
  }
  const by = within ? `within ${within}` : `before ${formatDate(r.condition.deadline)}`;
  const approvers = owner
    ? `${r.condition.approvalsRequired} of ${owner.maintainers.length} ${owner.name} maintainer${owner.maintainers.length > 1 ? "s" : ""}`
    : "its maintainers";
  const cond = r.condition.requiresClaim
    ? `if a contributor submits a claim and ${approvers} approve it ${by}`
    : `if it happens ${by} (runs automatically, no claim needed)`;
  const amt = formatUsdc(r.amount);
  let then: string;
  if (r.action.actionType === ActionType.RELEASE_BOUNTY) then = `then release ${amt} from ${ownerName}'s escrow to the contributor.`;
  else if (r.action.actionType === ActionType.MATCH_CLAIMANT) {
    const src = r.trigger.kind === TriggerKind.COMMITMENT_EXECUTED ? commitmentLabel(s, r.trigger.sourceCommitmentId) : "the source";
    then = `then ${ownerName} pays a matching ${amt} to whoever ${src} paid.`;
  } else then = `then ${String(enumName(ActionType, r.action.actionType)).toLowerCase()}.`;
  return { when, cond, then };
}
