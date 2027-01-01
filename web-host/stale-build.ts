/** A tab can outlive its build: a browser brings a tab back from its cache days
 * later, and a server keeps the files of older builds only for a while. When a
 * part that loads late is missing and the server now has another build, load
 * that one. Drafts are saved as the page goes, and unsaved edits ask first. */

/** The build that this tab has already reloaded for. */
const RELOADED = "buzz-web:reloaded-for";

const entryOf = (page: Document) =>
  page
    .querySelector('script[type="module"][src^="/assets/"]')
    ?.getAttribute("src");

async function loadNewerBuild(reload: () => void): Promise<void> {
  const mine = entryOf(document);
  // Offline, or a server that fails, leaves the page as it is.
  const served = await fetch("/", { cache: "no-store" })
    .then((response) => (response.ok ? response.text() : ""))
    .then((html) => entryOf(new DOMParser().parseFromString(html, "text/html")))
    .catch(() => undefined);
  if (!mine || !served || served === mine) return;
  // Once for each build: a reload that brought the old page back would repeat.
  if (sessionStorage.getItem(RELOADED) === served) return;
  sessionStorage.setItem(RELOADED, served);
  reload();
}

/** Returns what stops watching. */
export function watchForStaleBuild(reload = () => location.reload()) {
  const failed = () => void loadNewerBuild(reload);
  window.addEventListener("vite:preloadError", failed);
  return () => window.removeEventListener("vite:preloadError", failed);
}
