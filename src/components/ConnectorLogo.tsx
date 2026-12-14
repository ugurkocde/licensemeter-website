import Image from "next/image";

export const CONNECTOR_BRANDS = [
  { id: "microsoft", name: "Microsoft 365" },
  { id: "adobe", name: "Adobe" },
  { id: "zoom", name: "Zoom" },
  { id: "slack", name: "Slack" },
  { id: "atlassian", name: "Atlassian" },
  { id: "salesforce", name: "Salesforce" },
  { id: "github", name: "GitHub Copilot" },
  { id: "openai", name: "OpenAI" },
  { id: "anthropic", name: "Anthropic" },
  { id: "chatgpt", name: "ChatGPT" },
  { id: "claude", name: "Claude" },
] as const;

export type ConnectorBrand = (typeof CONNECTOR_BRANDS)[number]["id"];

/** Decorative next to a connector name; no duplicate screen-reader announcement. */
export function ConnectorLogo({
  brand,
  size = 28,
  className = "",
}: {
  brand: ConnectorBrand;
  size?: number;
  className?: string;
}) {
  if (brand === "github") {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        width={size}
        height={size}
        className={`shrink-0 ${className}`}
        fill="currentColor"
      >
        <path d="M8 0a8 8 0 0 0-2.53 15.59c.4.07.55-.17.55-.38l-.01-1.49c-2.23.48-2.7-.95-2.7-.95-.36-.93-.89-1.18-.89-1.18-.73-.5.06-.49.06-.49.81.06 1.24.83 1.24.83.71 1.23 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.65-.89-3.65-3.95 0-.88.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.7 7.7 0 0 1 4 0c1.53-1.03 2.2-.82 2.2-.82.43 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.66 3.95.29.25.55.73.55 1.48l-.01 2.21c0 .21.14.46.55.38A8 8 0 0 0 8 0Z" />
      </svg>
    );
  }
  return (
    <Image
      src={`/connectors/${brand === "chatgpt" ? "openai" : brand}.svg`}
      alt=""
      width={size}
      height={size}
      className={`shrink-0 object-contain ${className}`}
      style={{ width: size, height: size }}
    />
  );
}
