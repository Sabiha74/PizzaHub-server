import "dotenv/config";
import express from "express";
import cors from "cors";
import { toNodeHandler } from "better-auth/node";

import mongoose from "mongoose";
import connectDB from "./config/db.js";
import { auth, mongoClient, trustedOrigins } from "./config/auth.js";
import menuRoutes from "./routes/menuRoutes.js";
import orderRoutes from "./routes/orderRoutes.js";
import userRoutes from "./routes/userRoutes.js";
import subscriptionRoutes from "./routes/subscriptionRoutes.js";
import statsRoutes from "./routes/statsRoutes.js";
import uploadRoutes from "./routes/uploadRoutes.js";
import { handleStripeWebhook } from "./controllers/subscriptionController.js";

const app = express();

// CORS uses the exact same allowlist as Better Auth trustedOrigins
// (production frontend, localhost dev origins, plus any exact origins
// configured via CLIENT_URL in the server environment). There is no
// vercel.app wildcard: to allow a Vercel preview deployment, add
// its exact origin to CLIENT_URL (see server/.env.example).
const allowedOrigins = trustedOrigins;

const isAllowedOrigin = (origin) => !origin || allowedOrigins.includes(origin);

app.use(
  cors({
    origin: (origin, callback) => callback(null, isAllowedOrigin(origin)),
    credentials: true,
  })
);

// Stripe webhook needs the raw body for signature verification — register before express.json()
app.post("/api/stripe/webhook", express.raw({ type: "application/json" }), handleStripeWebhook);

// Better Auth route — express.json() এর আগে
app.all("/api/auth/*splat", toNodeHandler(auth));

app.use(express.json());

app.get("/", (req, res) => {
  res.send("PizzaHub Server is Running!");
});

app.get("/api/health", (req, res) => {
  res.json({ status: "ok", service: "PizzaHub Server" });
});

app.use("/api/menu-items", menuRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/users", userRoutes);
app.use("/api", userRoutes); // exposes /api/me and /api/me/profile
app.use("/api/subscriptions", subscriptionRoutes);
app.use("/api/upload", uploadRoutes);
app.use("/api/stats", statsRoutes);

// JSON 404 for unknown API routes
app.use("/api", (req, res) => {
  res.status(404).json({ message: "API route not found" });
});

// Central JSON error handler: catches Express 5 async rejections (e.g. stats
// controllers), multer upload errors and JSON body-parse failures instead of
// falling through to Express's default HTML error page.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error("Request error:", err.message);
  if (res.headersSent) return next(err);
  const status = err.status || err.statusCode || 500;
  return res.status(status).json({
    message: status >= 500 ? "Internal server error" : err.message,
  });
});

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  await connectDB();

  const server = app.listen(PORT, () => {
    console.log(`PizzaHub Server running on port ${PORT}`);
  });

  // Handle listen errors (e.g. EADDRINUSE from a stale duplicate process)
  // with a clear message instead of an unhandled 'error' crash.
  server.on("error", (error) => {
    if (error.code === "EADDRINUSE") {
      console.error(
        `Port ${PORT} is already in use. Stop the other PizzaHub server process and try again.`
      );
    } else {
      console.error("HTTP server error:", error.message);
    }
    process.exit(1);
  });

  return server;
};

let httpServer;

const shutdown = async (signal) => {
  console.log(`${signal} received, shutting down PizzaHub server...`);
  try {
    if (httpServer) {
      await new Promise((resolve) => httpServer.close(resolve));
    }
    await mongoose.disconnect();
    await mongoClient.close();
    console.log("Connections closed. Shutdown complete.");
    process.exit(0);
  } catch (error) {
    console.error("Error during shutdown:", error.message);
    process.exit(1);
  }
};

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

startServer()
  .then((server) => {
    httpServer = server;
  })
  .catch((error) => {
    console.error("Failed to start PizzaHub server:", error.message);
    process.exit(1);
  });
