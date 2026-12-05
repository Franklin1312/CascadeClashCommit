"use client";

import { State } from "@cascade/shared";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useAccount } from "wagmi";
import { useAdapterEvents } from "@/lib/adapter";
import { useCascade } from "@/lib/cascade";
import { CHAIN, IS_ANVIL } from "@/lib/env";
import { isMaintainerOf } from "@/lib/snapshot";
import { Icon, Logo, type IconName } from "./icons";
import { Button } from "./ui";

interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  /** Only on a queue that needs action. */
  count?: number;
}

const isActive = (path: string, href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));

/**
 * Framed sheet: the sidebar and the 48px top bar share one tinted frame with no rule between them; the page is a
 * white sheet inset 8px from the window's right and bottom edges. On a phone the frame folds into a top bar and a
 * menu sheet, and the sheet becomes the screen.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const path = usePathname();
  useEffect(() => setMenuOpen(false), [path]);
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  return (
    <div className="flex min-h-screen flex-col bg-frame lg:h-screen lg:flex-row">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-ink focus:px-3 focus:py-2 focus:text-sm focus:text-white"
      >
        Skip to main content
      </a>

      <aside className="hidden w-[228px] shrink-0 flex-col lg:flex">
        <Brand />
        <Nav className="flex-1 px-3 pt-4" />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar menuOpen={menuOpen} onMenu={() => setMenuOpen((o) => !o)} />
        {menuOpen && <MobileMenu />}
        <main
          id="main"
          tabIndex={-1}
          className="min-h-0 flex-1 bg-sheet focus:outline-none lg:mr-2 lg:mb-2 lg:overflow-y-auto lg:rounded-[var(--radius-sheet)] lg:border lg:border-line"
        >
          {children}
        </main>
      </div>
    </div>
  );
}

function Brand() {
  return (
    <Link href="/" className="flex h-12 items-center gap-2.5 px-5">
      <Logo className="h-[22px] w-[22px]" />
      <span className="text-base font-semibold tracking-[-0.01em] text-ink">Cascade</span>
    </Link>
  );
}

function useNav(): { main: NavItem[]; tools: NavItem[] } {
  const { snapshot, displayState } = useCascade();
  const openBounties = (snapshot?.commitments ?? []).filter((c) => {
    const s = displayState(c.id);
    return c.condition.requiresClaim && (s === State.TRIGGERED || s === State.CLAIMED);
  }).length;
  return {
    main: [
      { href: "/", label: "Overview", icon: "grid" },
      { href: "/commitments", label: "Commitments", icon: "list" },
      { href: "/bounties", label: "Open bounties", icon: "target", count: openBounties || undefined },
      { href: "/activity", label: "Activity", icon: "activity" },
    ],
    tools: [
      { href: "/commitments/new", label: "New commitment", icon: "plus" },
      { href: "/sandbox", label: "Sandbox", icon: "wrench" },
    ],
  };
}

function Nav({ className = "" }: { className?: string }) {
  const path = usePathname();
  const { main, tools } = useNav();
  // "New commitment" lives under /commitments/new: don't light up "Commitments" for it too.
  const active = (href: string) => (href === "/commitments" ? isActive(path, href) && path !== "/commitments/new" : isActive(path, href));
  return (
    <nav aria-label="Main" className={`space-y-7 ${className}`}>
      <NavGroup items={main} active={active} />
      <NavGroup title="Make and test" items={tools} active={active} />
    </nav>
  );
}

function NavGroup({ title, items, active }: { title?: string; items: NavItem[]; active: (href: string) => boolean }) {
  return (
    <div>
      {title && <div className="mb-1.5 px-2.5 text-[13px] text-muted">{title}</div>}
      <ul className="space-y-0.5">
        {items.map((n) => {
          const on = active(n.href);
          return (
            <li key={n.href}>
              <Link
                href={n.href}
                aria-current={on ? "page" : undefined}
                className={`flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors lg:h-8 ${
                  on ? "bg-frame-active font-medium text-ink" : "text-muted hover:bg-frame-active/60 hover:text-ink"
                }`}
              >
                <Icon name={n.icon} className="h-4 w-4 shrink-0" />
                <span className="flex-1">{n.label}</span>
                {n.count !== undefined && <span className="text-[13px] font-medium tabular-nums text-ink">{n.count}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Network, block and adapter: the scope every screen reads from. */
function ChainStatus({ stacked = false }: { stacked?: boolean }) {
  const { snapshot } = useCascade();
  const { connected } = useAdapterEvents();
  const items = [
    { label: IS_ANVIL ? "Anvil (local)" : `${CHAIN.name} testnet`, ok: true },
    { label: snapshot ? `Block ${Number(snapshot.blockNumber).toLocaleString("en-US")}` : "Reading chain…", ok: !!snapshot },
    { label: connected ? "Event adapter live" : "Event adapter offline", ok: connected },
  ];
  return (
    <ul className={`flex text-[13px] text-muted ${stacked ? "flex-col gap-2" : "items-center gap-5"}`}>
      {items.map((it) => (
        <li key={it.label} className="flex items-center gap-1.5 whitespace-nowrap">
          <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${it.ok ? "bg-positive" : "bg-control"}`} />
          <span className="tabular-nums">{it.label}</span>
        </li>
      ))}
    </ul>
  );
}

/** Role of the connected wallet, so whoever is driving knows which hat they're wearing. */
function useRole(): string | undefined {
  const { address } = useAccount();
  const { snapshot } = useCascade();
  if (!address || !snapshot) return undefined;
  const roles = snapshot.projects.filter((p) => isMaintainerOf(p, address)).map((p) => `${p.name} maintainer`);
  return roles.length ? roles.join(", ") : "Contributor";
}

function Topbar({ menuOpen, onMenu }: { menuOpen: boolean; onMenu: () => void }) {
  const role = useRole();
  return (
    <header className="flex h-12 shrink-0 items-center gap-3 pr-3 pl-2 lg:pr-4 lg:pl-0">
      <button
        type="button"
        onClick={onMenu}
        aria-expanded={menuOpen}
        aria-controls="mobile-menu"
        aria-label={menuOpen ? "Close menu" : "Open menu"}
        className="flex h-10 w-10 items-center justify-center rounded-md text-ink hover:bg-frame-active lg:hidden"
      >
        <Icon name={menuOpen ? "x" : "menu"} className="h-5 w-5" />
      </button>
      <Link href="/" className="flex items-center gap-2 lg:hidden">
        <Logo className="h-5 w-5" />
        <span className="text-base font-semibold text-ink">Cascade</span>
      </Link>
      <div className="hidden lg:block">
        <ChainStatus />
      </div>
      <div className="ml-auto flex items-center gap-3">
        {role && <span className="hidden text-sm text-muted xl:inline">Signed in as <span className="font-medium text-ink">{role}</span></span>}
        <WalletButton />
      </div>
    </header>
  );
}

function MobileMenu() {
  return (
    <div id="mobile-menu" className="fixed inset-x-0 top-12 bottom-0 z-40 overflow-y-auto bg-frame px-3 pt-2 pb-8 lg:hidden">
      <Nav />
      <div className="mt-8 px-2.5">
        <div className="mb-2 text-[13px] text-muted">Network</div>
        <ChainStatus stacked />
      </div>
    </div>
  );
}

/** RainbowKit's modals behind a button that matches the rest of the UI. */
function WalletButton() {
  return (
    <ConnectButton.Custom>
      {({ account, chain, mounted, openAccountModal, openChainModal, openConnectModal }) => {
        if (!mounted) return <div className="h-8 w-36" aria-hidden />;
        if (!account)
          return (
            <Button size="sm" onClick={openConnectModal}>
              <Icon name="wallet" className="h-4 w-4" />
              <span>
                Connect<span className="hidden sm:inline"> wallet</span>
              </span>
            </Button>
          );
        if (chain?.unsupported)
          return (
            <Button size="sm" variant="danger" onClick={openChainModal}>
              Switch to {CHAIN.name}
            </Button>
          );
        return (
          <button
            onClick={openAccountModal}
            className="inline-flex h-8 items-center gap-2 rounded-md border border-control bg-sheet px-2.5 text-[13px] font-medium text-ink hover:bg-raised"
          >
            <span aria-hidden className="h-2 w-2 rounded-full bg-positive" />
            <span className="font-mono">{account.displayName}</span>
          </button>
        );
      }}
    </ConnectButton.Custom>
  );
}
