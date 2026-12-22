export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export function getOrderSpeedMultiplier(): number {
  const raw = Number(process.env.ORDER_SPEED_MULTIPLIER ?? "1");
  return Number.isFinite(raw) && raw > 0 ? raw : 1;
}

export function computeOrderStatus(
  placedAt: Date,
  cancelledAt: Date | null,
  etaMinutes: number,
  now: Date = new Date()
): OrderStatus {
  if (cancelledAt) return "CANCELLED";

  const multiplier = getOrderSpeedMultiplier();
  const elapsedSeconds = Math.max(
    0,
    ((now.getTime() - placedAt.getTime()) / 1000) * multiplier
  );

  const deliveredThreshold = Math.max(300, etaMinutes * 60);

  if (elapsedSeconds < 30) return "PLACED";
  if (elapsedSeconds < 90) return "ACCEPTED";
  if (elapsedSeconds < 240) return "PREPARING";
  if (elapsedSeconds < deliveredThreshold) return "OUT_FOR_DELIVERY";
  return "DELIVERED";
}

export function canCancelOrderStatus(status: OrderStatus): boolean {
  return status === "PLACED" || status === "ACCEPTED";
}
