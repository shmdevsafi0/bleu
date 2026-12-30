import { API_BASE_URL } from "../apiConfig";
import { fetchData } from "../api";
import { fetchWithRetry } from "../network";
import { getFieldAccessToken, getStoredChefToken, isJwtStillValid } from "../sessionStore";

export async function fetchOfflineData<T>(path: string): Promise<T> {
  const chefToken = await getStoredChefToken();
  if (chefToken && isJwtStillValid(chefToken)) return fetchData<T>(path);

  const fieldToken = await getFieldAccessToken();
  if (!fieldToken || !isJwtStillValid(fieldToken)) return fetchData<T>(path);

  const response = await fetchWithRetry(
    `${API_BASE_URL}/api/offline/cache${path}`,
    { headers: { Authorization: `Bearer ${fieldToken}` } },
    { attempts: 3, timeoutMs: 20_000 },
  );
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error || "تعذّر تحميل البيانات.");
  return body?.data as T;
}
