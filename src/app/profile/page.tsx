"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Copy, KeyRound, Plus, Trash2 } from "lucide-react";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const DIETS = ["veg", "jain", "eggetarian", "nonveg"];
const ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"];

interface Profile {
  name: string;
  email: string | null;
  city: string;
  addressLabel: string;
  lat: number;
  lng: number;
  diet: string;
  allergens: string[];
  defaultBudget: number | null;
}

interface TokenRow {
  id: string;
  name: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export default function ProfilePage() {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [tokens, setTokens] = useState<TokenRow[]>([]);
  const [newTokenName, setNewTokenName] = useState("");
  const [revealedToken, setRevealedToken] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([fetch("/api/profile"), fetch("/api/tokens")]).then(
      async ([pRes, tRes]) => {
        if (pRes.status === 401) {
          router.push("/login");
          return;
        }
        const pData = await pRes.json();
        const tData = await tRes.json();
        setProfile(pData.profile);
        setTokens(tData.tokens || []);
      }
    );
  }, [router]);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: profile.name,
          city: profile.city,
          addressLabel: profile.addressLabel,
          lat: Number(profile.lat),
          lng: Number(profile.lng),
          diet: profile.diet,
          allergens: profile.allergens,
          defaultBudget: profile.defaultBudget ? Number(profile.defaultBudget) : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message || data.error || "Failed to save profile");
      } else {
        setProfile(data.profile);
        setMessage("Profile saved.");
      }
    } finally {
      setSaving(false);
    }
  }

  async function createToken() {
    const res = await fetch("/api/tokens", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newTokenName || "MCP Client Token" }),
    });
    const data = await res.json();
    if (res.ok) {
      setRevealedToken(data.token);
      setNewTokenName("");
      const tRes = await fetch("/api/tokens");
      const tData = await tRes.json();
      setTokens(tData.tokens || []);
    }
  }

  async function revokeToken(id: string) {
    await fetch("/api/tokens", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    const tRes = await fetch("/api/tokens");
    const tData = await tRes.json();
    setTokens(tData.tokens || []);
  }

  if (!profile) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-neutral-500">
        Loading profile...
      </div>
    );
  }

  return (
    <main className="mx-auto max-w-3xl p-4 sm:p-8">
      <div className="mb-6 flex items-center justify-between">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-sm font-medium text-neutral-600 hover:text-neutral-900"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Genie Chat
        </Link>
        <span className="text-xs text-neutral-500">{profile.email}</span>
      </div>

      <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-bold text-neutral-900">Profile &amp; Guardrails</h1>
        <p className="mt-1 text-sm text-neutral-600">
          MCP tools cannot relax these settings.
        </p>

        {message && (
          <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
            {message}
          </div>
        )}
        {error && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={saveProfile} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-neutral-700">Name</label>
              <input
                value={profile.name}
                onChange={(e) => setProfile({ ...profile, name: e.target.value })}
                className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-neutral-700">City</label>
              <select
                value={profile.city}
                onChange={(e) => setProfile({ ...profile, city: e.target.value })}
                className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-neutral-700">
              Delivery Address
            </label>
            <input
              value={profile.addressLabel}
              onChange={(e) => setProfile({ ...profile, addressLabel: e.target.value })}
              className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-neutral-700">Latitude</label>
              <input
                type="number"
                step="0.0001"
                value={profile.lat}
                onChange={(e) => setProfile({ ...profile, lat: Number(e.target.value) })}
                className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-neutral-700">Longitude</label>
              <input
                type="number"
                step="0.0001"
                value={profile.lng}
                onChange={(e) => setProfile({ ...profile, lng: Number(e.target.value) })}
                className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-neutral-700">Diet</label>
              <select
                value={profile.diet}
                onChange={(e) => setProfile({ ...profile, diet: e.target.value })}
                className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
              >
                {DIETS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-neutral-700">
                Default Budget (₹)
              </label>
              <input
                type="number"
                value={profile.defaultBudget ?? ""}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    defaultBudget: e.target.value ? Number(e.target.value) : null,
                  })
                }
                placeholder="Optional"
                className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-neutral-700">Allergens</label>
            <div className="mt-2 flex flex-wrap gap-2">
              {ALLERGENS.map((a) => {
                const active = profile.allergens.includes(a);
                return (
                  <button
                    key={a}
                    type="button"
                    onClick={() =>
                      setProfile({
                        ...profile,
                        allergens: active
                          ? profile.allergens.filter((x) => x !== a)
                          : [...profile.allergens, a],
                      })
                    }
                    className={`rounded-full border px-3 py-1 text-xs font-medium ${
                      active
                        ? "border-orange-600 bg-orange-600 text-white"
                        : "border-neutral-300 bg-white text-neutral-700"
                    }`}
                  >
                    {a}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-orange-600 px-5 py-2 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save Profile"}
          </button>
        </form>
      </section>

      <section className="mt-8 rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2">
          <KeyRound className="h-5 w-5 text-orange-600" />
          <h2 className="text-lg font-bold text-neutral-900">MCP Bearer Tokens</h2>
        </div>
        <p className="mt-1 text-sm text-neutral-600">
          Use these tokens to connect Cursor, Claude Desktop, or MCP Inspector to <code>/mcp</code>.
        </p>

        <div className="mt-4 flex gap-2">
          <input
            value={newTokenName}
            onChange={(e) => setNewTokenName(e.target.value)}
            placeholder="Token label (e.g. Cursor)"
            className="flex-1 rounded-lg border border-neutral-300 px-3 py-2 text-sm"
          />
          <button
            type="button"
            onClick={createToken}
            className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-semibold text-white hover:bg-neutral-800"
          >
            <Plus className="h-4 w-4" /> Create Token
          </button>
        </div>

        {revealedToken && (
          <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs">
            <div className="font-semibold text-amber-900">
              Copy your new MCP token now (it will not be shown again):
            </div>
            <div className="mt-2 flex items-center justify-between gap-2 rounded bg-white p-2 font-mono">
              <span className="truncate">{revealedToken}</span>
              <button
                type="button"
                onClick={() => navigator.clipboard.writeText(revealedToken)}
                className="inline-flex items-center gap-1 rounded bg-neutral-100 px-2 py-1 text-neutral-700 hover:bg-neutral-200"
              >
                <Copy className="h-3.5 w-3.5" /> Copy
              </button>
            </div>
          </div>
        )}

        <div className="mt-4 divide-y divide-neutral-100">
          {tokens.map((t) => (
            <div key={t.id} className="flex items-center justify-between py-3 text-sm">
              <div>
                <div className="font-medium text-neutral-900">{t.name}</div>
                <div className="text-xs text-neutral-500">
                  Created {new Date(t.createdAt).toLocaleString()}
                  {t.revokedAt ? " • Revoked" : ""}
                </div>
              </div>
              {!t.revokedAt && (
                <button
                  type="button"
                  onClick={() => revokeToken(t.id)}
                  className="inline-flex items-center gap-1 rounded-md border border-red-200 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Revoke
                </button>
              )}
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
