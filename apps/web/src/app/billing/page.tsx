"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { AppShell, useSessionState } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PLAN_LIMITS } from "@/lib/env";
import type { PlanTier } from "@/lib/types";

export default function BillingPage() {
  const router = useRouter();
  const { user, orgs, activeOrgId, setActiveOrgId, loading, refresh } = useSessionState();
  const [updating, setUpdating] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!loading && !user) router.replace("/");
  }, [loading, user, router]);

  const handleSelectPlan = async (plan: PlanTier) => {
    setUpdating(plan);
    setNotice("");
    try {
      const isOrgTier = activeOrgId && ["team", "business", "enterprise"].includes(plan);
      const res = await fetch("/api/v1/billing/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan, orgId: isOrgTier ? activeOrgId : undefined }),
      });
      if (res.ok) {
        setNotice(`Switched ${isOrgTier ? "organization" : "account"} plan to ${plan.toUpperCase()}.`);
        await refresh();
      } else {
        const data = await res.json().catch(() => ({}));
        setNotice(data.error?.message || "Could not change the plan. Please try again.");
      }
    } catch {
      setNotice("Network error. Check your connection and try again.");
    } finally {
      setUpdating(null);
    }
  };

  if (loading || !user) return null;

  const tiers: PlanTier[] = ["free", "pro", "team", "business", "enterprise"];

  return (
    <AppShell user={user} orgs={orgs} activeOrgId={activeOrgId} onChangeOrg={setActiveOrgId}>
      <div className="max-w-7xl mx-auto px-4 lg:px-6 py-8 space-y-6">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            B2C & B2B Plans, Subscriptions & Usage Metering
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Active plan: <strong className="uppercase text-slate-900">{user.plan}</strong> · Operations used this month:{" "}
            <strong>
              {user.usage.operationsCount} / {user.limits.monthlyOpsLimit}
            </strong>{" "}
            · OCR pages:{" "}
            <strong>
              {user.usage.ocrPagesCount} / {user.limits.ocrPagesLimit}
            </strong>
          </p>
        </div>

        {notice && (
          <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs text-emerald-800">
            {notice}
          </div>
        )}

        <div className="grid md:grid-cols-3 lg:grid-cols-5 gap-4">
          {tiers.map((tier) => {
            const p = PLAN_LIMITS[tier];
            const isCurrent = user.plan === tier;
            return (
              <Card key={tier} className={isCurrent ? "border-primary ring-1 ring-primary" : ""}>
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-sm">{p.label}</CardTitle>
                    {isCurrent && <Badge variant="info">Active</Badge>}
                  </div>
                  <CardDescription className="text-xl font-semibold text-slate-900 pt-1">
                    ${p.priceMonthlyUsd}
                    <span className="text-xs font-normal text-muted-foreground">/mo</span>
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 text-xs text-slate-600">
                  <ul className="space-y-1.5">
                    <li className="flex items-center gap-1.5">
                      <Check className="h-3.5 w-3.5 text-emerald-600" /> Up to {p.maxFileSizeMb} MB/file
                    </li>
                    <li className="flex items-center gap-1.5">
                      <Check className="h-3.5 w-3.5 text-emerald-600" />{" "}
                      {p.monthlyOpsLimit >= 999999 ? "Unlimited" : p.monthlyOpsLimit} edits/mo
                    </li>
                    <li className="flex items-center gap-1.5">
                      <Check className="h-3.5 w-3.5 text-emerald-600" />{" "}
                      {p.ocrPagesLimit >= 999999 ? "Unlimited" : p.ocrPagesLimit} OCR pages/mo
                    </li>
                    <li className="flex items-center gap-1.5">
                      <Check className="h-3.5 w-3.5 text-emerald-600" />{" "}
                      {p.apiAccess ? "B2B API & Bulk Jobs" : "Personal Studio"}
                    </li>
                  </ul>
                  <Button
                    size="sm"
                    variant={isCurrent ? "secondary" : "default"}
                    className="w-full"
                    disabled={isCurrent || updating === tier}
                    onClick={() => void handleSelectPlan(tier)}
                  >
                    {isCurrent ? "Current Plan" : updating === tier ? "Updating..." : "Select Plan"}
                  </Button>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>
    </AppShell>
  );
}
