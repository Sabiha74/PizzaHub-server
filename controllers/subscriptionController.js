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

function periodEndOf(subscription) {
  return subscription?.current_period_end || subscription?.items?.data?.[0]?.current_period_end || null;
}

async function activatePremium(vendorId, subscriptionId, sessionId) {
  const vendor = await User.findById(vendorId);
  if (!vendor) return;

  // Idempotency: Stripe may deliver the same event more than once. If this
  // session's transaction is already paid and Premium is active, do nothing.
  if (sessionId) {
    const existing = await Transaction.findOne({ stripeSessionId: sessionId }).lean();
    if (existing?.status === "paid" && isPremiumActive(vendor)) return;
  }

  let expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  if (subscriptionId) {
    try {
      const stripe = getStripe();
      const subscription = await stripe.subscriptions.retrieve(subscriptionId);
      const periodEnd = periodEndOf(subscription);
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

const TERMINAL_SUBSCRIPTION_STATUSES = ["canceled", "unpaid", "incomplete_expired"];

/** Syncs a vendor's plan from a Stripe subscription object (updated/deleted events). */
async function syncSubscription(subscription) {
  const vendorId = subscription.metadata?.vendorId;
  if (!vendorId || !TERMINAL_SUBSCRIPTION_STATUSES.includes(subscription.status) && subscription.status !== "active" && subscription.status !== "trialing") {
    // Unknown/other statuses (past_due, incomplete, paused…) leave the DB
    // untouched here; subscriptionPlan expiry is also computed from the date.
    if (!vendorId) return;
    if (!TERMINAL_SUBSCRIPTION_STATUSES.includes(subscription.status)) return;
  }

  if (TERMINAL_SUBSCRIPTION_STATUSES.includes(subscription.status)) {
    await User.findByIdAndUpdate(vendorId, { subscriptionPlan: "free", subscriptionExpiresAt: null });
    return;
  }

  const periodEnd = periodEndOf(subscription);
  await User.findByIdAndUpdate(vendorId, {
    subscriptionPlan: "premium",
    ...(periodEnd ? { subscriptionExpiresAt: new Date(periodEnd * 1000) } : {}),
  });
}

// POST /api/stripe/webhook — raw-body route, signature-verified. This (not the
// browser redirect) is the only path that activates Premium.
export async function handleStripeWebhook(req, res) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    // Without this, Premium can never activate — the browser success page is
    // NOT trusted, only this verified webhook updates the database.
    console.error(
      "Stripe webhook rejected: STRIPE_WEBHOOK_SECRET is not configured in server/.env. " +
        "Create a webhook endpoint for /api/stripe/webhook in the Stripe Dashboard (or use `stripe listen --forward-to localhost:5000/api/stripe/webhook`) and set its signing secret."
    );
    return res.status(400).json({ message: "Webhook secret is not configured" });
  }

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
      // Never activate on an unpaid session.
      if (session.payment_status && session.payment_status !== "paid") return res.json({ received: true });
      let vendorId = session.metadata?.vendorId;
      // Fallback: identify the vendor via the subscription's metadata.
      if (!vendorId && session.subscription) {
        try {
          const subscription = await getStripe().subscriptions.retrieve(session.subscription);
          vendorId = subscription.metadata?.vendorId;
        } catch {
          // activatePremium no-ops without a vendorId.
        }
      }
      if (vendorId) await activatePremium(vendorId, session.subscription, session.id);
    } else if (event.type === "customer.subscription.deleted" || event.type === "customer.subscription.updated") {
      await syncSubscription(event.data.object);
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
