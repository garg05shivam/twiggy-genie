import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { normalizeAllergens } from "@/lib/allergens";
import { getCityCenter, normalizeCity } from "@/lib/cities";

const updateProfileSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  city: z.string().optional(),
  addressLabel: z.string().min(1).max(200).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
  allergens: z.array(z.string()).optional(),
  defaultBudget: z.number().int().positive().max(100000).nullable().optional(),
});

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  return NextResponse.json({
    profile: {
      id: user.id,
      email: user.email,
      name: user.name,
      city: user.city,
      addressLabel: user.addressLabel,
      lat: user.lat,
      lng: user.lng,
      diet: user.diet,
      allergens: user.allergens,
      defaultBudget: user.defaultBudget,
    },
  });
}

export async function PATCH(req: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = updateProfileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "VALIDATION_ERROR", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const data = parsed.data;
    let nextCity = user.city;
    let nextLat = data.lat ?? user.lat;
    let nextLng = data.lng ?? user.lng;
    let nextAddress = data.addressLabel?.trim() ?? user.addressLabel;

    if (data.city !== undefined) {
      const canonical = normalizeCity(data.city);
      if (!canonical) {
        return NextResponse.json(
          { error: "INVALID_CITY", message: `Unsupported city '${data.city}'.` },
          { status: 400 }
        );
      }
      nextCity = canonical;
      if (canonical !== user.city && data.lat === undefined && data.lng === undefined) {
        const center = getCityCenter(canonical);
        nextLat = center.lat;
        nextLng = center.lng;
        if (data.addressLabel === undefined) {
          nextAddress = center.addressLabel;
        }
      }
    }

    let nextAllergens = user.allergens;
    if (data.allergens !== undefined) {
      const { normalized, unrecognized } = normalizeAllergens(data.allergens);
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
      nextAllergens = normalized;
    }

    const [updated] = await db
      .update(users)
      .set({
        name: data.name?.trim() ?? user.name,
        city: nextCity,
        addressLabel: nextAddress,
        lat: nextLat,
        lng: nextLng,
        diet: data.diet ?? user.diet,
        allergens: nextAllergens,
        defaultBudget:
          data.defaultBudget !== undefined ? data.defaultBudget : user.defaultBudget,
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id))
      .returning();

    return NextResponse.json({
      profile: {
        id: updated.id,
        email: updated.email,
        name: updated.name,
        city: updated.city,
        addressLabel: updated.addressLabel,
        lat: updated.lat,
        lng: updated.lng,
        diet: updated.diet,
        allergens: updated.allergens,
        defaultBudget: updated.defaultBudget,
      },
    });
  } catch (err) {
    console.error("Update profile error:", err);
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
