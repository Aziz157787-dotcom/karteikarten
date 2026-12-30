// Reine Logik ohne Oberfläche: Datum, Leitner-System, Vergleichen, Einlesen.

export const INTERVALLE = [1, 2, 4, 8, 16]; // Tage bis zur Wiederholung für Fach 1–5

/* ---------- Türkisch/Deutsch vergleichen ---------- */

const glatt = (s) =>
  String(s ?? '').normalize('NFC').replace(/[’‘ʼ`´]/g, "'").replace(/\s+/g, ' ').trim();

// Türkische Kleinschreibung: İ → i und I → ı (nicht I → i wie im Deutschen).
export const kleinTr = (s) => glatt(s).replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase();
export const kleinDe = (s) => glatt(s).toLowerCase();

const paar = (k) => kleinTr(k.tr) + '\u0000' + kleinDe(k.de);

/** Karten mit demselben türkischen Wort (ohne die Karte mit der ID `ausser`). */
export const findeDoppelte = (karten, tr, ausser) => {
  const wort = kleinTr(tr);
  return karten.filter((k) => k.id !== ausser && kleinTr(k.tr) === wort);
};

export function suche(karten, text) {
  const tr = kleinTr(text);
  const de = kleinDe(text);
  if (!tr) return karten;
  return karten.filter(
    (k) => kleinTr(k.tr).includes(tr) || kleinDe(k.de).includes(de) || kleinTr(k.beispiel).includes(tr)
  );
}

/* ---------- Gesprochenes Wort prüfen ---------- */

const EINER = ['', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz'];
const ZEHNER = ['', 'on', 'yirmi', 'otuz', 'kırk', 'elli', 'altmış', 'yetmiş', 'seksen', 'doksan'];

/** Zahl als türkisches Wort, denn die Erkennung schreibt „iki“ oft als „2“. */
function zahlwort(ziffern) {
  const n = Number(ziffern);
  if (n === 0) return 'sıfır';
  if (n > 9999) return ziffern;
  const t = Math.floor(n / 1000), h = Math.floor(n / 100) % 10;
  return (t ? (t > 1 ? EINER[t] : '') + 'bin' : '') + (h ? (h > 1 ? EINER[h] : '') + 'yüz' : '') +
    ZEHNER[Math.floor(n / 10) % 10] + EINER[n % 10];
}

// Satzzeichen, Leerzeichen und Dächer (â, î, û) hört man nicht.
const lautform = (s) =>
  kleinTr(s).replace(/\d+/g, zahlwort).replace(/â/g, 'a').replace(/î/g, 'i').replace(/û/g, 'u')
    .replace(/[^\p{L}]/gu, '');

/** Stimmt das Gehörte mit der Karte überein? Bei „a / b“ genügt eine der Varianten. */
export function klingtGleich(gehoert, tr) {
  const ohneKlammern = tr.replace(/\([^)]*\)/g, ' ');
  const ziele = [tr, ohneKlammern, ...ohneKlammern.split(/[\/,;]/)].map(lautform).filter(Boolean);
  return ziele.includes(lautform(gehoert));
}

/* ---------- Datum (Kalendertage in Ortszeit, als JJJJ-MM-TT) ---------- */

export function heute(d = new Date()) {
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}

export function plusTage(tag, n) {
  const [j, m, t] = tag.split('-').map(Number);
  return new Date(Date.UTC(j, m - 1, t + n)).toISOString().slice(0, 10);
}

export const tageBis = (von, bis) => Math.round((Date.parse(bis) - Date.parse(von)) / 86400000);

const istTag = (s) =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) && plusTage(s, 0) === s;

/* ---------- Karten und Leitner-System ---------- */

const neueId = () =>
  crypto.randomUUID?.() ??
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

export const neueKarte = (tr, de, beispiel = '') => ({
  id: neueId(),
  tr: tr.normalize('NFC').trim(),
  de: de.normalize('NFC').trim(),
  beispiel: beispiel.normalize('NFC').trim(),
  fach: 1,
  faellig: heute(), // neue Karten sind sofort dran
  erstellt: new Date().toISOString(),
});

export const istFaellig = (karte, tag = heute()) => karte.faellig <= tag;

/** Gewusst: ein Fach weiter. Nicht gewusst: zurück in Fach 1. */
export function bewerte(karte, gewusst, tag = heute()) {
  const fach = gewusst ? Math.min(karte.fach + 1, INTERVALLE.length) : 1;
  return { ...karte, fach, faellig: plusTage(tag, INTERVALLE[fach - 1]) };
}

export function mische(liste) {
  const a = [...liste];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/* ---------- Mehrere Wörter einfügen ---------- */

/** Teilt den Text in neue, doppelte und fehlerhafte Zeilen auf. */
export function leseZeilen(text, karten) {
  const bekannt = new Set(karten.map((k) => kleinTr(k.tr)));
  const ergebnis = { neu: [], doppelt: [], fehler: [] };
  for (const roh of text.split(/\r\n|\r|\n/)) {
    const zeile = roh.trim();
    if (!zeile) continue;
    const pos = zeile.indexOf('=');
    const tr = pos < 0 ? '' : zeile.slice(0, pos).trim();
    const de = pos < 0 ? '' : zeile.slice(pos + 1).trim();
    if (!tr || !de) {
      ergebnis.fehler.push(zeile);
    } else if (bekannt.has(kleinTr(tr))) {
      ergebnis.doppelt.push({ tr, de, zeile });
    } else {
      bekannt.add(kleinTr(tr));
      ergebnis.neu.push({ tr, de, zeile });
    }
  }
  return ergebnis;
}

/* ---------- Backup ---------- */

const KENNUNG = 'tuerkisch-karteikarten';

export const alsBackup = (karten) =>
  JSON.stringify({ app: KENNUNG, version: 1, exportiert: new Date().toISOString(), karten }, null, 2);

/** Prüft eine Backup-Datei. Wirft einen Fehler, wenn sie nicht passt. */
export function leseBackup(text) {
  let daten;
  try {
    daten = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('Die Datei ist kein gültiges JSON.');
  }
  if (daten?.app !== KENNUNG || !Array.isArray(daten.karten)) {
    throw new Error('Das ist kein Backup dieser App.');
  }
  if (daten.version !== 1) {
    throw new Error('Das Backup stammt aus einer neueren Version der App.');
  }
  const ids = new Set();
  const karten = [];
  let ungueltig = 0;
  for (const k of daten.karten) {
    if (typeof k?.tr !== 'string' || typeof k?.de !== 'string' || !k.tr.trim() || !k.de.trim()) {
      ungueltig++;
      continue;
    }
    const karte = neueKarte(k.tr, k.de, typeof k.beispiel === 'string' ? k.beispiel : '');
    if (typeof k.id === 'string' && k.id && !ids.has(k.id)) karte.id = k.id;
    if (Number.isInteger(k.fach) && k.fach >= 1 && k.fach <= INTERVALLE.length) karte.fach = k.fach;
    if (istTag(k.faellig)) karte.faellig = k.faellig;
    if (typeof k.erstellt === 'string' && !isNaN(Date.parse(k.erstellt))) karte.erstellt = k.erstellt;
    ids.add(karte.id);
    karten.push(karte);
  }
  return { karten, ungueltig };
}

/** Karten aus dem Backup, die es in der App noch nicht gibt. */
export function fehlendeKarten(vorhandene, backup) {
  const ids = new Set(vorhandene.map((k) => k.id));
  const paare = new Set(vorhandene.map(paar));
  return backup.filter((k) => !ids.has(k.id) && !paare.has(paar(k)));
}
