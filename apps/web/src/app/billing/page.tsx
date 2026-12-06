import { redirect } from "next/navigation";

// PDFMonkey is completely free for now: no plans or credits. Old links land on the workspace.
export default function BillingPage() {
  redirect("/dashboard");
}
