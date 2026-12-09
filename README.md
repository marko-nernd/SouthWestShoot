# SouthWestShoot

Basic Model Escape-inspired Next.js starter. Dark charcoal and pink styling, responsive navigation, and placeholder pages. No database, Stripe, real login, user records, or private credentials are included.

## Local development
Node.js 22.13+ required. Run `npm install`, then `npm run dev`. Open http://localhost:3000.

## Build and deploy
Run `npm run build`. This produces a static website in `out/`. Upload the CONTENTS of `out/` to your hosting document root. Copying the source repository alone will not deploy a working site. Configure your GitHub-to-host workflow to build first and publish `out/`. No PostgreSQL or environment secrets are needed.

Pages: Home, Events, Models, Photographers, Host, Membership, Sign in. Other than navigation, these are starting templates; no bookings, accounts, payments or submissions are implemented.
