"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { useCascade } from "@/lib/cascade";
import { commitmentLabel, commitmentType, formatDate, formatUsdc, projectById, shortRule, timeLeft } from "@/lib/format";
import { isLive, type Commitment } from "@/lib/snapshot";
import { Icon } from "./icons";
import { StateBadge } from "./ui";

export function CommitmentsTable({ commitments, empty }: { commitments: Commitment[]; empty?: ReactNode }) {
  const router = useRouter();
  const { snapshot, displayState } = useCascade();

  if (!commitments.length) return <>{empty}</>;

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] text-sm">
        <thead>
          <tr className="border-b border-zinc-200 bg-zinc-50/60 text-left text-xs font-medium text-zinc-500">
            <th className="px-5 py-2.5 font-medium">Commitment</th>
            <th className="px-3 py-2.5 font-medium">Owner</th>
            <th className="px-3 py-2.5 font-medium">Rule</th>
            <th className="px-3 py-2.5 text-right font-medium">Escrow</th>
            <th className="px-3 py-2.5 font-medium">Status</th>
            <th className="px-5 py-2.5 font-medium">Deadline</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100">
          {commitments.map((c) => {
            const state = displayState(c.id);
            const rule = shortRule(snapshot, c);
            return (
              <tr key={c.id} onClick={() => router.push(`/commitments/${c.id}`)} className="cursor-pointer transition-colors hover:bg-zinc-50">
                <td className="px-5 py-3">
                  <Link href={`/commitments/${c.id}`} onClick={(e) => e.stopPropagation()} className="font-medium text-zinc-900 hover:underline">
                    {commitmentLabel(snapshot, c.id)}
                  </Link>
                  <div className="text-xs text-zinc-500">{commitmentType(c)}</div>
                </td>
                <td className="px-3 py-3 text-zinc-700">{projectById(snapshot, c.ownerProject)?.name}</td>
                <td className="px-3 py-3 text-zinc-600">
                  <span className="inline-flex items-center gap-1.5">
                    {rule.when}
                    <Icon name="arrowRight" className="h-3 w-3 text-zinc-400" />
                    {rule.then}
                  </span>
                </td>
                <td className="px-3 py-3 text-right font-medium text-zinc-900 tabular-nums">{formatUsdc(c.amount)}</td>
                <td className="px-3 py-3">
                  <StateBadge state={state} />
                </td>
                <td className="px-5 py-3 text-zinc-500 tabular-nums">
                  {state !== undefined && isLive(state) ? timeLeft(c.condition.deadline) : formatDate(c.condition.deadline)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
