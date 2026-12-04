/**
 * The LicenseMeter mark: a tally being struck out. Count the seats, strike
 * the waste. Colors are brand constants matching the tokens in globals.css;
 * The favicon set
 * (src/app/icon.svg, scripts/make-icons.mjs) carries the same geometry in the
 * light palette and must be regenerated if this changes.
 */
export const BrandMark = ({ size = 22 }: { size?: number }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
    >
      <g fill="#0c1a17" className="brand-mark-bars">
        <rect x="6" y="6.5" width="4.5" height="19" />
        <rect x="13.75" y="6.5" width="4.5" height="19" />
        <rect x="21.5" y="6.5" width="4.5" height="19" />
      </g>
      <line
        x1="3.5"
        y1="22.5"
        x2="28.5"
        y2="9.5"
        stroke="#f59e0b"
        strokeWidth="4.5"
      />
    </svg>
  );
};
