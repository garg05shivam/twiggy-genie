import fs from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import { db, getPool } from "./index";
import { restaurants, dishes, type VegType } from "./schema";

try {
  process.loadEnvFile?.();
} catch {
  // .env may not exist in CI or production
}

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export async function seedDatabase(dataDir = path.resolve(process.cwd(), "data")) {
  const restaurantsRaw: RawRestaurant[] = JSON.parse(
    fs.readFileSync(path.join(dataDir, "restaurants.json"), "utf-8")
  );
  const dishesRaw: RawDish[] = JSON.parse(
    fs.readFileSync(path.join(dataDir, "dishes.json"), "utf-8")
  );

  const restaurantValues = restaurantsRaw.map((r) => ({
    id: r.id,
    name: r.name,
    city: r.city,
    cuisine: r.cuisine,
    description: r.description,
    lat: r.lat,
    lng: r.lng,
    rating: r.rating,
    openHours: r.open_hours,
    isOpen: r.is_open,
    priceBand: r.price_band,
  }));

  await db
    .insert(restaurants)
    .values(restaurantValues)
    .onConflictDoUpdate({
      target: restaurants.id,
      set: {
        name: sql`excluded.name`,
        city: sql`excluded.city`,
        cuisine: sql`excluded.cuisine`,
        description: sql`excluded.description`,
        lat: sql`excluded.lat`,
        lng: sql`excluded.lng`,
        rating: sql`excluded.rating`,
        openHours: sql`excluded.open_hours`,
        isOpen: sql`excluded.is_open`,
        priceBand: sql`excluded.price_band`,
      },
    });

  const dishValues = dishesRaw.map((d) => ({
    id: d.id,
    restaurantId: d.restaurant_id,
    name: d.name,
    vegType: d.veg_type,
    jainFriendly: d.jain_friendly,
    spiceLevel: d.spice_level,
    allergens: d.allergens,
    price: d.price,
    prepMinutes: d.prep_minutes,
    rating: d.rating,
  }));

  const chunkSize = 250;
  for (let i = 0; i < dishValues.length; i += chunkSize) {
    const chunk = dishValues.slice(i, i + chunkSize);
    await db
      .insert(dishes)
      .values(chunk)
      .onConflictDoUpdate({
        target: dishes.id,
        set: {
          restaurantId: sql`excluded.restaurant_id`,
          name: sql`excluded.name`,
          vegType: sql`excluded.veg_type`,
          jainFriendly: sql`excluded.jain_friendly`,
          spiceLevel: sql`excluded.spice_level`,
          allergens: sql`excluded.allergens`,
          price: sql`excluded.price`,
          prepMinutes: sql`excluded.prep_minutes`,
          rating: sql`excluded.rating`,
        },
      });
  }

  return {
    restaurantsCount: restaurantValues.length,
    dishesCount: dishValues.length,
  };
}

if (process.argv[1]?.includes("seed")) {
  seedDatabase()
    .then(async (res) => {
      console.log(`Seeded ${res.restaurantsCount} restaurants and ${res.dishesCount} dishes.`);
      await getPool().end();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error("Seed failed:", err);
      await getPool().end().catch(() => {});
      process.exit(1);
    });
}
