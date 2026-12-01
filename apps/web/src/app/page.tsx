"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Download,
  EyeOff,
  FileEdit,
  FormInput,
  Lock,
  MousePointerClick,
  PenTool,
  ScanText,
  Undo2,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";

const FEATURES = [
  {
    icon: FileEdit,
    title: "Edit text and images",
    desc: "Click any text in your PDF and retype it. Swap pictures. The result is real PDF content, not a patch pasted on top.",
  },
  {
    icon: FormInput,
    title: "Fill in any form",
    desc: "We find the blanks for you, even on flat forms that were never made fillable. Type, tick boxes and add dates.",
  },
  {
    icon: ScanText,
    title: "Turn scans into text",
    desc: "Photographed or scanned pages become searchable and editable, so you can correct them like normal text.",
  },
  {
    icon: EyeOff,
    title: "Black out private info",
    desc: "True redaction removes the hidden text and image pixels underneath, so it cannot be copied back out.",
  },
  {
    icon: PenTool,
    title: "Sign and annotate",
    desc: "Draw or type your signature, highlight passages, underline, and add notes.",
  },
  {
    icon: Undo2,
    title: "Undo anything",
    desc: "Every change is saved as a version. Your original file is never overwritten.",
  },
];

const STEPS = [
  { icon: Upload, title: "Upload a PDF", desc: "Drag a file in, or pick one from your device." },
  { icon: MousePointerClick, title: "Choose a tool", desc: "Edit text, fill a form, scan, redact or sign." },
  { icon: Download, title: "Download", desc: "Export your finished PDF in one click." },
];

export default function LandingPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"register" | "login">("register");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [guestLoading, setGuestLoading] = useState(false);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("mode") === "register") {
      document.getElementById("account")?.scrollIntoView();
    }
    fetch("/api/v1/auth/me")
      .then((r) => r.json())
      .then((d) => {
        // Guests stay here so they can sign up and keep their documents.
        if (d.user && !d.user.isGuest) router.replace("/dashboard");
      })
      .catch(() => {});
  }, [router]);

  const startGuest = async () => {
    setError("");
    setGuestLoading(true);
    try {
      const res = await fetch("/api/v1/auth/guest", { method: "POST" });
      if (!res.ok) {
        setError("Could not start. Please try again in a moment.");
        return;
      }
      router.push("/dashboard");
    } catch {
      setError("Network error. Check your connection and try again.");
    } finally {
      setGuestLoading(false);
    }
  };

  const goToAccount = (m: "register" | "login") => {
    setMode(m);
    setError("");
    document.getElementById("account")?.scrollIntoView({ behavior: "smooth" });
  };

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
    <div className="min-h-screen bg-white text-slate-900">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-border/70 bg-white/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <a href="#top" className="flex items-center gap-2 font-semibold">
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-primary font-mono text-xs font-bold text-white">
              NP
            </span>
            <span className="text-sm tracking-tight">NativePDF</span>
          </a>
          <nav className="hidden items-center gap-6 text-sm text-slate-600 md:flex" aria-label="Page sections">
            <a href="#features" className="hover:text-slate-900">What you can do</a>
            <a href="#how" className="hover:text-slate-900">How it works</a>
            <a href="#privacy" className="hover:text-slate-900">Privacy</a>
          </nav>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => goToAccount("login")}>
              Sign in
            </Button>
            <Button size="sm" onClick={startGuest} disabled={guestLoading}>
              {guestLoading ? "Starting..." : "Open editor"}
            </Button>
          </div>
        </div>
      </header>

      <main id="top">
        {/* Hero */}
        <section className="bg-[radial-gradient(60%_60%_at_50%_0%,#dbeafe_0%,transparent_70%)]">
          <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-12 sm:px-6 sm:py-16 lg:grid-cols-12 lg:py-24">
            <div className="space-y-6 lg:col-span-7">
              <span className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-medium text-blue-800">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Free to try · No sign-up needed
              </span>
              <h1 className="text-4xl font-semibold leading-[1.1] tracking-tight sm:text-5xl">
                Edit any PDF, right in your browser.
              </h1>
              <p className="max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
                Change the words, fill in a form, black out private details, or turn a scanned page into
                editable text. Nothing to install.
              </p>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <Button size="lg" onClick={startGuest} disabled={guestLoading} className="w-full shadow-md sm:w-auto">
                  {guestLoading ? "Starting..." : "Open the editor"}
                  {!guestLoading && <ArrowRight className="h-4 w-4" />}
                </Button>
                <a href="#how" className="text-center text-sm font-medium text-primary hover:underline sm:text-left">
                  See how it works
                </a>
              </div>
              {error && (
                <p role="alert" className="text-sm text-red-700">
                  {error}
                </p>
              )}
              <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-slate-600">
                <li className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" /> No account required
                </li>
                <li className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Files auto-delete after 24h as a guest
                </li>
              </ul>
            </div>

            {/* Neutral editor preview (illustration only) */}
            <div className="hidden lg:col-span-5 lg:block" aria-hidden="true">
              <div className="rounded-2xl border border-border bg-white p-4 shadow-xl">
                <div className="mb-3 flex gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-slate-200" />
                  <span className="h-2.5 w-2.5 rounded-full bg-slate-200" />
                  <span className="h-2.5 w-2.5 rounded-full bg-slate-200" />
                </div>
                <div className="mb-3 flex gap-2 text-[11px] font-medium">
                  <span className="rounded-md bg-primary px-2.5 py-1 text-white">Edit text</span>
                  <span className="rounded-md bg-slate-100 px-2.5 py-1 text-slate-600">Fill form</span>
                  <span className="rounded-md bg-slate-100 px-2.5 py-1 text-slate-600">Redact</span>
                  <span className="rounded-md bg-slate-100 px-2.5 py-1 text-slate-600">Sign</span>
                </div>
                <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-5">
                  <div className="h-4 w-2/5 rounded bg-slate-300" />
                  <div className="h-2.5 w-full rounded bg-slate-200" />
                  <div className="h-2.5 w-11/12 rounded bg-slate-200" />
                  <div className="h-5 w-3/5 rounded border-2 border-primary bg-blue-100" />
                  <div className="h-2.5 w-full rounded bg-slate-200" />
                  <div className="h-2.5 w-4/5 rounded bg-slate-200" />
                  <div className="h-8 w-1/3 rounded bg-slate-800" />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="mx-auto max-w-6xl scroll-mt-16 px-4 py-14 sm:px-6 sm:py-20">
          <div className="mx-auto mb-10 max-w-2xl text-center">
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">Everything you need to work with a PDF</h2>
            <p className="mt-3 text-slate-600">One place for the jobs that normally need three different apps.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ icon: Icon, title, desc }) => (
              <div key={title} className="rounded-xl border border-border bg-white p-5 shadow-xs transition hover:-translate-y-0.5 hover:shadow-md">
                <span className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-primary">
                  <Icon className="h-5 w-5" />
                </span>
                <h3 className="font-medium">{title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="scroll-mt-16 bg-slate-50 py-14 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2 className="mb-10 text-center text-2xl font-semibold tracking-tight sm:text-3xl">How it works</h2>
            <ol className="grid gap-4 md:grid-cols-3">
              {STEPS.map(({ icon: Icon, title, desc }, i) => (
                <li key={title} className="flex gap-4 rounded-xl border border-border bg-white p-5 md:flex-col">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-white">
                    {i + 1}
                  </span>
                  <div>
                    <h3 className="flex items-center gap-2 font-medium">
                      <Icon className="h-4 w-4 text-primary" /> {title}
                    </h3>
                    <p className="mt-1 text-sm text-slate-600">{desc}</p>
                  </div>
                </li>
              ))}
            </ol>
            <div className="mt-8 flex justify-center">
              <Button size="lg" onClick={startGuest} disabled={guestLoading} className="w-full sm:w-auto">
                Try it now — it&apos;s free
              </Button>
            </div>
          </div>
        </section>

        {/* Privacy + teams */}
        <section id="privacy" className="mx-auto grid max-w-6xl scroll-mt-16 gap-4 px-4 py-14 sm:px-6 sm:py-20 md:grid-cols-2">
          <div className="rounded-xl border border-border p-6">
            <Lock className="mb-3 h-6 w-6 text-primary" />
            <h3 className="text-lg font-medium">Private by default</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Files are encrypted when stored. Guest files are deleted after 24 hours. Your original upload is
              always kept safe, so you can go back to it.
            </p>
          </div>
          <div className="rounded-xl border border-border p-6">
            <Building2 className="mb-3 h-6 w-6 text-primary" />
            <h3 className="text-lg font-medium">Built for teams too</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Create an organization to share templates, fill many forms at once, manage roles, and connect through
              an API. Create a free account to unlock it.
            </p>
          </div>
        </section>

        {/* Account */}
        <section id="account" className="scroll-mt-16 border-t border-border bg-slate-50 py-14 sm:py-20">
          <div className="mx-auto grid max-w-6xl items-center gap-8 px-4 sm:px-6 lg:grid-cols-2">
            <div className="space-y-3">
              <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">Keep your work with a free account</h2>
              <p className="text-slate-600">
                Using the editor as a guest? Signing up keeps the documents you already have, and they stop
                expiring.
              </p>
            </div>
            <Card className="shadow-lg">
              <CardHeader>
                <div className="flex items-center justify-between gap-3">
                  <CardTitle>{mode === "register" ? "Create account" : "Sign in"}</CardTitle>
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
                  {mode === "register" ? "Free. Takes under a minute." : "Welcome back."}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSubmit} className="space-y-4">
                  {mode === "register" && (
                    <div className="space-y-1.5">
                      <Label htmlFor="name">Name</Label>
                      <Input id="name" required autoComplete="name" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} />
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <Label htmlFor="email">Email</Label>
                    <Input id="email" type="email" required autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="password">Password</Label>
                    <Input
                      id="password"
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
                    <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                      {error}
                    </div>
                  )}
                  <Button type="submit" className="w-full" disabled={submitting}>
                    {submitting ? "Please wait..." : mode === "register" ? "Create account" : "Sign in"}
                  </Button>
                </form>
              </CardContent>
            </Card>
          </div>
        </section>
      </main>

      <footer className="border-t border-border px-4 py-6 text-center text-xs text-slate-500 sm:px-6">
        NativePDF · Edit, fill and scan PDFs in your browser
      </footer>
    </div>
  );
}
