import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { DomainError } from "@/domain/errors";
import { formatDomainError, getMenu } from "@/domain/service";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const { id } = await context.params;
    const url = new URL(req.url);
    const excludeRaw = url.searchParams.get("exclude_allergens");
    const exclude_allergens = excludeRaw
      ? excludeRaw.split(",").map((s) => s.trim()).filter(Boolean)
      : undefined;

    const menu = await getMenu(user, { restaurant_id: id, exclude_allergens });
    return NextResponse.json(menu);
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
