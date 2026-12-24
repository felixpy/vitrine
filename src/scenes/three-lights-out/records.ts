export interface Scorecard {
  totalHits: number;
  bestCombo: number;
  firstPlayedAt: number;
  bestComboAt: number;
}

const blank: Scorecard = { totalHits: 0, bestCombo: 0, firstPlayedAt: 0, bestComboAt: 0 };
const name = 'vitrine:lights-out';
const key = 'hits';
const table = 'scores';

export function tally(previous: Scorecard, combo: number, now: number): Scorecard {
  return {
    totalHits: previous.totalHits + 1,
    bestCombo: Math.max(previous.bestCombo, combo),
    firstPlayedAt: previous.firstPlayedAt || now,
    bestComboAt: combo > previous.bestCombo ? now : previous.bestComboAt,
  };
}

function valid(value: unknown): value is Scorecard {
  if (!value || typeof value !== 'object') return false;
  const card = value as Scorecard;
  return (
    Object.keys(blank).every((field) => {
      const n = card[field as keyof Scorecard];
      return Number.isSafeInteger(n) && n >= 0;
    }) && card.bestCombo <= card.totalHits
  );
}

type Snapshot = Scorecard & { temporary: boolean };

export function createRecords() {
  let card: Snapshot = { ...blank, temporary: false };
  const listeners = new Set<() => void>();
  let write: ((combo: number, at: number) => void) | undefined;

  function publish(next: Snapshot) {
    card = next;
    for (const fn of listeners) fn();
  }

  function connect() {
    let broadcastChannel: BroadcastChannel | undefined;
    let db: IDBDatabase | undefined;
    let closed = false;
    const waiting: [number, number][] = [];

    const fallback = () => {
      if (closed) return;
      write = undefined;
      if (!card.temporary) publish({ ...card, temporary: true });
    };
    const receive = (value: unknown) => {
      if (closed || card.temporary || !valid(value)) return;
      if (value.totalHits < card.totalHits || value.bestCombo < card.bestCombo) return;
      publish({ ...value, temporary: false });
    };
    // Read and increment in the same transaction so simultaneous tabs cannot replace each other's hits.
    function transact(combo = 0, at = 0) {
      if (!db) return;
      try {
        const tx = db.transaction(table, combo ? 'readwrite' : 'readonly');
        const store = tx.objectStore(table);
        const read = store.get(key);
        let next = blank;
        read.addEventListener('success', () => {
          const previous = valid(read.result) ? read.result : blank;
          next = combo ? tally(previous, combo, at) : previous;
          if (combo) store.put(next, key);
        });
        tx.addEventListener('complete', () => {
          receive(next);
          // oxlint-disable-next-line unicorn/require-post-message-target-origin -- BroadcastChannel is already scoped to this origin.
          if (!closed && combo) broadcastChannel?.postMessage(next);
        });
        tx.addEventListener('abort', fallback);
      } catch {
        fallback();
      }
    }
    const refresh = () => {
      if (!document.hidden) transact();
    };
    write = (combo, at) => {
      if (db) transact(combo, at);
      else waiting.push([combo, at]);
    };
    try {
      const request = indexedDB.open(name, 1);
      request.addEventListener('upgradeneeded', () => request.result.createObjectStore(table));
      request.addEventListener('success', () => {
        db = request.result;
        db.addEventListener('versionchange', () => {
          db?.close();
          fallback();
        });
        if (!closed) transact();
        for (const [combo, at] of waiting) transact(combo, at);
        waiting.length = 0;
        if (closed) db.close();
      });
      request.addEventListener('error', fallback);
      request.addEventListener('blocked', fallback);
    } catch {
      fallback();
    }
    try {
      broadcastChannel = new BroadcastChannel(name);
      broadcastChannel.addEventListener('message', (e) => receive(e.data));
    } catch {
      // Tabs without BroadcastChannel refresh from IndexedDB on focus.
    }
    document.addEventListener('visibilitychange', refresh);
    return () => {
      closed = true;
      document.removeEventListener('visibilitychange', refresh);
      broadcastChannel?.close();
      db?.close();
      write = undefined;
    };
  }

  return {
    connect,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    read: () => card,
    hit(combo: number) {
      const time = Date.now();
      publish({ ...tally(card, combo, time), temporary: card.temporary });
      write?.(combo, time);
    },
  };
}

export type Records = ReturnType<typeof createRecords>;
