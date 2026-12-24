import { neonClient } from "./neonClient";

const TABLE_NAME = "aerovision_dashboard_state";

function getClient() {
  if (!neonClient) {
    throw new Error("Cloud sync is not configured for this installation.");
  }
  return neonClient;
}

export async function loadDashboardState(): Promise<unknown | null> {
  const { data, error } = await getClient()
    .from(TABLE_NAME)
    .select("payload")
    .limit(1);

  if (error) {
    throw new Error(`Could not load cloud-saved dashboard data: ${error.message}`);
  }

  if (!Array.isArray(data)) {
    throw new Error("Cloud-saved dashboard data had an unexpected response.");
  }

  if (data.length === 0) return null;

  const row: unknown = data[0];
  if (typeof row !== "object" || row === null || !("payload" in row)) {
    throw new Error("Cloud-saved dashboard data had an unexpected shape.");
  }

  return row.payload;
}

export async function saveDashboardState(
  userId: string,
  payload: unknown
): Promise<void> {
  const { error } = await getClient()
    .from(TABLE_NAME)
    .upsert(
      {
        user_id: userId,
        payload,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" }
    );

  if (error) {
    throw new Error(`Could not save dashboard data to the cloud: ${error.message}`);
  }
}
