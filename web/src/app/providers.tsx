"use client";

import "@rainbow-me/rainbowkit/styles.css";
import "@xyflow/react/dist/style.css";
import { RainbowKitProvider, lightTheme } from "@rainbow-me/rainbowkit";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { WagmiProvider } from "wagmi";
import { AppShell } from "@/components/AppShell";
import { Logo } from "@/components/icons";
import { AdapterEventsProvider } from "@/lib/adapter";
import { CascadeProvider } from "@/lib/cascade";
import { CHAIN, CHAIN_ID, CHAIN_NAME, DEPLOYMENT } from "@/lib/env";
import { wagmiConfig } from "@/lib/wagmi";

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 2 } } }),
  );
  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <RainbowKitProvider
          initialChain={CHAIN}
          modalSize="compact"
          theme={lightTheme({ accentColor: "#131416", accentColorForeground: "#ffffff", borderRadius: "small", overlayBlur: "none", fontStack: "system" })}
        >
          {DEPLOYMENT ? (
            <CascadeProvider deployment={DEPLOYMENT}>
              <AdapterEventsProvider>
                <AppShell>{children}</AppShell>
              </AdapterEventsProvider>
            </CascadeProvider>
          ) : (
            <NotDeployed />
          )}
        </RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}

function NotDeployed() {
  const cmd = CHAIN_NAME === "anvil" ? "pnpm anvil\npnpm deploy:local && pnpm seed" : "pnpm deploy:sepolia && pnpm seed";
  return (
    <div className="flex min-h-screen items-center justify-center bg-frame p-6">
      <div className="w-full max-w-lg rounded-[var(--radius-sheet)] border border-line bg-sheet p-8">
        <Logo className="h-7 w-7" />
        <h1 className="mt-5 text-[22px] leading-8 font-semibold">No deployment found for {CHAIN.name}</h1>
        <p className="mt-2 text-sm text-muted">
          The app reads contract addresses from <code className="rounded bg-pill-neutral px-1 py-0.5 text-sm">shared/addresses/{CHAIN_ID}.json</code>. Deploy
          and seed the contracts, then restart the web app.
        </p>
        <pre className="mt-4 overflow-x-auto rounded-md bg-ink px-4 py-3 text-sm leading-6 text-white">{cmd}</pre>
      </div>
    </div>
  );
}
