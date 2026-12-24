import axios from "axios";
import apiClient from "./apiClient";

export type AIChatMessage = {
  role: "user" | "assistant";
  content: string;
};

type AIChatResponse = {
  reply: string;
  model: string;
};

export async function sendAIChatMessage(
  messages: AIChatMessage[]
): Promise<AIChatResponse> {
  try {
    const response = await apiClient.post<AIChatResponse>(
      "/api/ai/chat",
      { messages },
      { timeout: 35000 }
    );

    if (
      typeof response.data?.reply !== "string" ||
      response.data.reply.trim().length === 0
    ) {
      throw new Error("The AI service returned an invalid response.");
    }

    return response.data;
  } catch (error) {
    if (axios.isAxiosError<{ error?: string }>(error)) {
      if (error.response?.data?.error) {
        throw new Error(error.response.data.error, { cause: error });
      }

      if (error.code === "ECONNABORTED") {
        throw new Error(
          "The AI service took too long to respond. Please try again.",
          { cause: error }
        );
      }

      if (!error.response || error.response.status === 502) {
        throw new Error(
          "Unable to reach the AeroVision API. Check that the backend is running.",
          { cause: error }
        );
      }
    }

    throw new Error(
      error instanceof Error
        ? error.message
        : "The AI service request failed. Please try again.",
      { cause: error }
    );
  }
}
