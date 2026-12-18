import "server-only";
import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/components/action-form";

// Shared by every server-action module. The database enforces the same rules again (RLS + triggers).

export const fail = (message: string): ActionResult => ({ ok: false, message });
export const done = (message?: string): ActionResult => {
  revalidatePath("/", "layout");
  return { ok: true, message };
};
export function dbMessage(e: { message?: string; code?: string } | null): string {
  if (!e) return "Something went wrong.";
  if (e.code === "42501") return e.message?.includes("row-level security") ? "You don't have permission to do that." : (e.message ?? "Not allowed.");
  if (e.code === "23505") return "That already exists.";
  return e.message ?? "Something went wrong.";
}
export const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" ? v.trim() : "";
};
export const optStr = (fd: FormData, k: string) => str(fd, k) || null;
