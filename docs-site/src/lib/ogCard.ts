import { createElement } from "react";

import { OG_SIZE } from "./ogMetadata";

const MARK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><g fill="#0c1a17"><rect x="6" y="6.5" width="4.5" height="19"/><rect x="13.75" y="6.5" width="4.5" height="19"/><rect x="21.5" y="6.5" width="4.5" height="19"/></g><line x1="3.5" y1="22.5" x2="28.5" y2="9.5" stroke="#f59e0b" stroke-width="4.5"/></svg>`;
const MARK_SRC = `data:image/svg+xml,${encodeURIComponent(MARK_SVG)}`;

export function ogCard(title: string, benefit: string) {
  const titleSize = title.length <= 40 ? 76 : title.length <= 65 ? 66 : 58;
  return createElement(
    "div",
    {
      style: {
        ...OG_SIZE,
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        backgroundColor: "#fbfcfc",
        color: "#0c1a17",
        padding: "64px 80px",
        fontFamily: "Geist",
      },
    },
    createElement(
      "div",
      {
        style: { display: "flex", alignItems: "center", gap: 18, fontSize: 44 },
      },
      createElement("img", { src: MARK_SRC, width: 46, height: 46, alt: "" }),
      createElement(
        "div",
        { style: { display: "flex" } },
        "License",
        createElement("span", { style: { color: "#0f766e" } }, "Meter"),
      ),
    ),
    createElement(
      "div",
      { style: { display: "flex", flexDirection: "column", gap: 20 } },
      createElement(
        "div",
        {
          style: {
            fontSize: titleSize,
            fontWeight: 400,
            lineHeight: 1.08,
            letterSpacing: "-0.03em",
            textWrap: "balance",
          },
        },
        title,
      ),
      createElement(
        "div",
        {
          style: {
            fontSize: 30,
            lineHeight: 1.22,
            letterSpacing: "-0.01em",
            color: "#3a4541",
            display: "block",
            lineClamp: 2,
          },
        },
        benefit,
      ),
    ),
    createElement(
      "div",
      {
        style: {
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          borderTop: "1px solid #d0d9d6",
          paddingTop: 22,
          fontSize: 26,
          color: "#687772",
        },
      },
      createElement("span", {
        style: { width: 36, height: 4, backgroundColor: "#f59e0b" },
      }),
      createElement("span", null, "licensemeter.com"),
    ),
  );
}
