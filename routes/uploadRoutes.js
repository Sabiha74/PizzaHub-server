import { Router } from "express";
import { requireAuth } from "../middleware/authMiddleware.js";
import { uploadImage, uploadImageMiddleware } from "../controllers/uploadController.js";

const router = Router();

// POST /api/upload/image (multipart field: image) — forwards to ImgBB server-side
router.post("/image", requireAuth, uploadImageMiddleware, uploadImage);

export default router;
