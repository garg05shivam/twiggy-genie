import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { extractPendingPreview } from "@/lib/bill-preview";
import { InlineMarkdown } from "@/components/InlineMarkdown";

describe("Pending preview invalidation (Bug 1)", () => {
  const previewMsg = {
    role: "assistant" as const,
    toolTraces: [
      {
        toolCallId: "t1",
        name: "preview_order",
        args: {},
        result: {
          confirmation_id: "conf-1",
          total_amount: 272,
          requires_extra_confirmation: false,
        },
        durationMs: 10,
        isError: false,
      },
    ],
  };

  it("returns preview when cart matches and no subsequent cart edit occurred", () => {
    const p = extractPendingPreview(
      [previewMsg],
      { items: [{ dish_id: "D1", quantity: 1 }], subtotal: 272, max_total: 400 },
      false
    );
    expect(p?.confirmationId).toBe("conf-1");
    expect(p?.totalAmount).toBe(272);
  });

  it("clears stale preview when add_to_cart succeeds after preview_order or cart subtotal differs", () => {
    const afterCartEdit = [
      previewMsg,
      {
        role: "assistant" as const,
        toolTraces: [
          {
            toolCallId: "t2",
            name: "add_to_cart",
            args: { dish_id: "D1", quantity: 2 },
            result: { cart: { subtotal: 544 } },
            durationMs: 10,
            isError: false,
          },
        ],
      },
    ];
    expect(
      extractPendingPreview(
        afterCartEdit,
        { items: [{ dish_id: "D1", quantity: 2 }], subtotal: 544, max_total: 300 },
        false
      )
    ).toBeNull();

    // Even if cart was updated via + / - button
    expect(
      extractPendingPreview(
        [previewMsg],
        { items: [{ dish_id: "D1", quantity: 2 }], subtotal: 544, max_total: null },
        false
      )
    ).toBeNull();

    // And when previewInvalidated is true
    expect(
      extractPendingPreview(
        [previewMsg],
        { items: [{ dish_id: "D1", quantity: 1 }], subtotal: 272, max_total: null },
        true
      )
    ).toBeNull();
  });

  it("hides Confirm button when cart exceeds budget cap", () => {
    expect(
      extractPendingPreview(
        [previewMsg],
        { items: [{ dish_id: "D1", quantity: 1 }], subtotal: 272, max_total: 250 },
        false
      )
    ).toBeNull();
  });
});

describe("Safe InlineMarkdown rendering (Bug 4)", () => {
  it("renders **bold** and `code` as semantic elements without raw asterisks or backticks", () => {
    const html = renderToStaticMarkup(
      React.createElement(InlineMarkdown, {
        text: "**Order ID:** `abc-123` — Total **₹272**",
      })
    );
    expect(html).toContain("<strong");
    expect(html).toContain("Order ID:");
    expect(html).toContain("<code");
    expect(html).toContain("abc-123");
    expect(html).not.toContain("**");
    expect(html).not.toContain("`");
  });
});
