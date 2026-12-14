import mongoose from "mongoose";

// Better Auth owns the `user` collection; this model only mirrors it for
// read/ownership queries in business APIs. Auth writes stay in Better Auth.
const userSchema = new mongoose.Schema(
  {
    name: { type: String },
    email: { type: String },
    image: { type: String, default: null },
    role: { type: String, enum: ["customer", "vendor", "admin"], default: "customer" },
    isBlocked: { type: Boolean, default: false },
    businessName: { type: String, default: null },
    subscriptionPlan: { type: String, enum: ["free", "premium"], default: "free" },
    subscriptionExpiresAt: { type: Date, default: null },
  },
  { collection: "user", timestamps: true }
);

userSchema.index({ email: 1 });
userSchema.index({ role: 1 });

export default mongoose.models.User || mongoose.model("User", userSchema);
