"use client";
import { Alert, Button, type ButtonProps } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition, type ReactNode } from "react";

type Result = { ok: true; data: unknown } | { ok: false; code: string; message: string };

/**
 * A button that runs a (bound) server action, shows its error, and refreshes the page — or
 * navigates to `navigateTo` — when it succeeds. Props must be serializable: pass a bound
 * server action and a plain path, never a function.
 */
export function ActionButton({
  action,
  children,
  pendingLabel,
  confirmText,
  navigateTo,
  variant,
  size,
  className,
  disabled,
}: {
  action: () => Promise<Result>;
  children: ReactNode;
  pendingLabel?: string;
  confirmText?: string;
  navigateTo?: string;
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
  className?: string;
  disabled?: boolean;
}) {
  const router = useRouter();
  const tc = useTranslations("common");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        variant={variant}
        size={size}
        className={className}
        disabled={disabled || pending}
        aria-busy={pending || undefined}
        onClick={() => {
          if (confirmText && !window.confirm(confirmText)) return;
          start(async () => {
            setError(null);
            const result = await action();
            if (!result.ok) {
              setError(result.message || tc("error"));
              return;
            }
            if (navigateTo) router.push(navigateTo);
            else router.refresh();
          });
        }}
      >
        {pending ? (pendingLabel ?? tc("loading")) : children}
      </Button>
      {error ? <Alert tone="error">{error}</Alert> : null}
    </div>
  );
}
