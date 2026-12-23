/** The mark used by the Android launcher icon, so both apps look the same. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg className="logo" width={size} height={size} viewBox="22 14 72 82" aria-hidden="true">
      <path d="M27 20h55v15H44v14h30v15H44v24H27z" fill="currentColor" />
      <circle cx="78" cy="79" r="10" fill="var(--mark)" />
    </svg>
  );
}
