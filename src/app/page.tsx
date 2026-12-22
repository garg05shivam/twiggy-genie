import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import GenieWorkspace from "@/components/GenieWorkspace";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await getSessionUser();
  if (!user) {
    redirect("/login");
  }

  return (
    <GenieWorkspace
      initialUser={{
        id: user.id,
        name: user.name,
        email: user.email,
        city: user.city,
        addressLabel: user.addressLabel,
        diet: user.diet,
        allergens: user.allergens,
        defaultBudget: user.defaultBudget,
      }}
    />
  );
}
