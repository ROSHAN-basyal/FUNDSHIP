import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { androidRelease } from '../shared/android-release.js';

/** The certificate of `fundship-release.jks`. An app signed with any other key cannot update the installed one. */
const RELEASE_CERTIFICATE = '6477622f4eb0e42c2155059a50c521932f0171e9178455d18026eeabfdf8d03b';
const sha256 = (value: Buffer) => createHash('sha256').update(value).digest('hex');

/** The signer's certificate, from the APK Signature Scheme v2 block that sits before the zip directory. */
function certificateOf(apk: Buffer) {
  const end = apk.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error('This is not an APK.');
  const directory = apk.readUInt32LE(end + 16);
  if (apk.toString('latin1', directory - 16, directory) !== 'APK Sig Block 42') throw new Error('The APK is not signed.');
  let at = directory - Number(apk.readBigUInt64LE(directory - 24));
  while (at < directory - 24) {
    const length = Number(apk.readBigUInt64LE(at));
    if (apk.readUInt32LE(at + 8) === 0x7109871a) {
      // Each part starts with its length: signers > signer > signed data > digests, then certificates > certificate.
      const digests = at + 12 + 4 + 4 + 4;
      const certificates = digests + 4 + apk.readUInt32LE(digests);
      const start = certificates + 8;
      return apk.subarray(start, start + apk.readUInt32LE(certificates + 4));
    }
    at += 8 + length;
  }
  throw new Error('The APK has no v2 signature.');
}

/** The version code inside the APK, from its binary AndroidManifest.xml. */
function versionCodeOf(apk: Buffer) {
  const name = Buffer.from('AndroidManifest.xml');
  let entry = apk.readUInt32LE(apk.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06])) + 16);
  while (apk.readUInt32LE(entry) === 0x02014b50 && !apk.subarray(entry + 46, entry + 46 + apk.readUInt16LE(entry + 28)).equals(name)) {
    entry += 46 + apk.readUInt16LE(entry + 28) + apk.readUInt16LE(entry + 30) + apk.readUInt16LE(entry + 32);
  }
  if (apk.readUInt32LE(entry) !== 0x02014b50) throw new Error('The APK has no manifest.');
  const local = apk.readUInt32LE(entry + 42);
  const start = local + 30 + apk.readUInt16LE(local + 26) + apk.readUInt16LE(local + 28);
  const packed = apk.subarray(start, start + apk.readUInt32LE(entry + 20));
  const xml = apk.readUInt16LE(entry + 10) === 0 ? packed : inflateRawSync(packed);
  // After an 8-byte header come chunks: 0x0180 lists attribute ids, 0x0102 starts an element, first of all <manifest>.
  let versionCodeName = -1;
  for (let at = 8; at < xml.length; at += xml.readUInt32LE(at + 4)) {
    const type = xml.readUInt16LE(at);
    if (type === 0x0180) {
      for (let index = 0; at + 8 + index * 4 < at + xml.readUInt32LE(at + 4); index += 1) {
        if (xml.readUInt32LE(at + 8 + index * 4) === 0x0101021b) versionCodeName = index;
      }
    } else if (type === 0x0102) {
      const first = at + 16 + xml.readUInt16LE(at + 24);
      for (let index = 0; index < xml.readUInt16LE(at + 28); index += 1) {
        if (xml.readUInt32LE(first + index * 20 + 4) === versionCodeName) return xml.readUInt32LE(first + index * 20 + 16);
      }
      break;
    }
  }
  throw new Error('The APK has no version code.');
}

/** Makes sure people can really download and install what shared/android-release.ts describes. */
async function main() {
  const { url, versionName, versionCode, fileSizeBytes, sha256: expected } = androidRelease;
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) throw new Error(`The download answers with HTTP ${response.status}. Upload the APK first: ${url}`);
  const apk = Buffer.from(await response.arrayBuffer());
  if (apk.length !== fileSizeBytes) throw new Error(`The file has ${apk.length} bytes, not ${fileSizeBytes}.`);
  if (sha256(apk) !== expected) throw new Error(`The file has SHA-256 ${sha256(apk)}, not ${expected}.`);
  if (sha256(certificateOf(apk)) !== RELEASE_CERTIFICATE) {
    throw new Error('The APK is signed with another key, so installed apps would refuse it.');
  }
  if (versionCodeOf(apk) !== versionCode) {
    throw new Error(`The file is version code ${versionCodeOf(apk)}, not ${versionCode}.`);
  }
  process.stdout.write(`Fundship ${versionName} (${versionCode}) can be downloaded, is the right version and has the right signature.\n`);
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : 'Could not check the Android release.'}\n`);
  process.exitCode = 1;
});
