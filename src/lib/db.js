// IndexedDB living in the EXTENSION origin (service-worker context), not the
// page's. Page-side IndexedDB would scatter data across every site and expose
// it to the page — this keeps one store the page can't read.
const DB_NAME = 'keyframe';
const DB_VERSION = 1;

let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('videos')) {
        db.createObjectStore('videos', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('notes')) {
        const s = db.createObjectStore('notes', { keyPath: 'id' });
        s.createIndex('videoId', 'videoId');
        s.createIndex('videoId_t', ['videoId', 't']);
      }
      // Image blobs are kept in their own store so listing notes never has to
      // deserialize megabytes of pixels.
      if (!db.objectStoreNames.contains('images')) {
        db.createObjectStore('images', { keyPath: 'noteId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(store, mode, fn) {
  return open().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(store, mode);
        const result = fn(t.objectStore(store));
        t.oncomplete = () => resolve(result?.__req ? result.__req.result : result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      })
  );
}

const wrap = (req) => ({ __req: req });

export async function putVideo(video) {
  return tx('videos', 'readwrite', (s) => wrap(s.put(video)));
}

export async function putNote(note, imageBlob) {
  await tx('notes', 'readwrite', (s) => wrap(s.put(note)));
  if (imageBlob) {
    await tx('images', 'readwrite', (s) => wrap(s.put({ noteId: note.id, blob: imageBlob })));
  }
  return note;
}

export async function updateNote(id, patch) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction('notes', 'readwrite');
    const store = t.objectStore('notes');
    const get = store.get(id);
    get.onsuccess = () => {
      if (!get.result) return resolve(null);
      const next = { ...get.result, ...patch };
      store.put(next);
      t.oncomplete = () => resolve(next);
    };
    t.onerror = () => reject(t.error);
  });
}

export async function listNotes(videoId) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction('notes', 'readonly');
    const req = t.objectStore('notes').index('videoId').getAll(videoId);
    req.onsuccess = () => resolve(req.result.sort((a, b) => a.t - b.t));
    req.onerror = () => reject(req.error);
  });
}

export async function getImage(noteId) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction('images', 'readonly');
    const req = t.objectStore('images').get(noteId);
    req.onsuccess = () => resolve(req.result?.blob ?? null);
    req.onerror = () => reject(req.error);
  });
}

export async function updateVideo(id, patch) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction('videos', 'readwrite');
    const store = t.objectStore('videos');
    const get = store.get(id);
    get.onsuccess = () => {
      if (!get.result) return resolve(null);
      const next = { ...get.result, ...patch };
      store.put(next);
      t.oncomplete = () => resolve(next);
    };
    t.onerror = () => reject(t.error);
  });
}

export async function listVideos() {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = db.transaction('videos', 'readonly').objectStore('videos').getAll();
    req.onsuccess = () => resolve(req.result.sort((a, b) => b.addedAt - a.addedAt));
    req.onerror = () => reject(req.error);
  });
}

export async function allNotes() {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = db.transaction('notes', 'readonly').objectStore('notes').getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function clearAll() {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(['videos', 'notes', 'images'], 'readwrite');
    t.objectStore('videos').clear();
    t.objectStore('notes').clear();
    t.objectStore('images').clear();
    t.oncomplete = () => resolve(true);
    t.onerror = () => reject(t.error);
  });
}

export async function allImages() {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = db.transaction('images', 'readonly').objectStore('images').getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteNote(id) {
  await tx('notes', 'readwrite', (s) => wrap(s.delete(id)));
  await tx('images', 'readwrite', (s) => wrap(s.delete(id)));
}
