import { useEffect, useState, type ReactNode } from "react";
import { Cloud, Droplets, Eye, Gauge, Sun, Wind } from "lucide-react";
import { getCurrentWeather } from "../api/weatherApi";

type WeatherData = {
  name?: string;
  main?: { temp?: number; feels_like?: number; humidity?: number; pressure?: number };
  weather?: { main?: string; description?: string }[];
  wind?: { speed?: number; deg?: number };
  visibility?: number;
  clouds?: { all?: number };
};

const locations = [
  { name: "Dubai (DXB)", lat: 25.2532, lon: 55.3657 },
  { name: "London (LHR)", lat: 51.47, lon: -0.4543 },
  { name: "New York (JFK)", lat: 40.6413, lon: -73.7781 },
  { name: "Singapore (SIN)", lat: 1.3644, lon: 103.9915 },
];

export default function Weather() {
  const [selected, setSelected] = useState(0);
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [updated, setUpdated] = useState<Date | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let active = true;
    const location = locations[selected];

    getCurrentWeather(location.lat, location.lon)
      .then((result) => {
        if (!active) return;

        setWeather(result);
        setUpdated(new Date());
        setError("");
      })
      .catch((requestError: unknown) => {
        if (!active) return;
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Weather information is unavailable."
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [refreshKey, selected]);

  function refreshWeather() {
    setLoading(true);
    setError("");
    setRefreshKey((current) => current + 1);
  }

  function selectLocation(value: string) {
    setLoading(true);
    setError("");
    setSelected(Number(value));
  }

  const condition = weather?.weather?.[0];

  return (
    <main className="page-shell">
      <div className="mx-auto max-w-6xl">
        <p className="eyebrow">Local conditions</p>
        <h1 className="page-title mt-2">Aviation weather</h1>
        <p className="page-copy mt-3 max-w-2xl">
          Current conditions from OpenWeather. Choose a supported airport location to update the briefing.
        </p>

        <div className="mt-7 flex flex-wrap items-end gap-3">
          <label className="min-w-60 max-w-md flex-1 text-sm font-bold text-slate-700">
            Airport or location
            <select
              className="input-field mt-2"
              value={selected}
              onChange={(event) => selectLocation(event.target.value)}
            >
              {locations.map((location, index) => (
                <option key={location.name} value={index}>
                  {location.name}
                </option>
              ))}
            </select>
          </label>
          <button className="secondary-button" type="button" onClick={refreshWeather} disabled={loading}>
            Refresh
          </button>
        </div>

        {error && (
          <div className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            Weather service unavailable: {error}
          </div>
        )}
        {loading && (
          <div className="mt-6 aviation-panel p-6 text-sm text-slate-500">
            Loading current weather…
          </div>
        )}
        {weather && !loading && !error && (
          <>
            <section className="aviation-panel mt-6 flex flex-col justify-between gap-6 p-6 sm:flex-row sm:items-center">
              <div>
                <p className="text-sm font-semibold text-slate-500">
                  {weather.name || locations[selected].name}
                </p>
                <h2 className="mt-2 text-5xl font-extrabold tracking-tight text-[#102a43]">
                  {weather.main?.temp != null
                    ? `${Math.round(weather.main.temp)}°C`
                    : "Unavailable"}
                </h2>
                <p className="mt-2 capitalize text-slate-600">
                  {condition?.description || "Conditions unavailable"} · Feels like{" "}
                  {weather.main?.feels_like != null
                    ? `${Math.round(weather.main.feels_like)}°C`
                    : "N/A"}
                </p>
              </div>
              <div className="rounded-full bg-sky-50 p-5 text-sky-600">
                {condition?.main === "Clear" ? <Sun size={42} /> : <Cloud size={42} />}
              </div>
            </section>

            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Metric
                label="Wind"
                value={
                  weather.wind?.speed != null
                    ? `${weather.wind.speed} m/s ${weather.wind.deg ?? ""}°`
                    : "N/A"
                }
                icon={<Wind />}
              />
              <Metric
                label="Humidity"
                value={weather.main?.humidity != null ? `${weather.main.humidity}%` : "N/A"}
                icon={<Droplets />}
              />
              <Metric
                label="Pressure"
                value={weather.main?.pressure != null ? `${weather.main.pressure} hPa` : "N/A"}
                icon={<Gauge />}
              />
              <Metric
                label="Visibility"
                value={
                  weather.visibility != null
                    ? `${(weather.visibility / 1000).toFixed(1)} km`
                    : "N/A"
                }
                icon={<Eye />}
              />
            </div>

            <p className="mt-5 text-xs text-slate-500">
              Last updated {updated?.toLocaleTimeString()}. Cloud cover:{" "}
              {weather.clouds?.all != null ? `${weather.clouds.all}%` : "N/A"}.
            </p>
          </>
        )}
      </div>
    </main>
  );
}

function Metric({
  label,
  value,
  icon,
}: {
  label: string;
  value: string;
  icon: ReactNode;
}) {
  return (
    <div className="aviation-panel p-5">
      <span className="text-sky-600">{icon}</span>
      <p className="mt-4 text-sm font-semibold text-slate-500">{label}</p>
      <p className="mt-1 font-bold text-[#102a43]">{value}</p>
    </div>
  );
}
