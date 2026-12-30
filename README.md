# Southwest Shoot

Southwest Shoot is an Express and Node.js website for photography events. It serves the HTML, CSS, JavaScript, flyers, and videos in [`public/`](public/) and provides member profiles, shoot booking, and an admin workspace. The live site is [southwestshoot.com](https://southwestshoot.com/).

## 1. Run the site locally

Install Node.js **22.13 or newer**, npm, and Git. Clone the branch used by the SiteGround project.

```sh
git clone --branch codex/lean-siteground-build https://github.com/marko-nernd/SouthWestShoot.git
cd SouthWestShoot
npm ci
```

For a fresh checkout, create `.env.local` with the following settings. Leave any existing `.env.local` in place and edit it directly.

```dotenv
NODE_ENV=development
APP_ORIGIN=http://localhost:3000
```

```sh
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The app creates a local SQLite database at `data/southwest.sqlite` and keeps uploaded media under `data/uploads/`. The homepage and admin sign-in work locally with SQLite. Member signup requires the email settings in step 5.

`npm run build` checks the source syntax. Express serves the source directly, so there is no generated build directory.

## 2. Create the first administrator

Run this from the same checkout and with the same database configuration as the app. Replace `owner@example.com` with your admin email.

```sh
access_dir=$(mktemp -d)
node --env-file=.env.local scripts/create-admin.mjs \
  --email owner@example.com \
  --output "$access_dir/admin-access.txt"
```

Open the private access note to get the generated temporary password. Sign in at `/#login`, choose a new password, then open `/#admin/overview`. Delete the note after changing the password. For a hosted app, run the command where it can reach the hosting database with the production variables available. Omit `--env-file=.env.local` if those variables are already in the shell environment.

For an existing admin account, use `scripts/reset-account.mjs` with the same `--email` and `--output` arguments. It writes a one-time password reset link that expires in 60 minutes. Use a new private output file for each run.

## 3. Configure PostgreSQL and media storage

For a new production site, create a PostgreSQL database and an app database user in SiteGround. Give the user permission to connect and create the app's tables. Set `DATABASE_URL` using the provider's connection details and TLS settings. The format is `postgresql://USER:PASSWORD@HOST:5432/DATABASE`. URL-encode any reserved characters in the password.

The app creates tables when it starts. Switching from SQLite to PostgreSQL creates the schema but leaves existing rows in SQLite. To rebuild an existing site, back up the database and uploaded media together. Keep the existing `DATABASE_URL` and `DATA_DIR` when redeploying, or restore the data into the new environment and verify it before switching traffic.

Set `DATA_DIR` to an absolute, private, writable directory that persists across deployments. It holds uploaded media even with PostgreSQL. The app stores media metadata in the database, so both the database and the upload files are needed for a complete restore.

## 4. Create the SiteGround project

1. In the SiteGround Client Area, open **Websites → Node.js Projects**. Create a project from GitHub and select `marko-nernd/SouthWestShoot` and the `codex/lean-siteground-build` branch. For an existing project, select the branch in its deployment settings.
2. In **Site Tools → Node.js → Deployment Options**, select **Express**, Node.js **22.13 or newer**, and **npm**. Enable **Use lock file from repository**. Set the build command to `npm run build`. If the interface already supplies the npm prefix, enter `run build`. The package's `npm start` command runs `server.mjs` on the port supplied by SiteGround. [SiteGround build settings](https://www.siteground.com/kb/node-js-build-settings)
3. Add the runtime variables below under **Environment Variables**. For the initial test deployment, use the project's temporary HTTPS address as `APP_ORIGIN`. Select **Save and Deploy**.
4. After testing, use **Change Primary Domain** in the Node.js Projects list to assign `southwestshoot.com` if it is a new project. Follow the DNS steps shown in SiteGround when needed. Set `APP_ORIGIN=https://southwestshoot.com` and deploy again so login, checkout, and email links use the live domain. [SiteGround domain setup](https://www.siteground.com/kb/change-domain-node-js-project)
5. Check the deployment logs and open the live site. With the GitHub repository linked, pushes to the selected branch deploy automatically. [SiteGround GitHub deployment](https://www.siteground.com/blog/hosting-node-js-projects-with-siteground)

| Variable | Value or purpose |
| --- | --- |
| `NODE_ENV` | Use `production` on SiteGround. |
| `APP_ORIGIN` | The exact public HTTPS origin, for example `https://southwestshoot.com`. |
| `APP_ALLOWED_ORIGINS` | Optional comma-separated list of additional origins, such as a preview domain you also use. |
| `DATABASE_URL` | PostgreSQL connection string. An empty value uses SQLite. |
| `DATA_DIR` | Absolute path to persistent private media storage. Also holds SQLite when enabled. |
| `HOST` | Optional. The production default is `0.0.0.0`. |
| `PORT` | Leave this to SiteGround. The local default is `3000`. |

Keep credentials in SiteGround or in the ignored local `.env.local` file. [`.env.example`](.env.example) lists the supported variables. `NEXT_PUBLIC_SITE_URL` is a fallback for older deployments that lack `APP_ORIGIN`.

## 5. Set up signup and notification email

1. Enable 2-Step Verification on the Google account that will send mail and generate a Google App Password. [Google App Password setup](https://support.google.com/accounts/answer/185833)
2. Add `SMTP_USER` with the sender's full Gmail or Google Workspace address, `SMTP_APP_PASSWORD` with the App Password, and `ADMIN_NOTIFICATION_EMAIL` with the address that should receive new signup alerts. Redeploy.
3. Sign up with a test member address. Verify that the email link opens the dashboard and that the admin receives the review alert. Approve the account in **Admin → Members & approvals** and confirm the approval email arrives.

New members verify their email before entering the dashboard. Admin approval publishes their profile in **Creatives**. You can edit mail content in **Admin → Settings → Email templates**. If signups are unavailable, check that SMTP is configured, confirm the public `APP_ORIGIN`, and look in the app logs for the email delivery error.

## 6. Set up Stripe and publish your first shoot

1. Set `STRIPE_SECRET_KEY` and `STRIPE_PUBLISHABLE_KEY` with the matching Stripe test keys. The publishable key can also be set in **Admin → Payments → On-site checkout**. Save and deploy. [Stripe API keys](https://docs.stripe.com/keys)
2. In **Admin → Manage shoots**, create a shoot with a flyer, location, date and times, separate model and photographer prices, and a capacity for each role. Publish it when ready.
3. In **Admin → Settings**, set the global service fee and processing percentage. The defaults are **$2.50** and **2.5%**. Under **Discount codes and QR links**, create a percentage discount that members can type or scan. The discount applies to admission and the processing fee uses the discounted admission amount.
4. Use an approved test member to choose **Request a Spot** and complete a test payment. Check that the spot is confirmed and the invoice with its QR code appears in **My Payments**. Confirm the same transaction appears in **Admin → Payments** and Stripe test transactions. Free shoots confirm without a payment.
5. Switch both keys to their live versions when ready to accept real payments. If you enable a webhook, set `STRIPE_WEBHOOK_SECRET` and configure a Stripe snapshot endpoint at `https://southwestshoot.com/api/billing/webhook` for `checkout.session.completed`, `checkout.session.expired`, and `charge.refunded`. Without a webhook, the app checks payment status through Stripe. [Stripe webhooks](https://docs.stripe.com/webhooks)

## 7. Customize the site and check the launch

- **Admin → Website content** manages homepage copy, slides, and partner logos. Bundled images and videos live in [`public/media/assets/`](public/media/assets/) and appear under **Admin → Media → Assets**. Old `/assets/` URLs still resolve. The website editor can select compatible files from Media Library or Assets. The source media is listed in [`asset-sources.json`](asset-sources.json).
- **Admin → Settings** manages the website title, colors and fonts, maintenance mode, email templates, checkout fees, and discounts.
- **Admin → Media** lets you review uploads. Confirm a test upload remains accessible after redeploying.
- Test sign-in, email verification, an approved member profile, and a booking. If sign-in says “Request Origin Not Allowed,” check the HTTPS origin in `APP_ORIGIN` and add any intentional aliases to `APP_ALLOWED_ORIGINS`.

## Development checks

```sh
npm run build
npm test
```

The tests use isolated SQLite databases by default. To test the platform against PostgreSQL, use `TEST_DATABASE_URL` with a fresh disposable database. The test suite creates and changes records, so use a test database separate from any live site.

The U.S. profile location picker is generated by [`scripts/build-us-locations.py`](scripts/build-us-locations.py) from the [2026 Census Gazetteer places and legal county subdivisions](https://www.census.gov/geographies/reference-files/time-series/geo/gazetteer-files.2026.html), ordered with [2025 city and town estimates](https://www.census.gov/data/datasets/time-series/demo/popest/2020s-total-cities-and-towns.html) and [metro population estimates](https://www.census.gov/data/datasets/time-series/demo/popest/2020s-total-metro-and-micro-statistical-areas.html).


## Mobile app API

The versioned public API starts at `https://southwestshoot.com/api/v1`. **Admin → API** links to example responses. Native iOS and Android clients can call these HTTPS endpoints without an API key.

| Endpoint | Response |
| --- | --- |
| `GET /site` | `{site}` with the display title, logo path, and brand colors. |
| `GET /shoots?status=published&page=1` | `{shoots, pagination}` with up to 25 shoot summaries, newest first. Omit `status` for both public statuses or use `archived` for past events. Send `pagination.nextPage` as `page` until it returns `null`. |
| `GET /shoots/{id}` | `{shoot}` with its summary, description, schedule, admission, and optional Destination travel and Before You Book details. |

Resolve `logoPath`, `imagePath`, and `webPath` against the site origin. Admission values are integer USD cents and cover admission. Checkout calculates fees separately. Timestamps include their stored offset when available. The multi-day schedule currently uses the same Arizona time convention as the website. Destination arrival and departure guidance uses destination-local time as entered by the organizer.

The public API excludes draft and sandbox shoots and gives the same response whether a site session is present or absent. Unknown or unavailable shoots return 404.

### Mobile member API

All endpoints below use the same `/api/v1` prefix. Sign in with an existing model or photographer account. Sign-up, email verification, and password recovery are handled on the website under `/#signup`, `/#verify-email`, and `/#forgot-password`.

For writes, send `Content-Type: application/json` and `X-SW-Request: 1`. Send `Authorization: Bearer <accessToken>` for authenticated requests. Store the token in iOS Keychain or Android secure storage. On 401, sign in again. Tokens expire after seven days. Signing out revokes the current token. Website password changes and account suspension also revoke mobile sessions. Member email verification and approval rules apply.

| Endpoint | JSON request and result |
| --- | --- |
| `POST /auth/sign-in` | `{email, password}` returns `{accessToken, tokenType, expiresAt, user}`. |
| `POST /auth/sign-out` | Send `{}` to revoke the bearer token. Returns `{ok}`. |
| `GET /me` | `{user}` including status and email verification flags. |
| `PATCH /me/profile` | Send changed profile fields such as `{firstName, lastName, bio}`. Returns `{user}`. |
| `POST /me/photos` | `{data}` with a JPEG, PNG, or WebP data URL up to 5 MB decoded. Save the returned `id` to `avatar` or `portfolio` in the profile. |
| `GET /me/photos/{id}` | Image bytes for an authorized profile photo. |
| `GET /bookings` | `{requests}` for the signed-in member. |
| `POST /bookings` | `{eventId, note?}` returns a `requestId` and booking status. A paid shoot normally returns a Stripe Checkout `url` and server-calculated fees. |
| `GET /bookings/{id}` | `{request}` with admission, the payment status, refund quote where eligible, and an `invoiceQr` path if available. |
| `GET /payments` | `{payments}` containing the member's bookings with payment records. Use each record's `payment` field for totals, fees, refunds, and status. |
| `POST /checkout` | `{requestId, discountCode?}` resumes a pending payment. An empty discount code clears the applied discount. |
| `GET /bookings/{id}/qr` | GIF for an eligible paid invoice. |
| `POST /bookings/{id}/cancel` | `{refundCents}` from `cancellationQuote.remaining` confirms an eligible cancellation. Review the updated booking for refund status. |

Open the Stripe Checkout URL in the system browser. Stripe sends the browser to a page that tells the member to return to the app. Refresh `GET /bookings/{id}` on app resume. The backend confirms the reservation only after server-side Stripe verification. If booking returns `checkoutError` without a URL, keep the `requestId` and retry through `POST /checkout`. The website continues using its embedded checkout.

### Native administrator API

The mobile Admin workspace uses the `/api/v1/admin/` namespace. Send `POST session` with an administrator email and password to start a session. Only approved administrators who have completed verification and changed any temporary password can sign in. The response contains a separate, eight-hour administrator bearer token. Use `GET session` to check it and `DELETE session` to revoke it. Browser cookies and native member tokens are rejected by this namespace.

Send `Authorization: Bearer <accessToken>` for administrator calls. JSON writes require `Content-Type: application/json` and `X-SW-Request: 1`. MP4 slide uploads use `video/mp4` with the same request header.

- `overview`, `members`, `users/:id`, `members/:id/role`, and `reset/:id` support dashboard data, profile edits, approvals, role corrections, and member password reset links.
- `events`, `events/:id/attendees`, `events/:id/draft-disposition`, `removed-drafts`, `requests/:id`, and `destination-travel` cover shoots, attendance, and travel sets.
- `payments`, `payments/:requestId/cancel`, `payments/:requestId/refund`, and `payments/connection` delegate to the website's Stripe handlers. Payment actions keep the existing attempt and amount checks.
- `notifications`, `notifications/:id`, `media`, `files/:id`, `uploads`, `slides`, `slides/video`, and `partners` support messaging and content.
- `settings`, `branding`, `checkout-fees`, `discounts`, `maintenance`, `email-templates`, `activity`, and `password` support site management. Changing an administrator password revokes all existing sessions.

### Staff access

Open **Admin → Staff access** on the website or in the mobile administrator workspace. The oldest approved administrator becomes the sole Super Admin when staff access is initialized. The Super Admin can create staff accounts, assign access levels, disable access, and renew a pending setup link. Existing administrator accounts without an assignment can be assigned a level from the staff list.

| Level | Access |
| --- | --- |
| Super Admin | All administration and staff access management |
| Admin | Site operations, payments and refunds, global settings, and the activity log. One active account. |
| Manager | Shoots, destination travel, attendance, member profiles and approvals, notifications, and media review |
| Editor | Website copy, community content, slides, partner logos, and website media |

The staff setup link expires in 60 minutes and can be used once. Staff access changes revoke that account’s current sessions. The browser and mobile APIs enforce the same permissions.

## Bookings and creative tools

The Express app creates its additional tables in the configured database at startup. Back up the database first and use the existing database and uploads settings. Run `npm ci` and `npm run build` before restarting. There is no manual import.

- **Dashboard → Collaborations** shows confirmed bookings, the member's own sessions, saved profiles, invitations, invite links and promotion preferences. Collaboration history requires a mutual match and both check-ins. Staff award the public badge manually. Attendance scores stay in Operations.
- **Admin → Manage shoots → Duplicate** creates a draft with the original dates, pricing, flyer, travel selection and shoot release. Review the dates before publishing. Bookings, individual assignments, transactions and signatures stay with the original.
- **Admin → Operations** includes schedules, attendance, verification, referral rewards, profit, campaigns and the test center. Record no-shows after a shoot. A referral earns one credit when an approved invitee checks in. Provide the reward separately and record it under Referrals. Credits do not change checkout prices.
- **Campaigns** uses the existing email configuration plus `CAMPAIGN_POSTAL_ADDRESS` for the footer. New and existing members must opt in. Preview the filtered recipient count before sending. Queue processing rechecks subscription and email address. Use the existing operations job for batches beyond the first 15. A failed attempt appears in campaign history.
- **Wallet passes** use the existing invoice QR link. Check-in still validates the booking on the server. Set the public HTTPS origin and provider variables in SiteGround. Use PEM values with real line breaks or literal `\n`. Keep keys outside Git. The test center reports whether settings are present. Confirm actual installation and scanning on a device.
  - [Apple Wallet](https://developer.apple.com/documentation/walletpasses/building-a-pass) requires the pass identifier, team, WWDR intermediate, certificate and signing key listed in `.env.example`. Set the password only for an encrypted key.
  - [Google Wallet](https://developers.google.com/wallet/generic/web) needs a generic class ID including its issuer prefix and an authorized service account email and private key. Use a test account before enabling general access.
