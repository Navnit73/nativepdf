import { LegalPageView, legalMetadata } from "@/components/seo/legal-page";

export const metadata = legalMetadata("security");

export default function Page() {
  return <LegalPageView slug="security" />;
}
