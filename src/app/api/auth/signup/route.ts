import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { createMcpTokenForUser, hashPassword, setSessionCookie } from "@/lib/auth";
import { normalizeAllergens } from "@/lib/allergens";
import { getCityCenter, normalizeCity } from "@/lib/cities";

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6).max(128),
  name: z.string().min(1).max(80).optional(),
  city: z.string().default("Bengaluru"),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).default("veg"),
  allergens: z.array(z.string()).default([]),
  defaultBudget: z.number().int().positive().max(100000).nullable().optional(),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = signupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "VALIDATION_ERROR", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const email = parsed.data.email.trim().toLowerCase();
    const [existing] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (existing) {
      return NextResponse.json(
        { error: "EMAIL_EXISTS", message: "An account with this email already exists." },
        { status: 409 }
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
    const passwordHash = await hashPassword(parsed.data.password);

    const [created] = await db
      .insert(users)
      .values({
        email,
        passwordHash,
        name: parsed.data.name?.trim() || email.split("@")[0],
        city: canonicalCity,
        addressLabel: center.addressLabel,
        lat: center.lat,
        lng: center.lng,
        diet: parsed.data.diet,
        allergens,
        defaultBudget: parsed.data.defaultBudget ?? null,
        isEval: false,
      })
      .returning();

    // Provision an initial MCP token for the user's Genie chat session
    await createMcpTokenForUser(created.id, "Genie Web Session");
    await setSessionCookie(created.id);

    return NextResponse.json(
      {
        user: {
          id: created.id,
          email: created.email,
          name: created.name,
          city: created.city,
          addressLabel: created.addressLabel,
          lat: created.lat,
          lng: created.lng,
          diet: created.diet,
          allergens: created.allergens,
          defaultBudget: created.defaultBudget,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("Signup error:", err);
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
