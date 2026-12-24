import apiClient from "./apiClient";

export async function getLiveFlights() {
  const response = await apiClient.get("/api/aviationstack/flights", {
    params: { limit: 20 },
  });
  return response.data;
}

export async function getFlightByNumber(flightNumber: string) {
  const response = await apiClient.get("/api/aviationstack/flights", {
    params: {
      flight_number: flightNumber,
      limit: 1,
    },
  });
  return response.data;
}