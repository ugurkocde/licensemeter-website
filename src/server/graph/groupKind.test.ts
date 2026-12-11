import { expect, it } from "vitest";
import { classifyGroup } from "./groupKind";

it("classifies assigning groups in precedence order", () => {
  const role = {
    isAssignableToRole: true,
    mailEnabled: true,
    securityEnabled: true,
  };
  const dynamic = { ...role, groupTypes: ["Unified", "DynamicMembership"] };
  expect(classifyGroup({ ...dynamic, onPremisesSyncEnabled: true })).toBe(
    "on_premises",
  );
  expect(classifyGroup(dynamic)).toBe("dynamic");
  expect(
    classifyGroup({ membershipRule: "(user.accountEnabled -eq true)" }),
  ).toBe("dynamic");
  expect(classifyGroup(role)).toBe("role_assignable");
  expect(classifyGroup({ ...role, isAssignableToRole: false })).toBe(
    "mail_enabled",
  );
  expect(classifyGroup({ groupTypes: ["Unified"], mailEnabled: true })).toBe(
    "microsoft365",
  );
  expect(classifyGroup({ securityEnabled: true })).toBe("security");
  expect(classifyGroup({})).toBe("unknown");
});
