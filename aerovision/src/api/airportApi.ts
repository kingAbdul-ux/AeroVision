import apiClient from "./apiClient";

export async function getAirportByIata(iata: string) {
  const response = await apiClient.get(
    `/api/airports/iata/${encodeURIComponent(iata)}`
  );
  return response.data;
}

export async function searchAirports(term: string) {
  const response = await apiClient.get("/api/airports/search", {
    params: { q: term },
  });
  return response.data;
}

export async function getFeaturedAirports() {
  const response = await apiClient.get("/api/airports/featured");
  return response.data;
}