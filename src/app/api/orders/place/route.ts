import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/auth";
import { DomainError } from "@/domain/errors";
import { formatDomainError, placeOrder } from "@/domain/service";

const placeOrderSchema = z.object({
  confirmation_id: z.string().min(1),
  acknowledge_high_value: z.boolean().optional(),
});

export async function POST(req: Request) {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = placeOrderSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "VALIDATION_ERROR", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const order = await placeOrder(user, parsed.data);
    return NextResponse.json(order, { status: 201 });
  } catch (err) {
    const status =
      err instanceof DomainError && err.code === "FORBIDDEN"
        ? 403
        : err instanceof DomainError
          ? 400
          : 500;
    return NextResponse.json({ error: formatDomainError(err) }, { status });
  }
}
