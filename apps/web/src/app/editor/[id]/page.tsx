import { PdfStudio } from "@/components/editor/pdf-studio";

export default async function EditorPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <PdfStudio documentId={id} />;
}
