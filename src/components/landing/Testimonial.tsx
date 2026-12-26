import Image from "next/image";
import { ArrowUpRight } from "lucide-react";
import { Reveal } from "./Reveal";

/* Customer quote, published with the author's permission. The author also
 * supplied a French original; the site is English, so only the English
 * version is shown here. */
const QUOTE = {
  text: "LicenseMeter has been a huge help in managing our software licenses. Being able to enter our actual pricing gives us a clear, accurate view of our costs. The result: several thousand dollars saved in just a few clicks.",
  name: "Léo Béchetoille",
  photo: "/testimonials/leo-bechetoille.jpg",
  title: "Head of Technology Transformation",
  company: "Pulsar Opérations",
  companyUrl: "https://pulsaroperations.ca/",
  companyAbout: "Operator of the REM, Montreal's automated light rail network",
  linkedinUrl: "https://www.linkedin.com/in/leo-bechetoille/",
};

export const Testimonial = () => (
  <section className="lm-story lm-section" aria-label="What customers say">
    <Reveal>
      <figure className="lm-wrap grid items-start gap-8 md:grid-cols-[1fr_4.5fr] md:gap-x-14">
        <Image
          src={QUOTE.photo}
          alt=""
          width={160}
          height={160}
          className="size-20 rounded-2xl object-cover md:row-span-2 md:size-full md:max-h-40 md:max-w-40"
        />
        <blockquote>
          <span aria-hidden="true">“</span>
          {QUOTE.text}”
        </blockquote>
        <figcaption className="text-[0.9375rem] leading-relaxed">
          <a
            href={QUOTE.linkedinUrl}
            target="_blank"
            rel="noreferrer"
            className="mb-1 inline-flex items-center gap-1 text-base font-semibold hover:underline hover:underline-offset-4"
          >
            {QUOTE.name}
            <ArrowUpRight size={16} aria-hidden="true" />
            <span className="sr-only">(LinkedIn profile)</span>
          </a>
          <p>
            {QUOTE.title},{" "}
            <a
              href={QUOTE.companyUrl}
              target="_blank"
              rel="noreferrer"
              className="underline underline-offset-4"
            >
              {QUOTE.company}
            </a>
          </p>
          <p>{QUOTE.companyAbout}</p>
        </figcaption>
      </figure>
    </Reveal>
  </section>
);
