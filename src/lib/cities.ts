export const CANONICAL_CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
] as const;

export type CanonicalCity = (typeof CANONICAL_CITIES)[number];

export interface CityCenter {
  city: CanonicalCity;
  addressLabel: string;
  lat: number;
  lng: number;
}

export const CITY_CENTERS: Record<CanonicalCity, CityCenter> = {
  Bengaluru: {
    city: "Bengaluru",
    addressLabel: "MG Road, Bengaluru",
    lat: 12.9716,
    lng: 77.5946,
  },
  Mumbai: {
    city: "Mumbai",
    addressLabel: "Bandra Kurla Complex, Mumbai",
    lat: 19.076,
    lng: 72.8777,
  },
  Delhi: {
    city: "Delhi",
    addressLabel: "Connaught Place, Delhi",
    lat: 28.6139,
    lng: 77.209,
  },
  Hyderabad: {
    city: "Hyderabad",
    addressLabel: "Banjara Hills, Hyderabad",
    lat: 17.385,
    lng: 78.4867,
  },
  Chennai: {
    city: "Chennai",
    addressLabel: "T. Nagar, Chennai",
    lat: 13.0827,
    lng: 80.2707,
  },
  Pune: {
    city: "Pune",
    addressLabel: "Shivajinagar, Pune",
    lat: 18.5204,
    lng: 73.8567,
  },
};

const CITY_ALIAS_MAP: Record<string, CanonicalCity> = {
  bengaluru: "Bengaluru",
  bangalore: "Bengaluru",
  blr: "Bengaluru",
  mumbai: "Mumbai",
  bombay: "Mumbai",
  bom: "Mumbai",
  delhi: "Delhi",
  "new delhi": "Delhi",
  del: "Delhi",
  hyderabad: "Hyderabad",
  hyd: "Hyderabad",
  chennai: "Chennai",
  madras: "Chennai",
  maa: "Chennai",
  pune: "Pune",
  poona: "Pune",
  pnq: "Pune",
};

export function normalizeCity(input: string): CanonicalCity | null {
  const key = input.trim().toLowerCase().replace(/\s+/g, " ");
  return CITY_ALIAS_MAP[key] ?? null;
}

export function getCityCenter(city: CanonicalCity): CityCenter {
  return CITY_CENTERS[city];
}
