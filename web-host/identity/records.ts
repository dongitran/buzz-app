/** One record in this origin's IndexedDB. A `CryptoKey` is stored as is, so
 * its bytes never exist outside the browser's crypto implementation. */
export type SealedKey = Readonly<{
  wrap: CryptoKey;
  iv: Uint8Array<ArrayBuffer>;
  data: ArrayBuffer;
}>;

export type KeyRecords = Readonly<{
  get(): Promise<SealedKey | undefined>;
  /** Fails when a record exists: an identity is never overwritten. */
  add(record: SealedKey): Promise<void>;
  remove(): Promise<void>;
}>;

export const DATABASE = "buzz-web-identity";
const STORE = "keys";
const ENTRY = "human";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transaction<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const work = database.transaction(STORE, mode);
      const request = action(work.objectStore(STORE));
      // Resolve on commit, not on the request: a write is only safe then.
      work.oncomplete = () => resolve(request.result);
      work.onabort = () => reject(work.error ?? request.error);
    });
  } finally {
    database.close();
  }
}

export const browserRecords: KeyRecords = {
  get: () =>
    transaction<SealedKey | undefined>("readonly", (store) => store.get(ENTRY)),
  add: async (record) => {
    await transaction("readwrite", (store) => store.add(record, ENTRY));
  },
  remove: async () => {
    await transaction("readwrite", (store) => store.delete(ENTRY));
  },
};
