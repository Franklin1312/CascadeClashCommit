"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { useCascade } from "@/lib/cascade";
import { commitmentLabel, commitmentType, formatDate, formatUsdc, projectById, shortRule, timeLeft } from "@/lib/format";
import { isLive, type Commitment } from "@/lib/snapshot";
import { Icon } from "./icons";
import { StateBadge } from "./ui";

const usdc = (n: bigint) => formatUsdc(n).replace(" USDC", "");

/** Rules and alignment: grey sentence-case header, one status mark per row, figures right-aligned. Two-line rows on a phone. */
export function CommitmentsTable({ commitments, empty }: { commitments: Commitment[]; empty?: ReactNode }) {
  const router = useRouter();
  const { snapshot, displayState } = useCascade();

  if (!commitments.length) return <>{empty}</>;

  const when = (c: Commitment) => {
    const state = displayState(c.id);
    return state !== undefined && isLive(state) ? timeLeft(c.condition.deadline) : formatDate(c.condition.deadline);
  };

  return (
    <>
      <table className="hidden w-full text-sm md:table">
        <thead>
          <tr className="border-b border-line text-left text-[13px] text-muted">
            <th className="py-2.5 pr-3 pl-5 font-normal">Commitment</th>
            <th className="px-3 py-2.5 font-normal">Rule</th>
            <th className="px-3 py-2.5 text-right font-normal">Escrow</th>
            <th className="px-3 py-2.5 font-normal">Status</th>
            <th className="py-2.5 pr-5 pl-3 text-right font-normal">Deadline</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-rule">
          {commitments.map((c) => {
            const rule = shortRule(snapshot, c);
            return (
              <tr key={c.id} onClick={() => router.push(`/commitments/${c.id}`)} className="cursor-pointer transition-colors hover:bg-raised">
                <td className="py-3 pr-3 pl-5 align-top">
                  <Link href={`/commitments/${c.id}`} onClick={(e) => e.stopPropagation()} className="font-mono font-medium text-ink hover:text-accent">
                    {commitmentLabel(snapshot, c.id)}
                  </Link>
                  <div className="text-[13px] text-muted">
                    {projectById(snapshot, c.ownerProject)?.name} · {commitmentType(c)}
                  </div>
                </td>
                <td className="px-3 py-3 align-top text-ink">
                  <span className="inline-flex flex-wrap items-center gap-x-1.5">
                    {rule.when}
                    <Icon name="arrowRight" className="h-3.5 w-3.5 text-muted" />
                    {rule.then}
                  </span>
                </td>
                <td className="px-3 py-3 text-right align-top whitespace-nowrap tabular-nums">
                  <span className="font-medium text-ink">{usdc(c.amount)}</span>
                  <span className="ml-1 text-[13px] text-muted">USDC</span>
                </td>
                <td className="px-3 py-3 align-top">
                  <StateBadge state={displayState(c.id)} />
                </td>
                <td className="py-3 pr-5 pl-3 text-right align-top whitespace-nowrap text-muted tabular-nums">{when(c)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <ul className="divide-y divide-rule border-t border-rule md:hidden">
        {commitments.map((c) => {
          const rule = shortRule(snapshot, c);
          return (
            <li key={c.id}>
              <Link href={`/commitments/${c.id}`} className="block px-4 py-3 active:bg-raised">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate">
                    <span className="font-mono text-sm font-medium text-ink">{commitmentLabel(snapshot, c.id)}</span>
                    <span className="text-sm text-muted"> · {projectById(snapshot, c.ownerProject)?.name}</span>
                  </span>
                  <span className="shrink-0 text-sm font-medium text-ink tabular-nums">
                    {usdc(c.amount)}
                    <span className="ml-1 text-[13px] font-normal text-muted">USDC</span>
                  </span>
                </div>
                <p className="mt-0.5 text-[13px] leading-5 text-muted">
                  {rule.when} → {rule.then}
                </p>
                <div className="mt-1.5 flex items-center justify-between gap-3">
                  <StateBadge state={displayState(c.id)} />
                  <span className="text-[13px] text-muted tabular-nums">{when(c)}</span>
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
