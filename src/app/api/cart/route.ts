import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/auth";
import { DomainError } from "@/domain/errors";
import { addToCart, formatDomainError, viewCart } from "@/domain/service";

export async function GET(req: Request) {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }
  try {
    const cart = await viewCart(user);
    return NextResponse.json({ cart });
  } catch (err) {
    return NextResponse.json({ error: formatDomainError(err) }, { status: 400 });
  }
}

const cartMutationSchema = z.object({
  dish_id: z.string().min(1),
  quantity: z.number().int().min(0).max(50).optional(),
  mode: z.enum(["add", "set", "remove"]).optional(),
  replace_cart: z.boolean().optional(),
  exclude_allergens: z.array(z.string()).optional(),
  max_total: z.number().int().positive().optional(),
});

export async function POST(req: Request) {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = cartMutationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "VALIDATION_ERROR", details: parsed.error.flatten() },
        { status: 400 }
      );
    }
    const cart = await addToCart(user, parsed.data);
    return NextResponse.json({ cart });
  } catch (err) {
    const status =
      err instanceof DomainError && err.code === "NOT_FOUND"
        ? 404
        : err instanceof DomainError
          ? 400
          : 500;
    return NextResponse.json({ error: formatDomainError(err) }, { status });
  }
}
