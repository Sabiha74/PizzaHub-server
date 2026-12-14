import { Router } from "express";
import { requireAuth, requireRole } from "../middleware/authMiddleware.js";
import { createCheckoutSession } from "../controllers/subscriptionController.js";

const router = Router();

router.post("/checkout", requireAuth, requireRole("vendor"), createCheckoutSession);

export default router;
