const RUN_FIELDS = [
  'day', 'at', 'name', 'score', 'reactionMs', 'offsetPx', 'discipline',
  'hits', 'heads', 'enemies', 'misses', 'wrongShots', 'event',
];
const REQUIRED_NUMBERS = ['at', 'score', 'discipline', 'hits', 'heads', 'enemies', 'misses', 'wrongShots'];
const OPTIONAL_NUMBERS = ['reactionMs', 'offsetPx'];

function isDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function validateRun(run) {
  if (!run || typeof run !== 'object' || Array.isArray(run)) {
    throw new TypeError('Run must be an object');
  }
  if (!isDay(run.day)) throw new TypeError('Run day must be a valid YYYY-MM-DD date');
  if (typeof run.name !== 'string' || !/^[A-Z]{3}$/.test(run.name)) {
    throw new TypeError('Run name must contain exactly three uppercase letters');
  }
  if (typeof run.event !== 'string') throw new TypeError('Run event must be a string');
  for (const field of REQUIRED_NUMBERS) {
    if (typeof run[field] !== 'number' || !Number.isFinite(run[field])) {
      throw new TypeError(`Run ${field} must be a finite number`);
    }
  }
  for (const field of OPTIONAL_NUMBERS) {
    if (run[field] !== null && (typeof run[field] !== 'number' || !Number.isFinite(run[field]))) {
      throw new TypeError(`Run ${field} must be a finite number or null`);
    }
  }
  if (run.discipline < 0 || run.discipline > 1) {
    throw new TypeError('Run discipline must be between 0 and 1');
  }

  return Object.fromEntries(RUN_FIELDS.map(field => [field, run[field]]));
}

function reactionOrder(value) {
  return value === null ? Infinity : value;
}

export function rankOf(runs, run) {
  return 1 + runs.filter(other =>
    other.score > run.score
    || (other.score === run.score && reactionOrder(other.reactionMs) < reactionOrder(run.reactionMs))
    || (other.score === run.score
      && reactionOrder(other.reactionMs) === reactionOrder(run.reactionMs)
      && other.at < run.at),
  ).length;
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed'));
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error('IndexedDB transaction failed'));
    transaction.onabort = () => reject(transaction.error || new Error('IndexedDB transaction aborted'));
  });
}

function openDatabase(name) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      const runs = db.objectStoreNames.contains('runs')
        ? request.transaction.objectStore('runs')
        : db.createObjectStore('runs', { keyPath: 'id', autoIncrement: true });
      if (!runs.indexNames.contains('day')) runs.createIndex('day', 'day');
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      db.onclose = () => { defaultStorePromise = undefined; }; // browser closed it (memory pressure): reopen on next call
      resolve(db);
    };
    request.onerror = () => reject(request.error || new Error(`Could not open IndexedDB database ${name}`));
    request.onblocked = () => reject(new Error(`Opening IndexedDB database ${name} was blocked`));
  });
}

export async function openStore(dbName = 'peek', channelName = dbName === 'peek' ? 'peek-board' : dbName) {
  if (typeof indexedDB === 'undefined') throw new Error('IndexedDB is not available');
  const db = await openDatabase(dbName);
  const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(channelName);
  const listeners = new Set();
  const onMessage = event => {
    for (const listener of listeners) listener(event.data);
  };
  channel?.addEventListener('message', onMessage);

  function broadcast(message) {
    channel?.postMessage(message);
  }

  return {
    async addRun(run) {
      const valid = validateRun(run);
      const transaction = db.transaction('runs', 'readwrite');
      const done = transactionDone(transaction);
      const request = transaction.objectStore('runs').add(valid);
      const [id] = await Promise.all([requestResult(request), done]);
      const record = { ...valid, id };
      broadcast({ type: 'run', run: record });
      return record;
    },

    async runsForDay(day) {
      if (!isDay(day)) throw new TypeError('Day must be a valid YYYY-MM-DD date');
      const transaction = db.transaction('runs', 'readonly');
      const done = transactionDone(transaction);
      const request = transaction.objectStore('runs').index('day').getAll(day);
      const [runs] = await Promise.all([requestResult(request), done]);
      return runs;
    },

    async clearDay(day) {
      if (!isDay(day)) throw new TypeError('Day must be a valid YYYY-MM-DD date');
      const transaction = db.transaction('runs', 'readwrite');
      const done = transactionDone(transaction);
      const request = transaction.objectStore('runs').index('day').openCursor(day);
      let deleted = 0;
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        cursor.delete();
        deleted++;
        cursor.continue();
      };
      await done;
      broadcast({ type: 'clear', day });
      return deleted;
    },

    async getSetting(key) {
      const transaction = db.transaction('settings', 'readonly');
      const done = transactionDone(transaction);
      const request = transaction.objectStore('settings').get(key);
      const [setting] = await Promise.all([requestResult(request), done]);
      return setting?.value;
    },

    async setSetting(key, value) {
      const transaction = db.transaction('settings', 'readwrite');
      const done = transactionDone(transaction);
      const request = transaction.objectStore('settings').put({ key, value });
      await Promise.all([requestResult(request), done]);
      broadcast({ type: 'settings' });
    },

    subscribe(fn) {
      if (typeof fn !== 'function') throw new TypeError('Subscriber must be a function');
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    close() {
      channel?.removeEventListener('message', onMessage);
      channel?.close();
      listeners.clear();
      db.close();
    },
  };
}

let defaultStorePromise;
// a failed open must not stick: drop the cached promise so the next call retries
const defaultStore = () => defaultStorePromise ??= openStore().catch(error => { defaultStorePromise = undefined; throw error; });

export function addRun(run) {
  return defaultStore().then(store => store.addRun(run));
}

export function runsForDay(day) {
  return defaultStore().then(store => store.runsForDay(day));
}

export function clearDay(day) {
  return defaultStore().then(store => store.clearDay(day));
}

export function getSetting(key) {
  return defaultStore().then(store => store.getSetting(key));
}

export function setSetting(key, value) {
  return defaultStore().then(store => store.setSetting(key, value));
}

export function subscribe(fn) {
  let active = true;
  let unsubscribe = () => {};
  defaultStore().then(store => {
    if (active) unsubscribe = store.subscribe(fn);
  }).catch(() => {});
  return () => {
    active = false;
    unsubscribe();
  };
}