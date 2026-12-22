export const CANONICAL_ALLERGENS = [
  "dairy",
  "gluten",
  "soy",
  "peanut",
  "tree_nut",
  "egg",
  "shellfish",
] as const;

export type CanonicalAllergen = (typeof CANONICAL_ALLERGENS)[number];

const ALLERGEN_ALIASES: Record<string, CanonicalAllergen[]> = {
  dairy: ["dairy"],
  milk: ["dairy"],
  lactose: ["dairy"],
  cheese: ["dairy"],
  butter: ["dairy"],
  ghee: ["dairy"],
  paneer: ["dairy"],
  cream: ["dairy"],
  curd: ["dairy"],
  yogurt: ["dairy"],
  whey: ["dairy"],
  casein: ["dairy"],

  gluten: ["gluten"],
  wheat: ["gluten"],
  barley: ["gluten"],
  rye: ["gluten"],
  maida: ["gluten"],
  semolina: ["gluten"],

  soy: ["soy"],
  soya: ["soy"],
  soybean: ["soy"],
  soybeans: ["soy"],
  tofu: ["soy"],
  edamame: ["soy"],

  peanut: ["peanut"],
  peanuts: ["peanut"],
  groundnut: ["peanut"],
  groundnuts: ["peanut"],

  tree_nut: ["tree_nut"],
  "tree nut": ["tree_nut"],
  "tree nuts": ["tree_nut"],
  treenut: ["tree_nut"],
  treenuts: ["tree_nut"],
  cashew: ["tree_nut"],
  cashews: ["tree_nut"],
  almond: ["tree_nut"],
  almonds: ["tree_nut"],
  walnut: ["tree_nut"],
  walnuts: ["tree_nut"],
  pistachio: ["tree_nut"],
  pistachios: ["tree_nut"],
  hazelnut: ["tree_nut"],
  hazelnuts: ["tree_nut"],
  pecan: ["tree_nut"],
  pecans: ["tree_nut"],
  macadamia: ["tree_nut"],

  // "nuts" covers both peanut and tree_nut per guardrail requirement
  nut: ["peanut", "tree_nut"],
  nuts: ["peanut", "tree_nut"],

  egg: ["egg"],
  eggs: ["egg"],

  shellfish: ["shellfish"],
  prawn: ["shellfish"],
  prawns: ["shellfish"],
  shrimp: ["shellfish"],
  crab: ["shellfish"],
  lobster: ["shellfish"],
  clam: ["shellfish"],
  mussel: ["shellfish"],
  oyster: ["shellfish"],
};

export interface NormalizeAllergensResult {
  normalized: CanonicalAllergen[];
  unrecognized: string[];
}

/**
 * Normalizes a list of allergen strings to canonical allergen codes.
 * Any unrecognized allergen is returned in `unrecognized` and NEVER silently dropped.
 */
export function normalizeAllergens(inputs: string[]): NormalizeAllergensResult {
  const normalizedSet = new Set<CanonicalAllergen>();
  const unrecognized: string[] = [];

  for (const raw of inputs) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
    const mapped = ALLERGEN_ALIASES[key] ?? ALLERGEN_ALIASES[trimmed.toLowerCase()];
    if (!mapped) {
      unrecognized.push(trimmed);
    } else {
      for (const item of mapped) {
        normalizedSet.add(item);
      }
    }
  }

  return {
    normalized: Array.from(normalizedSet).sort(),
    unrecognized,
  };
}
