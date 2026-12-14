import User from "../models/User.js";
import MenuItem from "../models/MenuItem.js";
import Order from "../models/Order.js";
import Transaction from "../models/Transaction.js";
import { isPremiumActive } from "../utils/subscription.js";

function countByStatus(orders) {
  const counts = { pending: 0, accepted: 0, rejected: 0, cancelled: 0, total: orders.length };
  for (const order of orders) counts[order.status] = (counts[order.status] || 0) + 1;
  return counts;
}

// GET /api/stats/customer
export async function customerStats(req, res) {
  const orders = await Order.find({ customerId: req.user.id }).lean();
  return res.json({ orders: countByStatus(orders) });
}

// GET /api/stats/vendor
export async function vendorStats(req, res) {
  const [items, orders] = await Promise.all([
    MenuItem.find({ vendorId: req.user.id }).lean(),
    Order.find({ vendorId: req.user.id }).lean(),
  ]);
  const itemCounts = { total: items.length, approved: 0, pending: 0, rejected: 0, inactive: 0 };
  for (const item of items) itemCounts[item.status] = (itemCounts[item.status] || 0) + 1;
  return res.json({
    items: itemCounts,
    activeItems: itemCounts.approved,
    orders: countByStatus(orders),
    isPremium: isPremiumActive(req.user),
  });
}

// GET /api/stats/admin
export async function adminStats(req, res) {
  const [users, items] = await Promise.all([User.find().lean(), MenuItem.find().lean()]);
  const transactions = await Transaction.find().lean();
  const paid = transactions.filter((t) => t.status === "paid");
  return res.json({
    users: {
      total: users.length,
      vendors: users.filter((u) => u.role === "vendor").length,
      customers: users.filter((u) => u.role === "customer").length,
      admins: users.filter((u) => u.role === "admin").length,
      blocked: users.filter((u) => u.isBlocked).length,
    },
    items: {
      total: items.length,
      pending: items.filter((i) => i.status === "pending").length,
      approved: items.filter((i) => i.status === "approved").length,
      rejected: items.filter((i) => i.status === "rejected").length,
      inactive: items.filter((i) => i.status === "inactive").length,
    },
    transactions: {
      total: transactions.length,
      paid: paid.length,
      revenue: paid.reduce((sum, t) => sum + Number(t.amount || 0), 0),
    },
  });
}
