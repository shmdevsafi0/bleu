import { fetchOfflineData } from "./cacheApi";
import { idbGet, idbGetAll, idbPut, idbReplaceAll, STORES } from "./db";

export interface CachedMember {
  id: string;
  generated_id: string;
  first_name: string | null;
  last_name: string | null;
  gender: string | null;
}

const LAST_MEMBERS_SYNC_KEY = "members_last_synced_at";

export async function downloadMembersForOffline(): Promise<{ count: number; error: string | null }> {
  try {
    const members = await fetchOfflineData<CachedMember[]>("/members");
    await idbReplaceAll(STORES.members, members ?? []);
    await idbPut(STORES.meta, {
      key: LAST_MEMBERS_SYNC_KEY,
      value: new Date().toISOString(),
    });
    return { count: members?.length ?? 0, error: null };
  } catch (error) {
    return {
      count: 0,
      error: error instanceof Error ? error.message : "Erreur inconnue",
    };
  }
}

export async function getCachedMembers(): Promise<CachedMember[]> {
  return idbGetAll<CachedMember>(STORES.members);
}

export async function getMembersLastSyncedAt(): Promise<Date | null> {
  const meta = await idbGet<{ key: string; value: string }>(STORES.meta, LAST_MEMBERS_SYNC_KEY);
  if (!meta?.value) return null;
  const date = new Date(meta.value);
  return Number.isNaN(date.getTime()) ? null : date;
}
