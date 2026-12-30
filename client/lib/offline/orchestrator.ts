import { downloadReportsForOffline, getReportsLastSyncedAt } from "./reportsCache";
import { downloadMembersForOffline, getMembersLastSyncedAt } from "./membersCache";

const REFRESH_IF_OLDER_THAN_MS = 60 * 60 * 1000; // 1 heure

export interface InitialSyncResult {
  reports: { count: number; error: string | null };
  members: { count: number; error: string | null };
}

export async function runInitialSync(): Promise<InitialSyncResult> {
  const [reports, members] = await Promise.all([
    downloadReportsForOffline(),
    downloadMembersForOffline(),
  ]);
  return { reports, members };
}

export interface ReconnectSyncResult {
  reportsRefreshed: boolean;
  membersRefreshed: boolean;
}

export async function runReconnectSync(): Promise<ReconnectSyncResult> {
  const [reportsLastSynced, membersLastSynced] = await Promise.all([
    getReportsLastSyncedAt(),
    getMembersLastSyncedAt(),
  ]);
  const isReportCacheStale = !reportsLastSynced || Date.now() - reportsLastSynced.getTime() > REFRESH_IF_OLDER_THAN_MS;
  const isMemberCacheStale = !membersLastSynced || Date.now() - membersLastSynced.getTime() > REFRESH_IF_OLDER_THAN_MS;
  const [reports, members] = await Promise.all([
    isReportCacheStale ? downloadReportsForOffline() : Promise.resolve(null),
    isMemberCacheStale ? downloadMembersForOffline() : Promise.resolve(null),
  ]);
  return {
    reportsRefreshed: Boolean(reports && !reports.error),
    membersRefreshed: Boolean(members && !members.error),
  };
}
