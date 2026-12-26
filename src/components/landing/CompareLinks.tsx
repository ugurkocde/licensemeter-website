import Link from "next/link";
import { ArrowRight, ArrowUpRight, Plus } from "lucide-react";
import { HOME_COMPARE_GROUPS } from "~/lib/compare/homeLinks";

const QUESTIONS = [
  {
    question: "What can LicenseMeter read?",
    answer: (
      <>
        LicenseMeter reads license and activity metadata. It never reads mailbox
        or file content. The Microsoft 365 connection is read-only. You can
        revoke access at any time.
      </>
    ),
  },
  {
    question: "Who can remove a license?",
    answer: (
      <>
        You can export findings and run the generated PowerShell script
        yourself. On Pro and MSP, an Owner can also connect a separate app to
        reclaim licenses. Each removal requires approval and can be undone for
        14 days while reclaim stays connected.
      </>
    ),
  },
  {
    question: "Where is my data stored?",
    answer: (
      <>
        LicenseMeter hosts your workspace in the EU. The workspace Owner can
        delete it at any time.{" "}
        <Link href="/trust-center">Explore the Trust Center</Link>.
      </>
    ),
  },
  {
    question: "Can I host LicenseMeter myself?",
    answer: (
      <>
        Yes. LicenseMeter is MIT-licensed and you can run it with Docker.{" "}
        <a
          href="https://github.com/ugurkocde/licensemeter-website"
          target="_blank"
          rel="noreferrer"
        >
          View the source on GitHub
        </a>{" "}
        or follow the{" "}
        <a href="https://docs.licensemeter.com/self-hosting">
          self-hosting guide
        </a>
        .
      </>
    ),
  },
  {
    question: "How are potential savings calculated?",
    answer: (
      <>
        Each finding shows the account, the reason and the monthly cost. Enter
        your contract prices to refine the estimates. The{" "}
        <Link href="/sample-report">sample report</Link> shows the calculations
        for a fictional tenant.
      </>
    ),
  },
];

export function CompareLinks() {
  return (
    <div className="lm-wrap lm-resources lm-section">
      <section aria-labelledby="trust-heading">
        <div>
          <h2 className="lm-heading" id="trust-heading">
            Before you <em>connect.</em>
          </h2>
          <Link href="/faq" className="lm-text-link mt-4">
            All questions <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
        <div>
          {QUESTIONS.map(({ question, answer }, index) => (
            <details name="license-questions" key={question} open={index === 0}>
              <summary>
                <span aria-hidden="true">0{index + 1}</span>
                {question}
                <Plus size={19} aria-hidden="true" />
              </summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </section>
      <section aria-labelledby="compare-heading">
        <div>
          <h2 className="lm-heading" id="compare-heading">
            Compare <em>tools.</em>
          </h2>
          <Link href="/compare" className="lm-text-link mt-4">
            All comparisons <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
        <div>
          {HOME_COMPARE_GROUPS.map(({ title, links }, index) => (
            <details name="license-comparisons" key={title}>
              <summary>
                <span aria-hidden="true">0{index + 1}</span>
                {title}
                <Plus size={19} aria-hidden="true" />
              </summary>
              <ul>
                {links.map(({ href, label }) => (
                  <li key={href}>
                    <Link href={href} className="lm-text-link">
                      {label}
                      <ArrowUpRight size={16} aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}
