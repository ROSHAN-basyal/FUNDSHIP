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
FUNDSHIP-2.3-native.apk
```

Do not overwrite or delete old version paths. Versioned objects avoid stale CDN caches and
make rollback straightforward.

The public URL format is:

```text
https://PROJECT_REF.supabase.co/storage/v1/object/public/app-releases/FUNDSHIP-2.3-native.apk?download=FUNDSHIP-2.3-native.apk
```

The download page takes this complete URL from `release` in
`src/components/DownloadPage.tsx`, next to the version, size and SHA-256 of the same
file. It is public, not a secret. The Vercel variable `VITE_ANDROID_APK_URL` is no
longer read.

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

The release policy is stored in `app_releases`. Do not publish the policy until
the immutable APK is publicly downloadable. The publishing command downloads
the public APK itself and refuses to activate it when the checksum differs:

```bash
DATABASE_URL='SUPABASE_TRANSACTION_POOLER_URL' DATABASE_SSL=require \
  npm run android:release:publish -- \
  --version-code 6 \
  --version-name 2.4-native \
  --priority mandatory \
  --minimum-supported-version-code 6 \
  --apk-url 'https://PROJECT_REF.supabase.co/storage/v1/object/public/app-releases/FUNDSHIP-2.4-native.apk?download=FUNDSHIP-2.4-native.apk' \
  --sha256 'THE_64_CHARACTER_SHA256' \
  --title 'FUNDSHIP update required' \
  --message 'Install the latest version to continue using FUNDSHIP.' \
  --release-notes 'A short user-facing summary of the release.'
```

Use `--priority mandatory` and set `--minimum-supported-version-code` to the
new version when every older build must update. For a dismissible update, use
`--priority optional` and retain the oldest version that may continue in
`--minimum-supported-version-code`.

## New signing key in 3.0

The key that signed `2.3-native` was lost, so `3.0-native` (version code 6) is signed
with a new one. Android refuses it as an update over 2.3: people remove the old app
once and install 3.0 from `/download`. Do not publish a release policy for 3.0. The
updater in 2.3 rejects the new signature, and a mandatory policy would lock those
people out. Policies work again from the next version on, but set as mandatory they
still lock out anyone left on 2.3.

## Publishing a later version

1. Increase `versionCode` and `versionName` in `andriod/app/build.gradle`.
2. Build and verify the release APK.
3. Upload it to a new versioned Supabase Storage path.
4. Update `release` in `src/components/DownloadPage.tsx`: address, version, size, SHA-256.
5. Build, test, commit, push, and deploy the backend and download page.
6. Run `npm run android:release:publish` with the verified artifact metadata.

Publishing the database policy is deliberately last. This prevents devices
from being blocked by a mandatory release whose APK is not yet available.
