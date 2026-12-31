"use client";

import { useActionState } from "react";

import { Button } from "~/components/ui";
import { importOnPremisesLogons } from "~/server/actions";

/** Dates are formatted explicitly, so the export does not depend on locale. */
const EXPORT_COMMAND = `Get-ADUser -Filter 'Enabled -eq $true' -Properties lastLogonTimestamp |
  Select-Object UserPrincipalName, @{ Name = 'LastLogon'; Expression = {
    if ($_.lastLogonTimestamp) {
      [DateTime]::FromFileTimeUtc($_.lastLogonTimestamp).ToString('yyyy-MM-dd', [cultureinfo]::InvariantCulture)
    }
  } } | Export-Csv ad-logons.csv -NoTypeInformation -Encoding UTF8`;

type Result = Awaited<ReturnType<typeof importOnPremisesLogons>>;

export const OnPremisesLogonsForm = ({
  synced,
  imported,
}: {
  synced: number;
  imported: number;
}) => {
  const [result, action, pending] = useActionState(
    async (_previous: Result | null, data: FormData) =>
      importOnPremisesLogons(data),
    null,
  );
  return (
    <form
      action={action}
      aria-busy={pending || undefined}
      className="flex flex-col gap-4 text-sm"
    >
      <p className="text-ink-soft">
        {synced} {synced === 1 ? "account is" : "accounts are"} synced from
        on-premises Active Directory, {imported} with an imported sign-in date.
        Microsoft 365 cannot see sign-ins that only reach a domain controller.
        Import the dates so that they count as activity.
      </p>
      <div>
        <p className="font-medium">
          1. Export the dates on a computer with the Active Directory module
        </p>
        <pre
          tabIndex={0}
          aria-label="PowerShell export command"
          className="border-line bg-subtle mt-2 overflow-x-auto rounded-lg border p-3 font-mono text-xs"
        >
          {EXPORT_COMMAND}
        </pre>
      </div>
      <div>
        <label htmlFor="on-premises-logons" className="font-medium">
          2. Upload ad-logons.csv
        </label>
        <input
          id="on-premises-logons"
          name="file"
          type="file"
          required
          disabled={pending}
          accept=".csv,text/csv"
          className="border-line-input bg-card focus:border-ink file:bg-ink file:text-canvas mt-2 min-h-11 w-full border px-3 py-2 text-sm file:mr-3 file:cursor-pointer file:border-0 file:px-3 file:py-1.5 file:text-xs file:font-medium"
        />
        <p className="text-ink-faint mt-2 text-xs">
          Active Directory can update lastLogonTimestamp up to 14 days late.
          Dates stay until you import newer ones, so repeat the import before a
          license review. Only the dates of matching synced accounts are stored.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? "Importing…" : "Import dates"}
        </Button>
        <p
          role="status"
          aria-live="polite"
          className={
            result && !result.ok ? "text-danger-text" : "text-ink-soft"
          }
        >
          {result &&
            (result.ok
              ? `Dates saved for ${result.matched} ${result.matched === 1 ? "account" : "accounts"}.${result.unmatched ? ` ${result.unmatched} did not match a synced account.` : ""}`
              : result.error)}
        </p>
      </div>
    </form>
  );
};
