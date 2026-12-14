# PizzaHub Server

Express 5 backend for **PizzaHub**, a pizza ordering & delivery platform with three roles
(`customer`, `vendor`, `admin`). Authentication is handled by **Better Auth**
(email/password + Google OAuth, MongoDB adapter, JWT plugin); business APIs live here and
nothing about them is duplicated in the frontend.

- Client repository: https://github.com/Sabiha74/PizzaHub-client
- Live website: _add the deployed client URL here after deployment_

## Tech stack & packages

| Package | Purpose |
| --- | --- |
| `express` 5 | HTTP API server |
| `better-auth` + `@better-auth/mongo-adapter` | Auth, sessions, Google OAuth, JWT issuance/verification |
| `mongoose` / `mongodb` | Business collections (`menuItems`, `orders`, `transactions`) |
| `stripe` | Premium subscription Checkout Sessions + webhooks |
| `multer` | Multipart image uploads (forwarded to ImgBB) |
| `zod` | Server-side request validation |
| `cors`, `dotenv` | CORS (env-driven origin), environment config |
| `jsonwebtoken` | Available for token utilities (verification uses Better Auth JWKS) |

## Collections

Better Auth manages `user`, `session`, `account`, `verification`, `jwks`.
Business collections (Mongoose, models in `models/`):

- **menuItems** — `vendorId`, `itemName`, `category`, `description`, `price`, `location`,
  `images[]`, `status` (`pending`/`approved`/`rejected`/`inactive`), timestamps.
- **orders** — `itemId`, `vendorId`, `customerId`, `deliveryDate`, `deliveryAddress`,
  `message`, `status` (`pending`/`accepted`/`rejected`/`cancelled`), timestamps.
- **transactions** — `vendorId`, `plan`, `amount`, `currency`, `stripeSessionId` (unique),
  `stripeSubscriptionId`, `status`, timestamps.

User fields (Better Auth `additionalFields`): `role`, `isBlocked`, `businessName`,
`subscriptionPlan` (`free`/`premium`), `subscriptionExpiresAt`. A Better Auth
`databaseHooks.user.create.before` hook downgrades any public-signup `role: "admin"` to
`customer` — admins are promoted manually in MongoDB only.

## Run locally

```bash
npm install
cp .env.example .env   # fill in real values (see below)
npm run seed           # optional: demo premium vendor + 8 approved items
npm run dev            # nodemon, http://localhost:5000
npm start              # production
```

## Environment variables

| Name | Notes |
| --- | --- |
| `PORT` | Server port (default 5000) |
| `MONGODB_URI` | MongoDB connection string (legacy alias `MONGO_URI` also accepted) |
| `CLIENT_URL` | Frontend origin for CORS/trusted origins (e.g. `http://localhost:3000`) |
| `BETTER_AUTH_SECRET` / `BETTER_AUTH_URL` | Better Auth secret and this server's public URL |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google OAuth credentials |
| `STRIPE_SECRET_KEY` | Server-side only |
| `STRIPE_WEBHOOK_SECRET` | `whsec_…` from the Stripe webhook endpoint |
| `STRIPE_PRICE_ID` | Optional premium price; if unset a $20/mo price is created |
| `IMGBB_API_KEY` | Server-side only, used by the upload endpoint |

## API summary

- `ALL /api/auth/*` — Better Auth (sign-up/in, Google, `GET /token`, `GET /jwks`, …)
- `GET /api/menu-items?search=&category=&location=&sort=price-asc|price-desc` — public, approved only
- `GET /api/menu-items/featured` — homepage featured (premium vendors first)
- `GET /api/menu-items/:id` — detail (pending items only visible to owner/admin)
- `POST /api/menu-items` (vendor) — creates item as `pending`
- `GET /api/menu-items/mine`, `PATCH/DELETE /api/menu-items/:id` (owning vendor)
- `GET /api/menu-items/admin/all`, `PATCH /api/menu-items/admin/:id/status` (admin)
- `POST /api/orders` (customer), `GET /api/orders/mine` (customer),
  `GET /api/orders/vendor` (vendor), `GET /api/orders/:id` (participants/admin),
  `PATCH /api/orders/:id/status` (vendor accept/reject, customer cancel — pending only)
- `GET /api/me`, `PATCH /api/me/profile` (whitelisted fields only)
- `GET /api/admin/users?search=&role=`, `PATCH /api/admin/users/:id/block`,
  `GET /api/admin/transactions` (admin)
- `POST /api/upload/image` (multipart `image`, ≤5 MB, JPEG/PNG/WebP/GIF → ImgBB URL)
- `POST /api/subscriptions/checkout` (vendor) — Stripe Checkout Session (subscription mode)
- `POST /api/stripe/webhook` — **raw-body, signature-verified**; only this activates Premium
- `GET /api/stats/customer|vendor|admin` — dashboard statistics

Rules enforced on the server: free plan ≤ 3 active items (checked on vendor activation
and admin approval), vendors cannot order their own items, duplicate active order for the
same item+date → `409`, processed orders are immutable, premium is never activated from a
browser redirect.

## Challenge 1 — Advanced search & sorting

`GET /api/menu-items` accepts `search` (case-insensitive item-name regex),
`category` (one of the six menu categories), `location` (case-insensitive),
and `sort` = `price-asc` | `price-desc` (default newest). Only `approved` items are
returned; premium vendors' items are featured first on the homepage endpoint.

## Challenge 2 — JWT / token verification

The Better Auth server enables the **JWT plugin** (`plugins: [jwt()]`). The client
obtains a short-lived JWT from `GET /api/auth/token` (session-cookie authenticated) and
sends it as `Authorization: Bearer …`. `middleware/authMiddleware.js` verifies it with
`auth.api.verifyJWT` (JWKS-backed: signature, issuer/audience and expiry are checked —
invalid/expired tokens get `401`), then loads the user **fresh from MongoDB** so `role`,
`isBlocked` and subscription are always trusted DB values, never token claims or request
bodies. `requireRole('admin' | 'vendor' | 'customer')` returns `403` on role mismatch.
A valid session cookie is accepted as a fallback. Blocked users receive `403` on every
protected route.

## Challenge 3 — Professional appearance

(Served by the client repo; the API supports it via the featured endpoint, per-role
statistics endpoints for dashboard charts, premium-first ordering, and consistent
`{ message }` error payloads that the UI turns into toasts.)
