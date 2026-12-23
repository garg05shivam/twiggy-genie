import type { ToolTrace } from "@/db/schema";

export interface PreviewMessageLike {
  role: "user" | "assistant";
  toolTraces?: ToolTrace[];
}

export interface CartSnapshotLike {
  items: Array<{ dish_id: string; quantity: number }>;
  subtotal: number;
  max_total: number | null;
}

export interface PendingPreviewState {
  confirmationId: string;
  requiresExtraConfirmation: boolean;
  highValueWarningShown: boolean;
  totalAmount: number;
}

/**
 * Returns a valid pending preview only when:
 * - it has not been invalidated by a manual cart edit (+ / - / remove),
 * - no add_to_cart or place_order succeeded after preview_order,
 * - the live cart is non-empty, matches the preview total, and does not exceed max_total.
 */
export function extractPendingPreview(
  messages: PreviewMessageLike[],
  cart: CartSnapshotLike | null,
  previewInvalidated = false
): PendingPreviewState | null {
  if (previewInvalidated) return null;
  if (!cart || cart.items.length === 0) return null;
  if (cart.max_total !== null && cart.subtotal > cart.max_total) return null;

  const allTraces = messages.flatMap((m) =>
    m.role === "assistant" && m.toolTraces ? m.toolTraces : []
  );
  const previewTrace = [...allTraces]
    .reverse()
    .find((t) => t.name === "preview_order" && !t.isError);
  if (!previewTrace || !previewTrace.result || typeof previewTrace.result !== "object") {
    return null;
  }

  const r = previewTrace.result as Record<string, unknown>;
  if (typeof r.confirmation_id !== "string") return null;

  const totalAmount = Number(r.total_amount ?? 0);
  if (Math.round(cart.subtotal) !== Math.round(totalAmount)) {
    return null;
  }

  const previewIdx = allTraces.lastIndexOf(previewTrace);
  const tracesAfterPreview = allTraces.slice(previewIdx + 1);
  const staleAfterCartOrOrder = tracesAfterPreview.some(
    (t) => (t.name === "place_order" || t.name === "add_to_cart") && !t.isError
  );
  if (staleAfterCartOrOrder) return null;

  const highValueWarningShown = tracesAfterPreview.some(
    (t) =>
      t.name === "place_order" &&
      t.isError &&
      (t.result as { error?: { code?: string } } | undefined)?.error?.code ===
        "HIGH_VALUE_CONFIRMATION_REQUIRED"
  );

  return {
    confirmationId: r.confirmation_id,
    requiresExtraConfirmation: Boolean(r.requires_extra_confirmation),
    highValueWarningShown,
    totalAmount,
  };
}
