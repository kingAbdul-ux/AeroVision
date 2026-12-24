import apiClient from "./apiClient";

export async function getAircraftStates() {
  const response = await apiClient.get("/api/opensky/states");

  return response.data;
}