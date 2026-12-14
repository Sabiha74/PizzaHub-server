import { Router } from "express";
import { requireAuth, requireRole } from "../middleware/authMiddleware.js";
import {
  getMe,
  listTransactions,
  listUsers,
  setUserBlocked,
  updateProfile,
} from "../controllers/userController.js";

const router = Router();

router.get("/me", requireAuth, getMe);
router.patch("/me/profile", requireAuth, updateProfile);

router.get("/admin/users", requireAuth, requireRole("admin"), listUsers);
router.patch("/admin/users/:id/block", requireAuth, requireRole("admin"), setUserBlocked);
router.get("/admin/transactions", requireAuth, requireRole("admin"), listTransactions);

export default router;
