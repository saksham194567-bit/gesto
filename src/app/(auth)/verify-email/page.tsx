import { Suspense } from "react";
import { VerifyEmailForm } from "./verify-form";

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={null}>
      <VerifyEmailForm />
    </Suspense>
  );
}
