/** Sign out and erase. As on desktop, what can't be deleted while the app holds
 * it open is deleted by the next start, before the app reads anything. */
const MARKER = "buzz-web.erase-on-start";

export function eraseOnNextStart(): void {
  localStorage.setItem(MARKER, "1");
}

function deleteDatabase(name: string): Promise<void> {
  return new Promise((resolve) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    // Another tab still holds it; the delete runs when that tab reloads.
    request.onblocked = () => resolve();
  });
}

export async function finishErase(): Promise<void> {
  if (localStorage.getItem(MARKER) === null) return;
  const databases = (await indexedDB.databases?.()) ?? [];
  await Promise.all(
    databases.map((database) =>
      database.name ? deleteDatabase(database.name) : undefined,
    ),
  );
  for (const name of await caches.keys()) await caches.delete(name);
  sessionStorage.clear();
  localStorage.clear();
}
