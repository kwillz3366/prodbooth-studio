// IndexedDB persistence for decoded/imported/recorded audio buffers so reloads keep audio intact

const DB_NAME = 'prodbooth_audio_db_v1';
const STORE_NAME = 'audio_buffers';

interface StoredAudioRecord {
  bufferId: string;
  sampleRate: number;
  numberOfChannels: number;
  length: number;
  channels: ArrayBuffer[];
  updatedAt: number;
}

function openAudioDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'bufferId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open audio DB'));
  });
}

export async function saveAudioBufferToIdb(bufferId: string, buffer: AudioBuffer): Promise<void> {
  try {
    const db = await openAudioDb();
    const channels: ArrayBuffer[] = [];
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const data = buffer.getChannelData(ch);
      const copy = new Float32Array(data.length);
      copy.set(data);
      channels.push(copy.buffer);
    }
    const record: StoredAudioRecord = {
      bufferId,
      sampleRate: buffer.sampleRate,
      numberOfChannels: buffer.numberOfChannels,
      length: buffer.length,
      channels,
      updatedAt: Date.now(),
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IDB put failed'));
    });
    db.close();
  } catch {
    // Graceful no-op in SSR or restricted private contexts
  }
}

export async function loadAudioBufferFromIdb(
  ctx: BaseAudioContext,
  bufferId: string
): Promise<AudioBuffer | null> {
  try {
    const db = await openAudioDb();
    const record = await new Promise<StoredAudioRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(bufferId);
      req.onsuccess = () => resolve(req.result as StoredAudioRecord | undefined);
      req.onerror = () => reject(req.error ?? new Error('IDB get failed'));
    });
    db.close();
    if (!record || !record.channels?.length) return null;
    const buf = ctx.createBuffer(record.numberOfChannels, record.length, record.sampleRate);
    for (let ch = 0; ch < record.numberOfChannels; ch++) {
      const view = new Float32Array(record.channels[ch]);
      buf.copyToChannel(view, ch);
    }
    return buf;
  } catch {
    return null;
  }
}
