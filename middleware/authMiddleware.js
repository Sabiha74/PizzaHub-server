import { auth } from "../config/auth.js";
import User from "../models/User.js";
import { toPublicUser } from "../utils/subscription.js";

/**
 * JWT verification middleware.
 *
 * Flow: client obtains a short-lived JWT from Better Auth (`GET /api/auth/token`,
 * authenticated by the session cookie) and sends it as `Authorization: Bearer …`.
 * We verify it with Better Auth's JWT plugin (`auth.api.verifyJWT`, JWKS-backed,
 * checks signature + expiry) and then load the user fresh from MongoDB so role,
 * block status and subscription are always read from the trusted database —
 * never from token claims or client-sent bodies.
 *
 * A valid Better Auth session cookie is also accepted as a fallback.
 */
async function resolveUserId(req) {
  const header = req.headers.authorization || "";
  const bearer = header.startsWith("Bearer ") ? header.slice(7).trim() : null;

  if (bearer) {
    if (typeof auth.api.verifyJWT !== "function") {
      throw new Error("JWT verification unavailable");
    }
    const { payload } = await auth.api.verifyJWT({ body: { token: bearer } });
    if (!payload?.sub) return null;
    return payload.sub;
  }

  const session = await auth.api.getSession({ headers: new Headers(req.headers) });
  return session?.user?.id || null;
}

export async function requireAuth(req, res, next) {
  try {
    const userId = await resolveUserId(req);
    if (!userId) {
      return res.status(401).json({ message: "Unauthorized: please sign in" });
    }
    const user = await User.findById(userId);
    if (!user) {
      return res.status(401).json({ message: "Unauthorized: user not found" });
    }
    if (user.isBlocked) {
      return res.status(403).json({ message: "Your account has been blocked" });
    }
    req.user = toPublicUser(user);
    req.userId = req.user.id;
    return next();
  } catch (error) {
    return res.status(401).json({ message: "Unauthorized: invalid or expired token" });
  }
}

/** Optional auth: attaches req.user when a valid token/session exists, never blocks. */
export async function optionalAuth(req, res, next) {
  try {
    const userId = await resolveUserId(req);
    if (userId) {
      const user = await User.findById(userId);
      if (user && !user.isBlocked) {
        req.user = toPublicUser(user);
        req.userId = req.user.id;
      }
    }
  } catch {
    // Public route — ignore invalid tokens.
  }
  return next();
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: "Unauthorized: please sign in" });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ message: "Forbidden: insufficient permissions" });
    }
    return next();
  };
}
