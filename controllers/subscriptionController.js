import Stripe from "stripe";
import User from "../models/User.js";
import Transaction from "../models/Transaction.js";
import { isPremiumActive } from "../utils/subscription.js";

const PREMIUM_AMOUNT = 2000; // $20.00 when STRIPE_PRICE_ID is not configured
const PREMIUM_CURRENCY = "usd";

let cachedPriceId = null;

function getStripe() {
  if (!process.env.STRIPE_SECRET_KEY) throw new Error("Stripe is not configured (missing STRIPE_SECRET_KEY)");
  return new Stripe(process.env.STRIPE_SECRET_KEY);
}

async function resolvePriceId(stripe) {
  if (process.env.STRIPE_PRICE_ID) return process.env.STRIPE_PRICE_ID;
  if (cachedPriceId) return cachedPriceId;
  const product = await stripe.products.create({ name: "PizzaHub Vendor Premium" });
  const price = await stripe.prices.create({
    product: product.id,
    unit_amount: PREMIUM_AMOUNT,
    currency: PREMIUM_CURRENCY,
    recurring: { interval: "month" },
  });
  cachedPriceId = price.id;
  return cachedPriceId;
}

function clientUrl() {
  return process.env.CLIENT_URL || "http://localhost:3000";
}

// POST /api/subscriptions/checkout (vendor only) — creates a Stripe Checkout Session.
// Premium is NEVER activated here; only the verified webhook may activate it.
export async function createCheckoutSession(req, res) {
  try {
    const vendor = await User.findById(req.user.id);
    if (!vendor) return res.status(404).json({ message: "Vendor not found" });
    if (isPremiumActive(vendor)) {
      return res.status(400).json({ message: "Your Premium subscription is already active" });
    }

    const stripe = getStripe();
    const priceId = await resolvePriceId(stripe);

    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: `${clientUrl()}/payment-success`,
      cancel_url: `${clientUrl()}/payment-cancel`,
      metadata: { vendorId: vendor._id.toString(), plan: "premium" },
      subscription_data: { metadata: { vendorId: vendor._id.toString() } },
    });

    // Idempotent record keyed by the Stripe session id (unique index).
    await Transaction.findOneAndUpdate(
      { stripeSessionId: session.id },
      {
        vendorId: vendor._id.toString(),
        plan: "premium",
        amount: (session.amount_total ?? PREMIUM_AMOUNT) / 100,
        currency: session.currency || PREMIUM_CURRENCY,
        stripeSessionId: session.id,
        stripeSubscriptionId: session.subscription || null,
        status: "pending",
      },
      { upsert: true, returnDocument: "after" }
    );

    return res.json({ url: session.url, sessionId: session.id });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to create checkout session" });
  }
}

async function activatePremium(vendorId, subscriptionId, sessionId) {
  const vendor = await User.findById(vendorId);
  if (!vendor) return;

  let expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  if (subscriptionId) {
    try {
      const stripe = getStripe();
      const subscription = await stripe.subscriptions.retrieve(subscriptionId);
      const periodEnd = subscription.current_period_end || subscription.items?.data?.[0]?.current_period_end;
      if (periodEnd) expiresAt = new Date(periodEnd * 1000);
    } catch {
      // Fall back to the 30-day estimate; the DB stays the source of truth.
    }
  }

  vendor.subscriptionPlan = "premium";
  vendor.subscriptionExpiresAt = expiresAt;
  await vendor.save();

  if (sessionId) {
    await Transaction.findOneAndUpdate(
      { stripeSessionId: sessionId },
      { status: "paid", stripeSubscriptionId: subscriptionId || undefined },
      { returnDocument: "after" }
    );
  }
}

// POST /api/stripe/webhook — raw-body route, signature-verified. This (not the
// browser redirect) is the only path that activates Premium.
export async function handleStripeWebhook(req, res) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return res.status(400).json({ message: "Webhook secret is not configured" });

  let stripe;
  let event;
  try {
    stripe = getStripe();
    event = stripe.webhooks.constructEvent(req.body, req.headers["stripe-signature"], secret);
  } catch (error) {
    console.error("Stripe webhook signature verification failed:", error.message);
    return res.status(400).json({ message: "Invalid webhook signature" });
  }

  try {
    if (event.type === "checkout.session.completed") {
      const session = event.data.object;
      const vendorId = session.metadata?.vendorId;
      if (vendorId) await activatePremium(vendorId, session.subscription, session.id);
    } else if (event.type === "customer.subscription.deleted") {
      const subscription = event.data.object;
      const vendorId = subscription.metadata?.vendorId;
      if (vendorId) {
        await User.findByIdAndUpdate(vendorId, { subscriptionPlan: "free", subscriptionExpiresAt: null });
      }
    } else if (event.type === "checkout.session.expired") {
      const session = event.data.object;
      if (session.id) {
        await Transaction.findOneAndUpdate({ stripeSessionId: session.id }, { status: "cancelled" });
      }
    }
  } catch (error) {
    console.error("Webhook handling failed:", error.message);
    return res.status(500).json({ message: "Webhook handling failed" });
  }

  return res.json({ received: true });
}
