function makeHistory(indexedDB) {
  let opening;
  function connect() {
    if (!opening) opening = new Promise((resolve, reject) => {
      const request = indexedDB.open('modu-history', 1);
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore('versions', { keyPath: 'id', autoIncrement: true });
        store.createIndex('scope', 'scope');
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); opening = null; };
        db.onclose = () => { opening = null; };
        resolve(db);
      };
    }).catch(error => { opening = null; throw error; });
    return opening;
  }

  // Keep reads, deduplication and pruning in the same serialized write transaction.
  async function run(mode, work) {
    const db = await connect();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('versions', mode);
      let result, failure;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(failure || tx.error || new Error('历史事务中止'));
      function guard(fn) {
        try { fn(); } catch (error) { failure = error; tx.abort(); }
      }
      function read(request, next) {
        request.onsuccess = () => guard(() => { result = next(request.result); });
      }
      guard(() => { result = work(tx.objectStore('versions'), read); });
    });
  }
  const newest = rows => rows.sort((a, b) => b.time - a.time || b.id - a.id);
  function prune(store, rows, limit) {
    for (const row of rows) if (!row.manual && --limit < 0) store.delete(row.id);
  }
  return {
    async put({ scope, data, reason = '', label = '', manual = false }) {
      const row = { scope, data: JSON.parse(JSON.stringify(data)), reason, label, manual: manual || !!label };
      return run('readwrite', (store, read) => {
        if (row.manual) {
          store.add({ ...row, time: Date.now() });
          return true;
        }
        read(store.index('scope').getAll(scope), rows => {
          const last = newest(rows)[0];
          if (last && JSON.stringify(last.data) === JSON.stringify(row.data)) return false;
          store.add({ ...row, time: Date.now() });
          prune(store, rows, 49);
          return true;
        });
      });
    },
    list(scope) { return run('readonly', (store, read) => read(store.index('scope').getAll(scope), newest)); },
    all() { return run('readonly', (store, read) => read(store.getAll(), newest)); },
    rename(id, label) {
      return run('readwrite', (store, read) => read(store.get(Number(id)), row => {
        if (!row) return false;
        store.put({ ...row, label, manual: true });
        return true;
      }));
    },
    remove(id) { return run('readwrite', store => { store.delete(Number(id)); }); },
    importRows(rows) {
      return run('readwrite', (store, read) => {
        const scopes = new Set();
        for (const { scope, time, data, reason, label, manual } of newest([...rows]).reverse()) {
          store.add({ scope, time, data, reason, label, manual: manual || !!label });
          if (!manual && !label) scopes.add(scope);
        }
        for (const scope of scopes) read(store.index('scope').getAll(scope), saved => prune(store, newest(saved), 50));
      });
    }
  };
}
