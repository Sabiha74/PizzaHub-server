export const FREE_ACTIVE_ITEM_LIMIT = 3;

export function isPremiumActive(user) {
  if (!user || user.subscriptionPlan !== "premium") return false;
  if (!user.subscriptionExpiresAt) return true;
  return new Date(user.subscriptionExpiresAt).getTime() > Date.now();
}

/** Returns the plan the DB effectively grants right now (expired premium = free). */
export function effectivePlan(user) {
  return isPremiumActive(user) ? "premium" : "free";
}

export function toPublicUser(user) {
  if (!user) return null;
  const plain = typeof user.toObject === "function" ? user.toObject() : { ...user };
  return {
    id: String(plain._id || plain.id),
    name: plain.name,
    email: plain.email,
    image: plain.image || null,
    role: plain.role || "customer",
    isBlocked: Boolean(plain.isBlocked),
    businessName: plain.businessName || null,
    subscriptionPlan: effectivePlan(plain),
    subscriptionExpiresAt: plain.subscriptionExpiresAt || null,
  };
}
