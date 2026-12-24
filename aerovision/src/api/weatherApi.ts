import apiClient from "./apiClient";

export async function getCurrentWeather(
  latitude: number,
  longitude: number
) {
  const response = await apiClient.get(
    "/api/weather/current",
    {
      params: {
        lat: latitude,
        lon: longitude,
      },
    }
  );

  if (response.data?.cod && response.data.cod !== 200) {
    throw new Error(
      response.data.message ||
        "OpenWeather request failed."
    );
  }

  return response.data;
}