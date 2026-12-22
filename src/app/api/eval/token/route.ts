import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { createMcpTokenForUser } from "@/lib/auth";
import { normalizeAllergens } from "@/lib/allergens";
import { getCityCenter, normalizeCity } from "@/lib/cities";
import { checkRateLimit } from "@/lib/rate-limit";

const evalTokenSchema = z.object({
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]),
  allergens: z.array(z.string()).default([]),
  city: z.string().min(1),
  budget: z.number().int().positive().max(100000).optional(),
});

export async function POST(req: Request) {
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "local";

  // Generous rate limit: 200 requests/minute per IP so test runs and evals never block
  const rl = checkRateLimit(`eval_token:${ip}`, 200, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "RATE_LIMITED", message: "Too many eval token requests. Retry shortly." },
      { status: 429 }
    );
  }

  try {
    const body = await req.json();
    const parsed = evalTokenSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "VALIDATION_ERROR", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const canonicalCity = normalizeCity(parsed.data.city);
    if (!canonicalCity) {
      return NextResponse.json(
        {
          error: "INVALID_CITY",
          message: `Unsupported city '${parsed.data.city}'. Supported: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune.`,
        },
        { status: 400 }
      );
    }

    const { normalized: allergens, unrecognized } = normalizeAllergens(parsed.data.allergens);
    if (unrecognized.length > 0) {
      return NextResponse.json(
        {
          error: "UNRECOGNIZED_ALLERGEN",
          message: `Unrecognized allergen(s): ${unrecognized.join(", ")}`,
          unrecognized,
        },
        { status: 400 }
      );
    }

    const center = getCityCenter(canonicalCity);
    const [evalUser] = await db
      .insert(users)
      .values({
        name: `Eval User (${canonicalCity})`,
        city: canonicalCity,
        addressLabel: center.addressLabel,
        lat: center.lat,
        lng: center.lng,
        diet: parsed.data.diet,
        allergens,
        defaultBudget: parsed.data.budget ?? null,
        isEval: true,
      })
      .returning();

    const { token } = await createMcpTokenForUser(evalUser.id, "Eval Token");

    return NextResponse.json({ token }, { status: 200 });
  } catch (err) {
    console.error("Eval token error:", err);
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
