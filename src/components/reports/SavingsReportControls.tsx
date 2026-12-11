"use client";

import { useState, useTransition } from "react";
import type { SimpleResult } from "~/app/app/(dash)/reports/executive/actions";
import { Button, ButtonAnchor } from "~/components/ui";

export function SavingsReportControls({
  pdfUrl,
  sendTest,
  testDisabled,
}: {
  pdfUrl: string;
  sendTest?: () => Promise<SimpleResult>;
  testDisabled: boolean;
}) {
  const [result, setResult] = useState<SimpleResult>();
  const [pending, startTransition] = useTransition();
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => window.print()}>
          Print
        </Button>
        <ButtonAnchor href={pdfUrl}>Download PDF</ButtonAnchor>
        {sendTest && (
          <Button
            type="button"
            disabled={pending || testDisabled}
            onClick={() => {
              setResult(undefined);
              startTransition(async () => {
                try {
                  setResult(await sendTest());
                } catch {
                  setResult({
                    ok: false,
                    error: "The test email could not be sent.",
                  });
                }
              });
            }}
          >
            {pending ? "Sending…" : "Send test to me"}
          </Button>
        )}
      </div>
      {sendTest && testDisabled && (
        <p className="text-ink-faint text-xs">
          Email is not configured on this installation.
        </p>
      )}
      <p
        role="status"
        className={
          result?.ok ? "text-moss text-sm" : "text-danger-text text-sm"
        }
      >
        {result?.ok
          ? "Test sent to your verified email address."
          : result?.error}
      </p>
    </div>
  );
}
