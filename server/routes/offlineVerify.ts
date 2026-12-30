import jwt from "jsonwebtoken";
import { Router } from "express";
import { z } from "zod";
import { createRateLimiter, sensitiveActionLimiter } from "../middleware/security";
import { matchesFieldAccessKey } from "../lib/fieldAccessKey";
import { getServerSupabase } from "../lib/supabase";

const router = Router();
const cachePageSchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(200),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
}).strict();

function requireFieldCacheToken(req: import("express").Request, res: import("express").Response, next: import("express").NextFunction) {
  const tokenSecret = process.env.FIELD_ACCESS_TOKEN_SECRET ?? "";
  const authorization = req.header("authorization");
  if (!tokenSecret || !authorization?.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Authentication required", data: null });
  }

  try {
    const payload = jwt.verify(authorization.slice(7).trim(), tokenSecret, {
      algorithms: ["HS256"],
      audience: "qada-field-access",
      issuer: "qada-api",
    });
    if (typeof payload !== "object" || payload.auth_mode !== "team_token" || typeof payload.device_id !== "string") {
      return res.status(401).json({ error: "Invalid field access token", data: null });
    }
    return next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired field access token", data: null });
  }
}

const verifySchema = z
  .object({
    key: z.string().min(1).max(512),
    device_id: z.string().min(1).max(200),
  })
  .strict();

/** Anti force-brute par appareil : la clé terrain est courte, donc devinable. */
const fieldKeyLimiter = createRateLimiter({
  name: "field-key-device",
  windowMs: 60 * 60 * 1000,
  max: 10,
  perIp: false,
  keyPart: (req) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    return typeof body.device_id === "string" ? body.device_id.trim().slice(0, 200) : undefined;
  },
});

/**
 * POST /api/offline/verify-field-key
 *
 * Échange la clé d'accès terrain partagée contre un jeton local de 30 jours.
 * Le jeton n'ouvre AUCUNE route serveur : il ne sert qu'à déverrouiller la
 * lecture du cache IndexedDB sur l'appareil (voir client/lib/offline).
 *
 * Le jeton est signé avec FIELD_ACCESS_TOKEN_SECRET, un secret dédié — et non
 * avec FIELD_ACCESS_KEY lui-même, qui est un mot de passe partagé par tous les
 * chefs et ne doit jamais servir de clé cryptographique.
 */
router.get("/cache/members", requireFieldCacheToken, async (_req, res) => {
  try {
    const { data, error } = await getServerSupabase()
      .from("users_achbal")
      .select("id, generated_id, first_name, last_name, gender")
      .order("first_name", { ascending: true });
    if (error) throw error;
    return res.json({ data: data ?? [] });
  } catch (error) {
    console.error("Offline member cache error:", error instanceof Error ? error.message : "unknown");
    return res.status(500).json({ error: "تعذّر تحميل قائمة الأعضاء.", data: null });
  }
});

router.get("/cache/reports", requireFieldCacheToken, async (req, res) => {
  const page = cachePageSchema.safeParse(req.query);
  if (!page.success) return res.status(400).json({ error: "Pagination invalide", data: null });

  try {
    const { data, error } = await getServerSupabase()
      .from("reports_achbal+baraim")
      .select("id, title, location, time, objective, responsible:author_name, category, beneficiary, created_at")
      .order("created_at", { ascending: false })
      .range(page.data.offset, page.data.offset + page.data.limit - 1);
    if (error) throw error;
    return res.json({ data: data ?? [] });
  } catch (error) {
    console.error("Offline report cache error:", error instanceof Error ? error.message : "unknown");
    return res.status(500).json({ error: "تعذّر تحميل التقارير.", data: null });
  }
});

router.post("/verify-field-key", sensitiveActionLimiter, fieldKeyLimiter, (req, res) => {
  const key = process.env.FIELD_ACCESS_KEY ?? "";
  const tokenSecret = process.env.FIELD_ACCESS_TOKEN_SECRET ?? "";
  if (!key || !tokenSecret) {
    return res.status(503).json({ ok: false, error: "الوصول الميداني غير مُهيّأ." });
  }

  const parsed = verifySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ ok: false, error: "طلب غير صالح." });
  }

  const submitted = parsed.data.key.trim();
  const deviceId = parsed.data.device_id.trim();
  if (!submitted) return res.status(400).json({ ok: false, error: "طلب غير صالح." });

  if (!matchesFieldAccessKey(submitted)) {
    return res.status(403).json({ ok: false, error: "المفتاح غير صحيح." });
  }

  const token = jwt.sign(
    { auth_mode: "team_token", device_id: deviceId },
    tokenSecret,
    {
      algorithm: "HS256",
      audience: "qada-field-access",
      issuer: "qada-api",
      expiresIn: "30d",
      jwtid: `field-${deviceId.slice(0, 24)}`,
    },
  );
  return res.json({ ok: true, token });
});

export default router;
