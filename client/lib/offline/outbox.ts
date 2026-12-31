/**
 * File d'attente hors ligne persistante (IndexedDB).
 *
 * Les PDF et images générés sont archivés ici avant leur envoi au serveur.
 *
 * Garanties :
 *  - persistance avant toute tentative réseau : fermer l'onglet ne perd rien ;
 *  - clé d'idempotence stable (UUID généré à la création) : un rejeu après
 *    coupure ne crée pas de doublon ;
 *  - backoff exponentiel + jitter ;
 *  - un élément définitivement refusé (4xx) sort de la boucle et reste
 *    visible en erreur, sans blocage des suivants.
 */
import { idbDelete, idbGetAll, idbPut, STORES } from "./db";
import { API_BASE_URL } from "../apiConfig";
import { getFieldAccessToken, getStoredChefToken, isJwtStillValid } from "../sessionStore";
import { backoffDelay, fetchWithTimeout, NetworkError } from "../network";
import type { DocumentContent } from "../documentRenderer";

export const OUTBOX_EVENT = "qada:outbox-changed";
export interface DocumentOutboxPayload {
  template_type: string;
  name: string;
  content: DocumentContent;
  pdf: string;
}

export interface ArtifactOutboxPayload {
  template_type: "membership-form" | "membership-card" | "member-card-batch";
  name: string;
  content_type: "application/pdf" | "image/png";
  data: string;
}

interface OutboxItemBase {
  id: string;
  created_at: string;
  attempts: number;
  next_attempt_at: number;
  failed: boolean;
  synced_at?: string;
  last_error?: string;
}

export type OutboxItem = OutboxItemBase & (
  | { kind: "document"; payload: DocumentOutboxPayload }
  | { kind: "artifact"; payload: ArtifactOutboxPayload }
);

export interface OutboxStats {
  pending: number;
  failed: number;
}

function notify(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(OUTBOX_EVENT));
  }
}

export async function enqueueDocument(payload: DocumentOutboxPayload, id: string): Promise<void> {
  const item: OutboxItem = {
    id,
    kind: "document",
    created_at: new Date().toISOString(),
    attempts: 0,
    next_attempt_at: Date.now(),
    failed: false,
    payload,
  };
  await idbPut(STORES.outbox, item);
  notify();
}

export async function enqueueArtifact(payload: ArtifactOutboxPayload, id: string): Promise<void> {
  await idbPut(STORES.outbox, {
    id,
    kind: "artifact",
    created_at: new Date().toISOString(),
    attempts: 0,
    next_attempt_at: Date.now(),
    failed: false,
    payload,
  } satisfies OutboxItem);
  notify();
}

export async function getOutboxItem(id: string): Promise<OutboxItem | undefined> {
  try {
    return (await idbGetAll<OutboxItem>(STORES.outbox)).find((item) => item.id === id);
  } catch {
    return undefined;
  }
}

export async function deleteOutboxItem(id: string): Promise<void> {
  await idbDelete(STORES.outbox, id);
  notify();
}

export async function getOutboxItems(): Promise<OutboxItem[]> {
  try {
    const items = await idbGetAll<OutboxItem>(STORES.outbox);
    return items.sort((a, b) => a.created_at.localeCompare(b.created_at));
  } catch {
    return [];
  }
}

export async function getOutboxStats(): Promise<OutboxStats> {
  const items = await getOutboxItems();
  return {
    pending: items.filter((item) => !item.failed && !item.synced_at).length,
    failed: items.filter((item) => item.failed).length,
  };
}

async function getSyncAuthorization(): Promise<Record<string, string> | null> {
  const chefToken = await getStoredChefToken();
  if (chefToken && isJwtStillValid(chefToken)) return { Authorization: `Bearer ${chefToken}` };
  const fieldToken = await getFieldAccessToken();
  if (fieldToken && isJwtStillValid(fieldToken)) return { Authorization: `Bearer ${fieldToken}` };
  return null;
}

async function sendDocument(item: OutboxItem): Promise<"sent" | "retry" | "drop"> {
  const authorization = await getSyncAuthorization();
  if (!authorization) return "retry";

  let response: Response;
  try {
    const isArtifact = item.kind === "artifact";
    response = await fetchWithTimeout(
      isArtifact ? `${API_BASE_URL}/api/documents/artifacts` : `${API_BASE_URL}/api/documents`,
      {
        method: "POST",
        headers: {
          ...authorization,
          "Content-Type": "application/json",
          "Idempotency-Key": item.id,
        },
        body: JSON.stringify(isArtifact
          ? { ...item.payload, client_op_id: item.id }
          : { ...item.payload, client_op_id: item.id }),
      },
      60_000,
    );
  } catch (error) {
    // Réseau absent ou serveur muet : on réessaiera plus tard.
    return error instanceof NetworkError ? "retry" : "retry";
  }

  if (response.ok) return "sent";

  if (response.status === 401 || response.status === 403) return "retry";
  // 429/5xx : réessai ultérieur. 4xx métier : contenu invalide, abandon.
  if (response.status === 429 || response.status >= 500) return "retry";
  return "drop";
}

let flushing = false;

/** Rejoue les éléments dus. Idempotent : peut être appelé plusieurs fois. */
export async function flushOutbox(): Promise<OutboxStats> {
  if (flushing) return getOutboxStats();
  if (typeof navigator !== "undefined" && navigator.onLine === false) return getOutboxStats();

  flushing = true;
  try {
    const items = await getOutboxItems();
    for (const item of items) {
      if (item.failed || item.synced_at) continue;
      if (item.next_attempt_at > Date.now()) continue;

      const outcome = await sendDocument(item);
      if (outcome === "sent") {
        await idbPut(STORES.outbox, { ...item, synced_at: new Date().toISOString(), last_error: undefined });
        continue;
      }

      const attempts = item.attempts + 1;
      const failed = outcome === "drop";
      await idbPut(STORES.outbox, {
        ...item,
        attempts,
        failed,
        next_attempt_at: Date.now() + backoffDelay(attempts, 1_000, 60_000),
        last_error: outcome === "drop" ? "rejected" : "network",
      });
    }
    notify();
    return await getOutboxStats();
  } finally {
    flushing = false;
  }
}
