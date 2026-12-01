"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";

export function HomeAuthSection() {
  const router = useRouter();
  const [mode, setMode] = useState<"register" | "login">("register");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("mode") === "register") {
      setMode("register");
      document.getElementById("account")?.scrollIntoView({ behavior: "smooth" });
    } else if (params.get("mode") === "login") {
      setMode("login");
      document.getElementById("account")?.scrollIntoView({ behavior: "smooth" });
    }
  }, []);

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
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error?.message || "Something went wrong. Please try again.");
        return;
      }
      router.push("/dashboard");
    } catch {
      setError("Network error. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section id="account" className="scroll-mt-16 border-t border-border bg-slate-50 py-14 sm:py-16">
      <div className="mx-auto grid max-w-5xl items-center gap-8 px-4 sm:px-6 lg:grid-cols-2">
        <div className="space-y-3">
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
            Keep your documents with a free account
          </h2>
          <p className="text-sm leading-relaxed text-slate-600 sm:text-base">
            No account is required to edit a PDF right now. Create a free account anytime if you want to keep
            version history beyond 24 hours, save reusable form templates, or invite teammates to a shared
            workspace.
          </p>
        </div>

        <Card className="shadow-md">
          <CardHeader>
            <div className="flex items-center justify-between gap-3">
              <CardTitle>{mode === "register" ? "Create free account" : "Sign in"}</CardTitle>
              <div className="inline-flex rounded-md border border-border bg-slate-50 p-0.5 text-xs" role="tablist">
                {(["register", "login"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="tab"
                    aria-selected={mode === m}
                    onClick={() => {
                      setMode(m);
                      setError("");
                    }}
                    className={`cursor-pointer rounded-sm px-3 py-1.5 font-medium ${
                      mode === m ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600"
                    }`}
                  >
                    {m === "register" ? "Sign up" : "Sign in"}
                  </button>
                ))}
              </div>
            </div>
            <CardDescription>
              {mode === "register" ? "Free forever for personal use." : "Welcome back to NativePDF."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === "register" && (
                <div className="space-y-1.5">
                  <Label htmlFor="home-name">Name</Label>
                  <Input
                    id="home-name"
                    required
                    autoComplete="name"
                    placeholder="Your name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="home-email">Email</Label>
                <Input
                  id="home-email"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="home-password">Password</Label>
                <Input
                  id="home-password"
                  type="password"
                  required
                  minLength={8}
                  autoComplete={mode === "register" ? "new-password" : "current-password"}
                  placeholder="At least 8 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
              {error && (
                <div
                  role="alert"
                  className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
                >
                  {error}
                </div>
              )}
              <Button type="submit" className="w-full" disabled={submitting}>
                {submitting ? "Please wait..." : mode === "register" ? "Create free account" : "Sign in"}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
