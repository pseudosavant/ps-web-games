const DATABASE_NAME = 'ps-web-games-freecell'
const STORE_NAME = 'progress'
const STATE_KEY = 'current'

export class SaveConflictError extends Error {
  constructor(expectedRevision, actualRevision) {
    super('Another FreeCell session has already saved a newer revision.')
    this.name = 'SaveConflictError'
    this.expectedRevision = expectedRevision
    this.actualRevision = actualRevision
  }
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = globalThis.indexedDB.open(DATABASE_NAME, 1)
    let blocked = false

    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE_NAME)
    }
    request.onblocked = () => {
      blocked = true
      reject(new Error('FreeCell storage is open in another session.'))
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const database = request.result
      if (blocked) {
        database.close()
        return
      }
      database.onversionchange = () => database.close()
      resolve(database)
    }
  })
}

export async function loadState() {
  const database = await openDatabase()
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readonly')
      const request = transaction.objectStore(STORE_NAME).get(STATE_KEY)

      transaction.oncomplete = () => resolve(request.result ?? null)
      transaction.onabort = () => reject(transaction.error)
    })
  } finally {
    database.close()
  }
}

export async function saveState(state, expectedRevision) {
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 ||
      expectedRevision === Number.MAX_SAFE_INTEGER) {
    throw new TypeError('The expected FreeCell save revision must be a nonnegative integer.')
  }

  const savedRevision = expectedRevision + 1
  const snapshot = structuredClone({ ...state, revision: savedRevision })
  const database = await openDatabase()

  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite')
      const store = transaction.objectStore(STORE_NAME)
      const current = store.get(STATE_KEY)
      let saveError

      current.onsuccess = () => {
        const actualRevision = current.result?.revision ?? 0
        if (actualRevision !== expectedRevision) {
          saveError = new SaveConflictError(expectedRevision, actualRevision)
          transaction.abort()
          return
        }

        try {
          store.put(snapshot, STATE_KEY)
        } catch (error) {
          saveError = error
          transaction.abort()
        }
      }
      transaction.oncomplete = () => resolve(savedRevision)
      transaction.onabort = () => reject(saveError ?? transaction.error)
    })
  } finally {
    database.close()
  }
}
