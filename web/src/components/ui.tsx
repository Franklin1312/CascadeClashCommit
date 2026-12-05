"use client";

import { explorerAddressUrl, explorerTxUrl } from "@cascade/shared";
import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { CHAIN_ID } from "@/lib/env";
import { STATE_META, shortAddr, shortHash } from "@/lib/format";
import { Icon } from "./icons";

// ── layout ──────────────────────────────────────────────────────────────────
// One gutter everywhere: 24px on desktop (gap-6 / p-6), 16px on a phone.

export function Page({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full max-w-[1400px] px-4 py-5 sm:px-6 sm:py-6">{children}</div>;
}

export function PageHeader({
  title,
  description,
  actions,
  crumbs,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  crumbs?: { href?: string; label: string }[];
}) {
  return (
    <div className="mb-6">
      {crumbs && (
        <nav aria-label="Breadcrumb" className="mb-1.5 flex items-center gap-1.5 text-sm text-muted">
          {crumbs.map((c, i) => (
            <span key={c.label} className="flex items-center gap-1.5">
              {i > 0 && <span aria-hidden>/</span>}
              {c.href ? (
                <Link href={c.href} className="hover:text-ink">
                  {c.label}
                </Link>
              ) : (
                <span className="text-ink">{c.label}</span>
              )}
            </span>
          ))}
        </nav>
      )}
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 max-w-3xl">
          <h1 className="text-[22px] leading-8 font-semibold tracking-[-0.01em] text-ink">{title}</h1>
          {description && <p className="mt-1 text-base leading-6 text-muted">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-lg border border-line bg-sheet ${className}`}>{children}</section>;
}

export function CardHeader({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-5 pt-4 pb-3">
      <div className="min-w-0">
        <h2 className="text-base leading-6 font-semibold text-ink">{title}</h2>
        {description && <p className="mt-0.5 text-sm leading-5 text-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-3 pt-0.5">{actions}</div>}
    </div>
  );
}

export function CardBody({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`px-5 pb-5 ${className}`}>{children}</div>;
}

/** "View all" style text action for a card header. */
export function HeaderLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="text-sm font-medium text-muted hover:text-ink">
      {children}
    </Link>
  );
}

export function EmptyState({ title, body, action }: { title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mx-5 mb-5 rounded-md border border-dashed border-control px-5 py-6">
      <p className="text-sm font-medium text-ink">{title}</p>
      {body && <p className="mt-1 max-w-xl text-sm text-muted">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** Peer figures in one container split by dividers: label over value, no tiles. */
export function KpiStrip({ items }: { items: { label: string; value: ReactNode; hint?: ReactNode; lead?: boolean }[] }) {
  return (
    <dl className="grid grid-cols-2 overflow-hidden rounded-lg border border-line bg-sheet lg:grid-cols-4">
      {items.map((it, i) => (
        <div
          key={it.label}
          className={`border-line px-5 py-4 ${i % 2 === 1 ? "border-l" : ""} ${i >= 2 ? "border-t lg:border-t-0" : ""} ${i === 2 ? "lg:border-l" : ""}`}
        >
          <dt className="text-sm text-muted">{it.label}</dt>
          <dd className={`mt-1 tabular-nums text-ink ${it.lead ? "text-[30px] leading-9" : "text-2xl leading-8"}`}>{it.value}</dd>
          {it.hint && <dd className="mt-0.5 text-sm text-muted">{it.hint}</dd>}
        </div>
      ))}
    </dl>
  );
}

/** A figure with its unit as a smaller grey suffix: "750 USDC". */
export function Amount({ value, unit = "USDC", className = "" }: { value: string; unit?: string; className?: string }) {
  return (
    <span className={`tabular-nums ${className}`}>
      {value}
      <span className="ml-1 text-[0.6em] font-normal text-muted">{unit}</span>
    </span>
  );
}

/** Key/value rows for detail sidebars. */
export function DescList({ children }: { children: ReactNode }) {
  return <dl className="divide-y divide-rule">{children}</dl>;
}

export function DescRow({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5 text-sm">
      <dt className="shrink-0 text-muted">{term}</dt>
      <dd className="min-w-0 text-right text-ink">{children}</dd>
    </div>
  );
}

const NOTICE = {
  amber: "bg-pill-trigger text-pill-trigger-ink",
  red: "bg-pill-negative text-pill-negative-ink",
  green: "bg-pill-positive text-pill-positive-ink",
  neutral: "bg-raised text-ink",
};

export function Notice({ tone = "neutral", children }: { tone?: keyof typeof NOTICE; children: ReactNode }) {
  return <div className={`rounded-md px-3.5 py-2.5 text-sm leading-5 ${NOTICE[tone]}`}>{children}</div>;
}

// ── controls ────────────────────────────────────────────────────────────────

type Variant = "primary" | "secondary" | "success" | "danger" | "ghost";
type Size = "sm" | "md";

const VARIANT: Record<Variant, string> = {
  primary: "bg-ink text-white hover:bg-[#2c2e31] active:bg-black",
  secondary: "border border-control bg-sheet text-ink hover:bg-raised active:bg-frame",
  success: "bg-positive text-white hover:bg-[#186a43] active:bg-[#125536]",
  danger: "bg-negative text-white hover:bg-[#a91e23]",
  ghost: "text-muted hover:bg-raised hover:text-ink",
};
const SIZE: Record<Size, string> = { sm: "h-8 px-3 text-sm", md: "h-9 px-4 text-sm" };

export const buttonCls = (variant: Variant = "primary", size: Size = "md") =>
  `inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium transition-[background-color,transform] duration-150 active:translate-y-px disabled:pointer-events-none disabled:opacity-50 ${VARIANT[variant]} ${SIZE[size]}`;

export function Button({
  variant = "primary",
  size = "md",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size }) {
  return <button className={`${buttonCls(variant, size)} ${className}`} {...props} />;
}

export function ButtonLink({
  href,
  variant = "primary",
  size = "md",
  className = "",
  children,
}: {
  href: string;
  variant?: Variant;
  size?: Size;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link href={href} className={`${buttonCls(variant, size)} ${className}`}>
      {children}
    </Link>
  );
}

export function Label({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-2 block text-sm font-medium text-ink">
      {children}
    </label>
  );
}

export function Hint({ children }: { children: ReactNode }) {
  return <p className="mt-1.5 text-sm leading-5 text-muted">{children}</p>;
}

export const inputCls =
  "block h-10 w-full rounded-md border border-control bg-white px-3 text-sm text-ink placeholder:text-muted hover:border-[#b3b8bb] focus:border-ink focus:outline-none focus:ring-1 focus:ring-ink disabled:bg-raised disabled:text-muted";

// ── data display ────────────────────────────────────────────────────────────

const PILL = {
  neutral: "bg-pill-neutral text-pill-neutral-ink",
  green: "bg-pill-positive text-pill-positive-ink",
  amber: "bg-pill-trigger text-pill-trigger-ink",
  red: "bg-pill-negative text-pill-negative-ink",
  blue: "bg-pill-review text-pill-review-ink",
  teal: "bg-accent-pale text-accent-ink",
};
export type PillTone = keyof typeof PILL;

export function Pill({ tone = "neutral", children, title }: { tone?: PillTone; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={`inline-flex flex-none items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${PILL[tone]}`}>
      {children}
    </span>
  );
}

export function StateBadge({ state }: { state?: number }) {
  if (state === undefined) return null;
  const m = STATE_META[state];
  return (
    <span
      className={`inline-flex flex-none items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium transition-colors duration-500 ${m.badge}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${m.dot}`} />
      {m.label}
    </span>
  );
}

/** Tx hash: Etherscan link on Sepolia, plain mono text on Anvil. */
export function TxLink({ hash, className = "" }: { hash?: string; className?: string }) {
  if (!hash) return null;
  const url = explorerTxUrl(CHAIN_ID, hash);
  return url ? (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className={`inline-flex items-center gap-1 font-mono text-[13px] text-accent hover:underline ${className}`}
    >
      {shortHash(hash)}
      <Icon name="external" className="h-3 w-3" />
    </a>
  ) : (
    <span className={`font-mono text-[13px] text-muted ${className}`} title={hash}>
      {shortHash(hash)}
    </span>
  );
}

export function AddressText({ address, you }: { address?: string; you?: string }) {
  if (!address) return null;
  const url = explorerAddressUrl(CHAIN_ID, address);
  const isYou = you && address.toLowerCase() === you.toLowerCase();
  const text = (
    <span className="inline-flex items-center gap-1.5 font-mono text-[13px]">
      {shortAddr(address)}
      {isYou && <span className="rounded bg-pill-neutral px-1.5 font-sans text-xs font-medium text-pill-neutral-ink">you</span>}
    </span>
  );
  return url ? (
    <a href={url} target="_blank" rel="noreferrer" className="hover:text-accent" title={address}>
      {text}
    </a>
  ) : (
    <span title={address}>{text}</span>
  );
}

export function ExternalLink({ href, children, className = "" }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={`inline-flex items-center gap-1 text-accent hover:underline ${className}`}>
      {children}
      <Icon name="external" className="h-3 w-3 shrink-0" />
    </a>
  );
}
