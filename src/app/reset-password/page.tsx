import type { Metadata } from "next";
import { AuthShell } from "@/components/brand";
import { ResetRequest } from "./reset-forms";

export const metadata: Metadata = { title: "Reset password" };

export default function ResetPasswordPage() {
  return (
    <AuthShell title="Reset your password" subtitle="We'll email you a link to choose a new one.">
      <ResetRequest />
    </AuthShell>
  );
}
