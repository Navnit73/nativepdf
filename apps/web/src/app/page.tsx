"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  CheckCircle2,
  FileEdit,
  FormInput,
  ScanText,
  ShieldCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";

export default function LandingAuthPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"register" | "login">("register");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    fetch("/api/v1/auth/me")
      .then((r) => r.json())
      .then((d) => {
        if (d.user) router.replace("/dashboard");
      })
      .catch(() => {});
  }, [router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const endpoint = mode === "register" ? "/api/v1/auth/register" : "/api/v1/auth/login";
      const payload = mode === "register" ? { name, email, password } : { email, password };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error?.message || "Authentication failed.");
        return;
      }
      router.push("/dashboard");
    } catch {
      setError("Network error while contacting server.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="h-14 border-b border-border bg-white px-6 flex items-center justify-between">
        <div className="flex items-center gap-2 font-semibold text-slate-900">
          <span className="h-7 w-7 rounded-md bg-primary text-white flex items-center justify-center text-xs font-mono font-bold">
            NP
          </span>
          <span className="tracking-tight text-sm">NativePDF</span>
          <Badge variant="outline" className="ml-2 font-mono text-[10px]">
            B2C + B2B SaaS
          </Badge>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => setMode("login")}>
            Sign in
          </Button>
          <Button size="sm" onClick={() => setMode("register")}>
            Start free workspace
          </Button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-12 grid lg:grid-cols-12 gap-10 items-center">
        <div className="lg:col-span-7 space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-medium text-blue-800">
            <ShieldCheck className="h-3.5 w-3.5" />
            Genuine Content-Stream Editing · Zero Overlay Fakes · Zero-AGPL Core
          </div>

          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900 leading-tight">
            Edit real PDF content, auto-fill any form, and reconstruct scanned documents.
          </h1>

          <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-xl">
            Built on a dedicated Python PDF processing microservice paired with a synchronized
            PDF.js + Konva interactive studio. Designed for individual professionals and enterprise
            teams with RBAC, audit logs, shared templates, and bulk API automation.
          </p>

          <div className="grid sm:grid-cols-2 gap-3 pt-2">
            {[
              {
                icon: FileEdit,
                title: "Native PDF Content Editor",
                desc: "Rewrites PDF content streams in pikepdf—replace text, reflow paragraphs, swap images, and strip redacted text & pixels permanently.",
              },
              {
                icon: FormInput,
                title: "Universal Form Detector & Filler",
                desc: "Auto-detects AcroForm widgets and flat visual lines, boxes, checkboxes, dates, signatures, and photo placeholders for review & fill.",
              },
              {
                icon: ScanText,
                title: "Scanned PDF OCR & Inpainting",
                desc: "RapidOCR bounding-box recognition, OpenCV Telea background reconstruction, crisp vector text replacement, and searchable layers.",
              },
              {
                icon: Building2,
                title: "B2B Organizations & Compliance",
                desc: "Multi-tenant workspaces, RBAC roles, scoped API keys, bulk template filling, retention policies, and immutable version history.",
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="rounded-lg border border-border bg-white p-4 space-y-1.5"
                >
                  <div className="flex items-center gap-2 text-slate-900 font-medium text-sm">
                    <Icon className="h-4 w-4 text-primary shrink-0" />
                    {item.title}
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{item.desc}</p>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 pt-1">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Transparent XFA & font fidelity diagnostics
            </span>
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Full undo/redo & immutable v0 originals
            </span>
          </div>
        </div>

        <div className="lg:col-span-5">
          <Card className="shadow-sm">
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle>{mode === "register" ? "Create your workspace" : "Sign in to NativePDF"}</CardTitle>
                <div className="inline-flex rounded-md border border-border bg-slate-50 p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setMode("register");
                      setError("");
                    }}
                    className={`px-2.5 py-1 rounded-xs font-medium cursor-pointer ${
                      mode === "register" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600"
                    }`}
                  >
                    Register
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode("login");
                      setError("");
                    }}
                    className={`px-2.5 py-1 rounded-xs font-medium cursor-pointer ${
                      mode === "login" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600"
                    }`}
                  >
                    Sign in
                  </button>
                </div>
              </div>
              <CardDescription>
                {mode === "register"
                  ? "Starts with a personal B2C workspace; create B2B organizations anytime."
                  : "Access your personal documents and B2B organization workspaces."}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmit} className="space-y-4">
                {mode === "register" && (
                  <div className="space-y-1.5">
                    <Label htmlFor="name">Full Name</Label>
                    <Input
                      id="name"
                      required
                      placeholder="Alex Rivera"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="email">Work or Personal Email</Label>
                  <Input
                    id="email"
                    type="email"
                    required
                    placeholder="alex@company.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="password">Password</Label>
                  <Input
                    id="password"
                    type="password"
                    required
                    minLength={8}
                    placeholder="At least 8 characters"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>

                {error && (
                  <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                    {error}
                  </div>
                )}

                <Button type="submit" className="w-full" disabled={submitting}>
                  {submitting
                    ? "Authenticating..."
                    : mode === "register"
                      ? "Create Workspace"
                      : "Sign In"}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}
