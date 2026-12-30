/**
 * Client API pour le générateur de documents.
 *
 * Toutes les requêtes passent par /api/documents (requireAuth) : un chef ne
 * peut jamais lire/modifier/supprimer les documents d'un autre.
 *
 * Robustesse réseau : le PDF est généré localement, donc une création peut
 * avoir lieu sans connexion. Dans ce cas le document est mis en file
 * persistante (IndexedDB) avec un identifiant d'idempotence stable et sera
 * rejoué au retour du réseau, sans doublon.
 */
import { apiRequest } from "@/lib/api";
import { API_BASE_URL } from "@/lib/apiConfig";
import type { DocumentContent, TemplateId } from "@/lib/documentRenderer";
import { blobToBase64 } from "@/lib/pdfFile";
import {
  deleteOutboxItem,
  enqueueDocument,
  flushOutbox,
  getOutboxItem,
  getOutboxItems,
} from "@/lib/offline/outbox";

export interface SavedDocument {
  id: string;
  template_type: TemplateId;
  name: string;
  content: DocumentContent;
  url: string | null;
  created_at: string;
  localPdf?: string;
  localSyncStatus?: "pending" | "failed" | "synced";
}

function newOperationId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
    const random = (Math.random() * 16) | 0;
    const value = char === "x" ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

export async function listDocuments(): Promise<SavedDocument[]> {
  const localItems = await getOutboxItems();
  const localDocuments: SavedDocument[] = localItems.map((item) => ({
    id: item.id,
    template_type: item.payload.template_type as TemplateId,
    name: item.payload.name,
    content: item.payload.content,
    url: null,
    created_at: item.created_at,
    localPdf: item.payload.pdf,
    localSyncStatus: item.synced_at ? "synced" : item.failed ? "failed" : "pending",
  }));

  try {
    const body = await apiRequest<{ documents: SavedDocument[] }>(`${API_BASE_URL}/api/documents`);
    const localIds = new Set(localDocuments.map((document) => document.id));
    return [...localDocuments, ...body.documents.filter((document) => !localIds.has(document.id))]
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  } catch (error) {
    if (localDocuments.length > 0) return localDocuments;
    throw error;
  }
}

export interface CreateDocumentResult {
  /** true : le document est enregistré localement et sera envoyé plus tard. */
  queued: boolean;
}

export async function createDocument(
  document: Pick<SavedDocument, "template_type" | "name" | "content"> & { pdf: Blob },
): Promise<CreateDocumentResult> {
  const pdf = await blobToBase64(document.pdf);
  const operationId = newOperationId();
  const payload = {
    template_type: document.template_type,
    name: document.name,
    content: document.content,
    pdf,
  };

  await enqueueDocument(payload, operationId);
  void flushOutbox();
  return { queued: true };
}

export async function deleteDocument(id: string): Promise<void> {
  const local = await getOutboxItem(id);
  if (local && !local.synced_at) {
    await deleteOutboxItem(id);
    return;
  }

  await apiRequest(`${API_BASE_URL}/api/documents/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (local) await deleteOutboxItem(id);
}
