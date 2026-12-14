import mongoose from "mongoose";

export const ORDER_STATUSES = ["pending", "accepted", "rejected", "cancelled"];

const orderSchema = new mongoose.Schema(
  {
    itemId: { type: String, ref: "MenuItem", required: true, index: true },
    vendorId: { type: String, ref: "User", required: true, index: true },
    customerId: { type: String, ref: "User", required: true, index: true },
    deliveryDate: { type: String, required: true },
    deliveryAddress: { type: String, required: true, trim: true, maxlength: 500 },
    message: { type: String, default: "", trim: true, maxlength: 1000 },
    status: { type: String, enum: ORDER_STATUSES, default: "pending", index: true },
  },
  { timestamps: true }
);

orderSchema.index({ customerId: 1, itemId: 1, deliveryDate: 1, status: 1 });

export default mongoose.models.Order || mongoose.model("Order", orderSchema);
