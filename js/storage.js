// images deposunda yüklenen ve dosyalardan gelen görselleri karmalarıyla tut.
// uploads deposunda katalogdaki "Yüklediklerim" kayıtlarını tut.
// drafts deposunda taslakları kimlikleriyle tut: {id, name, body, count, updated, bytes}.
// work deposunda açık taslağın kimliğini 'currentId' anahtarıyla tut. Eski sürümler son çalışmayı 'current' anahtarına yazıyordu.

const DB_NAME = 'tattool';
const DB_VERSION = 2;

let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('images')) db.createObjectStore('images');
      if (!db.objectStoreNames.contains('uploads')) db.createObjectStore('uploads', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('work')) db.createObjectStore('work');
      if (!db.objectStoreNames.contains('drafts')) db.createObjectStore('drafts', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function run(store, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

export const storage = {
  getImage: (key) => run('images', 'readonly', (s) => s.get(key)),
  putImage: (key, value) => run('images', 'readwrite', (s) => s.put(value, key)),
  listUploads: () => run('uploads', 'readonly', (s) => s.getAll()),
  putUpload: (upload) => run('uploads', 'readwrite', (s) => s.put(upload)),
  deleteUpload: (id) => run('uploads', 'readwrite', (s) => s.delete(id)),
  listDrafts: () => run('drafts', 'readonly', (s) => s.getAll()),
  getDraft: (id) => run('drafts', 'readonly', (s) => s.get(id)),
  putDraft: (draft) => run('drafts', 'readwrite', (s) => s.put(draft)),
  deleteDraft: (id) => run('drafts', 'readwrite', (s) => s.delete(id)),
  getCurrentId: () => run('work', 'readonly', (s) => s.get('currentId')),
  setCurrentId: (id) => run('work', 'readwrite', (s) => s.put(id, 'currentId')),
  async takeLegacyWork() {
    const bytes = await run('work', 'readonly', (s) => s.get('current'));
    if (bytes) await run('work', 'readwrite', (s) => s.delete('current'));
    return bytes || null;
  },
};
