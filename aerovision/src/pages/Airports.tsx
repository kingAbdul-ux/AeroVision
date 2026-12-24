import { useEffect, useState } from "react";
import { MapPin, Plane, RefreshCw, Search } from "lucide-react";
import { getFeaturedAirports, searchAirports } from "../api/airportApi";

type Airport = {
  icao?: string;
  iata?: string;
  name?: string;
  shortName?: string;
  municipalityName?: string;
  countryCode?: string;
  location?: { lat?: number; lon?: number };
  timeZone?: string;
  runways?: unknown[];
};

function getAirportErrorMessage(error: unknown): string {
  if (
    typeof error === "object" &&
    error !== null &&
    "response" in error &&
    typeof error.response === "object" &&
    error.response !== null &&
    "status" in error.response &&
    error.response.status === 429
  ) {
    return "The airport service is rate-limiting requests. Please wait briefly before retrying.";
  }

  return error instanceof Error ? error.message : "Airport information is unavailable.";
}

async function fetchDefaultAirports(): Promise<Airport[]> {
  const result = await getFeaturedAirports();
  return result.items ?? [];
}

export default function Airports() {
  const [airports, setAirports] = useState<Airport[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [last, setLast] = useState<Date | null>(null);
  const [defaultRequest, setDefaultRequest] = useState(0);

  useEffect(() => {
    let active = true;

    fetchDefaultAirports()
      .then((result) => {
        if (!active) return;

        setAirports(result);
        setLast(new Date());
        setError("");
      })
      .catch((requestError: unknown) => {
        if (active) setError(getAirportErrorMessage(requestError));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [defaultRequest]);

  function reloadDefaults() {
    setLoading(true);
    setError("");
    setDefaultRequest((request) => request + 1);
  }

  async function submit() {
    if (!search.trim()) {
      reloadDefaults();
      return;
    }

    try {
      setLoading(true);
      setError("");
      const result = await searchAirports(search.trim());
      setAirports(result.items ?? []);
      setLast(new Date());
    } catch (requestError) {
      setError(getAirportErrorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="page-shell">
      <div className="mx-auto max-w-7xl">
        <p className="eyebrow">Airport directory</p>
        <h1 className="page-title mt-2">Airport explorer</h1>
        <p className="page-copy mt-3 max-w-2xl">
          Search airport names, cities, IATA or ICAO codes. Results depend on the connected airport provider.
        </p>

        <div className="mt-7 flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void submit();
              }}
              placeholder="Search airport, city or code"
              className="input-field pl-10"
            />
          </div>
          <button className="primary-button" type="button" onClick={() => void submit()}>
            Search
          </button>
          <button
            className="secondary-button inline-flex items-center justify-center"
            type="button"
            onClick={reloadDefaults}
            aria-label="Reload featured airports"
          >
            <RefreshCw size={17} className={loading ? "animate-spin" : ""} />
          </button>
        </div>

        {loading && (
          <div className="mt-6 aviation-panel p-6 text-sm text-slate-500">
            Loading airport information…
          </div>
        )}
        {error && (
          <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            {error}
          </div>
        )}
        {!loading && !error && airports.length === 0 && (
          <div className="mt-6 aviation-panel p-6 text-sm text-slate-500">
            No airports matched that search.
          </div>
        )}
        {!loading && !error && airports.length > 0 && (
          <div className="mt-6 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {airports.map((airport, index) => (
              <AirportCard key={`${airport.iata || airport.icao}-${index}`} airport={airport} />
            ))}
          </div>
        )}
        <p className="mt-5 text-xs text-slate-500">
          {last ? `Last successful response: ${last.toLocaleTimeString()}.` : ""}
        </p>
      </div>
    </main>
  );
}

function AirportCard({ airport }: { airport: Airport }) {
  const code = airport.iata || airport.icao || "N/A";

  return (
    <article className="aviation-panel p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-2xl font-extrabold text-sky-700">{code}</p>
          <h2 className="mt-2 font-bold text-[#102a43]">
            {airport.name || airport.shortName || "Unknown airport"}
          </h2>
        </div>
        <span className="rounded-lg bg-sky-50 p-2.5 text-sky-700">
          <Plane size={19} />
        </span>
      </div>
      <p className="mt-3 text-sm text-slate-500">
        {airport.municipalityName || "Location unavailable"}
        {airport.countryCode ? `, ${airport.countryCode}` : ""}
      </p>
      <div className="mt-5 space-y-2 border-t border-slate-100 pt-4 text-sm text-slate-600">
        <p className="flex gap-2">
          <MapPin size={16} className="shrink-0 text-sky-600" />
          {airport.location?.lat != null && airport.location?.lon != null
            ? `${airport.location.lat.toFixed(4)}, ${airport.location.lon.toFixed(4)}`
            : "Coordinates unavailable"}
        </p>
        <p>
          <span className="font-semibold text-slate-700">ICAO:</span> {airport.icao || "N/A"}
        </p>
        <p>
          <span className="font-semibold text-slate-700">Time zone:</span> {airport.timeZone || "N/A"}
        </p>
        <p>
          <span className="font-semibold text-slate-700">Runways:</span>{" "}
          {Array.isArray(airport.runways) ? airport.runways.length : "N/A"}
        </p>
      </div>
    </article>
  );
}
