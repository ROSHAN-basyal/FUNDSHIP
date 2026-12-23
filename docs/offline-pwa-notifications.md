# Offline, PWA, and notification behavior

## Lending offline

Offline mode is available only after a successful login has produced a remembered
session and a verified account snapshot on that device. You can then lend to the
people in that snapshot, alone or as a split, and read balances and history.

- Every request receives a client-generated UUID.
- The API records that UUID per user in `payment_mutations`, so a timeout or retry
  cannot create a duplicate lend.
- Android encrypts the queue with an AES-GCM key held by Android Keystore.
- The web app encrypts queued payloads with Web Crypto AES-GCM. The non-exportable
  key is stored by the browser in IndexedDB. This protects payloads from casual
  storage inspection, but it cannot protect against malicious code already
  executing in the same browser origin.
- Android uses `JobScheduler` with a network constraint and exponential backoff.
  Exact execution time is controlled by Android and may be delayed by Doze,
  battery optimization, vendor firmware, or force-stop.
- The PWA uses Background Sync when the browser implements it. When it does not,
  synchronization runs when the app is reopened, becomes visible, or receives an
  online event.
- Unsent lends are listed on the Requests page under **Outgoing** and survive
  restarts. They can be removed, and one that failed can be tried again.

Confirming, declining, connecting, and settings need a connection and say so.

## Remembered sessions

Android stores its bearer session token encrypted by Android Keystore. Browsers
receive the session in an HTTP-only, Secure, SameSite=Lax cookie scoped to `/api`.
JavaScript stores only a signed-in marker and the last account snapshot, never the
password or the current session token. Sessions expire server-side after 30 days.

## PWA installation

The production web build includes a manifest, PNG/maskable icons, an opaque
`apple-touch-icon`, and a service worker. **Put Fundship on your Home Screen**
appears once at the bottom of Home, and always under **You**. Where the browser
exposes `beforeinstallprompt` (Chrome, Edge, Samsung Internet) it asks directly.
Everywhere else, including every iPhone browser, it shows the taps it takes. On an
iPhone the sign-in page and `/download` offer the same steps, because an app on
the Home Screen keeps its own sign-in, apart from Safari.

The first visit already saves the page with its scripts, styles and font, so the
app opens offline from then on. Opening it asks the network first, but waits for
at most 2.5 seconds before the saved version is shown. An update is used on the
next start, and the version before it is kept until the one after.

## New versions

`public/whats-new.json` holds the version, a title and a few notes. Change it with
every release that people should hear about. An app that is open or comes back to
the front looks for it at most every 15 minutes. If the version is new to that
device, Home shows one line on top, which opens the notes with **Update now** (or
**Got it** when the new version is already running). Someone who has just signed in
for the first time is not told. Smaller fixes need no change to the file and arrive
quietly on the next start. The Android app has its own notice with the download, see
[Android update manager](android-update-manager.md).

## Phones

- Text fields are at least 16 px, because iPhones zoom in on smaller ones.
- iPhones do not resize the page for the keyboard. `Sheet.tsx` follows
  `visualViewport` instead, through `--keyboard` and `--visible`.
- Every page and sheet is a history entry, so Back and the back swipe work. A
  swipe that the browser already animated is not animated again.
- Hover styles apply only to devices that can hover.

## Safari

- Safari deletes what a site saved after seven days without a visit, but keeps the
  sign-in cookie. The app then asks the server once, for at most 2.5 seconds,
  before it shows the sign-in page. Someone who signed out is never signed in again
  this way. Signing out without a connection is passed on at the next start.
  Apps on the Home Screen do not lose their data.
- Safari has no Background Sync. Lends made offline go out when the app is opened
  again, and the message after saving one says so.
- On plain `http` (trying the app over Wi-Fi) Safari and other browsers offer no
  encryption, service worker or notifications. Lending works there, but nothing is
  kept offline.

Installation and service workers require HTTPS, except on localhost. Private or
restricted browsing modes can disable persistence, installation, push, or
background sync.

## Notification sound

Android plays the sound chosen for the **Someone lent you money** channel in the
phone's settings. Browsers and their operating systems choose the sound for web push.

## Web push

Generate VAPID keys once:

```bash
npm run push:generate-keys
```

Add `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` to the Vercel
environment before redeploying. `VAPID_SUBJECT` should be a `mailto:` address or
HTTPS URL controlled by the operator. The private key must never be committed.

Permission is requested only when the user turns on **Notifications** on their own
page, and before anything else happens, because iPhones only allow it right after
a tap. Signing out removes the subscription of that device. A notification opens the request it is about. Web push
requires support from the browser, service worker, push service, and operating
system. iOS/iPadOS requires an installed Home Screen web app and a compatible OS
version. Unsupported combinations display a limitation rather than claiming
notifications are active.
