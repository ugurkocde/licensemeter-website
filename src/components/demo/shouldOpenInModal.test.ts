import { describe, expect, it } from "vitest";

import { shouldOpenInModal } from "./shouldOpenInModal";

describe("shouldOpenInModal", () => {
  const primaryClick = {
    button: 0,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
  };

  it("opens the modal for an unmodified primary click", () => {
    expect(shouldOpenInModal(primaryClick)).toBe(true);
  });

  it.each(["metaKey", "ctrlKey", "shiftKey", "altKey"] as const)(
    "preserves native link behavior with %s",
    (key) => {
      expect(shouldOpenInModal({ ...primaryClick, [key]: true })).toBe(false);
    },
  );

  it("preserves native link behavior for a middle click", () => {
    expect(shouldOpenInModal({ ...primaryClick, button: 1 })).toBe(false);
  });
});
