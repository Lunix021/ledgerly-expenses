# Ledgerly

A personal ledger for shared bills, loans and repayments. Open a transaction to inspect the full bill and individual shares. Open a friend to copy their dated statement.

## Run locally

Use Node.js 24 LTS. From this directory run:

```sh
npm install
npm run dev
```

Open http://127.0.0.1:5173. React and Vite share the Express server during development. For the production build, run `npm run build` and then `npm start`. The server listens on your computer's loopback interface for personal use.

## Connect MongoDB

Copy `.env.example` to `.env`, set `MONGODB_URI` to your cluster connection string and restart the server. Use a database user with read/write access to the database named by `MONGODB_DB` and permit your computer's IP in the cluster network settings. Keep the connection string in the backend environment.

Create an account on the sign-in screen. Each account starts with an empty ledger. Local development with an empty URI stores accounts and ledgers in `.data/accounts.sqlite`. Production requires MongoDB. The original single-user ledger file or MongoDB document remains separate because it has no recorded owner.

Passwords use salted scrypt. The installed app creates its own session on first launch from an active browser sign-in. Sign out separately in each view. Both share the same origin and browser storage, so these are independent logout controls, not isolated security profiles. When both views use the same account, Chrome keeps the primary push registration so removing the installed app does not require an explicit logout. Opening the installed app with alerts enabled registers a separate backup subscription where supported. Delivery uses the browser first and falls back only when its endpoint is known to be invalid. Both registrations still depend on the same browser profile and site permission. The browser cookie renews for up to 400 days on session checks. Clearing site data or browser limits can require another login. Signing out of either view transfers its push registration to the other view if it is still signed in to the same account. Signing out of both stops alerts on that device. Other signed-in devices stay active. The email address serves as a username. Mailbox verification and password recovery are outside this version.

## Deploy the frontend on Vercel and the API on Render

Use this directory as the project/repository root for both services, with `render.yaml` at the root of the Blueprint repository. Set up an Atlas database user scoped to this app database and allow the Render service's outbound IPs. Keep the MongoDB connection string in Render's secret environment settings.

1. Reserve the Vercel project's production domain. Set its project framework to Vite.
2. Deploy the Render Blueprint. Set `MONGODB_URI` and `APP_ORIGIN`. The origin must exactly match the HTTPS Vercel production domain, without a trailing slash. The Blueprint uses a free instance.
3. Set the API rewrite destination in `vercel.json` to your Render service URL followed by `/api/:path*`. Deploy Vercel. Its rewrite sends same-origin API requests to Express, keeping the session cookie first-party.
4. Visit the Render service's `/healthz`. It returns 200 when the database responds and 503 when the database check fails. Sign up and sign out on the Vercel production domain to verify cross-provider routing and cookies.

Render's built-in health checks detect unhealthy running instances. Free web services can sleep after 15 minutes without incoming traffic. To remove idle spin-down, choose an always-on paid web instance in your Render account.

## Enter a bill

1. Add friends from **Friends**.
2. Choose **Add expense**, enter a description, date, category and full amount, and select the people who shared it. Include **You** if you participated.
3. Choose **Equal** or **Custom amounts**. Equal splits distribute leftover paise in selection order. For a cash loan, choose **Loan**, deselect **You**, and assign the amount to the borrower.
4. Choose **Record payment** when a friend pays. Their balance and statement update together.

Amounts are stored in integer paise. MongoDB updates use a version check to preserve concurrent changes. Run `node --test tests/ledger.test.js` to check the local API and persistence in an isolated temporary directory.


