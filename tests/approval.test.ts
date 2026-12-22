import { describe, it, expect } from "vitest";
import { extractPriorConfirmations, isExplicitApproval } from "@/agent/approval";

describe("Genie explicit approval gate", () => {
  it("accepts unambiguous English and Hinglish approvals", () => {
    expect(isExplicitApproval("yes")).toBe(true);
    expect(isExplicitApproval("Yes, please!")).toBe(true);
    expect(isExplicitApproval("confirm")).toBe(true);
    expect(isExplicitApproval("go ahead")).toBe(true);
    expect(isExplicitApproval("haan")).toBe(true);
    expect(isExplicitApproval("haanji, order kar do")).toBe(true);
    expect(isExplicitApproval("theek hai")).toBe(true);
  });

  it("rejects conditional, modified, or negative replies", () => {
    expect(isExplicitApproval("yes but remove the drink")).toBe(false);
    expect(isExplicitApproval("ok except swap the paneer")).toBe(false);
    expect(isExplicitApproval("haan lekin spice kam karna")).toBe(false);
    expect(isExplicitApproval("no, cancel")).toBe(false);
    expect(isExplicitApproval("wait")).toBe(false);
    expect(isExplicitApproval("tell me more about the restaurant")).toBe(false);
  });

  it("extracts prior confirmation_ids and tracks high-value warning state", () => {
    const map = extractPriorConfirmations([
      {
        name: "preview_order",
        isError: false,
        result: { confirmation_id: "conf_abc", requires_extra_confirmation: true },
      },
    ]);
    expect(map.get("conf_abc")?.requiresExtraConfirmation).toBe(true);
    expect(map.get("conf_abc")?.highValueWarningShown).toBe(false);

    const mapAfterWarn = extractPriorConfirmations([
      {
        name: "preview_order",
        isError: false,
        result: { confirmation_id: "conf_abc", requires_extra_confirmation: true },
      },
      {
        name: "place_order",
        isError: true,
        result: { error: { code: "HIGH_VALUE_CONFIRMATION_REQUIRED" } },
      },
    ]);
    expect(mapAfterWarn.get("conf_abc")?.highValueWarningShown).toBe(true);
  });
});
