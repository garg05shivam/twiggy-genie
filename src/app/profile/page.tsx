"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Copy, KeyRound, Plus, Trash2 } from "lucide-react";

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
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg)] text-sm text-[var(--ink-muted)]">
        Loading profile...
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-[var(--bg)] p-4 text-[var(--ink)] sm:p-8">
      <div className="mx-auto max-w-3xl">
        <div className="mb-6 flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
          >
            <ArrowLeft className="h-4 w-4" /> Back to Twiggy Genie
          </Link>
          <span className="text-xs text-[var(--ink-muted)]">{profile.email}</span>
        </div>

        <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-6">
          <h1 className="font-heading text-xl font-bold text-[var(--ink)]">
            Profile and food guardrails
          </h1>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            MCP tools cannot relax these settings.
          </p>

          {message && (
            <div className="mt-4 rounded-md border border-[var(--leaf)]/40 bg-[var(--leaf-soft)] p-3 text-sm text-[var(--leaf)]">
              {message}
            </div>
          )}
          {error && (
            <div className="mt-4 rounded-md border border-[var(--danger)]/40 bg-[var(--danger-soft)] p-3 text-sm text-[var(--danger)]">
              {error}
            </div>
          )}

          <form onSubmit={saveProfile} className="mt-5 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-sm font-medium text-[var(--ink)]">Name</label>
                <input
                  value={profile.name}
                  onChange={(e) => setProfile({ ...profile, name: e.target.value })}
                  className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-[var(--ink)]">City</label>
                <select
                  value={profile.city}
                  onChange={(e) => setProfile({ ...profile, city: e.target.value })}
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

            <div>
              <label className="block text-sm font-medium text-[var(--ink)]">
                Delivery address
              </label>
              <input
                value={profile.addressLabel}
                onChange={(e) => setProfile({ ...profile, addressLabel: e.target.value })}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-[var(--ink)]">Latitude</label>
                <input
                  type="number"
                  step="0.0001"
                  value={profile.lat}
                  onChange={(e) => setProfile({ ...profile, lat: Number(e.target.value) })}
                  className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-[var(--ink)]">Longitude</label>
                <input
                  type="number"
                  step="0.0001"
                  value={profile.lng}
                  onChange={(e) => setProfile({ ...profile, lng: Number(e.target.value) })}
                  className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                />
              </div>
            </div>

            <div>
              <span className="block text-sm font-medium text-[var(--ink)]">Diet</span>
              <div className="mt-2 flex flex-wrap gap-2">
                {DIETS.map((d) => {
                  const active = profile.diet === d.value;
                  return (
                    <button
                      key={d.value}
                      type="button"
                      onClick={() => setProfile({ ...profile, diet: d.value })}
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
              <span className="block text-sm font-medium text-[var(--ink)]">Allergens</span>
              <div className="mt-2 flex flex-wrap gap-2">
                {ALLERGENS.map((a) => {
                  const active = profile.allergens.includes(a.value);
                  return (
                    <button
                      key={a.value}
                      type="button"
                      onClick={() =>
                        setProfile({
                          ...profile,
                          allergens: active
                            ? profile.allergens.filter((x) => x !== a.value)
                            : [...profile.allergens, a.value],
                        })
                      }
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
              <label className="block text-sm font-medium text-[var(--ink)]">
                Default budget (₹)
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
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
              />
            </div>

            <button
              type="submit"
              disabled={saving}
              className="rounded-md bg-[var(--beetroot)] px-5 py-2 text-sm font-semibold text-white hover:bg-[var(--beetroot-hover)] disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save profile"}
            </button>
          </form>
        </section>

        <section className="mt-6 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-6">
          <div className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-[var(--beetroot)]" />
            <h2 className="font-heading text-lg font-bold text-[var(--ink)]">
              MCP bearer tokens
            </h2>
          </div>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            Connect Cursor, Claude Desktop, or MCP Inspector to <code>/mcp</code>.
          </p>

          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <input
              value={newTokenName}
              onChange={(e) => setNewTokenName(e.target.value)}
              placeholder="Token label (e.g. Cursor)"
              className="flex-1 rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
            />
            <button
              type="button"
              onClick={createToken}
              className="inline-flex items-center justify-center gap-1.5 rounded-md bg-[var(--beetroot)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--beetroot-hover)]"
            >
              <Plus className="h-4 w-4" /> Create token
            </button>
          </div>

          {revealedToken && (
            <div className="mt-4 rounded-md border border-[var(--marigold)] bg-[var(--marigold-soft)] p-3 text-xs">
              <div className="font-semibold text-[var(--ink)]">
                Copy your new MCP token now (it will not be shown again):
              </div>
              <div className="mt-2 flex items-center justify-between gap-2 rounded border border-[var(--border)] bg-[var(--surface)] p-2 font-mono text-[var(--ink)]">
                <span className="truncate">{revealedToken}</span>
                <button
                  type="button"
                  onClick={() => navigator.clipboard.writeText(revealedToken)}
                  className="inline-flex items-center gap-1 rounded bg-[var(--surface-muted)] px-2 py-1 text-[var(--ink)] hover:opacity-80"
                >
                  <Copy className="h-3.5 w-3.5" /> Copy
                </button>
              </div>
            </div>
          )}

          <div className="mt-4 divide-y divide-[var(--border)]">
            {tokens.map((t) => (
              <div key={t.id} className="flex items-center justify-between py-3 text-sm">
                <div>
                  <div className="font-medium text-[var(--ink)]">{t.name}</div>
                  <div className="text-xs text-[var(--ink-muted)]">
                    Created {new Date(t.createdAt).toLocaleString()}
                    {t.revokedAt ? " · Revoked" : ""}
                  </div>
                </div>
                {!t.revokedAt && (
                  <button
                    type="button"
                    onClick={() => revokeToken(t.id)}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--danger)]/40 px-2.5 py-1 text-xs font-medium text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Revoke
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
