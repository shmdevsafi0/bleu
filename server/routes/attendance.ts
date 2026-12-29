import { Router } from "express";
import { z } from "zod";
import { decryptBadgeToken, readBadgeKeys } from "../lib/badgeToken";
import { getServerSupabase } from "../lib/supabase";
import { requireAuth } from "../middleware/requireAuth";
import { noStore } from "../middleware/security";

const router = Router();
router.use(requireAuth, noStore);

const validateSchema = z.object({ token: z.string().trim().min(1).max(4096) }).strict();
const confirmSchema = z.object({
  token: z.string().trim().min(1).max(4096),
  scannedAt: z.string().datetime({ offset: true }),
  clientOpId: z.string().uuid(),
  deviceId: z.string().trim().min(1).max(128),
}).strict();

async function findMember(token: string) {
  const keys = readBadgeKeys();
  if (keys.length === 0) return { error: "configuration" as const };

  let generatedId: string | null = null;
  for (const key of keys) {
    generatedId = decryptBadgeToken(token, key);
    if (generatedId) break;
  }
  if (!generatedId) return { error: "invalid" as const };

  const { data: member, error } = await getServerSupabase()
    .from("users_achbal")
    .select("id, generated_id, first_name, last_name, gender")
    .eq("generated_id", generatedId)
    .maybeSingle();
  if (error) throw error;
  return member ? { member } : { error: "invalid" as const };
}

function sendLookupError(res: import("express").Response, error: "configuration" | "invalid") {
  if (error === "configuration") {
    return res.status(503).json({ error: "Le chiffrement des badges n'est pas configuré sur le serveur.", data: null });
  }
  return res.status(404).json({ error: "Badge non reconnu ou membre introuvable.", data: null });
}

router.post("/scans/validate", async (req, res) => {
  const parsed = validateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Badge invalide", data: null });

  try {
    const result = await findMember(parsed.data.token);
    if ("error" in result) return sendLookupError(res, result.error);
    return res.json({ error: null, data: result.member });
  } catch (error) {
    console.error("Attendance badge validation error:", error instanceof Error ? error.message : "unknown");
    return res.status(500).json({ error: "Impossible de vérifier le badge.", data: null });
  }
});

router.post("/scans/confirm", async (req, res) => {
  const parsed = confirmSchema.safeParse(req.body);
  if (!parsed.success || !req.user_id) return res.status(400).json({ error: "Données de présence invalides", data: null });

  try {
    const result = await findMember(parsed.data.token);
    if ("error" in result) return sendLookupError(res, result.error);

    const supabase = getServerSupabase();
    const { data: previousOperation, error: previousOperationError } = await supabase
      .from("attendance_scans")
      .select("scanned_at")
      .eq("client_op_id", parsed.data.clientOpId)
      .maybeSingle();
    if (previousOperationError) throw previousOperationError;
    if (previousOperation) {
      return res.json({ error: null, data: { outcome: "accepted", scannedAt: previousOperation.scanned_at } });
    }

    const now = new Date();
    const recentSince = new Date(now.getTime() - 2 * 60 * 1000).toISOString();
    const { data: recentScan, error: recentScanError } = await supabase
      .from("attendance_scans")
      .select("id")
      .eq("member_id", result.member.id)
      .gte("scanned_at", recentSince)
      .limit(1)
      .maybeSingle();
    if (recentScanError) throw recentScanError;
    if (recentScan) {
      return res.json({ error: null, data: { outcome: "duplicate", scannedAt: null } });
    }

    const scannedAt = parsed.data.scannedAt;
    const { error: insertError } = await supabase.from("attendance_scans").insert({
      client_op_id: parsed.data.clientOpId,
      member_id: result.member.id,
      scanned_at: scannedAt,
      scanned_by_chef_id: req.user_id,
      device_id: parsed.data.deviceId,
      auth_mode: "online",
    });
    if (insertError) {
      if ((insertError as { code?: string }).code === "23505") {
        const { data: savedOperation, error: savedOperationError } = await supabase
          .from("attendance_scans")
          .select("scanned_at")
          .eq("client_op_id", parsed.data.clientOpId)
          .maybeSingle();
        if (savedOperationError) throw savedOperationError;
        if (savedOperation) {
          return res.json({ error: null, data: { outcome: "accepted", scannedAt: savedOperation.scanned_at } });
        }
      }
      throw insertError;
    }

    return res.json({ error: null, data: { outcome: "accepted", scannedAt } });
  } catch (error) {
    console.error("Attendance scan save error:", error instanceof Error ? error.message : "unknown");
    return res.status(500).json({ error: "Impossible d'enregistrer la présence.", data: null });
  }
});

export default router;
