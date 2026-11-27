// IndexedDB: los documentos (metadatos + ficheros como Blob) viven solo en este dispositivo.

const NAME = 'docs-pesca';
const VERSION = 1;
let dbp = null;

function openDB() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const r = indexedDB.open(NAME, VERSION);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('docs')) d.createObjectStore('docs', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta');
      };
      r.onsuccess = () => {
        const d = r.result;
        d.onversionchange = () => { d.close(); dbp = null; };
        resolve(d);
      };
      r.onerror = () => { dbp = null; reject(r.error); };
    });
  }
  return dbp;
}

async function run(store, mode, fn) {
  const d = await openDB();
  return new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    const r = fn(t.objectStore(store));
    let value;
    if (r) r.onsuccess = () => { value = r.result; };
    t.oncomplete = () => resolve(value);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const allDocs = () => run('docs', 'readonly', (s) => s.getAll()).then((a) => a || []);
export const getDoc = (id) => run('docs', 'readonly', (s) => s.get(id));
export const putDoc = (doc) => run('docs', 'readwrite', (s) => s.put(doc));
export const deleteDoc = (id) => run('docs', 'readwrite', (s) => s.delete(id));
export const getMeta = (k) => run('meta', 'readonly', (s) => s.get(k));
export const setMeta = (k, v) => run('meta', 'readwrite', (s) => s.put(v, k));
