import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { DomainError } from "@/domain/errors";
import { cancelOrder, formatDomainError } from "@/domain/service";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }
  const { id } = await context.params;
  try {
    const order = await cancelOrder(user, id);
    return NextResponse.json({ order });
  } catch (err) {
    const status =
      err instanceof DomainError && err.code === "FORBIDDEN"
        ? 403
        : err instanceof DomainError && err.code === "NOT_FOUND"
          ? 404
          : 400;
    return NextResponse.json({ error: formatDomainError(err) }, { status });
  }
}
