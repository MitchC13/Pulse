import type { Metadata } from "next";
import { AuthShell } from "@/components/brand";
import { ResetRequest } from "./reset-forms";

export const metadata: Metadata = { title: "Set your password" };

export default function ResetPasswordPage() {
  return (
    <AuthShell title="Set your password" subtitle="New here or forgot it? Enter the email you were invited with and we'll send a link to choose your password.">
      <ResetRequest />
    </AuthShell>
  );
}
