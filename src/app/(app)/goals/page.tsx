import { Suspense } from "react";
import { GoalsView } from "@/components/goals/view";
import { LoadingState } from "@/components/ui/page";

export default function GoalsPage() {
  return (
    <Suspense fallback={<LoadingState label="Loading goals…" />}>
      <GoalsView />
    </Suspense>
  );
}
