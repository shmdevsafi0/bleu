import jwt from "jsonwebtoken";
import type { NextFunction, Request, Response } from "express";
import { requireAuth } from "../middleware/requireAuth";

declare global {
  namespace Express {
    interface Request {
      field_device_id?: string;
    }
  }
}

function getFieldDeviceId(req: Request): string | null {
  const tokenSecret = process.env.FIELD_ACCESS_TOKEN_SECRET ?? "";
  const authorization = req.header("authorization");
  if (!tokenSecret || !authorization?.startsWith("Bearer ")) return null;

  try {
    const payload = jwt.verify(authorization.slice(7).trim(), tokenSecret, {
      algorithms: ["HS256"],
      audience: "qada-field-access",
      issuer: "qada-api",
    });
    return typeof payload === "object"
      && payload.auth_mode === "team_token"
      && typeof payload.device_id === "string"
      ? payload.device_id
      : null;
  } catch {
    return null;
  }
}

export function requireFieldAccessToken(req: Request, res: Response, next: NextFunction) {
  const deviceId = getFieldDeviceId(req);
  if (deviceId) {
    req.field_device_id = deviceId;
    return next();
  }
  return res.status(401).json({ error: "Invalid or expired field access token", data: null });
}

export function requireChefOrFieldAccessToken(req: Request, res: Response, next: NextFunction) {
  const deviceId = getFieldDeviceId(req);
  if (deviceId) {
    req.field_device_id = deviceId;
    return next();
  }
  return requireAuth(req, res, next);
}
