import { LegalPageView, legalMetadata } from "@/components/seo/legal-page";

export const metadata = legalMetadata("privacy");

export default function Page() {
  return <LegalPageView slug="privacy" />;
}
