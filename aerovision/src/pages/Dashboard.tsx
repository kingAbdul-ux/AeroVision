import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  CircleMarker,
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
  useMap,
} from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  Activity,
  Bell,
  Bookmark,
  Clock3,
  Globe2,
  Plane,
  Radio,
  RefreshCw,
  Trash2,
  Waypoints,
} from "lucide-react";
import { getLiveFlights } from "../api/aviationApi";
import DashboardAccountPanel from "../components/DashboardAccountPanel";
import { fetchAircraft } from "../services/flightservice";
import { loadDashboardState, saveDashboardState } from "../services/dashboardCloud";
import { neonClient } from "../services/neonClient";
import planeIcon from "../assets/plane-icon.png";
import type { Aircraft } from "../types/flight";
import apiClient from "../api/apiClient";

type AviationFlight = {
  flight?: { iata?: string | null; icao?: string | null };
  airline?: { name?: string | null };
  departure?: {
    airport?: string | null;
    iata?: string | null;
    scheduled?: string | null;
    estimated?: string | null;
  };
  arrival?: { airport?: string | null; iata?: string | null; scheduled?: string | null };
  flight_status?: string | null;
};

type WatchlistFlight = {
  kind: "flight";
  id: string;
  label: string;
  airline: string;
  route: string;
  status: string;
  scheduledDeparture: string;
};

type WatchlistAircraft = {
  kind: "aircraft";
  id: string;
  label: string;
  country: string;
};

type WatchlistEntry = WatchlistFlight | WatchlistAircraft;

type FlightSnapshot = {
  status: string;
  departureTime: string;
};

type AircraftSnapshot = {
  missedRefreshes: number;
  lastSeenAt: string;
  missingAlerted: boolean;
};

type AircraftTrailPoint = {
  latitude: number;
  longitude: number;
  observedAt: string;
};

type WatchlistAlert = {
  id: string;
  entityKind: WatchlistEntry["kind"];
  entityId: string;
  entityLabel: string;
  message: string;
  createdAt: string;
};

type CloudDashboardState = {
  version: 1;
  watchlist: WatchlistEntry[];
  alerts: WatchlistAlert[];
  flightSnapshots: Record<string, FlightSnapshot>;
  aircraftSnapshots: Record<string, AircraftSnapshot>;
  aircraftTrails: Record<string, AircraftTrailPoint[]>;
};

type CloudUser = {
  id: string;
  email: string;
};

type CloudStatus = "local" | "loading" | "ready" | "saving" | "error";

const WATCHLIST_STORAGE_KEY = "aerovision-watchlist";
const ALERTS_STORAGE_KEY = "aerovision-watchlist-alerts";
const FLIGHT_SNAPSHOTS_STORAGE_KEY = "aerovision-flight-snapshots";
const AIRCRAFT_SNAPSHOTS_STORAGE_KEY = "aerovision-aircraft-snapshots";
const AIRCRAFT_TRAILS_STORAGE_KEY = "aerovision-aircraft-trails";
const CLOUD_MIGRATION_USER_KEY = "aerovision-cloud-migration-user";
const CLOUD_MIGRATION_COMPLETED_USER_KEY = "aerovision-cloud-migration-completed-user";
const MAX_SAVED_ALERTS = 50;
const AIRCRAFT_MISSED_REFRESH_THRESHOLD = 2;
const MAX_AIRCRAFT_TRAIL_POINTS = 30;
const AUTO_REFRESH_INTERVAL_MS = 5 * 60 * 1000;

const aircraftIcon = L.icon({
  iconUrl: planeIcon,
  iconSize: [36, 36],
  iconAnchor: [18, 18],
  popupAnchor: [0, -18],
});

function getFlightKey(flight: AviationFlight): string {
  return (
    flight.flight?.icao ||
    flight.flight?.iata ||
    `${flight.departure?.iata || "unknown"}-${flight.arrival?.iata || "unknown"}-${flight.departure?.scheduled || "unknown"}`
  );
}
function getFlightLabel(flight: AviationFlight): string {
  return flight.flight?.iata || flight.flight?.icao || "Flight details";
}

function getFlightRoute(flight: AviationFlight): string {
  const departure = flight.departure?.iata || flight.departure?.airport || "Unavailable";
  const arrival = flight.arrival?.iata || flight.arrival?.airport || "Unavailable";
  return `${departure} → ${arrival}`;
}

function createFlightWatchlistEntry(flight: AviationFlight): WatchlistFlight {
  return {
    kind: "flight",
    id: getFlightKey(flight),
    label: getFlightLabel(flight),
    airline: flight.airline?.name || "Airline unavailable",
    route: getFlightRoute(flight),
    status: flight.flight_status || "Status unavailable",
    scheduledDeparture: flight.departure?.scheduled || "",
  };
}

function createFlightSnapshot(flight: AviationFlight): FlightSnapshot {
  return {
    status: flight.flight_status?.trim() || "",
    departureTime:
      flight.departure?.estimated || flight.departure?.scheduled || "",
  };
}

function isFlightSnapshot(value: unknown): value is FlightSnapshot {
  if (typeof value !== "object" || value === null) return false;
  const snapshot = value as Record<string, unknown>;
  return typeof snapshot.status === "string" &&
    typeof snapshot.departureTime === "string";
}

function readFlightSnapshots(): { snapshots: Map<string, FlightSnapshot>; error: string } {
  try {
    const saved = window.localStorage.getItem(FLIGHT_SNAPSHOTS_STORAGE_KEY);
    if (!saved) return { snapshots: new Map(), error: "" };

    const parsed: unknown = JSON.parse(saved);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return { snapshots: new Map(), error: "Flight monitoring history could not be read." };
    }

    return {
      snapshots: new Map(
        Object.entries(parsed).filter(
          (entry): entry is [string, FlightSnapshot] => isFlightSnapshot(entry[1])
        )
      ),
      error: "",
    };
  } catch {
    return {
      snapshots: new Map(),
      error: "Browser storage is unavailable; flight changes may not be detected after reload.",
    };
  }
}

function isAircraftSnapshot(value: unknown): value is AircraftSnapshot {
  if (typeof value !== "object" || value === null) return false;
  const snapshot = value as Record<string, unknown>;
  return Number.isInteger(snapshot.missedRefreshes) &&
    typeof snapshot.lastSeenAt === "string" &&
    typeof snapshot.missingAlerted === "boolean";
}

function readAircraftSnapshots(): {
  snapshots: Map<string, AircraftSnapshot>;
  error: string;
} {
  try {
    const saved = window.localStorage.getItem(AIRCRAFT_SNAPSHOTS_STORAGE_KEY);
    if (!saved) return { snapshots: new Map(), error: "" };

    const parsed: unknown = JSON.parse(saved);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return { snapshots: new Map(), error: "Aircraft monitoring history could not be read." };
    }

    return {
      snapshots: new Map(
        Object.entries(parsed).filter(
          (entry): entry is [string, AircraftSnapshot] => isAircraftSnapshot(entry[1])
        )
      ),
      error: "",
    };
  } catch {
    return {
      snapshots: new Map(),
      error: "Browser storage is unavailable; aircraft changes may not be detected after reload.",
    };
  }
}

function isAircraftTrailPoint(value: unknown): value is AircraftTrailPoint {
  if (typeof value !== "object" || value === null) return false;
  const point = value as Record<string, unknown>;
  return typeof point.latitude === "number" &&
    Number.isFinite(point.latitude) &&
    point.latitude >= -90 &&
    point.latitude <= 90 &&
    typeof point.longitude === "number" &&
    Number.isFinite(point.longitude) &&
    point.longitude >= -180 &&
    point.longitude <= 180 &&
    typeof point.observedAt === "string" &&
    Number.isFinite(new Date(point.observedAt).getTime());
}

function readAircraftTrails(): {
  trails: Map<string, AircraftTrailPoint[]>;
  error: string;
} {
  try {
    const saved = window.localStorage.getItem(AIRCRAFT_TRAILS_STORAGE_KEY);
    if (!saved) return { trails: new Map(), error: "" };

    const parsed: unknown = JSON.parse(saved);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return { trails: new Map(), error: "Saved aircraft trails could not be read." };
    }

    const trails = new Map<string, AircraftTrailPoint[]>();
    Object.entries(parsed).forEach(([id, value]) => {
      if (!Array.isArray(value)) return;
      const points = value.filter(isAircraftTrailPoint).slice(-MAX_AIRCRAFT_TRAIL_POINTS);
      if (points.length > 0) trails.set(id, points);
    });
    return { trails, error: "" };
  } catch {
    return {
      trails: new Map(),
      error: "Browser storage is unavailable; aircraft trails could not be loaded.",
    };
  }
}

function readAlerts(): { alerts: WatchlistAlert[]; error: string } {
  try {
    const saved = window.localStorage.getItem(ALERTS_STORAGE_KEY);
    if (!saved) return { alerts: [], error: "" };

    const parsed: unknown = JSON.parse(saved);
    if (!Array.isArray(parsed)) {
      return { alerts: [], error: "Saved flight alerts could not be read." };
    }

    const alerts = parsed.flatMap((value): WatchlistAlert[] => {
      if (typeof value !== "object" || value === null) return [];
      const alert = value as Record<string, unknown>;
      if (
        ["id", "entityId", "entityLabel", "message", "createdAt"].every(
          (key) => typeof alert[key] === "string"
        ) &&
        (alert.entityKind === "flight" || alert.entityKind === "aircraft")
      ) {
        return [{
          id: alert.id as string,
          entityKind: alert.entityKind as WatchlistEntry["kind"],
          entityId: alert.entityId as string,
          entityLabel: alert.entityLabel as string,
          message: alert.message as string,
          createdAt: alert.createdAt as string,
        }];
      }

      if (
        ["id", "flightId", "flightLabel", "message", "createdAt"].every(
          (key) => typeof alert[key] === "string"
        )
      ) {
        return [{
          id: alert.id as string,
          entityKind: "flight",
          entityId: alert.flightId as string,
          entityLabel: alert.flightLabel as string,
          message: alert.message as string,
          createdAt: alert.createdAt as string,
        }];
      }
      return [];
    });
    return { alerts, error: "" };
  } catch {
    return {
      alerts: [],
      error: "Browser storage is unavailable; saved flight alerts could not be loaded.",
    };
  }
}

function writeFlightSnapshots(
  snapshots: Map<string, FlightSnapshot>,
  persistLocally = true
): string {
  if (!persistLocally) return "";
  try {
    window.localStorage.setItem(
      FLIGHT_SNAPSHOTS_STORAGE_KEY,
      JSON.stringify(Object.fromEntries(snapshots))
    );
    return "";
  } catch {
    return "Could not save flight monitoring history; changes may not be detected after reload.";
  }
}

function writeAircraftSnapshots(
  snapshots: Map<string, AircraftSnapshot>,
  persistLocally = true
): string {
  if (!persistLocally) return "";
  try {
    window.localStorage.setItem(
      AIRCRAFT_SNAPSHOTS_STORAGE_KEY,
      JSON.stringify(Object.fromEntries(snapshots))
    );
    return "";
  } catch {
    return "Could not save aircraft monitoring history; changes may not be detected after reload.";
  }
}

function writeAircraftTrails(
  trails: Map<string, AircraftTrailPoint[]>,
  persistLocally = true
): string {
  if (!persistLocally) return "";
  try {
    window.localStorage.setItem(
      AIRCRAFT_TRAILS_STORAGE_KEY,
      JSON.stringify(Object.fromEntries(trails))
    );
    return "";
  } catch {
    return "Could not save aircraft trails. Browser storage may be full or unavailable.";
  }
}

function appendAircraftTrails(
  entries: WatchlistAircraft[],
  previousTrails: Map<string, AircraftTrailPoint[]>,
  currentAircraft: Aircraft[],
  observedAt: Date
): Map<string, AircraftTrailPoint[]> {
  const watchedAircraftIds = new Set(entries.map((entry) => entry.id));
  const trails = new Map(
    [...previousTrails].filter(([id]) => watchedAircraftIds.has(id))
  );
  currentAircraft.forEach((plane) => {
    if (!watchedAircraftIds.has(plane.icao24)) return;
    const point: AircraftTrailPoint = {
      latitude: plane.latitude,
      longitude: plane.longitude,
      observedAt: observedAt.toISOString(),
    };
    trails.set(
      plane.icao24,
      [...(trails.get(plane.icao24) || []), point].slice(-MAX_AIRCRAFT_TRAIL_POINTS)
    );
  });
  return trails;
}

function writeAlerts(alerts: WatchlistAlert[], persistLocally = true): string {
  if (!persistLocally) return "";
  try {
    window.localStorage.setItem(ALERTS_STORAGE_KEY, JSON.stringify(alerts));
    return "";
  } catch {
    return "Could not save flight alerts. Browser storage may be full or unavailable.";
  }
}

function updateAircraftSnapshots(
  entries: WatchlistAircraft[],
  previousSnapshots: Map<string, AircraftSnapshot>,
  currentAircraft: Aircraft[],
  checkedAt: Date
): { snapshots: Map<string, AircraftSnapshot>; alerts: WatchlistAlert[] } {
  const aircraftById = new Map(currentAircraft.map((plane) => [plane.icao24, plane]));
  const snapshots = new Map<string, AircraftSnapshot>();
  const alerts: WatchlistAlert[] = [];

  entries.forEach((entry) => {
    const previous = previousSnapshots.get(entry.id);
    const present = aircraftById.has(entry.id);
    if (present) {
      if (previous?.missingAlerted) {
        const lastSeen = previous.lastSeenAt
          ? new Date(previous.lastSeenAt).toLocaleString()
          : "unavailable";
        alerts.push({
          id: `${checkedAt.getTime()}-aircraft-${entry.id}-returned`,
          entityKind: "aircraft",
          entityId: entry.id,
          entityLabel: entry.label,
          message: `Aircraft returned to OpenSky after ${previous.missedRefreshes} missed successful refreshes. Last seen before the gap: ${lastSeen}.`,
          createdAt: checkedAt.toISOString(),
        });
      }
      snapshots.set(entry.id, {
        missedRefreshes: 0,
        lastSeenAt: checkedAt.toISOString(),
        missingAlerted: false,
      });
      return;
    }

    const missedRefreshes = (previous?.missedRefreshes || 0) + 1;
    const shouldAlert =
      missedRefreshes >= AIRCRAFT_MISSED_REFRESH_THRESHOLD &&
      !previous?.missingAlerted;
    if (shouldAlert) {
      const lastSeen = previous?.lastSeenAt
        ? new Date(previous.lastSeenAt).toLocaleString()
        : "unavailable (monitoring began while the aircraft was absent)";
      alerts.push({
        id: `${checkedAt.getTime()}-aircraft-${entry.id}-missing`,
        entityKind: "aircraft",
        entityId: entry.id,
        entityLabel: entry.label,
        message: `Not seen in ${missedRefreshes} consecutive successful OpenSky refreshes. Last seen: ${lastSeen}.`,
        createdAt: checkedAt.toISOString(),
      });
    }
    snapshots.set(entry.id, {
      missedRefreshes,
      lastSeenAt: previous?.lastSeenAt || "",
      missingAlerted: Boolean(previous?.missingAlerted || shouldAlert),
    });
  });

  return { snapshots, alerts };
}

function mergeAlerts(
  existingAlerts: WatchlistAlert[],
  newAlerts: WatchlistAlert[]
): { alerts: WatchlistAlert[]; added: boolean } {
  const existing = new Set(
    existingAlerts.map((alert) => `${alert.entityKind}:${alert.entityId}:${alert.message}`)
  );
  const uniqueAlerts = newAlerts.filter((alert) => {
    const key = `${alert.entityKind}:${alert.entityId}:${alert.message}`;
    if (existing.has(key)) return false;
    existing.add(key);
    return true;
  });
  return {
    alerts: [...uniqueAlerts, ...existingAlerts].slice(0, MAX_SAVED_ALERTS),
    added: uniqueAlerts.length > 0,
  };
}

function getFlightChanges(previous: FlightSnapshot, current: FlightSnapshot): string[] {
  const changes: string[] = [];
  if (
    previous.status &&
    current.status &&
    previous.status.toLowerCase() !== current.status.toLowerCase()
  ) {
    changes.push(`Status changed from ${previous.status} to ${current.status}.`);
  }

  const previousDeparture = new Date(previous.departureTime);
  const currentDeparture = new Date(current.departureTime);
  if (
    previous.departureTime &&
    current.departureTime &&
    Number.isFinite(previousDeparture.getTime()) &&
    Number.isFinite(currentDeparture.getTime()) &&
    Math.abs(currentDeparture.getTime() - previousDeparture.getTime()) >= 5 * 60 * 1000
  ) {
    changes.push(
      `Departure time changed from ${previousDeparture.toLocaleString()} to ${currentDeparture.toLocaleString()}.`
    );
  }
  return changes;
}

function isWatchlistEntry(value: unknown): value is WatchlistEntry {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Record<string, unknown>;

  if (entry.kind === "flight") {
    return ["id", "label", "airline", "route", "status", "scheduledDeparture"].every(
      (key) => typeof entry[key] === "string"
    );
  }
  if (entry.kind === "aircraft") {
    return ["id", "label", "country"].every((key) => typeof entry[key] === "string");
  }

  return false;
}

function readWatchlist(): { entries: WatchlistEntry[]; error: string } {
  try {
    const saved = window.localStorage.getItem(WATCHLIST_STORAGE_KEY);
    if (!saved) return { entries: [], error: "" };

    const parsed: unknown = JSON.parse(saved);
    if (!Array.isArray(parsed)) {
      return { entries: [], error: "Saved watchlist data could not be read." };
    }

    return { entries: parsed.filter(isWatchlistEntry), error: "" };
  } catch {
    return {
      entries: [],
      error: "Browser storage is unavailable; saved watchlist items could not be loaded.",
    };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getCloudUser(value: unknown): CloudUser | null {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.email !== "string"
  ) {
    return null;
  }
  return { id: value.id, email: value.email };
}

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function getCloudMigrationUser(): string | null {
  try {
    return window.localStorage.getItem(CLOUD_MIGRATION_USER_KEY);
  } catch {
    throw new Error("Browser storage is unavailable; local data import cannot be scoped safely.");
  }
}

function setCloudMigrationUser(userId: string): void {
  try {
    window.localStorage.setItem(CLOUD_MIGRATION_USER_KEY, userId);
  } catch {
    throw new Error("Could not save the cloud migration marker in browser storage.");
  }
}

function getCloudMigrationCompletedUser(): string | null {
  try {
    return window.localStorage.getItem(CLOUD_MIGRATION_COMPLETED_USER_KEY);
  } catch {
    throw new Error("Browser storage is unavailable; local data import cannot be scoped safely.");
  }
}

function setCloudMigrationCompletedUser(userId: string): void {
  try {
    window.localStorage.setItem(CLOUD_MIGRATION_COMPLETED_USER_KEY, userId);
  } catch {
    throw new Error("Could not save the cloud migration completion marker.");
  }
}

function isWatchlistAlert(value: unknown): value is WatchlistAlert {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    (value.entityKind === "flight" || value.entityKind === "aircraft") &&
    typeof value.entityId === "string" &&
    typeof value.entityLabel === "string" &&
    typeof value.message === "string" &&
    typeof value.createdAt === "string"
  );
}

function isFlightSnapshotEntry(
  entry: [string, unknown]
): entry is [string, FlightSnapshot] {
  return isFlightSnapshot(entry[1]);
}

function isAircraftSnapshotEntry(
  entry: [string, unknown]
): entry is [string, AircraftSnapshot] {
  return isAircraftSnapshot(entry[1]);
}

function isAircraftTrailEntry(
  entry: [string, unknown]
): entry is [string, AircraftTrailPoint[]] {
  return Array.isArray(entry[1]) && entry[1].every(isAircraftTrailPoint);
}

function createCloudDashboardState(
  watchlist: WatchlistEntry[],
  alerts: WatchlistAlert[],
  flightSnapshots: Map<string, FlightSnapshot>,
  aircraftSnapshots: Map<string, AircraftSnapshot>,
  aircraftTrails: Map<string, AircraftTrailPoint[]>
): CloudDashboardState {
  return {
    version: 1,
    watchlist,
    alerts,
    flightSnapshots: Object.fromEntries(flightSnapshots),
    aircraftSnapshots: Object.fromEntries(aircraftSnapshots),
    aircraftTrails: Object.fromEntries(aircraftTrails),
  };
}

function parseCloudDashboardState(value: unknown): CloudDashboardState {
  if (
    !isRecord(value) ||
    value.version !== 1 ||
    !Array.isArray(value.watchlist) ||
    !Array.isArray(value.alerts) ||
    !isRecord(value.flightSnapshots) ||
    !isRecord(value.aircraftSnapshots) ||
    !isRecord(value.aircraftTrails)
  ) {
    throw new Error("Cloud-saved dashboard data is invalid or uses an unsupported version.");
  }

  const watchlist = value.watchlist;
  const alerts = value.alerts;
  const flightSnapshotEntries = Object.entries(value.flightSnapshots);
  const aircraftSnapshotEntries = Object.entries(value.aircraftSnapshots);
  const aircraftTrailEntries = Object.entries(value.aircraftTrails);

  if (
    !watchlist.every(isWatchlistEntry) ||
    !alerts.every(isWatchlistAlert) ||
    flightSnapshotEntries.some((entry) => !isFlightSnapshotEntry(entry)) ||
    aircraftSnapshotEntries.some((entry) => !isAircraftSnapshotEntry(entry)) ||
    aircraftTrailEntries.some((entry) => !isAircraftTrailEntry(entry))
  ) {
    throw new Error("Cloud-saved dashboard data contains invalid entries.");
  }

  return {
    version: 1,
    watchlist,
    alerts,
    flightSnapshots: Object.fromEntries(
      flightSnapshotEntries.filter(isFlightSnapshotEntry)
    ),
    aircraftSnapshots: Object.fromEntries(
      aircraftSnapshotEntries.filter(isAircraftSnapshotEntry)
    ),
    aircraftTrails: Object.fromEntries(
      aircraftTrailEntries
        .filter(isAircraftTrailEntry)
        .map(([id, points]) => [id, points.slice(-MAX_AIRCRAFT_TRAIL_POINTS)])
    ),
  };
}

function hasDashboardData(state: CloudDashboardState): boolean {
  return (
    state.watchlist.length > 0 ||
    state.alerts.length > 0 ||
    Object.keys(state.flightSnapshots).length > 0 ||
    Object.keys(state.aircraftSnapshots).length > 0 ||
    Object.keys(state.aircraftTrails).length > 0
  );
}

function emptyCloudDashboardState(): CloudDashboardState {
  return {
    version: 1,
    watchlist: [],
    alerts: [],
    flightSnapshots: {},
    aircraftSnapshots: {},
    aircraftTrails: {},
  };
}

function normalizeCallsign(callsign: string | null | undefined): string {
  return callsign?.replace(/\s+/g, "").toUpperCase() || "";
}

function formatUpdatedAt(date: Date | null): string {
  return date ? `Updated ${date.toLocaleTimeString()}` : "No successful update yet";
}

function formatScheduledDeparture(value: string): string {
  if (!value) return "Unavailable";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : "Unavailable";
}

function FocusAircraft({ aircraft }: { aircraft: Aircraft | null }) {
  const map = useMap();

  useEffect(() => {
    if (aircraft) {
      map.flyTo([aircraft.latitude, aircraft.longitude], 5, { duration: 1 });
    }
  }, [aircraft, map]);

  return null;
}

export default function Dashboard() {
  const [aircraft, setAircraft] = useState<Aircraft[]>([]);
  const [flights, setFlights] = useState<AviationFlight[]>([]);
  const [loading, setLoading] = useState(true);
  const [aircraftError, setAircraftError] = useState("");
  const [flightError, setFlightError] = useState("");
  const [flightsUpdated, setFlightsUpdated] = useState<Date | null>(null);
  const [aircraftSearch, setAircraftSearch] = useState("");
  const [countryFilter, setCountryFilter] = useState("all");
  const [altitudeFilter, setAltitudeFilter] = useState("all");
  const [selectedAircraftId, setSelectedAircraftId] = useState<string | null>(null);
  const [selectedFlightKey, setSelectedFlightKey] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [savedWatchlist] = useState(readWatchlist);
  const [savedAlerts] = useState(readAlerts);
  const [savedFlightSnapshots] = useState(readFlightSnapshots);
  const [savedAircraftSnapshots] = useState(readAircraftSnapshots);
  const [savedAircraftTrails] = useState(readAircraftTrails);
  const [watchlist, setWatchlist] = useState(savedWatchlist.entries);
  const [watchlistError, setWatchlistError] = useState(savedWatchlist.error);
  const [alerts, setAlerts] = useState(savedAlerts.alerts);
  const [alertError, setAlertError] = useState(savedAlerts.error);
  const [snapshotError, setSnapshotError] = useState(savedFlightSnapshots.error);
  const [aircraftSnapshotError, setAircraftSnapshotError] = useState(
    savedAircraftSnapshots.error
  );
  const [aircraftTrailError, setAircraftTrailError] = useState(
    savedAircraftTrails.error
  );
  const [aircraftTrails, setAircraftTrails] = useState(savedAircraftTrails.trails);
  const watchlistRef = useRef(savedWatchlist.entries);
  const alertsRef = useRef(savedAlerts.alerts);
  const flightSnapshotsRef = useRef(savedFlightSnapshots.snapshots);
  const aircraftSnapshotsRef = useRef(savedAircraftSnapshots.snapshots);
  const aircraftTrailsRef = useRef(savedAircraftTrails.trails);
  const [cloudUser, setCloudUser] = useState<CloudUser | null>(null);
  const cloudUserRef = useRef<CloudUser | null>(null);
  const [cloudStatus, setCloudStatus] = useState<CloudStatus>(
    neonClient ? "loading" : "local"
  );
  const [cloudError, setCloudError] = useState("");
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudHydrated, setCloudHydrated] = useState(false);
  const [dashboardReady, setDashboardReady] = useState(!neonClient);
  const [cloudRevision, setCloudRevision] = useState(0);
  const cloudSaveGeneration = useRef(0);
  const cloudSaveQueue = useRef<Promise<void>>(Promise.resolve());
  const loadingRef = useRef(true);

  const localDashboardState = useCallback(
    () =>
      createCloudDashboardState(
        savedWatchlist.entries,
        savedAlerts.alerts,
        savedFlightSnapshots.snapshots,
        savedAircraftSnapshots.snapshots,
        savedAircraftTrails.trails
      ),
    [
      savedWatchlist,
      savedAlerts,
      savedFlightSnapshots,
      savedAircraftSnapshots,
      savedAircraftTrails,
    ]
  );

  const applyDashboardState = useCallback(
    (state: CloudDashboardState) => {
      const flightSnapshots = new Map(Object.entries(state.flightSnapshots));
      const aircraftSnapshots = new Map(Object.entries(state.aircraftSnapshots));
      const aircraftTrails = new Map(Object.entries(state.aircraftTrails));

      watchlistRef.current = state.watchlist;
      alertsRef.current = state.alerts;
      flightSnapshotsRef.current = flightSnapshots;
      aircraftSnapshotsRef.current = aircraftSnapshots;
      aircraftTrailsRef.current = aircraftTrails;
      setWatchlist(state.watchlist);
      setAlerts(state.alerts);
      setAircraftTrails(aircraftTrails);
      setWatchlistError("");
      setAlertError("");
      setSnapshotError("");
      setAircraftSnapshotError("");
      setAircraftTrailError("");
      setCloudRevision((revision) => revision + 1);
    },
    []
  );

  const activateCloudUser = useCallback(
    async (user: CloudUser) => {
      setDashboardReady(false);
      setCloudHydrated(false);
      setCloudError("");
      setCloudStatus("loading");
      setCloudUser(user);
      cloudUserRef.current = user;

      try {
        const remoteState = await loadDashboardState();
        const migrationUser = getCloudMigrationUser();
        const completedMigrationUser = getCloudMigrationCompletedUser();
        let state: CloudDashboardState;

        if (remoteState !== null) {
          state = parseCloudDashboardState(remoteState);
          if (!migrationUser) setCloudMigrationUser(user.id);
          if (
            (!migrationUser || migrationUser === user.id) &&
            completedMigrationUser !== user.id
          ) {
            setCloudMigrationCompletedUser(user.id);
          }
        } else {
          const migrationOwner = migrationUser || user.id;
          if (!migrationUser) setCloudMigrationUser(user.id);
          const shouldImportLocal =
            migrationOwner === user.id && completedMigrationUser !== user.id;
          state = shouldImportLocal
            ? localDashboardState()
            : emptyCloudDashboardState();

          if (hasDashboardData(state)) {
            await saveDashboardState(user.id, state);
          }
          if (shouldImportLocal) setCloudMigrationCompletedUser(user.id);
        }

        applyDashboardState(state);
        setCloudHydrated(true);
        setCloudStatus("ready");
      } catch (error) {
        applyDashboardState(emptyCloudDashboardState());
        setCloudError(
          getErrorMessage(error, "Could not initialize cloud sync for this account.")
        );
        setCloudStatus("error");
      } finally {
        setDashboardReady(true);
      }
    },
    [applyDashboardState, localDashboardState]
  );

  const handleAuthenticate = useCallback(
    async (
      mode: "sign-in" | "sign-up",
      name: string,
      email: string,
      password: string
    ) => {
      if (!neonClient) return;
      setCloudBusy(true);
      setCloudError("");

      try {
        const result =
          mode === "sign-up"
            ? await neonClient.auth.signUp.email({ name, email, password })
            : await neonClient.auth.signIn.email({ email, password });

        if (result.error) {
          setCloudError(result.error.message || "Neon Auth could not complete sign-in.");
          return;
        }

        const sessionResult = await neonClient.auth.getSession();
        if (sessionResult.error) {
          setCloudError(sessionResult.error.message || "Could not read the Neon Auth session.");
          return;
        }

        const user = getCloudUser(sessionResult.data?.user);
        if (!user) {
          setCloudError(
            "The account was created, but no active session was returned. Verify your email, then sign in."
          );
          return;
        }

        await activateCloudUser(user);
      } catch (error) {
        setCloudError(getErrorMessage(error, "Could not authenticate with Neon Auth."));
      } finally {
        setCloudBusy(false);
      }
    },
    [activateCloudUser]
  );

  const handleSignOut = useCallback(async () => {
    if (!neonClient) return;
    setCloudBusy(true);
    setCloudError("");

    try {
      if (cloudUser && cloudHydrated) {
        setCloudStatus("saving");
        await cloudSaveQueue.current;
        await saveDashboardState(
          cloudUser.id,
          createCloudDashboardState(
            watchlist,
            alerts,
            flightSnapshotsRef.current,
            aircraftSnapshotsRef.current,
            aircraftTrails
          )
        );
        setCloudStatus("ready");
      }

      const result = await neonClient.auth.signOut();
      if (result.error) {
        setCloudError(result.error.message || "Neon Auth could not sign out.");
        setCloudStatus(cloudHydrated ? "ready" : "error");
        return;
      }

      cloudUserRef.current = null;
      setCloudUser(null);
      setCloudHydrated(false);
      applyDashboardState(localDashboardState());
      setCloudStatus("local");
      setSelectedAircraftId(null);
      setSelectedFlightKey(null);
    } catch (error) {
      setCloudError(getErrorMessage(error, "Could not sign out."));
      setCloudStatus(cloudHydrated ? "error" : "local");
    } finally {
      setCloudBusy(false);
    }
  }, [
    alerts,
    applyDashboardState,
    aircraftTrails,
    cloudHydrated,
    cloudUser,
    localDashboardState,
    watchlist,
  ]);

  const retryCloudSync = useCallback(async () => {
    if (!cloudUser) return;
    if (!cloudHydrated) {
      await activateCloudUser(cloudUser);
      return;
    }

    setCloudBusy(true);
    setCloudStatus("saving");
    setCloudError("");
    try {
      await cloudSaveQueue.current;
      await saveDashboardState(
        cloudUser.id,
        createCloudDashboardState(
          watchlist,
          alerts,
          flightSnapshotsRef.current,
          aircraftSnapshotsRef.current,
          aircraftTrails
        )
      );
      setCloudStatus("ready");
    } catch (error) {
      setCloudError(getErrorMessage(error, "Could not save dashboard data to the cloud."));
      setCloudStatus("error");
    } finally {
      setCloudBusy(false);
    }
  }, [
    activateCloudUser,
    alerts,
    aircraftTrails,
    cloudHydrated,
    cloudUser,
    watchlist,
  ]);

  useEffect(() => {
    if (!neonClient) return;
    let active = true;

    void (async () => {
      try {
        const result = await neonClient.auth.getSession();
        if (!active) return;
        if (result.error) {
          setCloudError(result.error.message || "Could not read the Neon Auth session.");
          setCloudStatus("error");
          setDashboardReady(true);
          return;
        }

        const user = getCloudUser(result.data?.user);
        if (user) {
          await activateCloudUser(user);
        } else {
          setCloudStatus("local");
          setDashboardReady(true);
        }
      } catch (error) {
        if (!active) return;
        setCloudError(getErrorMessage(error, "Could not connect to Neon Auth."));
        setCloudStatus("error");
        setDashboardReady(true);
      }
    })();

    return () => {
      active = false;
    };
  }, [activateCloudUser]);

  useEffect(() => {
    if (!cloudHydrated || !cloudUser) return;
    const generation = ++cloudSaveGeneration.current;
    const state = createCloudDashboardState(
      watchlist,
      alerts,
      flightSnapshotsRef.current,
      aircraftSnapshotsRef.current,
      aircraftTrails
    );
    const timeoutId = window.setTimeout(() => {
      setCloudStatus("saving");
      const save = cloudSaveQueue.current.then(() =>
        saveDashboardState(cloudUser.id, state)
      );
      cloudSaveQueue.current = save.catch(() => undefined);
      void save
        .then(() => {
          if (generation === cloudSaveGeneration.current) {
            setCloudError("");
            setCloudStatus("ready");
          }
        })
        .catch((error: unknown) => {
          if (generation === cloudSaveGeneration.current) {
            setCloudError(
              getErrorMessage(error, "Could not save dashboard data to the cloud.")
            );
            setCloudStatus("error");
          }
        });
    }, 500);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [cloudHydrated, cloudUser, watchlist, alerts, aircraftTrails, cloudRevision]);

  useEffect(() => {
    if (!dashboardReady) return;
    let active = true;

    Promise.allSettled([fetchAircraft(), getLiveFlights()])
      .then(([aircraftResult, flightsResult]) => {
        if (!active) return;

        function appendAlerts(newAlerts: WatchlistAlert[]) {
          if (newAlerts.length === 0) return;
          const result = mergeAlerts(alertsRef.current, newAlerts);
          if (!result.added) return;
          alertsRef.current = result.alerts;
          setAlerts(result.alerts);
          setAlertError(writeAlerts(result.alerts, !cloudUserRef.current));
        }

        if (aircraftResult.status === "fulfilled") {
          setAircraft(aircraftResult.value);
          const observedAt = new Date();
          setAircraftError("");
          const watchedAircraft = watchlistRef.current.filter(
            (entry): entry is WatchlistAircraft => entry.kind === "aircraft"
          );
          const update = updateAircraftSnapshots(
            watchedAircraft,
            aircraftSnapshotsRef.current,
            aircraftResult.value,
            observedAt
          );
          aircraftSnapshotsRef.current = update.snapshots;
          setCloudRevision((revision) => revision + 1);
          setAircraftSnapshotError(
            writeAircraftSnapshots(update.snapshots, !cloudUserRef.current)
          );
          const nextTrails = appendAircraftTrails(
            watchedAircraft,
            aircraftTrailsRef.current,
            aircraftResult.value,
            observedAt
          );
          aircraftTrailsRef.current = nextTrails;
          setAircraftTrails(nextTrails);
          setAircraftTrailError(writeAircraftTrails(nextTrails, !cloudUserRef.current));
          appendAlerts(update.alerts);
        } else {
          setAircraftError(
            aircraftResult.reason instanceof Error
              ? aircraftResult.reason.message
              : "OpenSky data is unavailable."
          );
        }

        if (flightsResult.status === "fulfilled") {
          const records = flightsResult.value?.data;
          const currentFlights = Array.isArray(records) ? records : [];
          const watchedFlightEntries = watchlistRef.current.filter(
            (entry): entry is WatchlistFlight => entry.kind === "flight"
          );
          const watchedFlightIds = new Set(watchedFlightEntries.map((entry) => entry.id));
          const nextSnapshots = new Map(
            [...flightSnapshotsRef.current].filter(([id]) => watchedFlightIds.has(id))
          );
          const currentSnapshots = new Map(
            currentFlights.map((flight) => [getFlightKey(flight), createFlightSnapshot(flight)])
          );
          const newAlerts: WatchlistAlert[] = [];
          const createdAt = new Date();

          watchedFlightEntries.forEach((entry) => {
            const previous = flightSnapshotsRef.current.get(entry.id);
            const current = currentSnapshots.get(entry.id);
            if (!current) return;

            if (previous) {
              getFlightChanges(previous, current).forEach((message) => {
                newAlerts.push({
                  id: `${createdAt.getTime()}-flight-${entry.id}-${newAlerts.length}`,
                  entityKind: "flight",
                  entityId: entry.id,
                  entityLabel: entry.label,
                  message,
                  createdAt: createdAt.toISOString(),
                });
              });
            }
            nextSnapshots.set(entry.id, current);
          });

          flightSnapshotsRef.current = nextSnapshots;
          setCloudRevision((revision) => revision + 1);
          setSnapshotError(writeFlightSnapshots(nextSnapshots, !cloudUserRef.current));
          appendAlerts(newAlerts);

          setFlights(currentFlights);
          setFlightsUpdated(new Date());
          setFlightError("");
        } else {
          setFlightError(
            flightsResult.reason instanceof Error
              ? flightsResult.reason.message
              : "AviationStack data is unavailable."
          );
        }
      })
      .finally(() => {
        if (active) {
          loadingRef.current = false;
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [refreshKey, dashboardReady]);

  useEffect(() => {
    if (!dashboardReady) return;
    let intervalId: number | undefined;

    function scheduleAutoRefresh() {
      if (intervalId !== undefined) {
        window.clearInterval(intervalId);
        intervalId = undefined;
      }
      if (!dashboardReady || document.visibilityState !== "visible") return;

      intervalId = window.setInterval(() => {
        if (document.visibilityState !== "visible" || loadingRef.current) return;
        loadingRef.current = true;
        setLoading(true);
        setAircraftError("");
        setFlightError("");
        setRefreshKey((current) => current + 1);
      }, AUTO_REFRESH_INTERVAL_MS);
    }

    scheduleAutoRefresh();
    document.addEventListener("visibilitychange", scheduleAutoRefresh);
    return () => {
      if (intervalId !== undefined) window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", scheduleAutoRefresh);
    };
  }, [dashboardReady]);

  const selectedAircraft =
    aircraft.find((plane) => plane.icao24 === selectedAircraftId) ?? null;
  const selectedAircraftTrail = selectedAircraftId
    ? aircraftTrails.get(selectedAircraftId) || []
    : [];
  const selectedFlight =
    flights.find((flight) => getFlightKey(flight) === selectedFlightKey) ?? null;
  const savedSelectedFlight =
    watchlist.find(
      (entry): entry is WatchlistFlight =>
        entry.kind === "flight" && entry.id === selectedFlightKey
    ) ?? null;
  const savedSelectedAircraft =
    watchlist.find(
      (entry): entry is WatchlistAircraft =>
        entry.kind === "aircraft" && entry.id === selectedAircraftId
    ) ?? null;
  const selectedFlightIsSaved = selectedFlight
    ? watchlist.some(
        (entry) => entry.kind === "flight" && entry.id === getFlightKey(selectedFlight)
      )
    : false;
  const selectedAircraftIsSaved = selectedAircraftId
    ? watchlist.some(
        (entry) => entry.kind === "aircraft" && entry.id === selectedAircraftId
      )
    : false;
  const countries = new Set(aircraft.map((plane) => plane.country).filter(Boolean)).size;
  const availableCountries = [...new Set(aircraft.map((plane) => plane.country).filter(Boolean))]
    .sort((left, right) => left.localeCompare(right));
  const searchTerm = aircraftSearch.trim().toUpperCase();
  const filteredAircraft = aircraft.filter((plane) => {
    const matchesSearch =
      !searchTerm ||
      plane.callsign?.toUpperCase().includes(searchTerm) ||
      plane.icao24.toUpperCase().includes(searchTerm);
    const matchesCountry = countryFilter === "all" || plane.country === countryFilter;
    const matchesAltitude =
      altitudeFilter === "all" ||
      (altitudeFilter === "unknown" && plane.altitude === null) ||
      (altitudeFilter === "below-3000" &&
        plane.altitude !== null &&
        plane.altitude < 3000) ||
      (altitudeFilter === "3000-10000" &&
        plane.altitude !== null &&
        plane.altitude >= 3000 &&
        plane.altitude <= 10000) ||
      (altitudeFilter === "above-10000" &&
        plane.altitude !== null &&
        plane.altitude > 10000);
    return matchesSearch && matchesCountry && matchesAltitude;
  });
  const selectedAircraftInResults =
    selectedAircraft !== null &&
    filteredAircraft.some((plane) => plane.icao24 === selectedAircraft.icao24);
  const displayedAircraft = filteredAircraft.slice(0, 100);
  const mapAircraft =
    selectedAircraftInResults &&
    !displayedAircraft.some((plane) => plane.icao24 === selectedAircraft.icao24)
      ? [selectedAircraft, ...displayedAircraft.slice(0, 99)]
      : displayedAircraft;
  const hasAircraftFilters =
    searchTerm !== "" || countryFilter !== "all" || altitudeFilter !== "all";
  const displayedAircraftTrail =
    selectedAircraftIsSaved && (!hasAircraftFilters || selectedAircraftInResults)
      ? selectedAircraftTrail
      : [];
  const online = !aircraftError && !flightError && !loading;
  const cloudStatusLabel = {
    local: "Browser only",
    loading: "Loading account...",
    ready: "Cloud synced",
    saving: "Saving...",
    error: "Sync needs attention",
  }[cloudStatus];

  function refreshData() {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setLoading(true);
    setAircraftError("");
    setFlightError("");
    setRefreshKey((current) => current + 1);
  }

  function selectAircraft(plane: Aircraft) {
    setSelectedAircraftId(plane.icao24);
    const matchedFlight = flights.find(
      (flight) => normalizeCallsign(flight.flight?.icao) === normalizeCallsign(plane.callsign)
    );
    setSelectedFlightKey(matchedFlight ? getFlightKey(matchedFlight) : null);
  }

  function selectFlight(flight: AviationFlight) {
    setSelectedFlightKey(getFlightKey(flight));
    const matchedAircraft = aircraft.find(
      (plane) => normalizeCallsign(plane.callsign) === normalizeCallsign(flight.flight?.icao)
    );
    setSelectedAircraftId(matchedAircraft?.icao24 ?? null);
  }

  function persistWatchlist(entries: WatchlistEntry[]) {
    if (!cloudUserRef.current) {
      try {
        window.localStorage.setItem(WATCHLIST_STORAGE_KEY, JSON.stringify(entries));
      } catch {
        setWatchlistError("Could not save the watchlist. Browser storage may be full or unavailable.");
        return;
      }
    }
    watchlistRef.current = entries;
    setWatchlist(entries);
    setWatchlistError("");

    const watchedFlightIds = new Set(
      entries.filter((entry): entry is WatchlistFlight => entry.kind === "flight")
        .map((entry) => entry.id)
    );
    const nextSnapshots = new Map(
      [...flightSnapshotsRef.current].filter(([id]) => watchedFlightIds.has(id))
    );
    entries.forEach((entry) => {
      if (entry.kind === "flight" && !nextSnapshots.has(entry.id)) {
        const currentFlight = flights.find((flight) => getFlightKey(flight) === entry.id);
        if (currentFlight) {
          nextSnapshots.set(entry.id, createFlightSnapshot(currentFlight));
        }
      }
    });
    flightSnapshotsRef.current = nextSnapshots;
    setSnapshotError(writeFlightSnapshots(nextSnapshots, !cloudUserRef.current));

    const watchedAircraftIds = new Set(
      entries.filter((entry): entry is WatchlistAircraft => entry.kind === "aircraft")
        .map((entry) => entry.id)
    );
    const nextAircraftSnapshots = new Map(
      [...aircraftSnapshotsRef.current].filter(([id]) => watchedAircraftIds.has(id))
    );
    entries.forEach((entry) => {
      if (entry.kind !== "aircraft" || nextAircraftSnapshots.has(entry.id)) return;
      const currentAircraft = aircraft.find((plane) => plane.icao24 === entry.id);
      nextAircraftSnapshots.set(entry.id, {
        missedRefreshes: 0,
        lastSeenAt: currentAircraft ? new Date().toISOString() : "",
        missingAlerted: false,
      });
    });
    aircraftSnapshotsRef.current = nextAircraftSnapshots;
    setAircraftSnapshotError(
      writeAircraftSnapshots(nextAircraftSnapshots, !cloudUserRef.current)
    );

    const nextAircraftTrails = new Map(
      [...aircraftTrailsRef.current].filter(([id]) => watchedAircraftIds.has(id))
    );
    entries.forEach((entry) => {
      if (entry.kind !== "aircraft" || nextAircraftTrails.has(entry.id)) return;
      const currentAircraft = aircraft.find((plane) => plane.icao24 === entry.id);
      if (currentAircraft) {
        nextAircraftTrails.set(entry.id, [{
          latitude: currentAircraft.latitude,
          longitude: currentAircraft.longitude,
          observedAt: new Date().toISOString(),
        }]);
      }
    });
    aircraftTrailsRef.current = nextAircraftTrails;
    setAircraftTrails(nextAircraftTrails);
    setAircraftTrailError(
      writeAircraftTrails(nextAircraftTrails, !cloudUserRef.current)
    );
  }

  function persistAlerts(nextAlerts: WatchlistAlert[]) {
    alertsRef.current = nextAlerts;
    setAlerts(nextAlerts);
    setAlertError(writeAlerts(nextAlerts, !cloudUserRef.current));
  }

  function toggleFlightWatch(flight: AviationFlight) {
    const savedFlight = createFlightWatchlistEntry(flight);
    const isSaved = watchlist.some(
      (entry) => entry.kind === "flight" && entry.id === savedFlight.id
    );
    const nextWatchlist = isSaved
      ? watchlist.filter(
          (entry) => entry.kind !== "flight" || entry.id !== savedFlight.id
        )
      : [savedFlight, ...watchlist];

    persistWatchlist(nextWatchlist);
  }

  function toggleAircraftWatch(plane: Aircraft) {
    const isSaved = watchlist.some(
      (entry) => entry.kind === "aircraft" && entry.id === plane.icao24
    );
    const nextWatchlist = isSaved
      ? watchlist.filter(
          (entry) => entry.kind !== "aircraft" || entry.id !== plane.icao24
        )
      : [
          {
            kind: "aircraft" as const,
            id: plane.icao24,
            label: plane.callsign || plane.icao24,
            country: plane.country || "Unavailable",
          },
          ...watchlist,
        ];

    persistWatchlist(nextWatchlist);
  }

  function removeWatchlistEntry(entry: WatchlistEntry) {
    persistWatchlist(
      watchlist.filter(
        (saved) => saved.kind !== entry.kind || saved.id !== entry.id
      )
    );
    if (entry.kind === "flight" && selectedFlightKey === entry.id) {
      setSelectedFlightKey(null);
    }
    if (entry.kind === "aircraft" && selectedAircraftId === entry.id) {
      setSelectedAircraftId(null);
    }
  }

  function openWatchlistEntry(entry: WatchlistEntry) {
    if (entry.kind === "flight") {
      setSelectedFlightKey(entry.id);
      const liveFlight = flights.find((flight) => getFlightKey(flight) === entry.id);
      const matchedAircraft = liveFlight
        ? aircraft.find(
            (plane) =>
              normalizeCallsign(plane.callsign) ===
              normalizeCallsign(liveFlight.flight?.icao)
          )
        : null;
      setSelectedAircraftId(matchedAircraft?.icao24 ?? null);
      return;
    }

    setSelectedAircraftId(entry.id);
    const liveAircraft = aircraft.find((plane) => plane.icao24 === entry.id);
    const matchedFlight = liveAircraft
      ? flights.find(
          (flight) =>
            normalizeCallsign(flight.flight?.icao) ===
            normalizeCallsign(liveAircraft.callsign)
        )
      : null;
    setSelectedFlightKey(matchedFlight ? getFlightKey(matchedFlight) : null);
  }

  function openAlertEntity(alert: WatchlistAlert) {
    const savedEntry = watchlist.find(
      (entry) => entry.kind === alert.entityKind && entry.id === alert.entityId
    );
    if (savedEntry) {
      openWatchlistEntry(savedEntry);
      return;
    }

    if (alert.entityKind === "flight") {
      const liveFlight = flights.find((flight) => getFlightKey(flight) === alert.entityId);
      if (liveFlight) selectFlight(liveFlight);
      return;
    }

    const liveAircraft = aircraft.find((plane) => plane.icao24 === alert.entityId);
    if (liveAircraft) selectAircraft(liveAircraft);
  }

  if (!dashboardReady) {
    return (
      <main className="page-shell">
        <div className="mx-auto max-w-7xl">
          <div className="aviation-panel p-8 text-center">
            <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-slate-200 border-t-[var(--color-aviation-sky)]" />
            <p className="mt-4 text-sm text-slate-600">Loading your saved dashboard...</p>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="page-shell">
      <div className="mx-auto max-w-7xl">
        <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="eyebrow">Network overview</p>
            <h1 className="page-title mt-2">Operations center</h1>
            <p className="page-copy mt-3 max-w-xl">
              Live aircraft positions and flight activity from connected aviation services. Updates automatically every five minutes while this tab is visible.
            </p>
          </div>
          <button
            type="button"
            className="secondary-button inline-flex items-center justify-center gap-2"
            onClick={refreshData}
            disabled={loading}
          >
            <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
            Refresh data
          </button>
        </header>

        <DashboardAccountPanel
          enabled={neonClient !== null}
          email={cloudUser?.email ?? null}
          status={cloudStatusLabel}
          busy={cloudBusy || cloudStatus === "loading" || cloudStatus === "saving"}
          error={cloudError}
          onAuthenticate={handleAuthenticate}
          onSignOut={handleSignOut}
          onRetry={retryCloudSync}
        />

        <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Metric
            title="Live aircraft"
            value={loading && aircraft.length === 0 ? "…" : aircraft.length.toLocaleString()}
            copy="OpenSky positions received"
            icon={<Plane />}
          />
          <Metric
            title="Flight records"
            value={loading && flights.length === 0 ? "…" : flights.length.toLocaleString()}
            copy="AviationStack records received"
            icon={<Radio />}
          />
          <Metric
            title="Countries"
            value={loading && aircraft.length === 0 ? "…" : countries.toLocaleString()}
            copy="Aircraft origin countries"
            icon={<Globe2 />}
          />
          <Metric
            title="Service status"
            value={loading ? "Updating" : online ? "Available" : "Partial"}
            copy={online ? "All connected sources responded" : "Check source status below"}
            icon={<Activity />}
          />
        </div>

        <ProviderHealth />

        <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(320px,0.8fr)]">
          <section className="aviation-panel overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
              <div>
                <div className="flex items-center gap-2">
                  <Waypoints size={18} className="text-[var(--color-aviation-sky)]" />
                  <h2 className="font-extrabold text-[var(--color-aviation-midnight)]">
                    Live airspace
                  </h2>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Select an aircraft; watched aircraft show observed position trails
                </p>
              </div>
              <span className="inline-flex items-center gap-2 rounded-full bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-800">
                <span className="h-2 w-2 rounded-full bg-sky-500" />
                {mapAircraft.length === filteredAircraft.length
                  ? `${filteredAircraft.length.toLocaleString()} matching`
                  : `Showing ${mapAircraft.length} of ${filteredAircraft.length.toLocaleString()} matches`}
              </span>
            </div>
            <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
              <label className="block">
                <span className="mb-1.5 block text-xs font-bold text-slate-600">
                  Search callsign or ICAO24
                </span>
                <input
                  type="search"
                  value={aircraftSearch}
                  onChange={(event) => setAircraftSearch(event.target.value)}
                  placeholder="e.g. UAL123 or 4ca123"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition focus:border-sky-400 focus:ring-2 focus:ring-sky-100"
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-bold text-slate-600">Country</span>
                <select
                  value={countryFilter}
                  onChange={(event) => setCountryFilter(event.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition focus:border-sky-400 focus:ring-2 focus:ring-sky-100"
                >
                  <option value="all">All countries</option>
                  {availableCountries.map((country) => (
                    <option key={country} value={country}>{country}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-bold text-slate-600">
                  Altitude (meters)
                </span>
                <select
                  value={altitudeFilter}
                  onChange={(event) => setAltitudeFilter(event.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition focus:border-sky-400 focus:ring-2 focus:ring-sky-100"
                >
                  <option value="all">Any altitude</option>
                  <option value="below-3000">Below 3,000 m</option>
                  <option value="3000-10000">3,000–10,000 m</option>
                  <option value="above-10000">Above 10,000 m</option>
                  <option value="unknown">Unavailable</option>
                </select>
              </label>
              <button
                type="button"
                onClick={() => {
                  setAircraftSearch("");
                  setCountryFilter("all");
                  setAltitudeFilter("all");
                }}
                disabled={!hasAircraftFilters}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Clear filters
              </button>
            </div>
            {searchTerm && filteredAircraft.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
                <span className="mr-1 text-xs font-bold text-slate-500">Search matches</span>
                {filteredAircraft.slice(0, 5).map((plane) => (
                  <button
                    key={plane.icao24}
                    type="button"
                    onClick={() => selectAircraft(plane)}
                    className="rounded-full bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-800 transition hover:bg-sky-100"
                  >
                    {plane.callsign || plane.icao24} · {plane.icao24}
                  </button>
                ))}
                {filteredAircraft.length > 5 && (
                  <span className="text-xs text-slate-500">
                    Refine search to narrow {filteredAircraft.length.toLocaleString()} matches
                  </span>
                )}
              </div>
            )}
            {filteredAircraft.length === 0 && !loading && (
              <p className="border-b border-slate-100 px-5 py-4 text-sm text-slate-500">
                No aircraft match these search and filter settings.
              </p>
            )}
            {aircraftError && (
              <div className="border-b border-amber-100 bg-amber-50 px-5 py-3 text-sm text-amber-800">
                Map data unavailable: {aircraftError}
              </div>
            )}
            <div className="h-[360px] sm:h-[480px]">
              <MapContainer
                center={[20, 0]}
                zoom={2}
                scrollWheelZoom
                className="h-full w-full"
              >
                <TileLayer
                  attribution="&copy; OpenStreetMap contributors"
                  url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                />
                <FocusAircraft
                  aircraft={selectedAircraftInResults ? selectedAircraft : null}
                />
                {displayedAircraftTrail.length > 1 && (
                  <Polyline
                    positions={displayedAircraftTrail.map(
                      (point) => [point.latitude, point.longitude] as [number, number]
                    )}
                    pathOptions={{
                      color: "var(--color-aviation-sky)",
                      weight: 3,
                      opacity: 0.8,
                    }}
                  />
                )}
                {displayedAircraftTrail.map((point, index) => (
                  <CircleMarker
                    key={`${point.observedAt}-${index}`}
                    center={[point.latitude, point.longitude]}
                    radius={index === displayedAircraftTrail.length - 1 ? 5 : 3}
                    pathOptions={{
                      color: "#0284c7",
                      fillColor: "#38bdf8",
                      fillOpacity: 0.9,
                    }}
                  >
                    <Popup>
                      <strong>Observed position {index + 1}</strong>
                      <br />
                      {new Date(point.observedAt).toLocaleString()}
                    </Popup>
                  </CircleMarker>
                ))}
                {mapAircraft.map((plane) => (
                  <Marker
                    key={plane.icao24}
                    position={[plane.latitude, plane.longitude]}
                    icon={aircraftIcon}
                    alt={`Select aircraft ${plane.callsign || plane.icao24}`}
                    eventHandlers={{ click: () => selectAircraft(plane) }}
                  >
                    <Popup>
                      <strong>{plane.callsign || "Unknown aircraft"}</strong>
                      <br />
                      ICAO24: {plane.icao24}
                    </Popup>
                  </Marker>
                ))}
              </MapContainer>
            </div>
          </section>

          <aside className="space-y-5">
            <section className="aviation-panel p-5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-extrabold text-[var(--color-aviation-midnight)]">
                  Selected flight
                </h2>
                <Clock3 size={17} className="text-slate-400" />
              </div>
              {selectedFlight ? (
                <>
                  <FlightDetails flight={selectedFlight} />
                  <button
                    type="button"
                    aria-pressed={selectedFlightIsSaved}
                    onClick={() => toggleFlightWatch(selectedFlight)}
                    className="secondary-button mt-4 inline-flex w-full items-center justify-center gap-2 py-2.5 text-sm"
                  >
                    <Bookmark size={16} />
                    {selectedFlightIsSaved ? "Remove from watchlist" : "Save flight"}
                  </button>
                </>
              ) : savedSelectedFlight ? (
                <>
                  <SavedFlightDetails entry={savedSelectedFlight} />
                  <button
                    type="button"
                    onClick={() => removeWatchlistEntry(savedSelectedFlight)}
                    className="secondary-button mt-4 inline-flex w-full items-center justify-center gap-2 py-2.5 text-sm"
                  >
                    <Trash2 size={16} />
                    Remove from watchlist
                  </button>
                </>
              ) : (
                <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm leading-6 text-slate-500">
                  Choose a flight below to see its route, schedule, and reported status.
                </p>
              )}
            </section>

            <section className="aviation-panel p-5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-extrabold text-[var(--color-aviation-midnight)]">
                  Selected aircraft
                </h2>
                <Plane size={17} className="text-[var(--color-aviation-sky)]" />
              </div>
              {selectedAircraft ? (
                <>
                  <AircraftDetails aircraft={selectedAircraft} />
                  <button
                    type="button"
                    aria-pressed={selectedAircraftIsSaved}
                    onClick={() => toggleAircraftWatch(selectedAircraft)}
                    className="secondary-button mt-4 inline-flex w-full items-center justify-center gap-2 py-2.5 text-sm"
                  >
                    <Bookmark size={16} />
                    {selectedAircraftIsSaved ? "Remove from watchlist" : "Save aircraft"}
                  </button>
                </>
              ) : savedSelectedAircraft ? (
                <>
                  <SavedAircraftDetails entry={savedSelectedAircraft} />
                  <button
                    type="button"
                    onClick={() => removeWatchlistEntry(savedSelectedAircraft)}
                    className="secondary-button mt-4 inline-flex w-full items-center justify-center gap-2 py-2.5 text-sm"
                  >
                    <Trash2 size={16} />
                    Remove from watchlist
                  </button>
                </>
              ) : (
                <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm leading-6 text-slate-500">
                  Select a marker on the map. Route details appear when a matching flight record is available.
                </p>
              )}
              {selectedAircraftIsSaved && (
                <p className="mt-3 rounded-xl bg-sky-50 px-4 py-3 text-xs leading-5 text-sky-900">
                  {selectedAircraftTrail.length > 0
                    ? `${selectedAircraftTrail.length} of ${MAX_AIRCRAFT_TRAIL_POINTS} observed positions are stored. History builds while this dashboard is open.`
                    : "No trail positions recorded yet. History builds on successful refreshes while this dashboard is open."}
                </p>
              )}
            </section>
          </aside>
        </div>

        <section className="aviation-panel mt-5 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
            <div>
              <h2 className="flex items-center gap-2 font-extrabold text-[var(--color-aviation-midnight)]">
                <Bell size={17} className="text-[var(--color-aviation-sky)]" />
                Watchlist alerts
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Flight status and 5+ minute departure changes, plus aircraft missing from two consecutive successful OpenSky refreshes.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="rounded-full bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800">
                {alerts.length} alerts
              </span>
              <button
                type="button"
                onClick={() => persistAlerts([])}
                disabled={alerts.length === 0}
                className="text-xs font-bold text-slate-500 transition hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Clear alerts
              </button>
            </div>
          </div>

          {(alertError || snapshotError || aircraftSnapshotError || aircraftTrailError) && (
            <p className="border-b border-amber-100 bg-amber-50 px-5 py-3 text-sm text-amber-800" role="alert">
              {[alertError, snapshotError, aircraftSnapshotError, aircraftTrailError]
                .filter(Boolean)
                .join(" ")}
            </p>
          )}
          {alerts.length > 0 ? (
            <div className="divide-y divide-slate-100">
              {alerts.map((alert) => {
                const canOpen =
                  watchlist.some(
                    (entry) => entry.kind === alert.entityKind && entry.id === alert.entityId
                  ) ||
                  (alert.entityKind === "flight"
                    ? flights.some((flight) => getFlightKey(flight) === alert.entityId)
                    : aircraft.some((plane) => plane.icao24 === alert.entityId));
                return (
                  <article
                    key={alert.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        {alert.entityKind === "aircraft" ? (
                          <Plane size={14} className="shrink-0 text-[var(--color-aviation-sky)]" />
                        ) : (
                          <Radio size={14} className="shrink-0 text-[var(--color-aviation-sky)]" />
                        )}
                        <p className="truncate text-sm font-bold text-[var(--color-aviation-midnight)]">
                          {alert.entityLabel}
                        </p>
                        <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-500">
                          {alert.entityKind}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-slate-600">{alert.message}</p>
                      <time
                        dateTime={alert.createdAt}
                        className="mt-1 block text-xs text-slate-400"
                      >
                        {new Date(alert.createdAt).toLocaleString()}
                      </time>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openAlertEntity(alert)}
                        disabled={!canOpen}
                        className="rounded-lg px-3 py-2 text-xs font-bold text-[var(--color-aviation-sky)] transition hover:bg-sky-50 disabled:cursor-not-allowed disabled:text-slate-400"
                      >
                        Open {alert.entityKind}
                      </button>
                      <button
                        type="button"
                        aria-label={`Dismiss alert for ${alert.entityLabel}`}
                        onClick={() =>
                          persistAlerts(alertsRef.current.filter((item) => item.id !== alert.id))
                        }
                        className="rounded-lg p-2 text-slate-400 transition hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <p className="px-5 py-6 text-sm text-slate-500">
              No changes detected yet. Save flights or aircraft and refresh the feeds to monitor updates.
            </p>
          )}
        </section>

        <section className="aviation-panel mt-5 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
            <div>
              <h2 className="font-extrabold text-[var(--color-aviation-midnight)]">
                Flight activity
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Select a record to show its route and status
              </p>
            </div>
            <span className="text-xs font-semibold text-slate-500">
              {formatUpdatedAt(flightsUpdated)}
            </span>
          </div>

          {flightError && (
            <div className="border-b border-amber-100 bg-amber-50 px-5 py-3 text-sm text-amber-800">
              Flight feed unavailable: {flightError}
            </div>
          )}
          {flights.length > 0 ? (
            <div className="divide-y divide-slate-100">
              {flights.slice(0, 8).map((flight, index) => {
                const key = getFlightKey(flight);
                const selected = key === selectedFlightKey;
                const flightId = flight.flight?.iata || flight.flight?.icao || "Flight details";
                const departure = flight.departure?.iata || flight.departure?.airport || "Unknown";
                const arrival = flight.arrival?.iata || flight.arrival?.airport || "Unknown";

                return (
                  <button
                    key={`${key}-${index}`}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => selectFlight(flight)}
                    className={`grid w-full gap-2 px-5 py-4 text-left transition hover:bg-sky-50 sm:grid-cols-[1fr_1.4fr_1fr] sm:items-center sm:px-6 ${
                      selected ? "bg-sky-50/80" : "bg-white"
                    }`}
                  >
                    <span>
                      <span className="block font-bold text-[var(--color-aviation-sky)]">
                        {flightId}
                      </span>
                      <span className="mt-1 block text-xs text-slate-500">
                        {flight.airline?.name || "Airline unavailable"}
                      </span>
                    </span>
                    <span className="text-sm text-slate-700">
                      {departure} <span className="text-slate-400">→</span> {arrival}
                    </span>
                    <span className="justify-self-start rounded-full bg-[var(--color-aviation-amber)]/15 px-2.5 py-1 text-xs font-bold capitalize text-[var(--color-aviation-amber-dark)] sm:justify-self-end">
                      {flight.flight_status || "Status unavailable"}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="px-5 py-6 text-sm text-slate-500">
              {loading ? "Loading flight activity…" : "No flight records are currently available."}
            </p>
          )}
        </section>

        <section className="aviation-panel mt-5 overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
            <div>
              <h2 className="font-extrabold text-[var(--color-aviation-midnight)]">Watchlist</h2>
              <p className="mt-1 text-xs text-slate-500">
                Saved flights and aircraft are kept in this browser
              </p>
            </div>
            <span className="rounded-full bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-800">
              {watchlist.length} saved
            </span>
          </div>

          {watchlistError && (
            <p className="border-b border-amber-100 bg-amber-50 px-5 py-3 text-sm text-amber-800" role="alert">
              {watchlistError}
            </p>
          )}
          {watchlist.length > 0 ? (
            <div className="grid gap-3 p-4 sm:grid-cols-2">
              {watchlist.map((entry) => (
                <div
                  key={`${entry.kind}-${entry.id}`}
                  className="flex min-w-0 items-center gap-2 rounded-xl border border-slate-100 bg-white p-3"
                >
                  <button
                    type="button"
                    onClick={() => openWatchlistEntry(entry)}
                    className="flex min-w-0 flex-1 items-start gap-3 text-left"
                  >
                    <span className="mt-0.5 rounded-lg bg-sky-50 p-2 text-sky-700">
                      {entry.kind === "flight" ? <Radio size={16} /> : <Plane size={16} />}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold text-[var(--color-aviation-midnight)]">
                        {entry.label}
                      </span>
                      <span className="mt-1 block truncate text-xs text-slate-500">
                        {entry.kind === "flight"
                          ? `${entry.airline} · ${entry.route}`
                          : `${entry.id} · ${entry.country}`}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${entry.label} from watchlist`}
                    onClick={() => removeWatchlistEntry(entry)}
                    className="rounded-lg p-2 text-slate-400 transition hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="px-5 py-6 text-sm text-slate-500">
              No saved items yet. Select a flight or aircraft, then save it here for quick access.
            </p>
          )}
        </section>

        <p className="mt-4 text-xs text-slate-500">
          Aircraft positions come from OpenSky; flight routes and statuses come from AviationStack.
          Positions and flight records may not correspond one-to-one.
        </p>
      </div>
    </main>
  );
}

function FlightDetails({ flight }: { flight: AviationFlight }) {
  return (
    <div className="mt-4">
      <p className="text-2xl font-extrabold text-[var(--color-aviation-sky)]">
        {getFlightLabel(flight)}
      </p>
      <p className="mt-1 text-sm text-slate-500">{flight.airline?.name || "Airline unavailable"}</p>
      <div className="mt-4 space-y-3 border-t border-slate-100 pt-4 text-sm">
        <Detail label="Route" value={getFlightRoute(flight)} />
        <Detail
          label="Scheduled departure"
          value={formatScheduledDeparture(flight.departure?.scheduled || "")}
        />
        <Detail label="Status" value={flight.flight_status || "Unavailable"} />
      </div>
    </div>
  );
}

function SavedFlightDetails({ entry }: { entry: WatchlistFlight }) {
  return (
    <div className="mt-4">
      <p className="text-2xl font-extrabold text-[var(--color-aviation-sky)]">{entry.label}</p>
      <p className="mt-1 text-sm text-slate-500">{entry.airline}</p>
      <div className="mt-4 space-y-3 border-t border-slate-100 pt-4 text-sm">
        <Detail label="Route" value={entry.route} />
        <Detail
          label="Scheduled departure"
          value={formatScheduledDeparture(entry.scheduledDeparture)}
        />
        <Detail label="Status when saved" value={entry.status} />
      </div>
      <p className="mt-4 text-xs leading-5 text-slate-500">
        Saved snapshot; this flight is not in the latest provider feed.
      </p>
    </div>
  );
}

function AircraftDetails({ aircraft }: { aircraft: Aircraft }) {
  return (
    <div className="mt-4">
      <p className="text-2xl font-extrabold text-[var(--color-aviation-sky)]">
        {aircraft.callsign || "Unknown callsign"}
      </p>
      <div className="mt-4 space-y-3 border-t border-slate-100 pt-4 text-sm">
        <Detail label="ICAO24" value={aircraft.icao24} />
        <Detail label="Country" value={aircraft.country || "Unavailable"} />
        <Detail
          label="Altitude"
          value={aircraft.altitude == null ? "Unavailable" : `${Math.round(aircraft.altitude)} m`}
        />
        <Detail
          label="Ground speed"
          value={
            aircraft.velocity == null
              ? "Unavailable"
              : `${Math.round(aircraft.velocity * 3.6)} km/h`
          }
        />
        <Detail
          label="Heading"
          value={aircraft.heading == null ? "Unavailable" : `${Math.round(aircraft.heading)}°`}
        />
      </div>
    </div>
  );
}

function SavedAircraftDetails({ entry }: { entry: WatchlistAircraft }) {
  return (
    <div className="mt-4">
      <p className="text-2xl font-extrabold text-[var(--color-aviation-sky)]">{entry.label}</p>
      <div className="mt-4 space-y-3 border-t border-slate-100 pt-4 text-sm">
        <Detail label="ICAO24" value={entry.id} />
        <Detail label="Country when saved" value={entry.country} />
      </div>
      <p className="mt-4 text-xs leading-5 text-slate-500">
        This aircraft is not in the latest OpenSky position response.
      </p>
    </div>
  );
}

type ProviderStatus = {
  status: "checking" | "operational" | "unavailable" | "authentication" | "rate-limited";
  updatedAt: string;
};

function ProviderHealth() {
  const [statuses, setStatuses] = useState<Record<string, ProviderStatus> | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function loadHealth() {
      try {
        const response = await apiClient.get("/api/health/providers", {
          timeout: 40_000,
        });
        if (active) {
          setStatuses(response.data);
          setError("");
        }
      } catch {
        if (active) {
          setStatuses(null);
          setError("Provider health endpoint unavailable.");
        }
      }
    }

    void loadHealth();
    const intervalId = window.setInterval(() => void loadHealth(), 60 * 1000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, []);

  const providers = [
    ["OpenSky", "opensky"],
    ["AviationStack", "aviationstack"],
    ["OpenWeather", "openweather"],
    ["Aviation AI", "aviationai"],
  ] as const;

  return (
    <section className="mt-4 aviation-panel p-4 sm:p-5" aria-label="API health indicators">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="eyebrow">API health</p>
          <h2 className="mt-1 font-extrabold text-[var(--color-aviation-midnight)]">Provider status</h2>
        </div>
        {statuses && (
          <span className="text-xs text-slate-500">
            Checked {new Date(statuses.opensky?.updatedAt).toLocaleTimeString()}
          </span>
        )}
      </div>
      {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
      <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {providers.map(([label, key]) => {
          const status = statuses?.[key];
          const operational = status?.status === "operational";
          const dotClass = operational
            ? "bg-emerald-500"
            : status?.status === "checking"
              ? "bg-sky-400"
              : "bg-amber-500";
          const text = status?.status
            ? status.status.replace("-", " ")
            : "Loading";
          return (
            <div key={key} className="flex items-center justify-between rounded-xl border border-slate-100 bg-white/70 px-3 py-3">
              <span className="text-sm font-bold text-slate-700">{label}</span>
              <span className="flex items-center gap-2 text-xs font-bold capitalize text-slate-500">
                <span className={`h-2 w-2 rounded-full ${dotClass}`} />
                {text}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="text-slate-500">{label}</span>
      <span className="text-right font-semibold text-slate-700">{value}</span>
    </div>
  );
}

function Metric({
  title,
  value,
  copy,
  icon,
}: {
  title: string;
  value: string;
  copy: string;
  icon: ReactNode;
}) {
  return (
    <section className="aviation-panel p-5">
      <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--color-aviation-amber)]/10 text-[var(--color-aviation-amber-dark)]">
        {icon}
      </span>
      <p className="mt-5 text-sm font-bold text-slate-600">{title}</p>
      <p className="mt-1 text-3xl font-extrabold tracking-tight text-[var(--color-aviation-midnight)]">
        {value}
      </p>
      <p className="mt-2 text-sm leading-5 text-slate-500">{copy}</p>
    </section>
  );
}
