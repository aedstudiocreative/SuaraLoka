import type { LocalArchiveEntry } from '../types/comms';

const DB_NAME = 'suaraloka_archive_db';
const DB_VERSION = 1;
const STORE_NAME = 'entries';

export interface ArchiveSearchParams {
  query: string;
  channelId?: string;
  kind?: string;
  encryptedOnly?: boolean;
}

export interface ArchiveSearchResult {
  entries: Array<LocalArchiveEntry & { matchedTokens: string[] }>;
  searchTimeMs: number;
  totalIndexed: number;
  totalTokens: number;
}

// In-memory inverted index: token -> Set of entry IDs
const invertedIndex = new Map<string, Set<string>>();
const entryCache = new Map<string, LocalArchiveEntry>();
let initialized = false;

function tokenize(text: string): string[] {
  const raw = text
    .toLowerCase()
    .replace(/[^a-z0-9\u00c0-\u024f\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  return Array.from(new Set(raw));
}

function addEntryToMemoryIndex(entry: LocalArchiveEntry) {
  entryCache.set(entry.id, entry);
  const combined = `${entry.senderCallsign} ${entry.channelName} ${entry.text} ${entry.kind}`;
  const tokens = tokenize(combined);
  for (const token of tokens) {
    let bucket = invertedIndex.get(token);
    if (!bucket) {
      bucket = new Set<string>();
      invertedIndex.set(token, bucket);
    }
    bucket.add(entry.id);
  }
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('timestamp', 'timestamp', { unique: false });
        store.createIndex('channelId', 'channelId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function initArchiveIndex(): Promise<{ count: number; buildTimeMs: number; totalTokens: number }> {
  const start = performance.now();
  if (initialized) {
    return {
      count: entryCache.size,
      buildTimeMs: Number((performance.now() - start).toFixed(2)),
      totalTokens: invertedIndex.size,
    };
  }

  try {
    const db = await openDatabase();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const allEntries = await new Promise<LocalArchiveEntry[]>((resolve, reject) => {
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as LocalArchiveEntry[]) || []);
      req.onerror = () => reject(req.error);
    });

    invertedIndex.clear();
    entryCache.clear();
    for (const entry of allEntries) {
      addEntryToMemoryIndex(entry);
    }
    initialized = true;
    db.close();
  } catch {
    initialized = true;
  }

  return {
    count: entryCache.size,
    buildTimeMs: Number((performance.now() - start).toFixed(2)),
    totalTokens: invertedIndex.size,
  };
}

export async function indexArchiveEntry(entry: LocalArchiveEntry): Promise<void> {
  if (!initialized) {
    await initArchiveIndex();
  }
  addEntryToMemoryIndex(entry);

  try {
    const db = await openDatabase();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(entry);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Tetap tersimpan dalam indeks memori
  }
}

export async function rebuildLocalIndex(): Promise<{ count: number; buildTimeMs: number; totalTokens: number }> {
  initialized = false;
  return initArchiveIndex();
}

export function searchLocalArchive(params: ArchiveSearchParams): ArchiveSearchResult {
  const start = performance.now();
  const queryTokens = tokenize(params.query || '');

  let candidateIds: Set<string> | null = null;
  const matchedTokensSet = new Set<string>();

  if (queryTokens.length > 0) {
    for (const qt of queryTokens) {
      const tokenMatches = new Set<string>();
      // Fast prefix + exact lookup across inverted index keys
      for (const [indexedToken, docIds] of invertedIndex.entries()) {
        if (indexedToken === qt || indexedToken.startsWith(qt)) {
          matchedTokensSet.add(indexedToken);
          for (const id of docIds) {
            tokenMatches.add(id);
          }
        }
      }
      if (candidateIds === null) {
        candidateIds = tokenMatches;
      } else {
        const intersected = new Set<string>();
        for (const id of candidateIds) {
          if (tokenMatches.has(id)) intersected.add(id);
        }
        candidateIds = intersected;
      }
    }
  }

  const pool = candidateIds
    ? Array.from(candidateIds)
        .map((id) => entryCache.get(id))
        .filter((e): e is LocalArchiveEntry => Boolean(e))
    : Array.from(entryCache.values());

  const filtered = pool
    .filter((entry) => {
      if (params.channelId && params.channelId !== 'all' && entry.channelId !== params.channelId) {
        return false;
      }
      if (params.kind && params.kind !== 'all' && entry.kind !== params.kind) {
        return false;
      }
      if (params.encryptedOnly && !entry.isEncrypted) {
        return false;
      }
      return true;
    })
    .sort((a, b) => b.timestamp - a.timestamp)
    .map((entry) => ({
      ...entry,
      matchedTokens: queryTokens,
    }));

  return {
    entries: filtered,
    searchTimeMs: Number((performance.now() - start).toFixed(3)),
    totalIndexed: entryCache.size,
    totalTokens: invertedIndex.size,
  };
}

export async function clearLocalArchive(): Promise<void> {
  invertedIndex.clear();
  entryCache.clear();
  try {
    const db = await openDatabase();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).clear();
    await new Promise<void>((resolve) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch {
    // Abaikan jika gagal
  }
}

export function exportArchiveJson(): string {
  const all = Array.from(entryCache.values()).sort((a, b) => b.timestamp - a.timestamp);
  return JSON.stringify(all, null, 2);
}
