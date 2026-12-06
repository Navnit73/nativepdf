import { LegalPageView, legalMetadata } from "@/components/seo/legal-page";

export const metadata = legalMetadata("faq");

export default function Page() {
  return <LegalPageView slug="faq" />;
}
