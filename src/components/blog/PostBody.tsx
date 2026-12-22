import Link from "next/link";

import type { BlogBlock, Inline } from "~/lib/blog";

import { MeteringSample } from "./MeteringSample";

const TEXT_LINK =
  "text-ink hover:text-brand-text font-medium underline underline-offset-4";

const Text = ({ parts }: { parts: Inline[] }) => (
  <>
    {parts.map((part, i) => {
      if (typeof part === "string") return part;
      // Position keys: the parts are static, and one paragraph can repeat a
      // bold term or a link target.
      if ("strong" in part) {
        return (
          <strong key={i} className="text-ink font-semibold">
            {part.strong}
          </strong>
        );
      }
      const external = part.href.startsWith("http");
      return external ? (
        <a key={i} href={part.href} className={TEXT_LINK}>
          {part.text}
        </a>
      ) : (
        <Link key={i} href={part.href} className={TEXT_LINK}>
          {part.text}
        </Link>
      );
    })}
  </>
);

/** Renders a post body from the structured blocks in ~/lib/blog. */
export const PostBody = ({ blocks }: { blocks: BlogBlock[] }) => (
  <div className="text-ink-soft text-[17px] leading-[1.75]">
    {blocks.map((block, i) => {
      const key = `${block.type}-${i}`;
      switch (block.type) {
        case "p":
          return (
            <p key={key} className="mt-5 text-pretty">
              <Text parts={block.text} />
            </p>
          );
        case "h2":
          return (
            <h2
              key={key}
              id={block.id}
              className="font-display text-ink mt-14 scroll-mt-24 text-2xl font-semibold tracking-tight text-balance sm:text-[1.75rem]"
            >
              {block.text}
            </h2>
          );
        case "list":
          return (
            <ul key={key} className="mt-5 grid gap-3">
              {block.items.map((item, j) => (
                <li key={j} className="grid grid-cols-[18px_1fr] gap-3">
                  <span
                    aria-hidden="true"
                    className="bg-brand mt-[0.7em] size-1.5 justify-self-center rounded-full"
                  />
                  <span>
                    <Text parts={item} />
                  </span>
                </li>
              ))}
            </ul>
          );
        case "steps":
          return (
            <ol key={key} className="mt-6 grid gap-3">
              {block.items.map((step, j) => (
                <li
                  key={step.title}
                  className="border-line bg-card shadow-card grid grid-cols-[2rem_1fr] gap-4 rounded-2xl border p-5"
                >
                  <span
                    aria-hidden="true"
                    className="bg-brand-soft text-brand-text tnum inline-flex size-8 items-center justify-center rounded-full text-sm font-semibold"
                  >
                    {j + 1}
                  </span>
                  <span>
                    <span className="text-ink block font-semibold">
                      {step.title}
                    </span>
                    <span className="mt-1 block text-[15px] leading-relaxed">
                      <Text parts={step.body} />
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          );
        case "note":
          return (
            <aside
              key={key}
              className="border-waste bg-waste-soft mt-6 rounded-r-2xl border-l-4 px-5 py-4"
            >
              <p className="text-waste-deep text-sm font-semibold">
                {block.title}
              </p>
              <p className="text-ink mt-1 text-[15px] leading-relaxed">
                <Text parts={block.text} />
              </p>
            </aside>
          );
        case "table":
          return (
            <figure key={key} className="mt-6">
              <div className="border-line bg-card shadow-card overflow-x-auto rounded-2xl border">
                <table className="w-full min-w-[40rem] text-left text-[15px] leading-relaxed">
                  <caption className="sr-only">{block.caption}</caption>
                  <thead>
                    <tr className="border-line text-ink border-b">
                      {block.head.map((cell) => (
                        <th
                          key={cell}
                          scope="col"
                          className="px-4 py-3 text-sm font-semibold"
                        >
                          {cell}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, j) => (
                      <tr
                        key={j}
                        className="border-line border-b align-top last:border-b-0"
                      >
                        {row.map((cell, k) =>
                          k === 0 ? (
                            <th
                              key={k}
                              scope="row"
                              className="text-ink px-4 py-3 font-semibold"
                            >
                              <Text parts={cell} />
                            </th>
                          ) : (
                            <td key={k} className="px-4 py-3">
                              <Text parts={cell} />
                            </td>
                          ),
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <figcaption className="text-ink-faint mt-3 text-xs leading-relaxed">
                {block.caption}
              </figcaption>
            </figure>
          );
        case "code":
          return (
            <figure key={key} className="mt-6">
              <figcaption className="text-ink-faint mb-2 text-xs font-medium">
                {block.label}
              </figcaption>
              <pre
                tabIndex={0}
                className="border-line bg-card text-ink shadow-card overflow-x-auto rounded-2xl border p-4 font-mono text-[13px] leading-relaxed"
              >
                <code>{block.code}</code>
              </pre>
            </figure>
          );
        case "meteringSample":
          return <MeteringSample key={key} className="my-8" />;
      }
    })}
  </div>
);
