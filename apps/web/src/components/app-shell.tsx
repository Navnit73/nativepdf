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
  User,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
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
      const res = await fetch("/api/v1/auth/me", { cache: "no-store" });
      const data = await res.json();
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

  const navItems = [
    { href: "/dashboard", label: "Documents", icon: FileText },
    { href: "/templates", label: "Templates & Bulk", icon: Layers },
    { href: "/org", label: "B2B Admin & API", icon: Building2 },
    { href: "/billing", label: "Plans & Usage", icon: CreditCard },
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
          <div className="hidden sm:flex items-center gap-1.5 text-[11px] text-slate-600 border border-border rounded-full px-2.5 py-1 bg-slate-50">
            <span
              className={`h-2 w-2 rounded-full ${
                engineOk === null
                  ? "bg-slate-400"
                  : engineOk
                    ? "bg-emerald-500"
                    : "bg-red-500"
              }`}
            />
            <span>Python Engine {engineOk === null ? "..." : engineOk ? "Online" : "Offline"}</span>
          </div>

          {user && (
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
                <span className="text-xs font-medium text-slate-900">{user.name}</span>
                <span className="text-[10px] text-muted-foreground">{user.email}</span>
              </div>
              <Badge variant="info" className="uppercase">
                {user.plan}
              </Badge>
              <Button variant="ghost" size="icon" title="Sign out" onClick={handleLogout}>
                <LogOut className="h-4 w-4 text-slate-600" />
              </Button>
            </div>
          )}
        </div>
      </header>

      <main className="flex-1">{children}</main>

      <footer className="border-t border-border bg-white px-6 py-3 text-[11px] text-muted-foreground flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
          <span>Zero-AGPL commercial Python PDF core (pikepdf · pypdfium2 · pdfplumber · pypdf · RapidOCR)</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1">
            <User className="h-3 w-3" /> AES-256-GCM Encrypted Storage
          </span>
          <span>Immutable v0 Originals</span>
        </div>
      </footer>
    </div>
  );
}
