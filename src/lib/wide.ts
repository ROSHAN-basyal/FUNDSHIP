/** A PC-sized window. The same width as the desktop part of styles.css. */
const wide = '(min-width: 900px)';
export const isWide = () => matchMedia(wide).matches;
/** Where amounts and pages change at once, without moving. */
export const isStill = () => matchMedia(`${wide}, (prefers-reduced-motion: reduce)`).matches;
