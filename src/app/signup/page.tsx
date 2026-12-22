"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const DIETS = [
  { value: "veg", label: "Veg" },
  { value: "jain", label: "Jain" },
  { value: "eggetarian", label: "Eggetarian" },
  { value: "nonveg", label: "Non-veg" },
];
const ALLERGENS = [
  { value: "peanut", label: "Peanut" },
  { value: "tree_nut", label: "Tree nut" },
  { value: "dairy", label: "Dairy" },
  { value: "gluten", label: "Gluten" },
  { value: "soy", label: "Soy" },
  { value: "egg", label: "Egg" },
  { value: "shellfish", label: "Shellfish" },
];

export default function SignupPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [diet, setDiet] = useState("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  function toggleAllergen(a: string) {
    setAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name || undefined,
          email,
          password,
          city,
          diet,
          allergens,
          defaultBudget: budget ? Number(budget) : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message || data.error || "Signup failed");
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[var(--bg)] p-4 text-[var(--ink)]">
      <div className="w-full max-w-lg rounded-lg border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8">
        <div className="flex items-center gap-2">
          <span className="inline-block h-3 w-3 rounded-sm bg-[var(--beetroot)]" />
          <span className="font-heading text-base font-bold text-[var(--ink)]">
            Twiggy Genie
          </span>
        </div>

        <h1 className="mt-4 font-heading text-2xl font-bold text-[var(--ink)]">
          Create your account
        </h1>
        <p className="mt-1 text-sm text-[var(--ink-muted)]">
          Set your diet and allergens once—they are enforced in code on every order.
        </p>

        {error && (
          <div className="mt-4 rounded-md border border-[var(--danger)]/40 bg-[var(--danger-soft)] p-3 text-sm text-[var(--danger)]">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="signup-name"
                className="block text-sm font-medium text-[var(--ink)]"
              >
                Name
              </label>
              <input
                id="signup-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Aarav"
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
              />
            </div>
            <div>
              <label
                htmlFor="signup-city"
                className="block text-sm font-medium text-[var(--ink)]"
              >
                City
              </label>
              <select
                id="signup-city"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="signup-email"
                className="block text-sm font-medium text-[var(--ink)]"
              >
                Email
              </label>
              <input
                id="signup-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
              />
            </div>
            <div>
              <label
                htmlFor="signup-password"
                className="block text-sm font-medium text-[var(--ink)]"
              >
                Password (min 6 chars)
              </label>
              <input
                id="signup-password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
              />
            </div>
          </div>

          <div>
            <span className="block text-sm font-medium text-[var(--ink)]">Diet</span>
            <div className="mt-2 flex flex-wrap gap-2">
              {DIETS.map((d) => {
                const active = diet === d.value;
                return (
                  <button
                    key={d.value}
                    type="button"
                    onClick={() => setDiet(d.value)}
                    aria-pressed={active}
                    className={`rounded-md border px-3 py-1.5 text-xs font-medium transition ${
                      active
                        ? "border-[var(--leaf)] bg-[var(--leaf)] text-white"
                        : "border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] hover:bg-[var(--surface-muted)]"
                    }`}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <span className="block text-sm font-medium text-[var(--ink)]">
              Allergens to avoid
            </span>
            <div className="mt-2 flex flex-wrap gap-2">
              {ALLERGENS.map((a) => {
                const active = allergens.includes(a.value);
                return (
                  <button
                    key={a.value}
                    type="button"
                    onClick={() => toggleAllergen(a.value)}
                    aria-pressed={active}
                    className={`rounded-md border px-3 py-1.5 text-xs font-medium transition ${
                      active
                        ? "border-[var(--beetroot)] bg-[var(--beetroot)] text-white"
                        : "border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] hover:bg-[var(--surface-muted)]"
                    }`}
                  >
                    {a.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label
              htmlFor="signup-budget"
              className="block text-sm font-medium text-[var(--ink)]"
            >
              Default budget (₹, optional)
            </label>
            <input
              id="signup-budget"
              type="number"
              min={50}
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              placeholder="e.g. 500"
              className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-md bg-[var(--beetroot)] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--beetroot-hover)] disabled:opacity-50"
          >
            {loading ? "Creating account..." : "Create account"}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-[var(--ink-muted)]">
          Already have an account?{" "}
          <Link href="/login" className="font-semibold text-[var(--beetroot)] hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </main>
  );
}
