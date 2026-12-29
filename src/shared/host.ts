/** The web build, where the page itself is the host: it keeps the key, speaks
 * to the relay and answers the commands the desktop app answers in native code
 * (web-host/). `isTauri()` stays false there, so features that need local
 * processes keep their browser behavior. */
export const webHost = import.meta.env.VITE_BUZZ_WEB === "1";
