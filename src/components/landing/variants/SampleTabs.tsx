"use client";

import Link from "next/link";
import { ArrowUpRight, ScanLine } from "lucide-react";
import { useRef, useState } from "react";
import { demoEuros } from "~/lib/demoFigures";
import { sampleRows } from "./sampleRows";

const tabs = sampleRows.slice(0, 4);

export function SampleTabs() {
  const [active, setActive] = useState(0);
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);

  return (
    <div className="hp-tabs" id="sample-tenant">
      <div
        role="tablist"
        aria-label="Sample finding categories"
        className="hp-tablist"
      >
        {tabs.map((row, index) => (
          <button
            key={row.tab}
            type="button"
            ref={(node) => {
              buttons.current[index] = node;
            }}
            id={`sample-tab-${index}`}
            role="tab"
            aria-selected={index === active}
            aria-controls={`sample-panel-${index}`}
            tabIndex={active === index ? 0 : -1}
            onClick={() => setActive(index)}
            onKeyDown={(event) => {
              const next = {
                ArrowRight: (index + 1) % tabs.length,
                ArrowLeft: (index + tabs.length - 1) % tabs.length,
                Home: 0,
                End: tabs.length - 1,
              }[event.key];
              if (next === undefined) return;
              event.preventDefault();
              setActive(next);
              buttons.current[next]?.focus();
            }}
          >
            {row.tab}
          </button>
        ))}
      </div>
      {tabs.map((row, index) => (
        <section
          key={row.tab}
          role="tabpanel"
          id={`sample-panel-${index}`}
          aria-labelledby={`sample-tab-${index}`}
          hidden={active !== index}
          className="hp-tabpanel"
        >
          <div className="hp-panel-bar">
            <span className="hp-sample-label">Sample tenant</span>
            <Link href="/sample-report" className="hp-report-link">
              Full sample report <ArrowUpRight size={15} aria-hidden="true" />
            </Link>
          </div>
          <div className="hp-tab-detail">
            <div>
              <ScanLine
                className="text-brand-text mb-3"
                size={23}
                aria-hidden="true"
              />
              <h2>{row.title}</h2>
              <p>{row.description}</p>
            </div>
            <div className="hp-tab-figure">
              <strong>€ {demoEuros(row.cents)}</strong>
              <span>per month</span>
            </div>
          </div>
        </section>
      ))}
    </div>
  );
}
