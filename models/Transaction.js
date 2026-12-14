import mongoose from "mongoose";

const transactionSchema = new mongoose.Schema(
  {
    vendorId: { type: String, ref: "User", required: true, index: true },
    plan: { type: String, enum: ["free", "premium"], default: "premium" },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: "usd" },
    stripeSessionId: { type: String, unique: true, sparse: true },
    stripeSubscriptionId: { type: String, default: null },
    status: { type: String, enum: ["pending", "paid", "failed", "cancelled"], default: "pending", index: true },
  },
  { timestamps: true }
);

export default mongoose.models.Transaction || mongoose.model("Transaction", transactionSchema);
