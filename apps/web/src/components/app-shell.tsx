"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Building2,
  CreditCard,
  FileText,
  Layers,
  LogOut,
  ShieldCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  isGuest?: boolean;
  plan: string;
  subscriptionStatus: string;
  storageUsedBytes: number;
  limits: {
    label: string;
    maxFileSizeMb: number;
    monthlyOpsLimit: number;
    ocrPagesLimit: number;
    storageLimitMb: number;
    apiAccess: boolean;
    bulkProcessing: boolean;
  };
  usage: {
    period: string;
    operationsCount: number;
    ocrPagesCount: number;
    apiCallsCount: number;
  };
}

export interface OrgSummary {
  _id: string;
  name: string;
  slug: string;
  plan: string;
  role: string;
  retentionDays: number | null;
}

export function useSessionState() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [orgs, setOrgs] = useState<OrgSummary[]>([]);
  const [activeOrgId, setActiveOrgIdState] = useState<string>("");
  const [loading, setLoading] = useState(true);

  const refresh = async () => {
    try {
      let res = await fetch("/api/v1/auth/me", { cache: "no-store" });
      let data = await res.json();
      if (!data.user) {
        // No login required: silently start a guest session.
        const g = await fetch("/api/v1/auth/guest", { method: "POST" });
        if (g.ok) {
          res = await fetch("/api/v1/auth/me", { cache: "no-store" });
          data = await res.json();
        }
      }
      setUser(data.user ?? null);
      setOrgs(data.organizations ?? []);
      const saved =
        typeof window !== "undefined" ? window.localStorage.getItem("npdf_active_org") || "" : "";
      if (saved && (data.organizations ?? []).some((o: OrgSummary) => o._id === saved)) {
        setActiveOrgIdState(saved);
      } else {
        setActiveOrgIdState("");
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const setActiveOrgId = (orgId: string) => {
    setActiveOrgIdState(orgId);
    if (typeof window !== "undefined") {
      if (orgId) window.localStorage.setItem("npdf_active_org", orgId);
      else window.localStorage.removeItem("npdf_active_org");
    }
  };

  return { user, orgs, activeOrgId, setActiveOrgId, loading, refresh };
}

export function AppShell({
  user,
  orgs,
  activeOrgId,
  onChangeOrg,
  children,
}: {
  user: SessionUser | null;
  orgs: OrgSummary[];
  activeOrgId: string;
  onChangeOrg: (orgId: string) => void;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [engineOk, setEngineOk] = useState<boolean | null>(null);

  useEffect(() => {
    fetch("/api/v1/health")
      .then((r) => r.json())
      .then((d) => setEngineOk(d.pdfEngine?.status === "ok"))
      .catch(() => setEngineOk(false));
  }, []);

  const handleLogout = async () => {
    await fetch("/api/v1/auth/logout", { method: "POST" });
    router.push("/");
  };
  const isGuest = Boolean(user?.isGuest);

  const navItems = [
    { href: "/dashboard", label: "Documents", icon: FileText },
    { href: "/templates", label: "Templates", icon: Layers },
    ...(isGuest
      ? []
      : [
          { href: "/org", label: "Team & API", icon: Building2 },
          { href: "/billing", label: "Plans", icon: CreditCard },
        ]),
  ];

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <header className="sticky top-0 z-30 h-14 border-b border-border bg-white/95 backdrop-blur px-4 lg:px-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-6">
          <Link href="/dashboard" className="flex items-center gap-2 font-semibold text-slate-900">
            <span className="h-7 w-7 rounded-md bg-primary text-white flex items-center justify-center text-xs font-mono font-bold">
              NP
            </span>
            <span className="tracking-tight text-sm">NativePDF</span>
          </Link>

          <nav className="hidden md:flex items-center gap-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? "bg-accent text-accent-foreground"
                      : "text-slate-600 hover:bg-secondary hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-3">
          {engineOk === false && (
            <div
              role="status"
              className="flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] text-red-700"
            >
              <span className="h-2 w-2 rounded-full bg-red-500" />
              <span className="hidden sm:inline">PDF service offline</span>
              <span className="sm:hidden">Offline</span>
            </div>
          )}

          {user && !isGuest && (
            <select
              aria-label="Workspace Switcher"
              value={activeOrgId}
              onChange={(e) => onChangeOrg(e.target.value)}
              className="h-8 rounded-md border border-border bg-white px-2.5 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="">Personal Workspace ({user.plan.toUpperCase()})</option>
              {orgs.map((o) => (
                <option key={o._id} value={o._id}>
                  Org: {o.name} ({o.role})
                </option>
              ))}
            </select>
          )}

          {user && (
            <div className="flex items-center gap-2 border-l border-border pl-3">
              <div className="hidden lg:flex flex-col text-right leading-tight">
                <span className="text-xs font-medium text-slate-900">{isGuest ? "Guest session" : user.name}</span>
                <span className="text-[10px] text-muted-foreground">
                  {isGuest ? "Files auto-delete after 24h" : user.email}
                </span>
              </div>
              {isGuest ? (
                <Link href="/?mode=register">
                  <Button size="sm"><span className="sm:hidden">Sign up</span><span className="hidden sm:inline">Save your work — sign up</span></Button>
                </Link>
              ) : (
                <>
                  <Badge variant="info" className="uppercase">
                    {user.plan}
                  </Badge>
                  <Button variant="ghost" size="icon" title="Sign out" aria-label="Sign out" onClick={handleLogout}>
                    <LogOut className="h-4 w-4 text-slate-600" />
                  </Button>
                </>
              )}
            </div>
          )}
        </div>
      </header>

      <nav
        aria-label="Main"
        className="md:hidden sticky top-14 z-20 flex gap-1 overflow-x-auto border-b border-border bg-white px-3 py-2"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium ${
                active ? "bg-accent text-accent-foreground" : "text-slate-600"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </Link>
          );
        })}
      </nav>

      <main className="flex-1">{children}</main>

      <footer className="border-t border-border bg-white px-4 py-3 text-[11px] text-muted-foreground flex flex-wrap items-center justify-between gap-2 lg:px-6">
        <span className="flex items-center gap-1.5">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" /> Files are encrypted when stored
        </span>
        <span>Your original upload is always kept</span>
      </footer>
    </div>
  );
}
