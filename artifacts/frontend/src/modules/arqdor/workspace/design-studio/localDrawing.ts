export type Snapshot = { revision: number; raw: string }
export function draftKey(tenant?: string, user?: string, project?: string) {
  return tenant && user && project ? JSON.stringify([tenant,user,project]) : ""
}

// Compare and write in one transaction so another tab cannot silently overwrite a newer draft.
export function localDrawing(key: string, update?: Snapshot): Promise<Snapshot | undefined> {
  return new Promise((resolve,reject)=>{
    if (!key) return reject(new Error("Selecione um projeto."))
    const opening = indexedDB.open("arqdor-interiores",1)
    opening.onupgradeneeded = () => opening.result.createObjectStore("drawings")
    opening.onerror = () => reject(opening.error)
    opening.onsuccess = () => {
      const db = opening.result
      try {
        const tx = db.transaction("drawings",update ? "readwrite" : "readonly")
        const store = tx.objectStore("drawings")
        const get = store.get(key)
        let result: Snapshot | undefined
        let conflict = false
        tx.oncomplete = () => resolve(result)
        tx.onabort = () => reject(conflict ? new Error("Outra aba alterou o desenho.") : tx.error)
        get.onsuccess = () => {
          result = get.result
          if (!update) return
          if ((result?.revision ?? 0) !== update.revision) {
            conflict = true
            tx.abort()
            return
          }
          result = {raw:update.raw,revision:update.revision+1}
          store.put(result,key)
        }
      } catch (error) { reject(error) }
      finally { db.close() }
    }
  })
}
