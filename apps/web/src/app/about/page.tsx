import { LegalPageView, legalMetadata } from "@/components/seo/legal-page";

export const metadata = legalMetadata("about");

export default function Page() {
  return <LegalPageView slug="about" />;
}
