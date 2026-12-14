import { z } from "zod";
import User from "../models/User.js";
import Transaction from "../models/Transaction.js";
import { toPublicUser } from "../utils/subscription.js";

const profileSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  image: z.string().url().nullable().optional(),
  businessName: z.string().trim().max(120).nullable().optional(),
});

// GET /api/me
export async function getMe(req, res) {
  const user = await User.findById(req.user.id);
  return res.json({ user: toPublicUser(user) });
}

// PATCH /api/me/profile — whitelist only; role/subscription can never change here
export async function updateProfile(req, res) {
  try {
    const parsed = profileSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Validation failed", errors: parsed.error.issues.map((i) => i.message) });
    }
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found" });

    if (parsed.data.name !== undefined) user.name = parsed.data.name;
    if (parsed.data.image !== undefined) user.image = parsed.data.image;
    if (parsed.data.businessName !== undefined && user.role === "vendor") {
      user.businessName = parsed.data.businessName;
    }
    await user.save();
    return res.json({ message: "Profile updated", user: toPublicUser(user) });
  } catch (error) {
    return res.status(500).json({ message: "Failed to update profile" });
  }
}

// GET /api/admin/users?search=&role=
export async function listUsers(req, res) {
  try {
    const { search, role } = req.query;
    const filter = {};
    if (role) filter.role = role;
    if (search) filter.$or = [{ name: { $regex: search, $options: "i" } }, { email: { $regex: search, $options: "i" } }];
    const users = await User.find(filter).sort({ createdAt: -1 }).lean();
    return res.json({ users: users.map((u) => toPublicUser(u)) });
  } catch (error) {
    return res.status(500).json({ message: "Failed to load users" });
  }
}

// PATCH /api/admin/users/:id/block { isBlocked }
export async function setUserBlocked(req, res) {
  try {
    if (typeof req.body.isBlocked !== "boolean") {
      return res.status(400).json({ message: "isBlocked (boolean) is required" });
    }
    if (String(req.params.id) === req.user.id) {
      return res.status(400).json({ message: "You cannot block your own account" });
    }
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: "User not found" });
    user.isBlocked = req.body.isBlocked;
    await user.save();
    return res.json({ message: user.isBlocked ? "User blocked" : "User unblocked", user: toPublicUser(user) });
  } catch (error) {
    return res.status(500).json({ message: "Failed to update user" });
  }
}

// GET /api/admin/transactions
export async function listTransactions(req, res) {
  try {
    const transactions = await Transaction.find().sort({ createdAt: -1 }).lean();
    const vendors = await User.find({ _id: { $in: transactions.map((t) => t.vendorId) } }).lean();
    const byId = new Map(vendors.map((v) => [String(v._id), v]));
    const serialized = transactions.map((t) => {
      const vendor = byId.get(String(t.vendorId));
      return {
        ...t,
        id: String(t._id),
        vendor: vendor ? { id: String(vendor._id), name: vendor.name, email: vendor.email, businessName: vendor.businessName || null } : null,
      };
    });
    return res.json({ transactions: serialized });
  } catch (error) {
    return res.status(500).json({ message: "Failed to load transactions" });
  }
}
