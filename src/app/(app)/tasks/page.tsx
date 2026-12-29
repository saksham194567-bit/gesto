import { Suspense } from "react";
import { TasksView } from "@/components/tasks/view";
import { LoadingState } from "@/components/ui/page";

export default function TasksPage() {
  return (
    <Suspense fallback={<LoadingState label="Loading tasks…" />}>
      <TasksView />
    </Suspense>
  );
}
