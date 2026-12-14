import { Router } from "express";
import { requireAuth, requireRole } from "../middleware/authMiddleware.js";
import { adminStats, customerStats, vendorStats } from "../controllers/statsController.js";

const router = Router();

router.get("/customer", requireAuth, requireRole("customer"), customerStats);
router.get("/vendor", requireAuth, requireRole("vendor"), vendorStats);
router.get("/admin", requireAuth, requireRole("admin"), adminStats);

export default router;
