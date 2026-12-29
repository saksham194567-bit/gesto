import { Suspense } from "react";
import { CalendarView } from "@/components/calendar/view";
import { LoadingState } from "@/components/ui/page";

export default function CalendarPage() {
  return (
    <Suspense fallback={<LoadingState label="Loading calendar…" />}>
      <CalendarView />
    </Suspense>
  );
}
