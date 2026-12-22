export const DELIVERY_SPEED_KMH = 24;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function computeTravelMinutes(distanceKm: number): number {
  return Math.max(1, Math.round((distanceKm / DELIVERY_SPEED_KMH) * 60));
}

export function computeEtaMinutes(
  maxPrepMinutes: number,
  distanceKm: number
): number {
  return maxPrepMinutes + computeTravelMinutes(distanceKm);
}
