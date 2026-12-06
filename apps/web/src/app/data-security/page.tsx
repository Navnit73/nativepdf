import { LegalPageView, legalMetadata } from "@/components/seo/legal-page";

export const metadata = legalMetadata("data-security");

export default function Page() {
  return <LegalPageView slug="data-security" />;
}
