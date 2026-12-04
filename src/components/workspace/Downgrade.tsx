import type { ReactNode } from "react";

import { Card } from "~/components/ui";
import type { DowngradeItem, DowngradeMode } from "~/server/downgrade";

/**
 * A feature the workspace set up on a paid plan and that now rests: what is
 * paused, what still works, and that nothing was deleted. Shown at the top
 * of a locked page, above the plan prompt.
 */
export const PausedNotice = ({ children }: { children: ReactNode }) => (
  <div
    role="note"
    className="border-gold-soft bg-gold-soft text-gold-text rounded-xl border px-4 py-3 text-sm"
  >
    <p className="font-medium">Paused on Free</p>
    <p className="mt-1 text-pretty">{children}</p>
  </div>
);

/**
 * The list of what changes when the plan ends ("pro") or what is paused now
 * ("free"), from the workspace's own setup. Renders nothing when empty.
 */
export const DowngradeList = ({
  items,
  mode,
  planName,
}: {
  items: DowngradeItem[];
  mode: DowngradeMode;
  planName: string;
}) => {
  if (items.length === 0) return null;
  return (
    <Card
      title={
        mode === "pro" ? `What changes when ${planName} ends` : "Paused on Free"
      }
    >
      <p className="text-ink-soft mb-3 text-sm text-pretty">
        {mode === "pro"
          ? "From this workspace's own setup. Nothing is deleted, and Free keeps every feature it has today."
          : "Set up on a paid plan and resting now. Nothing was deleted; it works again after an upgrade."}
      </p>
      <ul className="divide-line -my-2 divide-y">
        {items.map((item) => (
          <li key={item.key} className="py-3 text-sm">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              {item.count && (
                <span className="bg-subtle text-ink-soft rounded-md px-1.5 py-0.5 font-mono text-xs">
                  {item.count}
                </span>
              )}
              <p className="text-ink font-medium">{item.title}</p>
              <p className="text-ink-soft ml-auto text-xs font-medium">
                {item.status}
              </p>
            </div>
            <p className="text-ink-soft mt-1 leading-relaxed text-pretty">
              {item.text}
            </p>
          </li>
        ))}
      </ul>
    </Card>
  );
};
