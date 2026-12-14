import mongoose from "mongoose";

export const MENU_CATEGORIES = [
  "Classic Pizzas",
  "Vegetarian Pizzas",
  "Meat Lovers",
  "Specialty / Gourmet Pizzas",
  "Sides & Appetizers",
  "Beverages & Desserts",
];

export const MENU_ITEM_STATUSES = ["pending", "approved", "rejected", "inactive"];

const menuItemSchema = new mongoose.Schema(
  {
    vendorId: { type: String, ref: "User", required: true, index: true },
    itemName: { type: String, required: true, trim: true, maxlength: 120 },
    category: { type: String, required: true, enum: MENU_CATEGORIES },
    description: { type: String, required: true, maxlength: 2000 },
    price: { type: Number, required: true, min: 0 },
    location: { type: String, required: true, trim: true, maxlength: 120 },
    images: { type: [String], default: [] },
    status: { type: String, enum: MENU_ITEM_STATUSES, default: "pending", index: true },
  },
  { collection: "menuItems", timestamps: true }
);

menuItemSchema.index({ status: 1, createdAt: -1 });
menuItemSchema.index({ itemName: "text", description: "text", location: "text" });

export default mongoose.models.MenuItem || mongoose.model("MenuItem", menuItemSchema);
