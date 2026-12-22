const PURE_APPROVAL_PHRASES = new Set([
  "yes",
  "yeah",
  "yep",
  "yup",
  "ok",
  "okay",
  "sure",
  "confirm",
  "confirmed",
  "go ahead",
  "proceed",
  "place order",
  "place the order",
  "do it",
  "approved",
  "sounds good",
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
  "haan kar do",
  "haan order kar do",
  "yes confirm",
  "yes confirm order",
  "yes place order",
  "yes place the order",
  "yes go ahead",
  "yes proceed",
  "yes do it",
  "ok confirm",
  "ok place order",
  "ok go ahead",
  "sure confirm",
  "sure go ahead",
]);

const POLITE_SUFFIXES = new Set(["please", "pls", "ji", "thanks", "thank you"]);

const REJECTED_WORDS = new Set([
  "what",
  "which",
  "why",
  "how",
  "when",
  "where",
  "who",
  "kya",
  "kaise",
  "kab",
  "kahan",
  "kaun",
  "is",
  "are",
  "can",
  "could",
  "would",
  "should",
  "will",
  "else",
  "other",
  "different",
  "make",
  "add",
  "two",
  "three",
  "more",
  "less",
  "extra",
  "another",
  "also",
  "ek",
  "aur",
  "karo",
  "batao",
  "dikhao",
  "eat",
  "safe",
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
]);

/**
 * Strict approval check: accepts ONLY short, pure approvals.
 * Rejects questions ("?"), new requests, modifications, and caveats
 * such as "yes, make it two", "is it ok to eat this?", "sure, what else is there?",
 * and "haan ek aur add karo".
 */
export function isExplicitApproval(message: string): boolean {
  if (message.includes("?")) return false;
  if (/\d/.test(message)) return false;

  const cleaned = message
    .trim()
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[.,!;:"()\-–—]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return false;

  const words = cleaned.split(" ");
  if (words.length > 6) return false;

  for (const w of words) {
    if (REJECTED_WORDS.has(w)) {
      return false;
    }
  }

  if (PURE_APPROVAL_PHRASES.has(cleaned)) return true;

  // Allow "[pure approval] [polite suffix]" e.g. "yes please", "haan ji", "confirm thank you"
  for (const suffix of POLITE_SUFFIXES) {
    if (cleaned.endsWith(` ${suffix}`)) {
      const base = cleaned.slice(0, -(suffix.length + 1)).trim();
      if (PURE_APPROVAL_PHRASES.has(base)) return true;
    }
  }

  return false;
}

export interface PriorPreviewInfo {
  confirmationId: string;
  requiresExtraConfirmation: boolean;
  highValueWarningShown: boolean;
}

/**
 * Scans earlier assistant turns' tool traces to find valid confirmation_ids
 * and whether a high-value (> ₹2,000) second warning was already shown.
 */
export function extractPriorConfirmations(
  historyTraces: Array<{ name: string; result?: unknown; isError?: boolean }>
): Map<string, PriorPreviewInfo> {
  const map = new Map<string, PriorPreviewInfo>();

  for (const trace of historyTraces) {
    if (
      trace.name === "preview_order" &&
      !trace.isError &&
      trace.result &&
      typeof trace.result === "object"
    ) {
      const r = trace.result as Record<string, unknown>;
      if (typeof r.confirmation_id === "string") {
        map.set(r.confirmation_id, {
          confirmationId: r.confirmation_id,
          requiresExtraConfirmation: Boolean(r.requires_extra_confirmation),
          highValueWarningShown: false,
        });
      }
    }
    if (
      trace.name === "place_order" &&
      trace.isError &&
      trace.result &&
      typeof trace.result === "object"
    ) {
      const errObj = (trace.result as { error?: { code?: string } }).error;
      if (errObj?.code === "HIGH_VALUE_CONFIRMATION_REQUIRED") {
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
