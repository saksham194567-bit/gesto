import { Suspense } from "react";
import { ResendVerificationForm } from "./resend-form";

export default function ResendVerificationPage() {
  return (
    <Suspense fallback={null}>
      <ResendVerificationForm />
    </Suspense>
  );
}
