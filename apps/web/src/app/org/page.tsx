"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  KeyRound,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  Users,
} from "lucide-react";
import { AppShell, useSessionState } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import type { ApiKeyScope, AuditLogDoc, MembershipDoc } from "@/lib/types";

interface ApiKeySummary {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: ApiKeyScope[];
  rateLimitPerMinute: number;
  lastUsedAt?: string | null;
  revokedAt?: string | null;
  createdAt: string;
}

const ALL_SCOPES: ApiKeyScope[] = [
  "documents:read",
  "documents:write",
  "forms:fill",
  "ocr:run",
  "bulk:run",
];

export default function OrganizationAdminPage() {
  const router = useRouter();
  const { user, orgs, activeOrgId, setActiveOrgId, loading, refresh } = useSessionState();
  const [orgName, setOrgName] = useState("");
  // Which form is submitting, so its button can show a spinner.
  const [pendingForm, setPendingForm] = useState("");
  const submitting = (name: string, handler: (e: React.FormEvent) => Promise<void>) => (e: React.FormEvent) => {
    setPendingForm(name);
    void handler(e).finally(() => setPendingForm(""));
  };
  const [orgPlan, setOrgPlan] = useState<"team" | "business" | "enterprise">("team");
  const [members, setMembers] = useState<MembershipDoc[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKeySummary[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogDoc[]>([]);

  const [memberEmail, setMemberEmail] = useState("");
  const [memberRole, setMemberRole] = useState<"admin" | "editor" | "viewer">("editor");

  const [keyName, setKeyName] = useState("");
  const [keyScopes, setKeyScopes] = useState<ApiKeyScope[]>([
    "documents:read",
    "documents:write",
    "forms:fill",
    "bulk:run",
  ]);
  const [createdRawKey, setCreatedRawKey] = useState("");

  const [retentionDays, setRetentionDays] = useState("90");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const selectedOrg = orgs.find((o) => o._id === activeOrgId) || orgs[0] || null;

  const loadOrgDetails = useCallback(async (oid: string) => {
    setError("");
    const [mRes, kRes, aRes] = await Promise.all([
      fetch(`/api/v1/orgs/${oid}/members`),
      fetch(`/api/v1/orgs/${oid}/api-keys`),
      fetch(`/api/v1/orgs/${oid}/audit-logs`),
    ]);
    if (mRes.ok) setMembers((await mRes.json()).members ?? []);
    if (kRes.ok) setApiKeys((await kRes.json()).apiKeys ?? []);
    else setApiKeys([]);
    if (aRes.ok) setAuditLogs((await aRes.json()).auditLogs ?? []);
    else setAuditLogs([]);
  }, []);

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/");
      return;
    }
    if (selectedOrg) {
      setRetentionDays(selectedOrg.retentionDays ? String(selectedOrg.retentionDays) : "");
      void loadOrgDetails(selectedOrg._id);
    }
  }, [loading, user, selectedOrg, loadOrgDetails, router]);

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const res = await fetch("/api/v1/orgs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: orgName, plan: orgPlan, retentionDays: 90 }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error?.message || "Failed to create organization.");
      return;
    }
    setOrgName("");
    setActiveOrgId(data.organization._id);
    await refresh();
    setNotice(`Created B2B organization "${data.organization.name}".`);
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrg) return;
    setError("");
    const res = await fetch(`/api/v1/orgs/${selectedOrg._id}/members`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: memberEmail, role: memberRole }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error?.message || "Failed to add member.");
      return;
    }
    setMemberEmail("");
    setNotice(`Added ${data.member.userEmail} as ${data.member.role}.`);
    await loadOrgDetails(selectedOrg._id);
  };

  const handleRoleChange = async (memberId: string, role: string) => {
    if (!selectedOrg) return;
    const res = await fetch(`/api/v1/orgs/${selectedOrg._id}/members`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberId, role }),
    });
    if (res.ok) await loadOrgDetails(selectedOrg._id);
  };

  const handleRemoveMember = async (memberId: string) => {
    if (!selectedOrg) return;
    const res = await fetch(
      `/api/v1/orgs/${selectedOrg._id}/members?memberId=${encodeURIComponent(memberId)}`,
      { method: "DELETE" }
    );
    if (res.ok) await loadOrgDetails(selectedOrg._id);
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrg) return;
    setError("");
    const res = await fetch(`/api/v1/orgs/${selectedOrg._id}/api-keys`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: keyName, scopes: keyScopes }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error?.message || "Failed to create API key.");
      return;
    }
    setCreatedRawKey(data.rawKey);
    setKeyName("");
    await loadOrgDetails(selectedOrg._id);
  };

  const handleRevokeKey = async (keyId: string) => {
    if (!selectedOrg) return;
    await fetch(
      `/api/v1/orgs/${selectedOrg._id}/api-keys?keyId=${encodeURIComponent(keyId)}`,
      { method: "DELETE" }
    );
    await loadOrgDetails(selectedOrg._id);
  };

  const handleSaveRetention = async () => {
    if (!selectedOrg) return;
    const days = retentionDays.trim() ? Number(retentionDays) : null;
    const res = await fetch(`/api/v1/orgs/${selectedOrg._id}/settings`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ retentionDays: days }),
    });
    if (res.ok) {
      setNotice(`Updated document retention policy to ${days ? `${days} days` : "indefinite"}.`);
      await refresh();
      await loadOrgDetails(selectedOrg._id);
    }
  };

  const handleRunCleanup = async () => {
    const res = await fetch("/api/v1/admin/cleanup", { method: "POST" });
    const data = await res.json();
    if (res.ok) {
      setNotice(`Retention cleanup completed: purged ${data.purgedDocuments} expired document(s).`);
    }
  };

  if (loading || !user) return null;

  return (
    <AppShell user={user} orgs={orgs} activeOrgId={activeOrgId} onChangeOrg={setActiveOrgId}>
      <div className="max-w-7xl mx-auto px-4 lg:px-6 py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">
              B2B Organizations, RBAC, API Access & Audit Compliance
            </h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Manage multi-tenant teams, role permissions, scoped programmatic API keys, retention policies, and audit trails.
            </p>
          </div>
        </div>

        {notice && (
          <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs text-emerald-800">
            {notice}
          </div>
        )}
        {error && (
          <div className="rounded-md border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700">
            {error}
          </div>
        )}

        {/* Create Organization */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm flex items-center gap-2">
              <Building2 className="h-4 w-4 text-primary" /> Create New B2B Organization
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={submitting("org", handleCreateOrg)} className="flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[220px] space-y-1">
                <Label htmlFor="org-organization-name">Organization Name</Label>
                <Input id="org-organization-name"
                  required
                  placeholder="Organization name"
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                />
              </div>
              <div className="w-44 space-y-1">
                <Label htmlFor="org-plan">Plan</Label>
                <select id="org-plan"
                  value={orgPlan}
                  onChange={(e) => setOrgPlan(e.target.value as "team" | "business" | "enterprise")}
                  className="h-9 w-full rounded-md border border-input bg-white px-2 text-xs"
                >
                  <option value="team">Team ($49/mo)</option>
                  <option value="business">Business ($149/mo)</option>
                  <option value="enterprise">Enterprise ($499/mo)</option>
                </select>
              </div>
              <Button type="submit" loading={pendingForm === "org"}>
                <Plus className="h-4 w-4" /> Create Organization
              </Button>
            </form>
          </CardContent>
        </Card>

        {selectedOrg ? (
          <div className="grid lg:grid-cols-12 gap-6">
            {/* Team Members & RBAC */}
            <Card className="lg:col-span-6">
              <CardHeader>
                <CardTitle className="text-sm flex items-center gap-2">
                  <Users className="h-4 w-4 text-primary" />
                  Team & RBAC — {selectedOrg.name}
                </CardTitle>
                <CardDescription>
                  Roles: owner &gt; admin (keys/members/audit) &gt; editor (edit/upload) &gt; viewer (read-only).
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form onSubmit={submitting("member", handleAddMember)} className="flex gap-2">
                  <Input
                    type="email"
                    required
                    placeholder="colleague@company.com"
                    value={memberEmail}
                    onChange={(e) => setMemberEmail(e.target.value)}
                  />
                  <select
                    value={memberRole}
                    onChange={(e) => setMemberRole(e.target.value as "admin" | "editor" | "viewer")}
                    className="h-9 rounded-md border border-input bg-white px-2 text-xs"
                  >
                    <option value="admin">Admin</option>
                    <option value="editor">Editor</option>
                    <option value="viewer">Viewer</option>
                  </select>
                  <Button type="submit" size="sm" loading={pendingForm === "member"}>
                    Invite
                  </Button>
                </form>

                <div className="divide-y divide-border border border-border rounded-md">
                  {members.map((m) => (
                    <div key={m._id} className="px-3 py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 truncate">{m.userName}</div>
                        <div className="text-[11px] text-muted-foreground truncate">{m.userEmail}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        {m.role === "owner" ? (
                          <Badge variant="info">owner</Badge>
                        ) : (
                          <>
                            <select
                              value={m.role}
                              onChange={(e) => void handleRoleChange(m._id, e.target.value)}
                              className="h-7 rounded border border-input bg-white px-1.5 text-[11px]"
                            >
                              <option value="admin">admin</option>
                              <option value="editor">editor</option>
                              <option value="viewer">viewer</option>
                            </select>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => handleRemoveMember(m._id)}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-slate-400 hover:text-red-600" />
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            {/* Scoped API Keys & Retention */}
            <Card className="lg:col-span-6">
              <CardHeader>
                <CardTitle className="text-sm flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-primary" />
                  Scoped B2B API Keys & Retention Policy
                </CardTitle>
                <CardDescription>
                  Authenticate REST requests with <code>Authorization: Bearer npdf_live_...</code>
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form onSubmit={submitting("key", handleCreateKey)} className="space-y-2.5">
                  <div className="flex gap-2">
                    <Input
                      required
                      placeholder="Key name (e.g. ERP Invoice Pipeline)"
                      value={keyName}
                      onChange={(e) => setKeyName(e.target.value)}
                    />
                    <Button type="submit" size="sm" loading={pendingForm === "key"}>
                      Generate Key
                    </Button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {ALL_SCOPES.map((sc) => (
                      <label key={sc} className="flex items-center gap-1 text-[11px] text-slate-700">
                        <input
                          type="checkbox"
                          checked={keyScopes.includes(sc)}
                          onChange={(e) =>
                            setKeyScopes((prev) =>
                              e.target.checked ? [...prev, sc] : prev.filter((x) => x !== sc)
                            )
                          }
                        />
                        <code>{sc}</code>
                      </label>
                    ))}
                  </div>
                </form>

                {createdRawKey && (
                  <div className="rounded-md bg-slate-900 text-emerald-300 p-3 text-xs font-mono space-y-1">
                    <div className="text-xs font-medium text-amber-800">Copy now — shown once:</div>
                    <div className="break-all">{createdRawKey}</div>
                  </div>
                )}

                <div className="divide-y divide-border border border-border rounded-md">
                  {apiKeys.length === 0 ? (
                    <div className="p-3 text-xs text-muted-foreground">No API keys created yet.</div>
                  ) : (
                    apiKeys.map((k) => (
                      <div key={k.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-medium text-slate-900">
                            {k.name}{" "}
                            <code className="text-[11px] text-slate-500">{k.keyPrefix}***</code>
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            Scopes: {k.scopes.join(", ")}
                          </div>
                        </div>
                        {k.revokedAt ? (
                          <Badge variant="destructive">Revoked</Badge>
                        ) : (
                          <Button variant="outline" size="sm" onClick={() => handleRevokeKey(k.id)}>
                            Revoke
                          </Button>
                        )}
                      </div>
                    ))
                  )}
                </div>

                <div className="border-t border-border pt-3 flex flex-wrap items-end gap-2">
                  <div className="space-y-1 flex-1 min-w-[160px]">
                    <Label htmlFor="org-document-retention-policy">Document Retention Policy (days, blank = forever)</Label>
                    <Input id="org-document-retention-policy"
                      type="number"
                      min="1"
                      max="3650"
                      value={retentionDays}
                      onChange={(e) => setRetentionDays(e.target.value)}
                    />
                  </div>
                  <Button variant="outline" size="sm" onClick={() => handleSaveRetention()}>
                    Save Policy
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => handleRunCleanup()}>
                    <RefreshCw className="h-3.5 w-3.5" /> Run Cleanup
                  </Button>
                </div>
              </CardContent>
            </Card>

            {/* Immutable Audit Log */}
            <Card className="lg:col-span-12">
              <CardHeader>
                <CardTitle className="text-sm flex items-center gap-2">
                  <Shield className="h-4 w-4 text-primary" />
                  Immutable Compliance Audit Log ({auditLogs.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 border-y border-border text-[11px] text-slate-500">
                      <tr>
                        <th className="px-4 py-2 font-medium">Timestamp</th>
                        <th className="px-4 py-2 font-medium">Action</th>
                        <th className="px-4 py-2 font-medium">Actor</th>
                        <th className="px-4 py-2 font-medium">Resource</th>
                        <th className="px-4 py-2 font-medium">Metadata</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {auditLogs.map((log) => (
                        <tr key={log._id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                            {new Date(log.createdAt).toLocaleString()}
                          </td>
                          <td className="px-4 py-2">
                            <Badge variant="outline" className="font-mono text-[11px]">
                              {log.action}
                            </Badge>
                          </td>
                          <td className="px-4 py-2 text-slate-700">{log.actorEmail || log.actorUserId}</td>
                          <td className="px-4 py-2 font-mono text-[11px] text-slate-600">
                            {log.resourceType}:{log.resourceId}
                          </td>
                          <td className="px-4 py-2 font-mono text-[11px] text-slate-500 max-w-xs truncate">
                            {JSON.stringify(log.metadata)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </div>
        ) : (
          <Card>
            <CardContent className="p-8 text-center text-xs text-muted-foreground">
              Create your first B2B organization above to manage RBAC roles, API keys, retention policies, and audit logs.
            </CardContent>
          </Card>
        )}
      </div>
    </AppShell>
  );
}
