import { Suspense } from "react";
import { HabitsView } from "@/components/habits/view";
import { LoadingState } from "@/components/ui/page";

export default function HabitsPage() {
  return (
    <Suspense fallback={<LoadingState label="Loading habits…" />}>
      <HabitsView />
    </Suspense>
  );
}
