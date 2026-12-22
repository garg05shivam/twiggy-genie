const APPROVAL_PHRASES = [
  "yes",
  "yeah",
  "yep",
  "yup",
  "sure",
  "ok",
  "okay",
  "confirm",
  "confirmed",
  "place order",
  "place the order",
  "go ahead",
  "proceed",
  "do it",
  "approved",
  "order now",
  "sounds good",
  // Hinglish approvals (also supports Phase 10)
  "haan",
  "haa",
  "ha",
  "haanji",
  "hanji",
  "theek hai",
  "thik hai",
  "kar do",
  "kardo",
  "order kar do",
  "order kardo",
  "chalo",
];

const CAVEAT_OR_NEGATION_WORDS = [
  "but",
  "however",
  "except",
  "remove",
  "change",
  "swap",
  "replace",
  "modify",
  "edit",
  "instead",
  "wait",
  "hold",
  "cancel",
  "no",
  "nope",
  "nah",
  "don't",
  "dont",
  "not",
  "lekin",
  "magar",
  "par",
  "nahi",
  "naa",
  "mat",
  "hatado",
  "hata",
  "badlo",
  "badal",
];

/**
 * Returns true ONLY if the user's message is an unambiguous approval
 * without any caveats, modifications, or negations.
 * e.g. "yes" -> true, "haan" -> true, "yes but remove the drink" -> false, "haan lekin..." -> false.
 */
export function isExplicitApproval(message: string): boolean {
  const cleaned = message
    .trim()
    .toLowerCase()
    .replace(/[.,!?;:'"()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return false;

  const words = cleaned.split(" ");
  for (const w of words) {
    if (CAVEAT_OR_NEGATION_WORDS.includes(w)) {
      return false;
    }
  }

  // Must match one of the approval phrases as whole words or exact phrase
  return APPROVAL_PHRASES.some((phrase) => {
    if (cleaned === phrase) return true;
    const regex = new RegExp(`(^|\\s)${phrase.replace(/\s+/g, "\\s+")}(\\s|$)`);
    return regex.test(cleaned);
  });
}

export interface PriorPreviewInfo {
  confirmationId: string;
  requiresExtraConfirmation: boolean;
  highValueWarningShown: boolean;
}

/**
 * Scans earlier assistant turns' tool traces to find valid confirmation_ids
 * that were already presented to the user in a previous turn.
 */
export function extractPriorConfirmations(
  historyTraces: Array<{ name: string; result?: unknown; isError?: boolean }>
): Map<string, PriorPreviewInfo> {
  const map = new Map<string, PriorPreviewInfo>();

  for (const trace of historyTraces) {
    if (trace.name === "preview_order" && !trace.isError && trace.result && typeof trace.result === "object") {
      const r = trace.result as Record<string, unknown>;
      if (typeof r.confirmation_id === "string") {
        map.set(r.confirmation_id, {
          confirmationId: r.confirmation_id,
          requiresExtraConfirmation: Boolean(r.requires_extra_confirmation),
          highValueWarningShown: false,
        });
      }
    }
    if (trace.name === "place_order" && trace.isError && trace.result && typeof trace.result === "object") {
      const errObj = (trace.result as { error?: { code?: string } }).error;
      if (errObj?.code === "HIGH_VALUE_CONFIRMATION_REQUIRED") {
        // Mark all prior high-value confirmations as having shown the warning
        for (const info of map.values()) {
          if (info.requiresExtraConfirmation) {
            info.highValueWarningShown = true;
          }
        }
      }
    }
  }

  return map;
}
