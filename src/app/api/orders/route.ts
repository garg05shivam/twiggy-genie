import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { formatDomainError, listUserOrders } from "@/domain/service";

export async function GET(req: Request) {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }
  try {
    const orders = await listUserOrders(user);
    return NextResponse.json({ orders });
  } catch (err) {
    return NextResponse.json({ error: formatDomainError(err) }, { status: 400 });
  }
}
