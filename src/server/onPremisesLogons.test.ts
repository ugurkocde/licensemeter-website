import { describe, expect, it } from "vitest";

import { parseOnPremisesLogons } from "./onPremisesLogons";

const NOW = new Date("2026-12-31T12:00:00Z");
const parse = (text: string) => parseOnPremisesLogons(text, NOW);

describe("parseOnPremisesLogons", () => {
  it("reads the exported columns, keeps the newest duplicate and skips blanks", () => {
    const result = parse(
      '\uFEFF"UserPrincipalName","LastLogon"\r\n"A@x.example","2026-12-01"\r\n"a@x.example","2026-12-20"\r\n"b@x.example",""\r\n',
    );
    expect(result).toEqual({
      ok: true,
      logons: new Map([["a@x.example", "2026-12-20"]]),
    });
  });

  it("accepts semicolons and any column order", () => {
    expect(
      parse("LastLogon;UserPrincipalName\n2026-12-01;a@x.example"),
    ).toEqual({ ok: true, logons: new Map([["a@x.example", "2026-12-01"]]) });
  });

  it.each([
    ["localized dates", "UserPrincipalName,LastLogon\na@x.example,01.12.2026"],
    ["future dates", "UserPrincipalName,LastLogon\na@x.example,2027-02-01"],
    ["missing columns", "Name,LastLogonDate\nA,2026-12-01"],
    ["no dates", "UserPrincipalName,LastLogon\na@x.example,"],
    ["an empty file", ""],
  ])("rejects %s", (_name, text) => {
    expect(parse(text).ok).toBe(false);
  });
});
