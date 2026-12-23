const agent = typeof navigator === 'undefined' ? '' : navigator.userAgent;
/** An iPad says it is a Mac, but no Mac has a touch screen. */
export const isApple = /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);
export const isAndroid = /Android/.test(agent);
/** Opened inside another app, such as Messenger. Those cannot add anything to the Home Screen. */
export const isInsideAnotherApp = /FBA[NV]|Instagram|Line\/|; wv\)/.test(agent) || (isApple && !/Safari\//.test(agent));
/** Safari, and every browser on an iPhone. */
export const isWebKit = isApple || (/Safari\//.test(agent) && !/Chrome\/|Chromium\/|Android/.test(agent));
