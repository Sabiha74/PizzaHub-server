import multer from "multer";
import { uploadToImgbb } from "../utils/imgbb.js";

const ALLOWED_MIME = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const MAX_BYTES = 5 * 1024 * 1024;

export const uploadImageMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES },
  fileFilter: (req, file, cb) => {
    if (ALLOWED_MIME.includes(file.mimetype)) return cb(null, true);
    return cb(new Error("Only JPEG, PNG, WebP or GIF images are allowed"));
  },
}).single("image");

// POST /api/upload/image (protected) — multipart field: image
export async function uploadImage(req, res) {
  try {
    if (!req.file) return res.status(400).json({ message: "Image file is required (field name: image)" });
    const url = await uploadToImgbb(req.file.buffer, req.file.originalname);
    return res.json({ url, message: "Image uploaded" });
  } catch (error) {
    return res.status(400).json({ message: error.message || "Image upload failed" });
  }
}
