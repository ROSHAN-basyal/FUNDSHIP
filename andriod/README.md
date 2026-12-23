# Fundship for Android

This is the native Android Studio project for Fundship. Its screens are built in
Java from Android Views, in `app/src/main/java/com/sajilo/split/`:

| Files | What they hold |
|---|---|
| `MainActivity` | The session, the data, sync, and moving between pages |
| `HomePage`, `RequestsPage`, `PersonPage`, `YouPage` | The pages. They are built once and then follow the data |
| `LendSheet`, `Sheets`, `Requests` | Lending, the smaller sheets, and confirming or declining |
| `NativeUi`, `FundshipSheet`, `LiveList` | The shared look, the bottom sheet, and lists that only rebuild what changed |
| `Glass` | The blurred header, the soft page behind a sheet, and lit edges. Without blur before Android 12 |
| `Format`, `Ledger` | Wording and rules without Android classes, covered by unit tests |

The typeface is [Anek](https://github.com/EkType/Anek) by Ek Type, under the SIL
Open Font License. The files in `res/font` hold Latin and the `रु` sign; other
scripts use the phone's own font.

## Build and verify

Run these commands from the repository root:

```bash
npm run android:build
npm run android:verify
```

Open this directory directly in Android Studio or run `npm run android:open`.

## Install over USB

With the phone connected, USB debugging authorized, and the local API running:

```bash
npm run dev:api
npm run android:install
```

The install command creates an ADB reverse tunnel for TCP port 8787, installs the debug APK, and launches the main activity.

## Notifications

There is one channel, `payment_requests_v1`, for lends that wait for an answer. The
lock screen only says that someone lent you money. Tapping the notification opens
the request on Home. While the app is open, requests appear there without a
notification. See [background notifications](../docs/android-background-notifications.md)
for the Firebase setup.
