// Natürliche Stimme über Google Cloud Text-to-Speech.
// Jede Aufnahme wird gespeichert und nur einmal geladen. Eigene Datenbank, damit die Karten unberührt bleiben.

const DB_NAME = 'tuerkisch-karteikarten-ton';
const STORE = 'aufnahmen';

function mitStore(modus, arbeit) {
  return new Promise((ok, fehler) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onerror = () => fehler(r.error);
    r.onsuccess = () => {
      const db = r.result;
      const t = db.transaction(STORE, modus);
      const anfrage = arbeit(t.objectStore(STORE));
      t.oncomplete = () => { db.close(); ok(anfrage.result); };
      t.onerror = t.onabort = () => { db.close(); fehler(t.error); };
    };
  });
}

export const zaehleAufnahmen = () => mitStore('readonly', (s) => s.count());
export const loescheAufnahmen = () => mitStore('readwrite', (s) => s.clear());

// „a / b (Hinweis)“ → „a, b.“ Der Punkt sorgt bei einzelnen Wörtern für eine natürliche Betonung.
function sprechtext(text) {
  const t = text.replace(/\([^)]*\)/g, ' ').replace(/\s*[/;]\s*/g, ', ').replace(/\s+/g, ' ').trim() || text;
  return /[.!?…]$/.test(t) ? t : t + '.';
}

const GRUENDE = {
  API_KEY_INVALID: 'Der Google-Schlüssel ist ungültig. Prüfe ihn unter „Mehr“.',
  API_KEY_HTTP_REFERRER_BLOCKED: 'Der Schlüssel ist für diese Adresse nicht freigegeben. Prüfe die Website-Einschränkung bei Google.',
  API_KEY_SERVICE_BLOCKED: 'Der Schlüssel ist nicht für die Sprachausgabe (Text-to-Speech) freigegeben.',
  SERVICE_DISABLED: 'Die „Cloud Text-to-Speech API“ ist bei Google noch nicht aktiviert.',
  BILLING_DISABLED: 'Im Google-Projekt ist noch kein Rechnungskonto aktiv.',
  RATE_LIMIT_EXCEEDED: 'Zu viele Anfragen an Google. Warte kurz.',
};

/** Fehler, den man selbst beheben kann (im Gegensatz zu fehlendem Internet). */
export class StimmeFehler extends Error {}

async function ladeVonGoogle(text, schluessel, stimme) {
  const antwort = await fetch('https://texttospeech.googleapis.com/v1/text:synthesize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': schluessel },
    body: JSON.stringify({
      input: { text: sprechtext(text) },
      voice: { languageCode: 'tr-TR', name: `tr-TR-Chirp3-HD-${stimme}` },
      audioConfig: { audioEncoding: 'MP3' },
    }),
    signal: AbortSignal.timeout(8000),
  });
  const daten = await antwort.json().catch(() => ({}));
  if (!antwort.ok || !daten.audioContent) {
    const grund = daten.error?.details?.find((d) => d.reason)?.reason;
    throw new StimmeFehler(GRUENDE[grund] ?? `Google meldet einen Fehler (${antwort.status}): ${daten.error?.message ?? 'unbekannt'}`);
  }
  return Uint8Array.from(atob(daten.audioContent), (z) => z.charCodeAt(0)).buffer;
}

const unterwegs = new Map(); // dasselbe Wort nicht doppelt laden

/** Aufnahme als ArrayBuffer: aus dem Speicher oder einmalig von Google. */
export function holeAufnahme(text, schluessel, stimme) {
  const id = `${stimme}|${text.normalize('NFC').trim()}`;
  if (!unterwegs.has(id)) {
    unterwegs.set(id, (async () => {
      const gespeichert = await mitStore('readonly', (s) => s.get(id)).catch(() => null);
      if (gespeichert) return gespeichert;
      const ton = await ladeVonGoogle(text, schluessel, stimme);
      await mitStore('readwrite', (s) => s.put(ton, id)).catch(() => {}); // abspielen geht auch ohne Speichern
      return ton;
    })().finally(() => unterwegs.delete(id)));
  }
  return unterwegs.get(id);
}
