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

  trustedOrigins: [
    process.env.CLIENT_URL || "http://localhost:3000",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
  ],
});
