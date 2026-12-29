import { Suspense } from "react";
import { SettingsView } from "@/components/settings/view";
import { LoadingState } from "@/components/ui/page";

export default function SettingsPage() {
  return (
    <Suspense fallback={<LoadingState label="Loading settings…" />}>
      <SettingsView />
    </Suspense>
  );
}
