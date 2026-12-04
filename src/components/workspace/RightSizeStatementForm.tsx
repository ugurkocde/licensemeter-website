"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { Button } from "~/components/ui";
import { setRightSizeUnusedFeatures } from "~/server/actions";
import type { RightSizeCapabilityGroup } from "~/server/types";
import {
  RIGHT_SIZE_CAPABILITY_GROUP_PLANS,
  RIGHT_SIZE_CAPABILITY_GROUPS,
} from "~/server/waste/rightSize";

const sameSet = (
  a: readonly RightSizeCapabilityGroup[],
  b: readonly RightSizeCapabilityGroup[],
) => a.length === b.length && a.every((v) => b.includes(v));

export const RightSizeStatementForm = ({
  value,
  readOnly = false,
  readOnlyHint,
}: {
  value: readonly RightSizeCapabilityGroup[];
  readOnly?: boolean;
  readOnlyHint?: string;
}) => {
  const [selected, setSelected] = useState<RightSizeCapabilityGroup[]>([
    ...value,
  ]);
  const [userOpened, setUserOpened] = useState<
    Partial<Record<RightSizeCapabilityGroup, boolean>>
  >({});
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(
    null,
  );
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const dirty = !sameSet(selected, value);

  const savedKey = value.join(",");
  useEffect(() => {
    setSelected(
      savedKey ? (savedKey.split(",") as RightSizeCapabilityGroup[]) : [],
    );
  }, [savedKey]);

  const toggle = (key: RightSizeCapabilityGroup) => {
    if (readOnly || pending) return;
    setSelected((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key],
    );
    setResult(null);
  };

  const save = () => {
    if (readOnly) return;
    setResult(null);
    startTransition(async () => {
      const res = await setRightSizeUnusedFeatures(selected);
      if (!res.ok) {
        setResult({ ok: false, text: res.error ?? "Could not save" });
        return;
      }
      setResult({ ok: true, text: "Saved. Findings refreshed." });
      router.refresh();
    });
  };

  return (
    <form
      className="flex max-w-xl flex-col gap-3"
      aria-busy={pending || undefined}
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <p className="text-ink-soft text-[13px] leading-relaxed text-pretty">
        Select Microsoft 365 E5 capabilities your organization does not use so
        active E5 seats can be flagged as usage-based moves to E3.
      </p>

      <fieldset
        disabled={readOnly || pending}
        className="divide-line border-line bg-canvas/50 divide-y rounded-xl border"
      >
        <legend className="sr-only">
          Features your organization does not use
        </legend>
        {RIGHT_SIZE_CAPABILITY_GROUPS.map((group) => {
          const checked = selected.includes(group.key);
          const plans = RIGHT_SIZE_CAPABILITY_GROUP_PLANS[group.key];
          const open = checked || Boolean(userOpened[group.key]);
          return (
            <div
              key={group.key}
              className={`px-3.5 py-2.5 ${readOnly ? "" : "hover:bg-card/80"}`}
            >
              <label
                className={`flex items-start gap-3 ${
                  readOnly ? "cursor-default" : "cursor-pointer"
                }`}
              >
                <input
                  type="checkbox"
                  name="rightSizeUnusedFeatures"
                  value={group.key}
                  checked={checked}
                  disabled={readOnly || pending}
                  onChange={() => toggle(group.key)}
                  className="accent-brand-strong mt-0.5 size-4 shrink-0 rounded"
                />
                <span className="min-w-0">
                  <span className="text-ink block text-[13px] font-medium">
                    {group.label}
                  </span>
                  <span className="text-ink-soft block text-xs leading-relaxed text-pretty">
                    {group.description}
                  </span>
                </span>
              </label>
              <details
                className="mt-1.5 pl-7"
                open={open}
                onToggle={(e) => {
                  const isOpen = e.currentTarget.open;
                  if (checked) {
                    if (!isOpen) e.currentTarget.open = true;
                    return;
                  }
                  setUserOpened((prev) =>
                    prev[group.key] === isOpen
                      ? prev
                      : { ...prev, [group.key]: isOpen },
                  );
                }}
              >
                <summary
                  onClick={(e) => {
                    if (checked) e.preventDefault();
                  }}
                  className="text-ink-faint hover:text-ink inline-flex min-h-8 cursor-pointer items-center text-xs font-medium underline-offset-4 hover:underline"
                >
                  Covers {plans.length} {plans.length === 1 ? "plan" : "plans"}
                </summary>
                <ul className="text-ink-soft mt-1.5 list-disc space-y-0.5 pl-4 text-xs leading-relaxed">
                  {plans.map((plan) => (
                    <li key={plan.id}>{plan.name}</li>
                  ))}
                </ul>
              </details>
            </div>
          );
        })}
      </fieldset>

      {readOnly ? (
        readOnlyHint && <p className="text-ink-faint text-xs">{readOnlyHint}</p>
      ) : (
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <Button
            type="submit"
            variant="primary"
            disabled={pending || !dirty}
            className="px-4 py-2"
          >
            {pending ? "Saving…" : "Save statement"}
          </Button>
          {dirty && !pending && (
            <button
              type="button"
              onClick={() => {
                setSelected([...value]);
                setResult(null);
              }}
              className="text-ink-soft hover:text-ink inline-flex min-h-11 cursor-pointer items-center text-sm font-medium underline-offset-4 hover:underline"
            >
              Discard changes
            </button>
          )}
          {result && (
            <p
              role="status"
              aria-live="polite"
              className={`text-xs ${
                result.ok ? "text-moss" : "text-danger-text"
              }`}
            >
              {result.text}
            </p>
          )}
        </div>
      )}
    </form>
  );
};
