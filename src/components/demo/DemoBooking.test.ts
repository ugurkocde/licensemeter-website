import { jsx } from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

import { DemoLink } from "./DemoBooking";

it("renders a Cal.com fallback link with the supplied class", () => {
  const markup = renderToStaticMarkup(
    jsx(DemoLink, {
      placement: "landing",
      className: "custom-link",
      children: "Book a 30-minute demo",
    }),
  );

  expect(markup).toContain('href="https://cal.com/ugur-koc/licensemeter-demo"');
  expect(markup).toContain('class="custom-link"');
  expect(markup).toContain(">Book a 30-minute demo</a>");
});
