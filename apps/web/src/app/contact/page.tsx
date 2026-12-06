import { LegalPageView, legalMetadata } from "@/components/seo/legal-page";

export const metadata = legalMetadata("contact");

export default function Page() {
  return <LegalPageView slug="contact" />;
}
