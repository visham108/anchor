/** The smallest IndexedDB wrapper that does what Anchor needs. */

// 2 added `outbox`, where writes wait while the network is away.
// 3 added `refused`, where a change the server will never take is kept, with
//   its reason, instead of being thrown away or blocking the queue.
// 4 added `photos`, the pictures kept with notes, as Blobs under their id
//   (and a smaller copy for lists under `<id>:thumb`).
const VERSION = 4

export const STORES = ['meta', 'days', 'journal', 'outbox', 'refused', 'photos'] as const
export type StoreName = (typeof STORES)[number]

export function openDb(name = 'anchor'): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s)
    }
    req.onsuccess = () => {
      const db = req.result
      // A newer Anchor in another tab wants to upgrade: step aside for it.
      db.onversionchange = () => db.close()
      resolve(db)
    }
    req.onerror = () => reject(req.error ?? new Error('Could not open the local database'))
  })
}

/**
 * Settles when the transaction does. A request can succeed and its
 * transaction still be aborted — over the storage quota, or by the tab
 * closing — so success is only ever reported once the data is committed.
 */
export function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('Local database write failed'))
    tx.onabort = () => reject(tx.error ?? new Error('Local database write was cut short'))
  })
}

export async function idbGet<T>(db: IDBDatabase, store: StoreName, key: string): Promise<T | undefined> {
  const tx = db.transaction(store, 'readonly')
  const req = tx.objectStore(store).get(key) as IDBRequest<T | undefined>
  await done(tx)
  return req.result
}

export async function idbAll<T>(db: IDBDatabase, store: StoreName): Promise<T[]> {
  const tx = db.transaction(store, 'readonly')
  const req = tx.objectStore(store).getAll() as IDBRequest<T[]>
  await done(tx)
  return req.result
}

export async function idbPut(db: IDBDatabase, store: StoreName, key: string, value: unknown): Promise<void> {
  const tx = db.transaction(store, 'readwrite')
  tx.objectStore(store).put(value, key)
  await done(tx)
}

export async function idbDelete(db: IDBDatabase, store: StoreName, key: string): Promise<void> {
  const tx = db.transaction(store, 'readwrite')
  tx.objectStore(store).delete(key)
  await done(tx)
}

export async function idbClear(db: IDBDatabase, store: StoreName): Promise<void> {
  const tx = db.transaction(store, 'readwrite')
  tx.objectStore(store).clear()
  await done(tx)
}

/** Every key in a store, in key order — which is also insertion order when
 *  the keys are the padded sequence numbers the outbox uses. */
export async function idbKeys(db: IDBDatabase, store: StoreName): Promise<string[]> {
  const tx = db.transaction(store, 'readonly')
  const req = tx.objectStore(store).getAllKeys() as IDBRequest<string[]>
  await done(tx)
  return req.result
}

/** Writes many records in one transaction. */
export async function idbPutMany(db: IDBDatabase, store: StoreName, records: Array<[string, unknown]>): Promise<void> {
  if (!records.length) return
  const tx = db.transaction(store, 'readwrite')
  const settled = done(tx)
  const os = tx.objectStore(store)
  try {
    for (const [k, v] of records) os.put(v, k)
  } catch (e) {
    tx.abort()
    await settled.catch(() => undefined)
    throw e
  }
  await settled
}

/**
 * Clears some stores and writes others, all in one transaction: either the
 * whole new record is there afterwards, or the old one still is.
 */
export async function idbReplace(
  db: IDBDatabase,
  clear: StoreName[],
  writes: Array<[StoreName, string, unknown]>,
): Promise<void> {
  const names = [...new Set<StoreName>([...clear, ...writes.map(([s]) => s)])]
  const tx = db.transaction(names, 'readwrite')
  const settled = done(tx)
  try {
    for (const s of clear) tx.objectStore(s).clear()
    for (const [s, k, v] of writes) tx.objectStore(s).put(v, k)
  } catch (e) {
    // A value that cannot be stored throws here, not in the transaction; the
    // clears above would still commit unless the whole thing is called off.
    tx.abort()
    await settled.catch(() => undefined)
    throw e
  }
  await settled
}
