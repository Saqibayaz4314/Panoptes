"use client";

/**
 * TwoFactorPrompt — accessible confirmation dialog that collects a 6-digit
 * TOTP code before a destructive action runs (Phase 2 S1).
 *
 * Shown ONLY when the acting user has 2FA enabled; destructive flows are
 * otherwise unchanged. The component owns the code input state, resets it
 * every time it opens, and surfaces server errors (wrong code / rate
 * limit) inline via `error`.
 */

import * as React from "react";
import { Loader2, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface TwoFactorPromptProps {
  open: boolean;
  /** What is being confirmed, e.g. "Stop web-server-1". */
  title: string;
  description: string;
  /** Confirm button label, e.g. "Stop VM". */
  confirmLabel: string;
  /** True while the destructive request is in flight. */
  loading?: boolean;
  /** Server/form error to display inline (e.g. "Invalid 2FA code"). */
  error?: string | null;
  onOpenChange: (open: boolean) => void;
  /** Fired with the entered code when the user confirms. */
  onConfirm: (code: string) => void;
}

export default function TwoFactorPrompt({
  open,
  title,
  description,
  confirmLabel,
  loading = false,
  error = null,
  onOpenChange,
  onConfirm,
}: TwoFactorPromptProps) {
  const [code, setCode] = React.useState("");

  // Fresh input on every open (a stale code from a previous attempt is
  // almost certainly expired).
  React.useEffect(() => {
    if (open) {
      setCode("");
    }
  }, [open]);

  const valid = /^\d{6}$/.test(code);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-display">
            <ShieldCheck aria-hidden="true" className="h-4 w-4 text-accent-primary" />
            {title}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (valid && !loading) {
              onConfirm(code);
            }
          }}
          className="space-y-3"
        >
          <div className="space-y-1.5">
            <Label htmlFor="two-factor-code">
              6-digit code from your authenticator app
            </Label>
            <Input
              id="two-factor-code"
              value={code}
              onChange={(event) =>
                // Digits only, capped at 6 — paste-friendly.
                setCode(event.target.value.replace(/\D/g, "").slice(0, 6))
              }
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="••••••"
              autoFocus
              disabled={loading}
              aria-describedby="two-factor-code-hint"
              className="font-mono tracking-[0.35em]"
            />
            <p id="two-factor-code-hint" className="text-xs text-muted-foreground">
              Destructive actions require one-time verification when 2FA is
              enabled.
            </p>
          </div>

          {error ? (
            <p role="alert" className="text-sm text-accent-error">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={loading}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || loading}>
              {loading ? (
                <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
              ) : null}
              {confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
