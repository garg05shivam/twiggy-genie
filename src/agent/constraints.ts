import { normalizeAllergens, type CanonicalAllergen } from "@/lib/allergens";

export interface ConversationConstraints {
  excludeAllergens: CanonicalAllergen[];
  maxTotal: number | null;
}

const ALLERGEN_PATTERNS = [
  /(?:no|without|avoid|allergic to|allergy to|dont include|don't include|bina)\s+([a-z][a-z_\s-]{1,25}?)(?=\s*(?:,|and|or|\.|!|\?|$|under|below|within|in\s+\d|for\s+))/gi,
  /\b([a-z][a-z_-]{2,15})[\s-]+free\b/gi,
];

const BUDGET_PATTERNS = [
  /(?:under|below|within|max(?:imum)?|budget(?:\s+of)?|less than|upto|up to)\s*(?:₹|rs\.?|inr)?\s*(\d{2,6})/gi,
  /(?:₹|rs\.?|inr)?\s*(\d{2,6})\s*(?:ke\s+(?:andar|niche|neeche)|or\s+less|max)/gi,
];

/**
 * Extracts allergies and budget limits stated by the user across all turns
 * in a conversation so server code enforces them even if the LLM omits them.
 */
export function extractConversationConstraints(
  userMessages: string[]
): ConversationConstraints {
  const allergenSet = new Set<CanonicalAllergen>();
  let maxTotal: number | null = null;

  for (const msg of userMessages) {
    const lower = msg.toLowerCase();

    for (const pattern of ALLERGEN_PATTERNS) {
      pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(lower)) !== null) {
        const candidate = match[1].trim();
        const words = candidate.split(/\s+/);
        // Check full phrase and individual tokens (ignore non-allergen words like "spicy" or "rice")
        for (const token of [candidate, ...words]) {
          const { normalized } = normalizeAllergens([token]);
          for (const a of normalized) {
            allergenSet.add(a);
          }
        }
      }
    }

    for (const pattern of BUDGET_PATTERNS) {
      pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(lower)) !== null) {
        const amount = Number(match[1]);
        if (Number.isInteger(amount) && amount > 0 && amount <= 100000) {
          maxTotal = maxTotal === null ? amount : Math.min(maxTotal, amount);
        }
      }
    }
  }

  return {
    excludeAllergens: Array.from(allergenSet).sort(),
    maxTotal,
  };
}
