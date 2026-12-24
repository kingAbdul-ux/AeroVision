import { Cloud, LogIn, LogOut } from "lucide-react";
import { useState, type FormEvent } from "react";

type DashboardAccountPanelProps = {
  enabled: boolean;
  email: string | null;
  status: string;
  busy: boolean;
  error: string;
  onAuthenticate: (
    mode: "sign-in" | "sign-up",
    name: string,
    email: string,
    password: string
  ) => Promise<void>;
  onSignOut: () => Promise<void>;
  onRetry: () => Promise<void>;
};

export default function DashboardAccountPanel({
  enabled,
  email,
  status,
  busy,
  error,
  onAuthenticate,
  onSignOut,
  onRetry,
}: DashboardAccountPanelProps) {
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [name, setName] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [password, setPassword] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await onAuthenticate(mode, name, formEmail, password);
    setPassword("");
  }

  return (
    <section className="aviation-panel mt-5 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Cloud size={18} className="text-[var(--color-aviation-sky)]" />
            <h2 className="font-extrabold text-[var(--color-aviation-midnight)]">
              Cloud-synced watchlist
            </h2>
          </div>
          <p className="mt-1 text-sm leading-6 text-slate-500">
            Keep your watchlist, alerts, monitoring snapshots, and aircraft trails with your account.
          </p>
        </div>
        {email && (
          <span className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800">
            {status}
          </span>
        )}
      </div>

      {email ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-700">
            Signed in as <span className="font-bold">{email}</span>
          </p>
          <div className="flex items-center gap-2">
            {error && (
              <button
                type="button"
                className="secondary-button px-4 py-2 text-sm"
                onClick={() => void onRetry()}
                disabled={busy}
              >
                Retry sync
              </button>
            )}
            <button
              type="button"
              className="secondary-button inline-flex items-center gap-2 px-4 py-2 text-sm"
              onClick={() => void onSignOut()}
              disabled={busy}
            >
              <LogOut size={15} />
              Sign out
            </button>
          </div>
        </div>
      ) : enabled ? (
        <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={handleSubmit}>
          {mode === "sign-up" && (
            <label className="block sm:col-span-2">
              <span className="mb-1.5 block text-xs font-bold text-slate-600">Name</span>
              <input
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoComplete="name"
                required
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-100"
              />
            </label>
          )}
          <label className="block">
            <span className="mb-1.5 block text-xs font-bold text-slate-600">Email</span>
            <input
              type="email"
              value={formEmail}
              onChange={(event) => setFormEmail(event.target.value)}
              autoComplete="email"
              required
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-100"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-bold text-slate-600">Password</span>
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete={mode === "sign-up" ? "new-password" : "current-password"}
              minLength={8}
              required
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-100"
            />
          </label>
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <button
              type="submit"
              className="primary-button inline-flex items-center gap-2 px-5 py-2.5 text-sm"
              disabled={busy}
            >
              <LogIn size={15} />
              {busy ? "Connecting..." : mode === "sign-up" ? "Create account" : "Sign in"}
            </button>
            <button
              type="button"
              className="text-sm font-bold text-sky-700 hover:text-sky-900"
              onClick={() => setMode(mode === "sign-up" ? "sign-in" : "sign-up")}
              disabled={busy}
            >
              {mode === "sign-up" ? "Already have an account? Sign in" : "Create an account"}
            </button>
          </div>
        </form>
      ) : (
        <p className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Neon Auth and Data API URLs are not configured. Add the two VITE_NEON values from
          the project settings to your local <code>.env</code> file to enable cloud sync.
        </p>
      )}

      {error && (
        <p className="mt-3 text-sm text-rose-700" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
