// Kleiner Zugriff auf IndexedDB. Der Datenbankname darf sich nie ändern,
// sonst findet die App nach einem Update die alten Karten nicht mehr.

const NAME = 'tuerkisch-karteikarten';
const VERSION = 1;
const STORE = 'karten';
let verbindung = null;

function oeffne() {
  verbindung ??= new Promise((ok, fehler) => {
    const r = indexedDB.open(NAME, VERSION);
    r.onupgradeneeded = () => {
      // Bei künftigen Versionen nur ergänzen, nie löschen.
      if (!r.result.objectStoreNames.contains(STORE)) {
        r.result.createObjectStore(STORE, { keyPath: 'id' });
      }
    };
    r.onsuccess = () => {
      const db = r.result;
      db.onversionchange = () => { db.close(); verbindung = null; };
      db.onclose = () => { verbindung = null; };
      ok(db);
    };
    r.onerror = () => { verbindung = null; fehler(r.error); };
  });
  return verbindung;
}

async function transaktion(modus, arbeit, nochmal = true) {
  try {
    const db = await oeffne();
    return await new Promise((ok, fehler) => {
      const t = db.transaction(STORE, modus);
      const anfrage = arbeit(t.objectStore(STORE));
      t.oncomplete = () => ok(anfrage?.result);
      t.onerror = t.onabort = () => fehler(t.error ?? new Error('Speichern abgebrochen'));
    });
  } catch (e) {
    // iOS trennt die Verbindung manchmal, wenn die App im Hintergrund war.
    if (!nochmal || e?.name === 'QuotaExceededError') throw e;
    verbindung = null;
    return transaktion(modus, arbeit, false);
  }
}

export const ladeAlle = () => transaktion('readonly', (s) => s.getAll());
export const speichere = (karten) =>
  transaktion('readwrite', (s) => { for (const k of karten) s.put(k); });
export const loesche = (id) => transaktion('readwrite', (s) => { s.delete(id); });
export const ersetzeAlle = (karten) =>
  transaktion('readwrite', (s) => { s.clear(); for (const k of karten) s.put(k); });
