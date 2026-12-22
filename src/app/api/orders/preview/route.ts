import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { DomainError } from "@/domain/errors";
import { formatDomainError, previewOrder } from "@/domain/service";

export async function POST(req: Request) {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const preview = await previewOrder(user);
    return NextResponse.json(preview);
  } catch (err) {
    const status = err instanceof DomainError ? 400 : 500;
    return NextResponse.json({ error: formatDomainError(err) }, { status });
  }
}
