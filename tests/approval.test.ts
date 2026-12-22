import { describe, it, expect } from "vitest";
import { extractPriorConfirmations, isExplicitApproval } from "@/agent/approval";

describe("Genie strict explicit approval gate", () => {
  it("accepts ONLY short, pure English and Hinglish approvals", () => {
    expect(isExplicitApproval("yes")).toBe(true);
    expect(isExplicitApproval("Yes, please!")).toBe(true);
    expect(isExplicitApproval("confirm")).toBe(true);
    expect(isExplicitApproval("go ahead")).toBe(true);
    expect(isExplicitApproval("haan")).toBe(true);
    expect(isExplicitApproval("haan ji")).toBe(true);
    expect(isExplicitApproval("theek hai")).toBe(true);
    expect(isExplicitApproval("order kar do")).toBe(true);
  });

  it("rejects questions, new requests, changes, and caveats", () => {
    expect(isExplicitApproval("yes, make it two")).toBe(false);
    expect(isExplicitApproval("is it ok to eat this?")).toBe(false);
    expect(isExplicitApproval("sure, what else is there?")).toBe(false);
    expect(isExplicitApproval("haan ek aur add karo")).toBe(false);
    expect(isExplicitApproval("yes but remove the drink")).toBe(false);
    expect(isExplicitApproval("ok except swap the paneer")).toBe(false);
    expect(isExplicitApproval("haan lekin spice kam karna")).toBe(false);
    expect(isExplicitApproval("no, cancel")).toBe(false);
    expect(isExplicitApproval("wait")).toBe(false);
    expect(isExplicitApproval("tell me more about the restaurant")).toBe(false);
  });

  it("tracks high-value (> ₹2,000) warning state across turns", () => {
    const mapBefore = extractPriorConfirmations([
      {
        name: "preview_order",
        isError: false,
        result: { confirmation_id: "conf_abc", requires_extra_confirmation: true },
      },
    ]);
    expect(mapBefore.get("conf_abc")?.requiresExtraConfirmation).toBe(true);
    expect(mapBefore.get("conf_abc")?.highValueWarningShown).toBe(false);

    const mapAfter = extractPriorConfirmations([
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
    expect(mapAfter.get("conf_abc")?.highValueWarningShown).toBe(true);
  });
});
