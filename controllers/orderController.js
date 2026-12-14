import { z } from "zod";
import Order from "../models/Order.js";
import MenuItem from "../models/MenuItem.js";
import User from "../models/User.js";

const orderSchema = z.object({
  itemId: z.string().min(1),
  deliveryDate: z.string().min(1),
  deliveryAddress: z.string().trim().min(5).max(500),
  message: z.string().trim().max(1000).optional().default(""),
});

async function attachDetails(orders) {
  const list = Array.isArray(orders) ? orders : [orders];
  const [items, users] = await Promise.all([
    MenuItem.find({ _id: { $in: list.map((o) => o.itemId) } }).lean(),
    User.find({ _id: { $in: [...new Set(list.flatMap((o) => [o.vendorId, o.customerId]))] } }).lean(),
  ]);
  const itemById = new Map(items.map((i) => [String(i._id), i]));
  const userById = new Map(users.map((u) => [String(u._id), u]));
  const serialize = (order) => {
    const plain = typeof order.toObject === "function" ? order.toObject() : order;
    const item = itemById.get(String(plain.itemId));
    const vendor = userById.get(String(plain.vendorId));
    const customer = userById.get(String(plain.customerId));
    return {
      ...plain,
      id: String(plain._id),
      item: item ? { ...item, id: String(item._id) } : null,
      vendor: vendor ? { id: String(vendor._id), name: vendor.name, businessName: vendor.businessName || null, image: vendor.image || null } : null,
      customer: customer ? { id: String(customer._id), name: customer.name, email: customer.email, image: customer.image || null } : null,
    };
  };
  return Array.isArray(orders) ? list.map(serialize) : serialize(list[0]);
}

// POST /api/orders (customer only)
export async function createOrder(req, res) {
  try {
    const parsed = orderSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Validation failed", errors: parsed.error.issues.map((i) => i.message) });
    }
    const { itemId, deliveryDate, deliveryAddress, message } = parsed.data;

    if (Number.isNaN(Date.parse(deliveryDate))) {
      return res.status(400).json({ message: "Invalid delivery date" });
    }

    let item;
    try {
      item = await MenuItem.findById(itemId);
    } catch {
      return res.status(404).json({ message: "Menu item not found" });
    }
    if (!item || item.status !== "approved") {
      return res.status(404).json({ message: "Menu item is not available for ordering" });
    }
    if (String(item.vendorId) === req.user.id) {
      return res.status(400).json({ message: "You cannot order your own menu item" });
    }

    const duplicate = await Order.findOne({
      customerId: req.user.id,
      itemId: String(item._id),
      deliveryDate,
      status: { $in: ["pending", "accepted"] },
    });
    if (duplicate) {
      return res.status(409).json({ message: "You already have an active order for this item on that date" });
    }

    const order = await Order.create({
      itemId: String(item._id),
      vendorId: String(item.vendorId),
      customerId: req.user.id,
      deliveryDate,
      deliveryAddress,
      message,
      status: "pending",
    });
    return res.status(201).json({ message: "Order placed successfully", order: await attachDetails(order) });
  } catch (error) {
    return res.status(500).json({ message: "Failed to place order" });
  }
}

// GET /api/orders/mine (customer)
export async function listMyOrders(req, res) {
  try {
    const orders = await Order.find({ customerId: req.user.id }).sort({ createdAt: -1 }).lean();
    return res.json({ orders: await attachDetails(orders) });
  } catch (error) {
    return res.status(500).json({ message: "Failed to load orders" });
  }
}

// GET /api/orders/vendor (vendor)
export async function listVendorOrders(req, res) {
  try {
    const orders = await Order.find({ vendorId: req.user.id }).sort({ createdAt: -1 }).lean();
    return res.json({ orders: await attachDetails(orders) });
  } catch (error) {
    return res.status(500).json({ message: "Failed to load orders" });
  }
}

// GET /api/orders/:id — owner customer, owning vendor, or admin
export async function getOrder(req, res) {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ message: "Order not found" });
    const allowed =
      String(order.customerId) === req.user.id ||
      String(order.vendorId) === req.user.id ||
      req.user.role === "admin";
    if (!allowed) return res.status(403).json({ message: "Forbidden" });
    return res.json({ order: await attachDetails(order) });
  } catch (error) {
    return res.status(404).json({ message: "Order not found" });
  }
}

// PATCH /api/orders/:id/status — vendor accepts/rejects pending; customer cancels pending
export async function updateOrderStatus(req, res) {
  try {
    const { status } = req.body;
    if (!["accepted", "rejected", "cancelled"].includes(status)) {
      return res.status(400).json({ message: "Invalid status" });
    }
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ message: "Order not found" });

    const isVendorOwner = String(order.vendorId) === req.user.id && req.user.role === "vendor";
    const isCustomerOwner = String(order.customerId) === req.user.id && req.user.role === "customer";
    const isAdmin = req.user.role === "admin";

    if (status === "cancelled" && !isCustomerOwner && !isAdmin) {
      return res.status(403).json({ message: "Only the customer who placed the order can cancel it" });
    }
    if ((status === "accepted" || status === "rejected") && !isVendorOwner && !isAdmin) {
      return res.status(403).json({ message: "Only the vendor of this order can accept or reject it" });
    }
    if (order.status !== "pending") {
      return res.status(400).json({ message: `Order already ${order.status} and cannot be changed` });
    }

    order.status = status;
    await order.save();
    return res.json({ message: `Order ${status}`, order: await attachDetails(order) });
  } catch (error) {
    return res.status(500).json({ message: "Failed to update order" });
  }
}
