import axios from "axios";

const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");

const apiClient = axios.create({
  baseURL: apiBaseUrl || undefined,
  timeout: 10000,
  headers: {
    "Content-Type": "application/json",
  },
});

export default apiClient;