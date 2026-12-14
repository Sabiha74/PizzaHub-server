import { Router } from "express";
import { requireAuth, requireRole } from "../middleware/authMiddleware.js";
import {
  createOrder,
  getOrder,
  listMyOrders,
  listVendorOrders,
  updateOrderStatus,
} from "../controllers/orderController.js";

const router = Router();

router.post("/", requireAuth, requireRole("customer"), createOrder);
router.get("/mine", requireAuth, requireRole("customer"), listMyOrders);
router.get("/vendor", requireAuth, requireRole("vendor"), listVendorOrders);
router.get("/:id", requireAuth, getOrder);
router.patch("/:id/status", requireAuth, updateOrderStatus);

export default router;
