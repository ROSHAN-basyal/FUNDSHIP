# Android beta distribution

FUNDSHIP's public download page is available at `/download`. Vercel serves the
page, while the APK itself is stored in the public Supabase Storage bucket
`app-releases`.

## Release build

The Android release signing identity is local-only:

- `andriod/fundship-release.jks`
- `andriod/keystore.properties`

Both paths are ignored by Git. Back up both files together in a secure password
manager or encrypted drive. Every future direct-download APK must use this same
key or Android will reject it as an update.

When the local signing files exist, both debug USB builds and release builds use
this distribution identity. This prevents a locally installed test build from
blocking a later website APK with `INSTALL_FAILED_UPDATE_INCOMPATIBLE`. CI
machines without the signing files continue to use Android's temporary debug
identity and their APKs must never be distributed.

Build the release APK with:

```bash
cd andriod
./gradlew clean assembleRelease
```

The signed output is:

```text
andriod/app/build/outputs/apk/release/app-release.apk
```

Install that production-connected build over USB with:

```bash
npm run android:install:release
```

If a phone already contains an older APK signed with Android's default debug
certificate, uninstall that app from every Android profile (including Private
Space or cloned-app profiles) once before installing the signed release.

Verify the APK signature and calculate its public checksum before publishing:

```bash
sdk_dir="$(sed -n 's/^sdk.dir=//p' andriod/local.properties)"
apksigner_bin="$(find "$sdk_dir/build-tools" -type f -name apksigner | sort -V | tail -1)"
"$apksigner_bin" verify --verbose --print-certs andriod/app/build/outputs/apk/release/app-release.apk
sha256sum andriod/app/build/outputs/apk/release/app-release.apk
```

## Supabase Storage

Use one public bucket with these settings:

- Name: `app-releases`
- Public access: enabled
- Maximum file size: 50 MB
- Allowed MIME types:
  - `application/vnd.android.package-archive`
  - `application/octet-stream`

Upload releases using immutable, versioned names such as:

```text
FUNDSHIP-3.0-native.apk
```

Do not overwrite or delete old version paths. Versioned objects avoid stale CDN caches and
make rollback straightforward.

The public URL format is:

```text
https://PROJECT_REF.supabase.co/storage/v1/object/public/app-releases/FUNDSHIP-3.0-native.apk?download=FUNDSHIP-3.0-native.apk
```

This complete URL goes into `shared/android-release.ts`, next to the version, size and
SHA-256 of the same file. The download page and the update prompt in the app both read
it from there. It is public, not a secret.

## Native update manager

Version `2.3-native` is the one-time updater baseline. Users on an older build
must install this baseline manually once; releases after it can be discovered
and installed through the native update prompt.

The app checks `GET /api/app-update?platform=android&versionCode=N` on launch,
on resume, and every 15 minutes while it remains open. A mandatory release is
non-dismissible. The app downloads it with Android Download Manager, verifies
its byte length, SHA-256, package name, version code, and signing certificate,
then opens Android's package installer. Android still requires the user to
approve both the install-source setting (once per device) and the final update.

The answer comes from `shared/android-release.ts`, so a release is announced by
deploying that file. Nothing has to be entered in the database; the table `app_releases`
is no longer read. Set `required: true` only when older versions would stop working:
the prompt then cannot be closed.

Check that people can really install what the file describes:

```bash
npm run android:release:check
```

It downloads the public APK and compares its size, SHA-256, version code and signing
certificate. `npm run build` runs it first, so Vercel does not publish the site, and
nobody gets a prompt, while the link gives anything else.

## New signing key in 3.0

The key that signed `2.3-native` was lost, so `3.0-native` (version code 6) is signed
with a new one. Android and the updater in 2.3 refuse it as an update over 2.3. People
on 2.3 therefore get a notice that asks them to remove the old app once and install the
new one from `/download`. It covers the old app and cannot be closed; entries saved
offline are still sent behind it. To let them use 2.3 again, change `mandatory` in
`shared/android-release.ts` and push. From 3.0 on, updates install from inside the app.

## Publishing a later version

1. Increase `versionCode` and `versionName` in `andriod/app/build.gradle`.
2. Build and verify the release APK.
3. Upload it to a new versioned Supabase Storage path.
4. Fill in `shared/android-release.ts`: version, address, size, SHA-256, date and the
   words people see in the prompt.
5. Run `npm run android:release:check`, then test, commit and push to `main`. The
   download page and the prompt inside the app change together.
