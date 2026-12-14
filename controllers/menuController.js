import { z } from "zod";
import MenuItem, { MENU_CATEGORIES } from "../models/MenuItem.js";
import User from "../models/User.js";
import { isPremiumActive, toPublicUser } from "../utils/subscription.js";

const itemSchema = z.object({
  itemName: z.string().trim().min(2).max(120),
  category: z.enum(MENU_CATEGORIES),
  description: z.string().trim().min(10).max(2000),
  price: z.coerce.number().positive().max(100000),
  location: z.string().trim().min(2).max(120),
  images: z.array(z.string().url()).min(1),
});

export async function countActiveItems(vendorId, excludeId) {
  const filter = { vendorId, status: "approved" };
  if (excludeId) filter._id = { $ne: excludeId };
  return MenuItem.countDocuments(filter);
}

export const PREMIUM_REQUIRED_MESSAGE =
  "A Premium subscription is required to create menu items. Please upgrade to Premium to continue.";

/**
 * Premium gate. `vendor` always comes from the database (loaded fresh by the
 * auth middleware from the verified JWT/session — never from the request
 * body), and an expired premium subscription counts as inactive.
 */
export function premiumRequiredError(vendor) {
  return isPremiumActive(vendor) ? null : PREMIUM_REQUIRED_MESSAGE;
}

export async function assertCanActivate(vendor) {
  return premiumRequiredError(vendor);
}

async function attachVendor(items) {
  const list = Array.isArray(items) ? items : [items];
  const vendorIds = [...new Set(list.map((i) => String(i.vendorId)))];
  const vendors = await User.find({ _id: { $in: vendorIds } }).lean();
  const byId = new Map(vendors.map((v) => [String(v._id), v]));
  const serialize = (item) => {
    const plain = typeof item.toObject === "function" ? item.toObject() : item;
    const vendor = byId.get(String(plain.vendorId));
    return {
      ...plain,
      id: String(plain._id),
      vendor: vendor
        ? {
            id: String(vendor._id),
            name: vendor.name,
            businessName: vendor.businessName || null,
            image: vendor.image || null,
            isPremium: isPremiumActive(vendor),
          }
        : null,
    };
  };
  return Array.isArray(items) ? list.map(serialize) : serialize(list[0]);
}

// GET /api/menu-items?search=&category=&location=&sort=price-asc|price-desc|newest
export async function listPublicMenuItems(req, res) {
  try {
    const { search, category, location, sort } = req.query;
    const filter = { status: "approved" };
    if (category && MENU_CATEGORIES.includes(category)) filter.category = category;
    if (location) filter.location = { $regex: location, $options: "i" };
    if (search) filter.itemName = { $regex: search, $options: "i" };

    let sortOption = { createdAt: -1 };
    if (sort === "price-asc") sortOption = { price: 1 };
    if (sort === "price-desc") sortOption = { price: -1 };

    const items = await MenuItem.find(filter).sort(sortOption).lean();
    let serialized = await attachVendor(items);
    // Featured placement: premium vendors' approved items first (stable within groups).
    serialized.sort((a, b) => Number(b.vendor?.isPremium || false) - Number(a.vendor?.isPremium || false));
    return res.json({ items: serialized, total: serialized.length });
  } catch (error) {
    return res.status(500).json({ message: "Failed to load menu items" });
  }
}

// GET /api/menu-items/featured — at least 6 approved items, premium first
export async function listFeaturedMenuItems(req, res) {
  try {
    const items = await MenuItem.find({ status: "approved" }).sort({ createdAt: -1 }).lean();
    let serialized = await attachVendor(items);
    serialized.sort((a, b) => Number(b.vendor?.isPremium || false) - Number(a.vendor?.isPremium || false));
    return res.json({ items: serialized.slice(0, 6) });
  } catch (error) {
    return res.status(500).json({ message: "Failed to load featured items" });
  }
}

// GET /api/menu-items/:id — public detail only for approved items; owner/admin may preview their own
export async function getMenuItem(req, res) {
  try {
    const item = await MenuItem.findById(req.params.id);
    if (!item) return res.status(404).json({ message: "Menu item not found" });
    const isOwner = req.user && String(item.vendorId) === req.user.id;
    const isAdmin = req.user?.role === "admin";
    if (item.status !== "approved" && !isOwner && !isAdmin) {
      return res.status(404).json({ message: "Menu item not found" });
    }
    return res.json({ item: await attachVendor(item) });
  } catch (error) {
    return res.status(404).json({ message: "Menu item not found" });
  }
}

// POST /api/menu-items (vendor, active Premium only) — always starts as `pending`
export async function createMenuItem(req, res) {
  try {
    // Backend enforcement: only vendors with an active Premium subscription
    // (checked against the DB-loaded user, expiry included) may create items.
    const premiumError = premiumRequiredError(req.user);
    if (premiumError) {
      return res.status(403).json({ message: premiumError, upgradeRequired: true });
    }

    const parsed = itemSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Validation failed", errors: parsed.error.issues.map((i) => i.message) });
    }
    const item = await MenuItem.create({ ...parsed.data, vendorId: req.user.id, status: "pending" });
    const serialized = await attachVendor(item);
    return res.status(201).json({ message: "Menu item submitted for admin approval", item: serialized });
  } catch (error) {
    console.error("createMenuItem failed:", error);
    return res.status(500).json({ message: "Failed to create menu item" });
  }
}

// GET /api/menu-items/mine (vendor)
export async function listMyMenuItems(req, res) {
  try {
    const items = await MenuItem.find({ vendorId: req.user.id }).sort({ createdAt: -1 }).lean();
    return res.json({ items: await attachVendor(items) });
  } catch (error) {
    return res.status(500).json({ message: "Failed to load your menu items" });
  }
}

// PATCH /api/menu-items/:id (vendor owner) — edits fields; `isActive` toggles availability
export async function updateMenuItem(req, res) {
  try {
    const item = await MenuItem.findById(req.params.id);
    if (!item) return res.status(404).json({ message: "Menu item not found" });
    if (String(item.vendorId) !== req.user.id) {
      return res.status(403).json({ message: "Forbidden: you can only edit your own items" });
    }

    const allowed = ["itemName", "category", "description", "price", "location", "images"];
    if (req.body.images !== undefined) {
      const parsed = itemSchema.pick({ images: true }).safeParse({ images: req.body.images });
      if (!parsed.success) return res.status(400).json({ message: "At least one valid image URL is required" });
    }
    for (const field of allowed) {
      if (req.body[field] !== undefined) item[field] = req.body[field];
    }

    if (typeof req.body.isActive === "boolean") {
      if (req.body.isActive) {
        if (item.status === "rejected") {
          return res.status(400).json({ message: "Rejected items cannot be made active. Create a new item instead." });
        }
        if (item.status === "inactive") {
          const limitError = await assertCanActivate(req.user);
          if (limitError) return res.status(403).json({ message: limitError });
          item.status = "approved";
        }
      } else if (item.status === "approved") {
        item.status = "inactive";
      }
    }

    await item.save();
    const serialized = await attachVendor(item);
    return res.json({ message: "Menu item updated", item: serialized });
  } catch (error) {
    return res.status(400).json({ message: error.message || "Failed to update menu item" });
  }
}

// DELETE /api/menu-items/:id (vendor owner or admin)
export async function deleteMenuItem(req, res) {
  try {
    const item = await MenuItem.findById(req.params.id);
    if (!item) return res.status(404).json({ message: "Menu item not found" });
    const isOwner = String(item.vendorId) === req.user.id;
    if (!isOwner && req.user.role !== "admin") {
      return res.status(403).json({ message: "Forbidden: you can only delete your own items" });
    }
    await item.deleteOne();
    return res.json({ message: "Menu item deleted" });
  } catch (error) {
    return res.status(500).json({ message: "Failed to delete menu item" });
  }
}

// GET /api/admin/menu-items (admin) — all items, optional ?search=&status=&category=
export async function listAdminMenuItems(req, res) {
  try {
    const { search, status, category } = req.query;
    const filter = {};
    if (status) filter.status = status;
    if (category) filter.category = category;
    if (search) filter.itemName = { $regex: search, $options: "i" };
    const items = await MenuItem.find(filter).sort({ createdAt: -1 }).lean();
    return res.json({ items: await attachVendor(items) });
  } catch (error) {
    return res.status(500).json({ message: "Failed to load menu items" });
  }
}

// PATCH /api/admin/menu-items/:id/status (admin) — approve / reject / inactive
export async function updateMenuItemStatus(req, res) {
  try {
    const { status } = req.body;
    if (!["approved", "rejected", "inactive", "pending"].includes(status)) {
      return res.status(400).json({ message: "Invalid status" });
    }
    const item = await MenuItem.findById(req.params.id);
    if (!item) return res.status(404).json({ message: "Menu item not found" });
    if (status === "approved" && item.status !== "approved") {
      const vendor = await User.findById(item.vendorId);
      const limitError = await assertCanActivate(toPublicUser(vendor));
      if (limitError) return res.status(403).json({ message: limitError });
    }
    item.status = status;
    await item.save();
    const serialized = await attachVendor(item);
    return res.json({ message: `Menu item ${status}`, item: serialized });
  } catch (error) {
    return res.status(500).json({ message: "Failed to update menu item status" });
  }
}
