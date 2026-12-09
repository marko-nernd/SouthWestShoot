# SouthWestShoot

Basic Model Escape-inspired Next.js starter with charcoal and pink styling and responsive placeholder pages. No database, payments, real authentication, private data or credentials are included.

## Development
Use Node.js 22.13 or newer. Run `npm install`, then `npm run dev` and open http://localhost:3000.

## SiteGround Node.js deployment
Connect this repository, branch `main`, using the Next.js preset, Node 22, and npm. Set the build command to `npm run build` (enter only `run build` if the interface already supplies npm). The start script is `npm run start` / `next start`; the hosting platform supplies the runtime port.

This project uses a standard Next.js server build in `.next`, NOT a static export. Do not publish an `out` folder or enable `output: 'export'` while using this Node.js deployment. After changing settings, choose Save and Deploy and inspect deployment/runtime logs if startup fails.

No environment variables or database are required for this starter. Leave the lockfile option off until a package-lock.json is committed.

Pages: Home, Events, Models, Photographers, Host, Membership, Sign in. These are starting templates; bookings, accounts, payments and submissions are not implemented.
