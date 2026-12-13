# SouthWestShoot

The Southwest Shoot platform: original orange/charcoal branding, videos and flyers, an admin workspace, and accounts for models and photographers. Gallery remains removed.

## Development

Requires Node.js **22.13 or newer**.

```sh
npm ci
npm run dev
```

Open http://localhost:3000. Validate and start the production server with:

```sh
npm run build
npm start
```

The Express server serves the existing HTML, CSS, scripts, and assets directly.
`npm run build` validates source syntax. There is no compiled output directory.

In SiteGround **Site Tools → Node.js → Deployment Options**, select the
**Express** framework preset, Node 22.13+, npm, and **Use lock file from repository**.
Set the build command to `npm run build` (enter `run build` if SiteGround already
shows the npm prefix). The `start` script launches `server.mjs` on the platform's
port. Update the preset before deploying this version. Keep the existing
`DATABASE_URL`, `DATA_DIR`, and Stripe settings. Use the deployed HTTPS URL for
`APP_ORIGIN`.

## Environment variables

Actual secrets belong in hosting settings or an ignored `.env.local`, never in GitHub. `.env.example` contains names and non-secret examples only.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Optional PostgreSQL connection string. Leave blank until ready to configure it. Both `postgresql://` and `postgres://` URLs are accepted. When set, the app uses PostgreSQL and creates its tables on first access. |
| `APP_ORIGIN` | Exact browser origin, e.g. `https://southwestshoot.com`. Required for browser write requests in production. Use the actual temporary project origin while testing there. |
| `APP_ALLOWED_ORIGINS` | Optional comma-separated list of additional browser origins, such as a www alias or the SiteGround preview URL. Checkout returns to the canonical `APP_ORIGIN`. |
| `DATA_DIR` | Absolute private persistent directory for uploaded images. When `DATABASE_URL` is blank, it also holds the SQLite fallback database. Defaults to `./data` locally. |
| `NODE_ENV` | Defaults to `development` with `npm run dev` and `production` with `npm start`. |
| `PORT` | Supplied by SiteGround / the hosting platform. No production port is hardcoded. |
| `HOST` | Optional bind address. Defaults to `0.0.0.0` in production and `127.0.0.1` in development. |

**Database selection:** a non-empty `DATABASE_URL` selects PostgreSQL. An empty/unset URL selects SQLite. A configured PostgreSQL connection failure prevents startup; the app does not silently switch to a different database. Adding a URL starts a new database; it does not automatically copy existing SQLite accounts or records. Plan that migration before switching an existing live site.

## Signup and approval email

In SiteGround **Site Tools → Node.js → Deployment Options**, set `SMTP_USER` to
the full sending Gmail address and `SMTP_APP_PASSWORD` to a Google App Password
created with 2-Step Verification. `ADMIN_NOTIFICATION_EMAIL` defaults to
`pixbymarko@gmail.com`. Keep `APP_ORIGIN` set to the live HTTPS URL for the links in
emails. Save and deploy. No database migration is needed.

New signups get a confirmation and a verification link. The admin gets a review
alert. Membership approvals and shoot request decisions email the applicant.
Approved paid shoots include an invoice with a QR code that opens the member's
private request and payment status. Checkout uses the invoiced amount. Members
can also request a one-time password reset link from the sign-in page. Delivery
failures are logged without interrupting account or attendance actions.

The app uses the connection string as supplied, including its TLS settings. For remote production databases, configure verified TLS according to your database provider (for example, `sslmode=verify-full` with the appropriate trusted certificate). Do not put the real connection URL in `.env.example`.

Uploaded images remain filesystem-backed even when PostgreSQL is enabled, so **`DATA_DIR` must persist across redeployments**. This source is not ready for an ephemeral-filesystem host such as Cloud Run without durable media storage changes. A blank `DATABASE_URL` also requires persistent disk for SQLite; use a single app instance in that mode.

## Accounts and administration

- Admin: `/#admin` — member review, approval/suspension, event editing and publication, capacity-aware attendance decisions, website copy settings, password resets, and audit history.
- Signup: `/#signup` — models and photographers apply for membership.
- Member workspace: `/#dashboard` — profiles, portfolio images, availability, public visibility, and shoot requests.
- Directory: `/#members` — approved members who opt into publishing their profiles.

Original paths such as `/events`, `/models`, `/photographers`, `/login`, and `/admin` redirect into the working app.

No account database, passwords, private uploads, `.env` files, WordPress backups, or local admin-access notes are committed. Provision the hosting admin separately, with the same database environment used by the running app:

```sh
node --env-file=.env.local scripts/create-admin.mjs --email owner@example.com --output /absolute/private/path/admin-access.txt
```

If using hosting-injected variables, omit `--env-file`. The generated access note must stay outside the public web root. The provisioner uses `DATABASE_URL` when set, or the SQLite fallback otherwise. It does not create a hardcoded default admin password.

Account recovery (including admin recovery):

```sh
node --env-file=.env.local scripts/reset-account.mjs --email owner@example.com --output /absolute/private/path/reset-access.txt
```

Members can request an emailed reset link when SMTP is configured. Admins can also generate a reset link. Member approval and email verification are separate actions.

## Stripe event payments

Set a USD admission price in **Admin → Manage shoots**. An approved member can
book directly from The Shoots page. Paid bookings hold a spot for Stripe Checkout.
The server checks Stripe when the member views their invoice and periodically
checks outstanding sessions, so a booking can confirm even if the browser is
closed. It also releases holds when Stripe reports the session expired. Free
bookings confirm immediately. Previously approved requests can still pay from
**My shoot requests**.

Set `STRIPE_SECRET_KEY` and use `APP_ORIGIN` for the exact public URL. The app
also accepts Model Escape's `NEXT_PUBLIC_SITE_URL` as a fallback when
`APP_ORIGIN` is unset. Use a Stripe test key for the first run.

New paid spot reservations show a $2.50 service fee and a 2.5% processing
fee on admission, rounded to the nearest cent. Both appear on the shoot, in
checkout, and on the invoice. Set the matching `STRIPE_PUBLISHABLE_KEY` in SiteGround or
enter it in **Admin → Payments → On-site checkout** for the themed Stripe payment form.
Paid member checkout requires a matching publishable key. The admin-only $1 diagnostic uses Stripe’s hosted test page.

For immediate background reconciliation and refund updates, you can also set
`STRIPE_WEBHOOK_SECRET` and create a Stripe snapshot webhook at
`https://<your-app-host>/api/billing/webhook` for `checkout.session.completed`,
`checkout.session.expired`, and `charge.refunded`. Stripe recommends webhooks
for reliable fulfillment. On this integration, Stripe's API response or signed
webhook event verifies payment. The browser redirect alone does not confirm it.

**Admin → Payments** shows amounts, checkout status, and refunds. Use Actions
to cancel a pending checkout or refund the remaining balance of a paid booking.
The confirmation shows the effect on the payment. To release a confirmed spot
after a refund, update the attendance request.
This flow handles one-time card admission in USD for a single Stripe account.

## Validation

```sh
npm run check
npm test
npm run build
```

The integration suite uses an isolated SQLite database by default. To exercise PostgreSQL, point `TEST_DATABASE_URL` at a **fresh, disposable test database**. Never use a live database: the suite creates test accounts and requests.

```sh
TEST_DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/disposable_test npm test
```

Original media provenance is in `asset-sources.json`. The WordPress archive and local account data remain outside this repository.

## Profile locations

The bundled U.S. city and town picker uses the [2026 Census Gazetteer places
and legal county subdivisions](https://www.census.gov/geographies/reference-files/time-series/geo/gazetteer-files.2026.html),
ordered using [2025 city and town](https://www.census.gov/data/datasets/time-series/demo/popest/2020s-total-cities-and-towns.html)
and [metro population estimates](https://www.census.gov/data/datasets/time-series/demo/popest/2020s-total-metro-and-micro-statistical-areas.html).
Regenerate the index with `scripts/build-us-locations.py` and the national ZIP
and CSV files from those sources. Event venues remain free-form.
