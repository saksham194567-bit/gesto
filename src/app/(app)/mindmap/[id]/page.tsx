import { MindMapEditor } from "@/components/mindmap/editor";

export default async function MindMapEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <MindMapEditor mapId={id} />;
}
