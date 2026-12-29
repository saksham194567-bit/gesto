import { Suspense } from "react";
import { NotesView } from "@/components/notes/view";
import { LoadingState } from "@/components/ui/page";

export default function NotesPage() {
  return (
    <Suspense fallback={<LoadingState label="Loading notes…" />}>
      <NotesView />
    </Suspense>
  );
}
