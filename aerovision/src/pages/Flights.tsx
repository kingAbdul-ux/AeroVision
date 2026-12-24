import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { RefreshCw, Search } from "lucide-react";
import { getLiveFlights } from "../api/aviationApi";

type Flight = {
  flight?: { iata?: string | null; icao?: string | null };
  airline?: { name?: string | null };
  departure?: { airport?: string | null; iata?: string | null; scheduled?: string | null };
  arrival?: { airport?: string | null; iata?: string | null; scheduled?: string | null };
  flight_status?: string | null;
};

export default function Flights() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [flights, setFlights] = useState<Flight[]>([]);
  const [search, setSearch] = useState(params.get("search") ?? "");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [updated, setUpdated] = useState<Date | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [statusFilter, setStatusFilter] = useState("all");

  useEffect(() => {
    let active = true;

    getLiveFlights()
      .then((result) => {
        if (!active) return;

        setFlights(result.data ?? []);
        setUpdated(new Date());
        setError("");
      })
      .catch((requestError: unknown) => {
        if (!active) return;
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Unable to load flight data."
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [refreshKey]);

  function refreshFlights() {
    setLoading(true);
    setError("");
    setRefreshKey((current) => current + 1);
  }

  const term = search.toLowerCase().trim();
  const shown = flights.filter((flight) => {
    const matchesSearch = [
      flight.flight?.iata,
      flight.flight?.icao,
      flight.airline?.name,
      flight.departure?.iata,
      flight.arrival?.iata,
    ].some((value) => value?.toLowerCase().includes(term));
    const matchesStatus =
      statusFilter === "all" ||
      flight.flight_status?.toLowerCase().includes(statusFilter);

    return matchesSearch && matchesStatus;
  });

  const statusOptions = [
    ["all", "All statuses"],
    ["scheduled", "Scheduled"],
    ["active", "Active"],
    ["landed", "Landed"],
    ["cancelled", "Cancelled"],
  ];

  return (
    <main className="page-shell">
      <div className="mx-auto max-w-7xl">
        <p className="eyebrow">Flight activity</p>
        <h1 className="page-title mt-2">Flights</h1>
        <p className="page-copy mt-3">
          Available flight records from AviationStack. Results reflect the provider’s latest response.
        </p>

        <div className="mt-7 flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
            <input
              className="input-field pl-10"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Flight number, airline or airport"
            />
          </div>
          <button
            type="button"
            className="secondary-button inline-flex items-center justify-center gap-2"
            onClick={refreshFlights}
            disabled={loading}
          >
            <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {statusOptions.map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setStatusFilter(value)}
              className={`rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                statusFilter === value
                  ? "border-sky-600 bg-sky-600 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:border-sky-300"
              }`}
            >
              {label}
            </button>
          ))}
          {(search || statusFilter !== "all") && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setStatusFilter("all");
              }}
              className="ml-auto text-xs font-bold text-sky-700"
            >
              Clear filters
            </button>
          )}
        </div>

        {error && (
          <div className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            Flight data unavailable: {error}
          </div>
        )}
        {loading && (
          <div className="mt-5 aviation-panel p-6 text-sm text-slate-500">
            Loading flight records…
          </div>
        )}
        {!loading && !error && shown.length === 0 && (
          <div className="mt-5 aviation-panel p-6 text-sm text-slate-500">
            No matching flights were returned. Try a different flight number, airline, or airport.
          </div>
        )}
        {!loading && !error && shown.length > 0 && (
          <div className="mt-5">
            <p className="mb-3 text-xs font-semibold text-slate-500">
              {shown.length} matching {shown.length === 1 ? "flight" : "flights"}
            </p>
            <div className="overflow-x-auto aviation-panel">
            <table className="min-w-[700px] w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-4">Flight</th>
                  <th className="px-5 py-4">Route</th>
                  <th className="px-5 py-4">Schedule</th>
                  <th className="px-5 py-4">Status</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((flight, index) => {
                  const id = flight.flight?.iata || flight.flight?.icao;
                  return (
                    <tr
                      key={`${id}-${index}`}
                      onClick={() =>
                        id &&
                        navigate(`/flight/${encodeURIComponent(id)}`, {
                          state: { flight },
                        })
                      }
                      className={
                        id
                          ? "cursor-pointer border-b border-slate-100 transition hover:bg-sky-50"
                          : "border-b border-slate-100"
                      }
                    >
                      <td className="px-5 py-4 font-bold text-[var(--color-aviation-sky)]">
                        {id || "Unavailable"}
                        <span className="mt-1 block font-normal text-slate-500">
                          {flight.airline?.name || "Airline unavailable"}
                        </span>
                      </td>
                      <td className="px-5 py-4 text-slate-700">
                        {flight.departure?.iata || flight.departure?.airport || "—"}{" "}
                        <span className="text-slate-400">→</span>{" "}
                        {flight.arrival?.iata || flight.arrival?.airport || "—"}
                      </td>
                      <td className="px-5 py-4 text-slate-500">
                        {flight.departure?.scheduled
                          ? new Date(flight.departure.scheduled).toLocaleString()
                          : "Unavailable"}
                      </td>
                      <td className="px-5 py-4">
                        <span className={getStatusClassName(flight.flight_status)}>
                          {flight.flight_status || "Unknown"}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </div>
        )}
        <p className="mt-4 text-xs text-slate-500">
          {updated ? `Last successful update: ${updated.toLocaleTimeString()}` : "No successful response yet."}
        </p>
      </div>
    </main>
  );
}

function getStatusClassName(status?: string | null) {
  const normalized = status?.toLowerCase() ?? "";

  if (normalized.includes("active")) {
    return "rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-bold capitalize text-emerald-700";
  }
  if (normalized.includes("landed")) {
    return "rounded-full bg-slate-200 px-2.5 py-1 text-xs font-bold capitalize text-slate-700";
  }
  if (normalized.includes("cancel")) {
    return "rounded-full bg-red-100 px-2.5 py-1 text-xs font-bold capitalize text-red-700";
  }
  return "rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold capitalize text-amber-700";
}
