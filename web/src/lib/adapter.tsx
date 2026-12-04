"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Hex } from "viem";
import { ADAPTER_URL } from "./env";

/** Mirrors adapter/src/events.ts StageEvent (streamed over SSE). */
export interface StageEvent {
  id: number;
  ts: number;
  stage: "received" | "signed" | "tx_pending" | "confirmed" | "error";
  source: "github" | "simulate";
  sourceId: Hex;
  deliveryId?: string;
  projectId?: string;
  repo?: string;
  version?: string;
  evidenceURI?: string;
  eventId?: Hex;
  txHash?: Hex;
  blockNumber?: string;
  triggered?: string[];
  message?: string;
}

interface AdapterEvents {
  events: StageEvent[];
  connected: boolean;
}

const AdapterContext = createContext<AdapterEvents>({ events: [], connected: false });

/** One SSE connection to the adapter for the whole app; EventSource reconnects on its own. */
export function AdapterEventsProvider({ children }: { children: ReactNode }) {
  const [events, setEvents] = useState<StageEvent[]>([]);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const es = new EventSource(`${ADAPTER_URL}/events`);
    es.onopen = () => setConnected(true);
    es.onerror = () => setConnected(false);
    es.addEventListener("stage", (msg) => {
      const e = JSON.parse((msg as MessageEvent).data) as StageEvent;
      setEvents((prev) => (prev.some((p) => p.id === e.id && p.ts === e.ts) ? prev : [...prev, e].slice(-200)));
    });
    return () => es.close();
  }, []);

  const value = useMemo(() => ({ events, connected }), [events, connected]);
  return <AdapterContext.Provider value={value}>{children}</AdapterContext.Provider>;
}

export function useAdapterEvents(): AdapterEvents {
  return useContext(AdapterContext);
}
