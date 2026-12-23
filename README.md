# Fundship

Remember who paid, so nobody has to ask. You write down what you lent, the other
person confirms it, and Fundship keeps one balance per person.

Fundship is a native Android app and an installable web app on one API. Local
development uses Express and SQLite; production runs the same Express API as a
Vercel Function with Supabase Postgres. Android is written in Java with Android
Views; it does not use a WebView or package the web client.

See [offline, PWA, and notification behavior](docs/offline-pwa-notifications.md)
for platform support, security, deployment variables, and operating-system limits.

## Run locally

Requirements: Node.js 22 or newer (the API uses Node's built-in SQLite module).

```bash
npm install
npm run dev
```

Open `http://localhost:5173`. To try it on a phone on the same Wi-Fi, open the address Vite prints next to **Network**. Offline use, notifications and installing need the deployed `https` site.

Demo accounts:

| User | System ID | Password | MPIN |
|---|---|---|---|
| Roshan Basyal | `RB-001` | `12345678` | `2580` |
| Nawaraj Poudel | `NP-002` | `123456789` | `1470` |

The database is created and seeded at `server/data/sajilo.db` on first API start. Remove or move that file while the server is stopped to restore the original seed on the next start.

Set `SAJILO_SEED_DEMO=true` before that first start for five people, connections, and sample lends to look at.

## What it does

- **Lend** is the one way to add something: how much, to whom, for what. It goes to one person. Turn on **Split** to choose several, evenly or with your own amounts, with or without a share for you.
- **+** beside someone lends to that person right away. You can still choose someone else, but it never splits.
- **Quick notes** fill "What was it for?" with one tap. Everyone keeps up to four of their own, with their account (`POST /api/profile`, `quickNotes`).
- Everyone confirms or declines their own part. Only confirmed lends count toward a balance.
- Giving money back is a lend in the other direction, which cancels out.
- A lend can be taken back while someone has not answered. Answers that were already given stay in the history.
- Home shows, from the top: the next request to answer, the way to all open requests, what you are owed and what you owe, and the people with money open between you. Settled people are one tap away.
- **Requests** lists everything still open, grouped as incoming and outgoing. Incoming ones can be declined and outgoing ones taken back, invitations to connect included.
- People connect by Fundship ID, and both sides have to agree.
- Confirming asks for a fingerprint or MPIN on Android and for the MPIN on the web, at most once every five minutes while the app stays open. Declining and taking back ask for a second tap instead.
- History is readable offline, and lends made offline are sent once the phone is connected again.
- You stay signed in for 30 days after you last used Fundship. Each use starts them again, written down at most once a day.
- On a PC (900 px and wider) there is one bar on top and two columns, with plain dialogs and no motion. Phones keep their own layout (last part of `src/styles.css`, `src/lib/wide.ts`).
- When there is a new version, Home says so and shows what changed (`public/whats-new.json` on the web, the update manager on Android).
- Accounts are issued by an administrator. The first sign-in replaces the issued password and sets an MPIN.

## Verification

```bash
npm run check
npm run build
npm run android:verify
```

The local API smoke suite covers onboarding, connections, lending, splits, confirming, taking back, app updates, and profiles. Android verification builds the APK, runs Android lint, and runs unit tests.

## Native Android Studio build

The complete native Android Studio project is in `andriod/` (the requested directory spelling). It targets Android API 36, requires Android 7.0/API 24 or newer, and builds its screens from Java Android Views.

```bash
npm run android:build
npm run android:open
```

The debug APK is written to `andriod/app/build/outputs/apk/debug/app-debug.apk`.

The debug build points to `http://127.0.0.1:8787/api` by default. After Vercel is connected, build an APK for the hosted API with:

```bash
FUNDSHIP_API_URL=https://YOUR-VERCEL-DOMAIN/api npm run android:build
```

For a USB-connected phone, start the API first and then install the app. The reverse tunnel lets the phone reach the development API through `http://localhost:8787` without exposing it on the LAN.

```bash
npm run dev:api
npm run android:install
```

The phone must have Developer options and USB debugging enabled, and its RSA authorization prompt must be accepted.

## Native Android capabilities

- One notification channel, for lends that wait for you. The lock screen does not show who or how much, and tapping a notification opens that exact request.
- Android BiometricPrompt before confirming, with an explicit **Use MPIN** fallback.
- The API session, the last snapshot, and unsent lends are encrypted with Android Keystore keys.
- Edge-to-edge screens, sheets that move with the keyboard, and predictive Back.
- Releases can be offered or required through the [update manager](docs/android-update-manager.md).

## Supabase and Vercel deployment

The production code path is ready, but no credentials are committed. SQLite remains the automatic fallback only when `DATABASE_URL` is absent in local development. Production startup fails safely if that variable is missing.

The public Android download page is served at
`https://fundship-five.vercel.app/download`. Its versioned APK is delivered
from the public Supabase Storage bucket `app-releases`; see
[`docs/android-release-distribution.md`](docs/android-release-distribution.md)
for signing, verification, upload, and update instructions.

1. Create a Supabase project and run [`supabase/migrations/202607230001_initial_schema.sql`](supabase/migrations/202607230001_initial_schema.sql) in its SQL editor. Existing deployments should then apply later migration files in filename order, including [`supabase/migrations/202607240001_group_management.sql`](supabase/migrations/202607240001_group_management.sql) and [`supabase/migrations/202607250001_payment_request_lifecycle.sql`](supabase/migrations/202607250001_payment_request_lifecycle.sql). Run [`supabase/seed.sql`](supabase/seed.sql) only if the demo accounts are wanted.
2. In Supabase, copy the **transaction pooler** connection string on port `6543`. Use that value for `DATABASE_URL`; the server disables prepared statements because transaction mode does not support them.
3. Import the GitHub repository into Vercel. Set `DATABASE_URL`, `DATABASE_SSL=require`, `DATABASE_POOL_SIZE=1`, and a long random `CRON_SECRET` in the Vercel project environment.
4. Deploy and verify `https://YOUR-VERCEL-DOMAIN/api/health`. The response should report `"database": "postgres"`.
5. Build Android with `FUNDSHIP_API_URL=https://YOUR-VERCEL-DOMAIN/api`, then install that APK.

### Issue a beta account

Run the operator command from a trusted computer:

```bash
npm run user:create
```

It prompts for the Supabase transaction-pooler URL (hidden when `DATABASE_URL` is not already set), user ID, display name, initial password, and password confirmation. The password is hidden and stored only as a bcrypt hash. The user must replace it at first login, then create their own four-digit MPIN before the rest of the app unlocks. There is deliberately no account-creation control in the mobile app.

For repeated use in one trusted terminal session, `DATABASE_URL` may be supplied through the environment. Never paste it into source files or commit it.

[`vercel.json`](vercel.json) packages the Express API from [`api/[...path].ts`](api/[...path].ts), builds the Vite client, and runs retention daily at midnight Nepal time.

The GitHub workflow in [`.github/workflows/ci.yml`](.github/workflows/ci.yml) type-checks, smoke-tests, and builds every push and pull request. Connecting the repository through Vercel's Git integration gives production deployments after that validation path is established.

Passwords and MPINs retain compatibility with existing local SHA-256 demo records, then are upgraded to bcrypt on successful password login or MPIN change. The Supabase tables have RLS enabled with no public Data API policies; the trusted Vercel API is the only intended data path.

The group, poll, and chat tables from earlier versions still exist in Supabase and
are no longer read. Maintenance keeps removing their expired rows. Drop them only
after taking a backup.

Profile images are still stored as text fields for compatibility. Moving them into private Supabase Storage remains later production hardening.

Android delivery of new requests uses Firebase Cloud Messaging without a permanently running foreground service. Complete the project-specific Firebase setup in [`docs/android-background-notifications.md`](docs/android-background-notifications.md); until those credentials are configured, requests appear when the app opens or reconnects.
