"use client";
import { useActionState, useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import { Button, Notice, cn } from "./ui";

export type ActionResult = { ok: boolean; message?: string } | null;
export type FormAction = (prev: ActionResult, formData: FormData) => Promise<ActionResult>;

/** A form bound to a server action that shows the server's own error (RLS, triggers) inline. */
export function ActionForm({
  action, children, className, resetOnSuccess, successMessage, onDone,
}: {
  action: FormAction;
  children: React.ReactNode;
  className?: string;
  resetOnSuccess?: boolean;
  successMessage?: string;
  onDone?: () => void;
}) {
  const [state, formAction] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) {
      if (resetOnSuccess) ref.current?.reset();
      onDone?.();
    }
  }, [state, resetOnSuccess, onDone]);
  return (
    <form ref={ref} action={formAction} className={cn("space-y-3", className)}>
      {state && !state.ok && <Notice tone="danger">{state.message ?? "Something went wrong."}</Notice>}
      {state?.ok && (state.message ?? successMessage) && <Notice tone="good">{state.message ?? successMessage}</Notice>}
      {children}
    </form>
  );
}

export function SubmitButton({
  children, variant = "primary", size = "md", className, pendingLabel, disabled, title,
}: {
  children: React.ReactNode;
  variant?: "primary" | "secondary" | "ghost" | "danger" | "good";
  size?: "sm" | "md";
  className?: string;
  pendingLabel?: string;
  disabled?: boolean;
  title?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={variant} size={size} className={className} disabled={pending || disabled} title={title} aria-busy={pending}>
      {pending ? (pendingLabel ?? "Saving…") : children}
    </Button>
  );
}
