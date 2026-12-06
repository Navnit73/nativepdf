"use client";

import * as React from "react";
import type { VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { buttonVariants } from "./button-variants";

export { buttonVariants };

export interface ButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onClick">,
    VariantProps<typeof buttonVariants> {
  /** Return a promise to get a spinner + disabled state until it settles (no per-button state needed). */
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void | Promise<unknown>;
  /** Force the busy look, e.g. while a parent-managed request runs. */
  loading?: boolean;
}

export function Button({ className, variant, size, onClick, disabled, loading, children, ...props }: ButtonProps) {
  const [pending, setPending] = React.useState(false);
  const busy = Boolean(loading || pending);

  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    const result = onClick?.(event);
    if (result && typeof (result as Promise<unknown>).then === "function") {
      setPending(true);
      (result as Promise<unknown>).finally(() => setPending(false));
    }
  };

  return (
    <button
      className={cn(buttonVariants({ variant, size, className }), busy && "[&>svg]:hidden")}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      onClick={handleClick}
      {...props}
    >
      {busy && (
        <span aria-hidden className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent" />
      )}
      {children}
    </button>
  );
}
