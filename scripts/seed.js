import "dotenv/config";
import mongoose from "mongoose";
import MenuItem from "../models/MenuItem.js";
import User from "../models/User.js";

/**
 * Seeds a demo vendor + approved menu items so the homepage/menu have real
 * content. Run with: npm run seed   (idempotent: demo items are refreshed)
 * The demo vendor is a display record; sign up as a real vendor in the app
 * to manage items through the dashboard.
 */

const DEMO_VENDOR = {
  name: "Demo Slice House",
  email: "demo-vendor@pizzahub.local",
  businessName: "Demo Slice House",
  role: "vendor",
  subscriptionPlan: "premium",
  subscriptionExpiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
};

const ITEMS = [
  {
    itemName: "Classic Pepperoni",
    category: "Classic Pizzas",
    description: "Hand-stretched dough, rich tomato sauce, mozzarella and crispy pepperoni cups.",
    price: 14.99,
    location: "Downtown",
    images: ["https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=900&q=80"],
  },
  {
    itemName: "Margherita Fresca",
    category: "Vegetarian Pizzas",
    description: "San Marzano tomatoes, fresh mozzarella, basil and a drizzle of olive oil.",
    price: 12.49,
    location: "Riverside",
    images: ["https://images.unsplash.com/photo-1574071318508-1cdbab80d002?auto=format&fit=crop&w=900&q=80"],
  },
  {
    itemName: "Meat Lovers Feast",
    category: "Meat Lovers",
    description: "Pepperoni, sausage, bacon and ham over a double layer of mozzarella.",
    price: 18.99,
    location: "Downtown",
    images: ["https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?auto=format&fit=crop&w=900&q=80"],
  },
  {
    itemName: "Truffle Funghi Gourmet",
    category: "Specialty / Gourmet Pizzas",
    description: "Wild mushrooms, truffle cream, taleggio and thyme on a wood-fired base.",
    price: 21.5,
    location: "Old Town",
    images: ["https://images.unsplash.com/photo-1593560708920-61dd98c46a4e?auto=format&fit=crop&w=900&q=80"],
  },
  {
    itemName: "Garden Veggie Supreme",
    category: "Vegetarian Pizzas",
    description: "Bell peppers, red onion, sweet corn, olives and mushrooms with pesto base.",
    price: 13.99,
    location: "University District",
    images: ["https://images.unsplash.com/photo-1511689660979-10d2b1aada49?auto=format&fit=crop&w=900&q=80"],
  },
  {
    itemName: "Cheesy Garlic Knots",
    category: "Sides & Appetizers",
    description: "Golden garlic knots brushed with herb butter and parmesan, marinara dip included.",
    price: 7.99,
    location: "Downtown",
    images: ["https://images.unsplash.com/photo-1573140247632-f8fd74997d5c?auto=format&fit=crop&w=900&q=80"],
  },
  {
    itemName: "Tiramisu Cup",
    category: "Beverages & Desserts",
    description: "Classic Italian tiramisu with espresso-soaked ladyfingers and mascarpone.",
    price: 6.49,
    location: "Old Town",
    images: ["https://images.unsplash.com/photo-1571877227200-a0d98ea607e9?auto=format&fit=crop&w=900&q=80"],
  },
  {
    itemName: "BBQ Chicken Smokehouse",
    category: "Meat Lovers",
    description: "Smoky BBQ base, grilled chicken, red onion, bacon and coriander.",
    price: 17.49,
    location: "Riverside",
    images: ["https://images.unsplash.com/photo-1565299507177-0a7c5b6b0b1e?auto=format&fit=crop&w=900&q=80"],
  },
];

async function main() {
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
  await mongoose.connect(uri);

  let vendor = await User.findOne({ email: DEMO_VENDOR.email });
  if (!vendor) {
    vendor = await User.create(DEMO_VENDOR);
    console.log("Created demo vendor", vendor._id.toString());
  } else {
    Object.assign(vendor, DEMO_VENDOR);
    await vendor.save();
    console.log("Updated demo vendor", vendor._id.toString());
  }

  const names = ITEMS.map((i) => i.itemName);
  await MenuItem.deleteMany({ vendorId: vendor._id.toString(), itemName: { $in: names } });
  const created = await MenuItem.insertMany(
    ITEMS.map((item) => ({ ...item, vendorId: vendor._id.toString(), status: "approved" }))
  );
  console.log(`Seeded ${created.length} approved menu items`);

  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error("Seed failed:", error.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
