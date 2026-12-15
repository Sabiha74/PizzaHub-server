import "dotenv/config";
import { betterAuth } from "better-auth";
import { MongoClient } from "mongodb";
import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { jwt } from "better-auth/plugins";

export const mongoUri = process.env.MONGODB_URI || process.env.MONGO_URI;

if (!mongoUri) {
  throw new Error(
    "MongoDB URI is not configured: set MONGODB_URI (or MONGO_URI) in server/.env"
  );
}

const client = new MongoClient(mongoUri);

try {
  await client.connect();
} catch (error) {
  console.error(
    "MongoDB connection for Better Auth failed. Check MONGODB_URI, Atlas network access and DNS:"
  );
  console.error(error.message);
  throw error;
}

export const mongoClient = client;

const db = client.db();

// CLIENT_URL may hold one or more comma-separated frontend origins
// (local dev + deployed Vercel frontend). Only exact origins are ever
// trusted — there is intentionally no vercel.app wildcard: to let a
// Vercel preview deployment use auth, list its exact origin in
// CLIENT_URL on the server (e.g. https://<preview>.vercel.app).
// The deployed production frontend is always trusted so auth works
// even if the Render env var lags behind.
const envOrigins = (process.env.CLIENT_URL || "")
  .split(",")
  .map((origin) => origin.trim().replace(/\/$/, ""))
  .filter(Boolean);

export const PRODUCTION_FRONTEND_URL =
  "https://pizza-hub-client-gamma.vercel.app";

export const trustedOrigins = [
  ...new Set([
    ...envOrigins,
    PRODUCTION_FRONTEND_URL,
    "http://localhost:3000",
    "http://127.0.0.1:3000",
  ]),
];

// OAuth (redirect-based) auth errors land here with a machine-readable
// ?error=<code> appended by Better Auth — never a code, token, secret
// or stack trace. Email/password failures are JSON API responses, not
// redirects, and are surfaced by the frontend from the response body.
const authErrorURL = `${PRODUCTION_FRONTEND_URL}/sign-in`;

const isHttpsBaseUrl = (process.env.BETTER_AUTH_URL || "").startsWith("https://");

export const auth = betterAuth({
  database: mongodbAdapter(db, {
    client,
  }),

  emailAndPassword: {
    enabled: true,
  },

  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    },
  },

  user: {
    additionalFields: {
      role: {
        type: ["customer", "vendor", "admin"],
        required: false,
        defaultValue: "customer",
        input: true,
      },
      isBlocked: {
        type: "boolean",
        required: false,
        defaultValue: false,
        input: false,
      },
      businessName: {
        type: "string",
        required: false,
        input: true,
      },
      subscriptionPlan: {
        type: ["free", "premium"],
        required: false,
        defaultValue: "free",
        input: false,
      },
      subscriptionExpiresAt: {
        type: "date",
        required: false,
        input: false,
      },
    },
  },

  databaseHooks: {
    user: {
      create: {
        // Never trust a client-supplied role: public signup may only ever
        // produce a customer or a vendor. Admin is promoted manually in MongoDB.
        before: async (user) => {
          const requested = user.role === "vendor" ? "vendor" : "customer";
          return {
            data: {
              ...user,
              role: requested,
              isBlocked: false,
              subscriptionPlan: "free",
              subscriptionExpiresAt: null,
              businessName: requested === "vendor" ? user.businessName || null : null,
            },
          };
        },
      },
    },
  },

  plugins: [jwt()],

  secret: process.env.BETTER_AUTH_SECRET,

  baseURL: process.env.BETTER_AUTH_URL,

  onAPIError: {
    // Redirect-based (Google OAuth) errors go to the frontend sign-in
    // page instead of the backend origin. Do not set `throw`: JSON API
    // errors (email/password) must keep returning JSON responses.
    errorURL: authErrorURL,
  },

  trustedOrigins,

  advanced: {
    // Production frontend (vercel.app) and backend (onrender.com) are
    // cross-site: session cookies must be SameSite=None; Secure to be
    // stored/sent on credentialed fetch requests. Local http dev keeps
    // the defaults.
    ...(isHttpsBaseUrl
      ? { defaultCookieAttributes: { sameSite: "none", secure: true } }
      : {}),
  },
});
