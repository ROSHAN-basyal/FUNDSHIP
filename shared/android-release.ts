/**
 * The Android version people should have. The download page and the update prompt
 * inside the app both read this, so publishing it is one change: upload the APK to
 * Supabase Storage, fill in this file, push.
 */
export const androidRelease = {
  versionCode: 6,
  versionName: '3.0-native',
  url: 'https://oqjdchmbfpbuqulfvbbe.supabase.co/storage/v1/object/public/app-releases/FUNDSHIP-3.0-native.apk?download=FUNDSHIP-3.0-native.apk',
  fileSizeBytes: 4_310_330,
  sha256: '2e50e516997c5f8e7ff5a6c89bcec354eaa32356856015c24efe8924dbfe1152',
  releasedAt: '2026-12-23T18:30:00.000Z',
  /** true: the app cannot be used without it. Only for versions that would otherwise break. */
  required: false,
  title: 'A new Fundship is ready',
  message: 'Lending is simpler, and everything still open is in one place.',
  notes: '',
};

/**
 * Up to this version the app was signed with a key that is lost. Android and the app
 * itself refuse a file signed with the new one, so these people install it by hand, once.
 * The notice covers the old app and cannot be closed. Entries saved offline are still
 * sent behind it.
 */
const LAST_WITH_LOST_KEY = 5;

const byHand = {
  title: 'Update Needed',
  message: 'Get the new Fundship here:\n\nfundship-five.vercel.app/download\n\n'
    + '1. Open this address in your browser and leave it open.\n'
    + '2. Uninstall this app, also from Dual Apps.\n'
    + '3. Go back to the browser, download the new app and install it.\n\n'
    + 'Stay online for a minute first, so anything unsent goes out. Your account and balances are safe.\n\n'
    + 'The button below can’t install this version.',
  notes: '',
};

/** What an installed app gets as an answer when it asks for updates. */
export function androidUpdateFor(currentVersionCode: number, release = androidRelease) {
  const updateAvailable = release.versionCode > currentVersionCode;
  const reinstall = updateAvailable && currentVersionCode <= LAST_WITH_LOST_KEY;
  const words = reinstall ? byHand : release;
  return {
    platform: 'android',
    currentVersionCode,
    latestVersionCode: release.versionCode,
    latestVersionName: release.versionName,
    updateAvailable,
    mandatory: updateAvailable && (reinstall || release.required),
    apkUrl: release.url,
    sha256: release.sha256,
    fileSizeBytes: release.fileSizeBytes,
    title: words.title,
    message: words.message,
    releaseNotes: words.notes,
    releasedAt: release.releasedAt,
  };
}
