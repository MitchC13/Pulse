import type { Metadata } from "next";
import { AuthShell } from "@/components/brand";
import { ResetUpdate } from "../reset-forms";

export const metadata: Metadata = { title: "Choose a new password" };

export default function UpdatePasswordPage() {
  return (
    <AuthShell title="Choose a new password">
      <ResetUpdate />
    </AuthShell>
  );
}
