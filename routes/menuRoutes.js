import { Router } from "express";
import { optionalAuth, requireAuth, requireRole } from "../middleware/authMiddleware.js";
import {
  createMenuItem,
  deleteMenuItem,
  getMenuItem,
  listAdminMenuItems,
  listFeaturedMenuItems,
  listMyMenuItems,
  listPublicMenuItems,
  updateMenuItem,
  updateMenuItemStatus,
} from "../controllers/menuController.js";

const router = Router();

// Public browsing (approved/active items only)
router.get("/featured", listFeaturedMenuItems);
router.get("/", listPublicMenuItems);

// Vendor-owned list must come before /:id
router.get("/mine", requireAuth, requireRole("vendor"), listMyMenuItems);
router.post("/", requireAuth, requireRole("vendor"), createMenuItem);

router.get("/:id", optionalAuth, getMenuItem);
router.patch("/:id", requireAuth, requireRole("vendor"), updateMenuItem);
router.delete("/:id", requireAuth, requireRole("vendor", "admin"), deleteMenuItem);

// Admin moderation
router.get("/admin/all", requireAuth, requireRole("admin"), listAdminMenuItems);
router.patch("/admin/:id/status", requireAuth, requireRole("admin"), updateMenuItemStatus);

export default router;
