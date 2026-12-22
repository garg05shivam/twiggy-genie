import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { DomainError } from "@/domain/errors";
import { formatDomainError, searchRestaurants } from "@/domain/service";

export async function GET(req: Request) {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const url = new URL(req.url);
    const sp = url.searchParams;

    const excludeAllergensRaw = sp.get("exclude_allergens");
    const exclude_allergens = excludeAllergensRaw
      ? excludeAllergensRaw.split(",").map((s) => s.trim()).filter(Boolean)
      : undefined;

    const vegParam = sp.get("veg");
    const veg =
      vegParam === "veg" || vegParam === "jain" || vegParam === "egg" || vegParam === "nonveg"
        ? vegParam
        : undefined;

    const result = await searchRestaurants(user, {
      city: sp.get("city") ?? undefined,
      cuisine: sp.get("cuisine") ?? undefined,
      query: sp.get("query") ?? undefined,
      veg,
      max_price: sp.get("max_price") ? Number(sp.get("max_price")) : undefined,
      min_rating: sp.get("min_rating") ? Number(sp.get("min_rating")) : undefined,
      max_spice_level: sp.get("max_spice_level") ? Number(sp.get("max_spice_level")) : undefined,
      max_eta_minutes: sp.get("max_eta_minutes") ? Number(sp.get("max_eta_minutes")) : undefined,
      exclude_allergens,
      limit: sp.get("limit") ? Number(sp.get("limit")) : undefined,
    });

    return NextResponse.json(result);
  } catch (err) {
    const status = err instanceof DomainError ? 400 : 500;
    return NextResponse.json({ error: formatDomainError(err) }, { status });
  }
}
