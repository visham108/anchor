/** The smallest IndexedDB wrapper that does what Anchor needs. */

// 2 added `outbox`, where writes wait while the network is away.
const VERSION = 2

export const STORES = ['meta', 'days', 'journal', 'outbox'] as const
export type StoreName = (typeof STORES)[number]

export function openDb(name = 'anchor'): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('Could not open the local database'))
  })
}

function run<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('Local database request failed'))
  })
}

export async function idbGet<T>(db: IDBDatabase, store: StoreName, key: string): Promise<T | undefined> {
  const tx = db.transaction(store, 'readonly')
  return run<T | undefined>(tx.objectStore(store).get(key) as IDBRequest<T | undefined>)
}

export async function idbAll<T>(db: IDBDatabase, store: StoreName): Promise<T[]> {
  const tx = db.transaction(store, 'readonly')
  return run<T[]>(tx.objectStore(store).getAll() as IDBRequest<T[]>)
}

export async function idbPut(db: IDBDatabase, store: StoreName, key: string, value: unknown): Promise<void> {
  const tx = db.transaction(store, 'readwrite')
  await run(tx.objectStore(store).put(value, key))
}

export async function idbDelete(db: IDBDatabase, store: StoreName, key: string): Promise<void> {
  const tx = db.transaction(store, 'readwrite')
  await run(tx.objectStore(store).delete(key))
}

export async function idbClear(db: IDBDatabase, store: StoreName): Promise<void> {
  const tx = db.transaction(store, 'readwrite')
  await run(tx.objectStore(store).clear())
}

/** Every key in a store, in key order — which is also insertion order when
 *  the keys are the padded sequence numbers the outbox uses. */
export async function idbKeys(db: IDBDatabase, store: StoreName): Promise<string[]> {
  const tx = db.transaction(store, 'readonly')
  return run<string[]>(tx.objectStore(store).getAllKeys() as IDBRequest<string[]>)
}

/** Writes many records in one transaction. */
export async function idbPutMany(db: IDBDatabase, store: StoreName, records: Array<[string, unknown]>): Promise<void> {
  if (!records.length) return
  const tx = db.transaction(store, 'readwrite')
  const os = tx.objectStore(store)
  for (const [k, v] of records) os.put(v, k)
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('Local database write failed'))
  })
}
