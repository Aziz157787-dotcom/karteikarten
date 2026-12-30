import * as L from './logik.js';
import * as DB from './db.js';
import * as S from './stimme.js';

const $ = (id) => document.getElementById(id);
let karten = [];      // alle Karten im Arbeitsspeicher, IndexedDB ist die Quelle
let ansicht = 'start';
let bearbeitet = null; // ID der Karte, die gerade bearbeitet wird
let entwurf = null;    // angefangene neue Karte, während eine andere bearbeitet wird
let runde = null;      // laufende Lernrunde

/* ---------- Hilfen ---------- */

function el(tag, eigenschaften = {}, ...kinder) {
  const e = Object.assign(document.createElement(tag), eigenschaften);
  e.append(...kinder);
  return e;
}

const anzahl = (n, eins = 'Karte', viele = 'Karten') => `${n} ${n === 1 ? eins : viele}`;

const merke = (name, wert) => { try { localStorage.setItem('tk-' + name, wert); } catch { /* egal */ } };
const gemerkt = (name) => { try { return localStorage.getItem('tk-' + name); } catch { return null; } };

let meldungZeit;
function melde(text, dauer = 2600) {
  $('meldung').textContent = text;
  $('meldung').classList.add('da');
  clearTimeout(meldungZeit);
  meldungZeit = setTimeout(() => $('meldung').classList.remove('da'), dauer);
}

const speicherFehler = (e) => {
  console.error(e);
  melde('Das hat nicht geklappt: Der Speicher ist nicht erreichbar oder voll.', 6000);
};

/** Zeigt einen Dialog. knoepfe: [[Wert, Text, Klasse], …]. Ergibt den Wert oder null. */
function frage(titel, text, knoepfe) {
  return new Promise((fertig) => {
    const d = $('frage');
    let antwort = null;
    $('frage-titel').textContent = titel;
    $('frage-text').textContent = text;
    $('frage-knoepfe').replaceChildren(
      ...knoepfe.map(([wert, beschriftung, klasse = '']) =>
        el('button', { type: 'button', className: 'knopf ' + klasse, textContent: beschriftung,
          onclick: () => { antwort = wert; d.close(); } }))
    );
    d.onclose = () => fertig(antwort);
    d.showModal();
  });
}

/* ---------- Ansichten ---------- */

function zeige(name) {
  ansicht = name;
  for (const v of ['start', 'karten', 'neu', 'backup']) $('v-' + v).hidden = v !== name;
  for (const b of document.querySelectorAll('.leiste button')) {
    if (b.dataset.ansicht === name) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  aktualisiere();
  scrollTo(0, 0);
}

function aktualisiere() {
  if (ansicht === 'start') zeigeStart();
  if (ansicht === 'karten') zeigeListe();
  if (ansicht === 'neu') zeigeVorschau();
  if (ansicht === 'backup') zeigeBackup();
}

for (const b of document.querySelectorAll('.leiste button')) {
  b.onclick = () => {
    if (bearbeitet) beendeBearbeiten();
    zeige(b.dataset.ansicht);
    if (ansicht === 'neu' && !$('form').hidden) $('f-tr').focus({ preventScroll: true });
  };
}

/* ---------- Start ---------- */

function zeigeStart() {
  const tag = L.heute();
  const faellig = karten.filter((k) => L.istFaellig(k, tag)).length;
  $('anzahl').textContent = faellig;
  $('anzahl-text').textContent = faellig === 1 ? 'Karte heute fällig' : 'Karten heute fällig';

  let info = '';
  if (!karten.length) info = 'Lege unter „Neu“ deine ersten Karten an.';
  else if (!faellig) {
    const naechster = karten.reduce((min, k) => (k.faellig < min ? k.faellig : min), karten[0].faellig);
    const tage = L.tageBis(tag, naechster);
    info = `Alles erledigt. Weiter geht es ${tage === 1 ? 'morgen' : `in ${tage} Tagen`}.`;
  }
  $('naechste').textContent = info;
  $('lernen').disabled = !faellig;
  $('ueben').disabled = !karten.length;
  $('faecher').replaceChildren(...L.INTERVALLE.map((tage, i) =>
    el('li', {}, el('b', { textContent: karten.filter((k) => k.fach === i + 1).length }),
      `Fach ${i + 1}`, el('br'), anzahl(tage, 'Tag', 'Tage'))));
}

const richtungen = document.getElementsByName('richtung');
const gespeicherteRichtung = gemerkt('abfrage') ?? 'gemischt';
for (const r of richtungen) {
  r.checked = r.value === gespeicherteRichtung;
  r.onchange = () => merke('abfrage', r.value);
}
const richtung = () => [...richtungen].find((r) => r.checked)?.value ?? 'tr-de';

/* ---------- Liste und Suche ---------- */

const SEITE = 100;
let sichtbar = SEITE;

function zeigeListe() {
  $('gesamt').textContent = karten.length || '';
  const treffer = L.suche(karten, $('suche').value).sort((a, b) => a.tr.localeCompare(b.tr, 'tr'));
  $('liste').replaceChildren(...treffer.slice(0, sichtbar).map((k) =>
    el('li', {},
      el('button', { className: 'karte-zeile', onclick: () => bearbeite(k) },
        el('b', { textContent: k.tr, lang: 'tr' }), el('span', { textContent: k.de })),
      el('small', { textContent: 'Fach ' + k.fach }),
      vorleseKnopf(k.tr, true))));
  $('mehr').hidden = treffer.length <= sichtbar;
  $('liste-leer').hidden = treffer.length > 0;
  $('liste-leer').textContent = karten.length ? 'Keine passende Karte gefunden.' : 'Noch keine Karten. Lege unter „Neu“ welche an.';
}
$('suche').oninput = () => { sichtbar = SEITE; zeigeListe(); };
$('suche').onkeydown = (e) => { if (e.key === 'Enter') e.target.blur(); };
$('mehr').onclick = () => { sichtbar += SEITE; zeigeListe(); };

/* ---------- Türkische Tasten ---------- */

for (const reihe of document.querySelectorAll('.tasten')) {
  const feld = $(reihe.dataset.fuer);
  for (const z of ['ç', 'ğ', 'ı', 'İ', 'ö', 'ş', 'ü']) {
    const b = el('button', { type: 'button', textContent: z, lang: 'tr' });
    b.setAttribute('aria-label', { ı: 'ı ohne Punkt', İ: 'großes İ mit Punkt' }[z] ?? z);
    b.onmousedown = (e) => e.preventDefault(); // Tastatur offen lassen
    b.onclick = () => {
      feld.setRangeText(z, feld.selectionStart, feld.selectionEnd, 'end');
      feld.focus({ preventScroll: true });
      feld.dispatchEvent(new Event('input', { bubbles: true }));
    };
    reihe.append(b);
  }
}

/* ---------- Einzelne Karte: anlegen und bearbeiten ---------- */

const formWerte = () => ({ tr: $('f-tr').value, de: $('f-de').value, beispiel: $('f-bsp').value });
function setzeForm({ tr = '', de = '', beispiel = '' } = {}) {
  $('f-tr').value = tr; $('f-de').value = de; $('f-bsp').value = beispiel;
  $('form-fehler').textContent = '';
}

function setzeModus(mehrere) {
  $('form').hidden = mehrere;
  $('mehrere').hidden = !mehrere;
  if (mehrere) zeigeVorschau();
}
for (const r of document.getElementsByName('modus')) r.onchange = () => setzeModus(r.value === 'mehrere');

function formArt(bearbeiten) {
  $('form-titel').textContent = bearbeiten ? 'Karte bearbeiten' : 'Neue Karte';
  $('modus').hidden = bearbeiten;
  $('bearbeiten-knoepfe').hidden = !bearbeiten;
}

function bearbeite(k) {
  entwurf = formWerte();
  bearbeitet = k.id;
  formArt(true);
  setzeForm(k);
  $('form').hidden = false;
  $('mehrere').hidden = true;
  zeige('neu');
}

function beendeBearbeiten() {
  bearbeitet = null;
  formArt(false);
  setzeForm(entwurf ?? {});
  entwurf = null;
  setzeModus(document.querySelector('[name=modus]:checked').value === 'mehrere');
}

$('abbrechen').onclick = () => { beendeBearbeiten(); zeige('karten'); };

$('loeschen').onclick = async () => {
  const k = karten.find((x) => x.id === bearbeitet);
  if (!k || !(await frage('Karte löschen?', `${k.tr} = ${k.de}`, [[true, 'Löschen', 'gefahr'], [null, 'Abbrechen']]))) return;
  try {
    await DB.loesche(k.id);
  } catch (e) { return speicherFehler(e); }
  karten = karten.filter((x) => x.id !== k.id);
  beendeBearbeiten();
  zeige('karten');
  melde('Karte gelöscht');
};

// Eingabetaste: von Türkisch weiter zu Deutsch, sonst speichern
$('f-tr').onkeydown = (e) => {
  if (e.key === 'Enter' && !e.isComposing && !$('f-de').value.trim()) { e.preventDefault(); $('f-de').focus(); }
};
$('speichern').onmousedown = (e) => e.preventDefault(); // Tastatur offen lassen

let speichertGerade = false;
$('form').onsubmit = async (e) => {
  e.preventDefault();
  if (speichertGerade) return;
  const { tr, de, beispiel } = formWerte();
  if (!tr.trim() || !de.trim()) {
    $('form-fehler').textContent = tr.trim() ? 'Bitte das deutsche Wort eintragen.' : 'Bitte das türkische Wort eintragen.';
    $(tr.trim() ? 'f-de' : 'f-tr').focus();
    return;
  }
  $('form-fehler').textContent = '';
  speichertGerade = true;
  try {
    const doppelt = L.findeDoppelte(karten, tr, bearbeitet);
    if (doppelt.length) {
      const trotzdem = await frage('Karte gibt es schon',
        doppelt.slice(0, 5).map((k) => `${k.tr} = ${k.de}`).join('\n'),
        [[null, 'Zurück zur Eingabe', 'haupt'], [true, 'Trotzdem speichern']]);
      if (!trotzdem) return;
    }
    const neu = L.neueKarte(tr, de, beispiel);
    const alt = karten.find((k) => k.id === bearbeitet);
    const karte = alt ? { ...alt, tr: neu.tr, de: neu.de, beispiel: neu.beispiel } : neu;
    if (!alt) $('f-tr').focus({ preventScroll: true }); // vor dem Warten, damit iOS die Tastatur offen lässt
    await DB.speichere([karte]);
    if (alt) {
      karten = karten.map((k) => (k.id === alt.id ? karte : k));
      beendeBearbeiten();
      zeige('karten');
      melde('Änderungen gespeichert');
    } else {
      karten.push(karte);
      setzeForm();
      melde(`Gespeichert: ${karte.tr}`);
    }
  } catch (fehler) {
    speicherFehler(fehler);
  } finally {
    speichertGerade = false;
  }
};

/* ---------- Mehrere Karten einfügen ---------- */

function zeigeVorschau() {
  const { neu, doppelt, fehler } = L.leseZeilen($('m-text').value, karten);
  const auszug = (liste) => liste.slice(0, 5).join(' · ') + (liste.length > 5 ? ' …' : '');
  const zeilen = [];
  if (doppelt.length) zeilen.push(el('p', { textContent: `${anzahl(doppelt.length)} doppelt: ${auszug(doppelt.map((d) => d.zeile))}` }));
  if (fehler.length) zeilen.push(el('p', { className: 'fehler', textContent: `Nicht lesbar (türkisch = deutsch): ${auszug(fehler)}` }));
  $('m-vorschau').replaceChildren(...zeilen);
  $('m-doppelt-zeile').hidden = !doppelt.length;
  const n = neu.length + ($('m-doppelt').checked ? doppelt.length : 0);
  $('m-los').disabled = !n;
  $('m-los').textContent = n ? `${anzahl(n)} hinzufügen` : 'Hinzufügen';
}
$('m-text').oninput = $('m-doppelt').onchange = zeigeVorschau;

$('mehrere').onsubmit = async (e) => {
  e.preventDefault();
  if (speichertGerade) return;
  const { neu, doppelt, fehler } = L.leseZeilen($('m-text').value, karten);
  const auchDoppelte = $('m-doppelt').checked;
  const frisch = [...neu, ...(auchDoppelte ? doppelt : [])].map((k) => L.neueKarte(k.tr, k.de));
  if (!frisch.length) return;
  speichertGerade = true;
  try {
    await DB.speichere(frisch);
    karten.push(...frisch);
    $('m-text').value = fehler.join('\n'); // fehlerhafte Zeilen zum Korrigieren stehen lassen
    $('m-doppelt').checked = false;
    zeigeVorschau();
    const uebersprungen = auchDoppelte ? 0 : doppelt.length;
    melde(`${anzahl(frisch.length)} hinzugefügt` + (uebersprungen ? `, ${uebersprungen} doppelt übersprungen` : ''), 3500);
  } catch (e2) {
    speicherFehler(e2);
  } finally {
    speichertGerade = false;
  }
};

/* ---------- Vorlesen ---------- */

const stimmen = () => window.speechSynthesis?.getVoices() ?? [];
stimmen(); // früh anstoßen, die Liste lädt im Hintergrund
let aeusserung; // Verweis behalten, sonst bricht Safari die Ausgabe manchmal ab
let sprechZeit;

function tonart(typ) {
  try { if (navigator.audioSession) navigator.audioSession.type = typ; } catch { /* egal */ }
}

let quelle = null;    // gerade laufende Aufnahme
let vorleseNr = 0;    // macht ältere, noch ladende Wünsche ungültig

function stoppeVorlesen() {
  vorleseNr++;
  clearTimeout(sprechZeit);
  aeusserung = null;
  const synth = window.speechSynthesis;
  if (synth?.speaking || synth?.pending) synth.cancel(); // unnötiges cancel() kann Safari die nächste Ausgabe kosten
  if (quelle) { quelle.onended = null; quelle.stop(); quelle = null; tonart('auto'); }
}

const schluessel = () => gemerkt('google');
const sprecher = () => gemerkt('sprecher') ?? 'Aoede';

/** Liest mit der Google-Stimme vor, sonst mit der Stimme des Geräts. Ergibt true bei Google. */
async function liesVor(text) {
  if (hoert) return false; // nicht ins offene Mikrofon sprechen
  if (!schluessel()) { liesVorGeraet(text); return false; }
  stoppeVorlesen();
  const nr = vorleseNr;
  bereiteTonVor();
  try {
    const daten = await S.holeAufnahme(text, schluessel(), sprecher());
    const ton = await tonKontext.decodeAudioData(daten.slice(0));
    if (nr !== vorleseNr || hoert) return false;
    tonart('playback');
    await tonKontext.resume();
    if (nr !== vorleseNr || hoert) return false;
    quelle = tonKontext.createBufferSource();
    quelle.buffer = ton;
    quelle.connect(tonKontext.destination);
    quelle.onended = () => { quelle = null; if (!hoert) tonart('auto'); };
    quelle.start();
    return true;
  } catch (e) {
    console.warn('Google-Stimme nicht verfügbar', e);
    if (nr !== vorleseNr || hoert) return false;
    liesVorGeraet(text); // zum Beispiel ohne Internet
    if (e instanceof S.StimmeFehler) melde(e.message, 8000);
    return false;
  }
}

function liesVorGeraet(text) {
  const synth = window.speechSynthesis;
  if (!synth) return melde('Vorlesen wird hier nicht unterstützt.');
  if (hoert) return; // nicht ins offene Mikrofon sprechen
  // Safari: Ton möglichst auch bei stumm geschaltetem iPhone ausgeben.
  tonart('playback');

  const u = new SpeechSynthesisUtterance(text);
  aeusserung = u;
  u.lang = 'tr-TR';
  u.rate = 0.9;
  // Fehlt die Stimme in der Liste, trotzdem versuchen: iOS wählt dann selbst nach Sprache.
  const stimme = stimmen().find((s) => /^tr\b/i.test(s.lang.replace('_', '-')));
  if (stimme) u.voice = stimme;

  let begonnen = false;
  u.onstart = () => { begonnen = true; };
  u.onend = () => tonart('auto'); // sonst bliebe das Mikrofon gesperrt
  u.onerror = (e) => {
    begonnen = true;
    if (e.error !== 'canceled' && e.error !== 'interrupted') melde(`Vorlesen hat nicht geklappt (${e.error}).`, 6000);
  };
  const sprich = () => {
    synth.speak(u);
    synth.resume(); // nach einer Pause im Hintergrund kann die Ausgabe angehalten sein
    sprechZeit = setTimeout(() => {
      if (begonnen || aeusserung !== u) return;
      synth.cancel();
      melde(stimme ? 'Die Sprachausgabe startet nicht. Schließe die App ganz und öffne sie neu.'
        : 'Keine türkische Stimme gefunden. Lade sie in den iPhone-Einstellungen unter „Bedienungshilfen“.', 7000);
    }, 3000);
  };

  clearTimeout(sprechZeit);
  if (synth.speaking || synth.pending) {
    synth.cancel();
    sprechZeit = setTimeout(sprich, 120); // direkt nach cancel() kann Safari die neue Ausgabe verschlucken
  } else {
    sprich(); // sofort, denn iOS erlaubt die erste Ausgabe nur direkt beim Antippen
  }
}

function vorleseKnopf(text, nurSymbol) {
  const b = el('button', { type: 'button', className: nurSymbol ? 'rund' : 'vorlesen' });
  b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>';
  if (nurSymbol) b.setAttribute('aria-label', `${text} vorlesen`);
  else b.append('Vorlesen');
  b.onclick = (e) => { e.stopPropagation(); liesVor(text); };
  return b;
}

/* ---------- Nachsprechen (Spracherkennung) ---------- */

const Erkennung = window.SpeechRecognition ?? window.webkitSpeechRecognition;
let hoert = null; // laufende Erkennung

function zeigeSprechen(text = 'Türkisch sprechen', art = '') {
  $('r-gehoert').textContent = text;
  $('r-sprechen').className = 'knopf sprechen ' + art;
  $('r-sprechen').disabled = Boolean(hoert);
}

const SPRECH_FEHLER = {
  'not-allowed': 'Kein Zugriff aufs Mikrofon. Erlaube es und prüfe, ob die Diktierfunktion in den iPhone-Einstellungen an ist.',
  'service-not-allowed': 'Spracherkennung gesperrt. Schalte in den iPhone-Einstellungen unter „Tastatur“ die Diktierfunktion ein.',
  'audio-capture': 'Das Mikrofon ist nicht erreichbar.',
  'language-not-supported': 'Türkische Spracherkennung ist auf diesem Gerät nicht verfügbar.',
  network: 'Die Spracherkennung braucht eine Internetverbindung.',
};

/* Töne werden direkt erzeugt und brauchen keine Dateien. Je Note: [Hertz, Beginn, Dauer] in Sekunden. */
const TOENE = {
  gut: { form: 'sine', noten: [[1046.5, 0, 0.7], [1568, 0.09, 0.7]] },         // helles Bling
  orange: { form: 'triangle', noten: [[587.3, 0, 0.16], [587.3, 0.18, 0.22]] }, // kurzer Doppelton
  rot: { form: 'triangle', noten: [[440, 0, 0.25], [329.6, 0.2, 0.55]] },       // tief und absteigend
};
let tonKontext;
function bereiteTonVor() { // muss direkt beim Antippen passieren, sonst bleibt iOS stumm
  try {
    tonKontext ??= new (window.AudioContext ?? window.webkitAudioContext)();
    tonKontext.resume();
  } catch { /* dann ohne Ton */ }
}
async function spieleTon(name) {
  try {
    await tonKontext.resume();
    const t = tonKontext.currentTime;
    const { form, noten } = TOENE[name];
    for (const [hertz, start, dauer] of noten) {
      const ton = tonKontext.createOscillator();
      const laut = tonKontext.createGain();
      ton.type = form;
      ton.frequency.value = hertz;
      laut.gain.setValueAtTime(0.0001, t + start);
      laut.gain.exponentialRampToValueAtTime(0.35, t + start + 0.01);
      laut.gain.exponentialRampToValueAtTime(0.0001, t + start + dauer);
      ton.connect(laut).connect(tonKontext.destination);
      ton.start(t + start);
      ton.stop(t + start + dauer + 0.05);
    }
  } catch { /* dann ohne Ton */ }
}

const VERSUCHE = 3;

function faerbe(farbe, status = '') {
  const karte = document.querySelector('.karte');
  karte?.classList.remove('gut', 'orange', 'rot');
  if (farbe) karte?.classList.add(farbe);
  $('r-status').textContent = status;
  $('r-status').hidden = !status;
}

/** Richtig gesprochen: grün, Bling, als gewusst speichern und von selbst weiter. */
async function sprachRichtig(eintrag, treffer) {
  if (!(await trageEin(eintrag, true))) return;
  spieleTon('gut');
  faerbe('gut');
  zeigeSprechen(`Richtig: ${treffer}`, 'ja');
  $('r-sprechen').disabled = true;
  eintrag.aufdecken();
  weiterZeit = setTimeout(weiter, 1800);
}

/** Falsch gesprochen: zweimal orange, beim dritten Mal rot und nicht gewusst. */
async function sprachFalsch(eintrag, gehoert) {
  eintrag.versuche = (eintrag.versuche ?? 0) + 1;
  const status = `Verstanden: „${gehoert}“`;
  if (eintrag.versuche < VERSUCHE) {
    spieleTon('orange');
    faerbe('orange', `${status} (Versuch ${eintrag.versuche} von ${VERSUCHE})`);
    return zeigeSprechen('Nochmal versuchen', 'nochmal');
  }
  if (!(await trageEin(eintrag, false))) return zeigeSprechen('Nochmal versuchen', 'nochmal');
  spieleTon('rot');
  faerbe('rot', `${status}. Nicht gewusst`);
  eintrag.aufdecken();
  $('r-sprechen').hidden = true;
  $('r-weiter').hidden = false;
}

function pruefeAussprache() {
  if (hoert || !runde) return;
  const eintrag = runde.karten[runde.i];
  if (!eintrag || eintrag.bewertet) return;
  bereiteTonVor();
  faerbe('');
  const e = new Erkennung();
  e.lang = 'tr-TR';
  e.interimResults = true;
  e.maxAlternatives = 5;
  hoert = e;
  let gehoert = '', richtig = false, fehler = '', wache;
  const aktuell = () => runde?.karten[runde.i] === eintrag && !eintrag.bewertet;

  e.onresult = (ev) => {
    if (richtig) return;
    const teile = [...ev.results];
    gehoert = teile.map((r) => r[0].transcript).join(' ').trim();
    const varianten = teile.length === 1 ? [...teile[0]].map((a) => a.transcript) : [gehoert];
    const treffer = varianten.find((v) => L.klingtGleich(v, eintrag.k.tr));
    if (treffer) {
      richtig = true;
      if (aktuell()) sprachRichtig(eintrag, treffer.trim());
    }
  };
  e.onerror = (ev) => { fehler = ev.error; };
  const fertig = () => {
    clearTimeout(wache);
    if (hoert !== e) return;
    hoert = null;
    // iOS 27 hört nach der ersten Aufnahme oft nichts mehr. Eine kurze Ansage davor hilft,
    // deshalb nach einem stummen Versuch die Startart wechseln.
    if (!gehoert && (!fehler || ['aborted', 'no-speech', 'not-allowed'].includes(fehler))) {
      merke('ansage', gemerkt('ansage') === '1' ? '0' : '1');
    }
    if (!aktuell()) { // Karte ist schon bewertet oder gewechselt
      if (runde && !runde.karten[runde.i]?.bewertet) zeigeSprechen();
      return;
    }
    if (richtig) return zeigeSprechen(); // Speichern hat nicht geklappt
    if (gehoert) return sprachFalsch(eintrag, gehoert);
    // Gar nichts angekommen: nochmal, aber nicht als Fehlversuch zählen.
    spieleTon('orange');
    faerbe('orange', 'Ich habe nichts gehört');
    zeigeSprechen('Nochmal versuchen', 'nochmal');
    if (SPRECH_FEHLER[fehler]) melde(SPRECH_FEHLER[fehler], 7000);
  };
  e.onend = fertig;

  const los = () => {
    tonart('auto');
    // Nie abbrechen (stop/abort): Danach bleibt die Erkennung unter iOS 27 taub.
    wache = setTimeout(fertig, 12000);
    try {
      e.start();
      if (aktuell()) zeigeSprechen('Ich höre zu …', 'hoert');
    } catch (err) {
      fehler = err.name === 'NotAllowedError' ? 'not-allowed' : '';
      fertig();
    }
  };

  stoppeVorlesen();
  if (gemerkt('ansage') === '1' && window.speechSynthesis) {
    zeigeSprechen('Gleich sprechen …');
    const ansage = new SpeechSynthesisUtterance('Dinliyorum'); // „Ich höre zu“
    aeusserung = ansage;
    ansage.lang = 'tr-TR';
    let begonnen = false;
    const weiter = () => { if (!begonnen) { begonnen = true; los(); } };
    ansage.onend = ansage.onerror = weiter;
    setTimeout(weiter, 3500);
    speechSynthesis.speak(ansage);
  } else {
    los(); // direkt beim Antippen, sonst verweigert iOS das Mikrofon
  }
}
$('r-sprechen').onclick = pruefeAussprache;

/* ---------- Lernrunde ---------- */

function starte(auswahl, frei) {
  if (!auswahl.length) return;
  const r = richtung();
  // Gemischt: beide Richtungen gleich oft, in zufälliger Reihenfolge.
  const zufall = Math.random() < 0.5 ? 0 : 1;
  const seiten = L.mische(auswahl.map((_, i) => (r === 'gemischt' ? (i + zufall) % 2 === 0 : r === 'tr-de')));
  runde = {
    frei, i: 0, gewusst: 0, falsch: [],
    karten: L.mische(auswahl).map((k, i) => ({ k, trVorne: seiten[i] })),
  };
  $('runde').hidden = false;
  document.querySelector('main').inert = document.querySelector('.leiste').inert = true;
  zeigeKarte();
}
$('lernen').onclick = () => starte(karten.filter((k) => L.istFaellig(k)), false);
$('ueben').onclick = () => starte(karten, true);

function seite(k, tuerkisch, hinten) {
  const text = tuerkisch ? k.tr : k.de;
  const inhalt = el('div', { className: 'inhalt' },
    el('div', { className: 'wort' + (text.length > 28 ? ' lang' : ''), textContent: text, lang: tuerkisch ? 'tr' : 'de' }));
  if (hinten && k.beispiel) inhalt.append(el('p', { className: 'beispiel', textContent: k.beispiel, lang: 'tr' }));
  const s = el('div', { className: 'seite ' + (hinten ? 'hinten' : 'vorne') },
    el('span', { className: 'sprache', textContent: tuerkisch ? 'Türkisch' : 'Deutsch' }), inhalt);
  if (tuerkisch) s.append(vorleseKnopf(k.tr));
  s.inert = hinten;
  return s;
}

function zeigeKarte() {
  const eintrag = runde.karten[runde.i];
  const { k, trVorne } = eintrag;
  $('r-balken').max = runde.karten.length;
  $('r-balken').value = runde.i;
  $('r-stand').textContent = `${runde.i + 1} / ${runde.karten.length}`;
  $('r-fuss').hidden = false;
  $('r-tipp').hidden = false;
  $('r-urteil').hidden = true;
  $('r-weiter').hidden = true;
  $('r-sprechen').hidden = !Erkennung;
  zeigeSprechen();

  // Jede Karte ist ein neues Element, damit beim Wechsel keine Lösung aufblitzt.
  const vorne = seite(k, trVorne, false);
  const hinten = seite(k, !trVorne, true);
  const karte = el('div', { className: 'karte', tabIndex: 0 }, vorne, hinten);
  karte.setAttribute('role', 'group');
  karte.setAttribute('aria-label', 'Karteikarte, antippen zum Umdrehen');
  const drehe = () => {
    const gedreht = karte.classList.toggle('gedreht');
    vorne.inert = gedreht;
    hinten.inert = !gedreht;
    $('r-tipp').hidden = true;
    $('r-urteil').hidden = Boolean(eintrag.bewertet);
  };
  eintrag.aufdecken = () => {
    if (!karte.classList.contains('gedreht')) drehe();
    $('r-urteil').hidden = true;
  };
  karte.onclick = drehe;
  karte.onkeydown = (e) => {
    if (e.target === karte && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); drehe(); }
  };
  $('r-buehne').replaceChildren(karte);
  stoppeVorlesen();
  // Aufnahme schon jetzt holen, damit „Vorlesen“ sofort startet.
  if (schluessel()) S.holeAufnahme(k.tr, schluessel(), sprecher()).catch(() => {});
  faerbe('');
  karte.focus({ preventScroll: true });
}

let weiterZeit;

/** Speichert das Ergebnis sofort. Ergibt false, wenn schon bewertet oder nicht gespeichert. */
async function trageEin(eintrag, gewusst) {
  if (eintrag.bewertet) return false;
  eintrag.bewertet = true;
  const r = runde;
  const { k } = eintrag;
  try {
    if (!r.frei) {
      const neu = L.bewerte(k, gewusst);
      await DB.speichere([neu]);
      karten = karten.map((x) => (x.id === k.id ? neu : x));
    }
  } catch (e) {
    eintrag.bewertet = false;
    speicherFehler(e);
    return false;
  }
  if (gewusst) r.gewusst++;
  else r.falsch.push(k.id);
  return runde === r; // false, wenn die Runde inzwischen beendet wurde
}

function weiter() {
  clearTimeout(weiterZeit);
  if (!runde?.karten[runde.i]?.bewertet) return;
  runde.i++;
  if (runde.i < runde.karten.length) zeigeKarte();
  else zeigeErgebnis();
}
$('r-weiter').onclick = weiter;

async function urteile(gewusst) {
  const eintrag = runde?.karten[runde.i];
  if (eintrag && (await trageEin(eintrag, gewusst))) weiter();
}
$('r-richtig').onclick = () => urteile(true);
$('r-falsch').onclick = () => urteile(false);

function zeigeErgebnis() {
  const { karten: alle, gewusst, falsch } = runde;
  $('r-balken').value = alle.length;
  $('r-stand').textContent = '';
  $('r-fuss').hidden = true;
  const e = el('div', { className: 'ergebnis' },
    el('strong', { textContent: `${gewusst} / ${alle.length}` }),
    el('p', { textContent: falsch.length ? 'gewusst' : 'gewusst – alles richtig!' }));
  if (falsch.length) {
    e.append(el('button', { className: 'knopf', textContent: 'Nicht gewusste nochmal üben',
      onclick: () => starte(karten.filter((k) => falsch.includes(k.id)), true) }));
  }
  e.append(el('button', { className: 'knopf haupt', textContent: 'Fertig', onclick: beendeRunde }));
  $('r-buehne').replaceChildren(e);
}

function beendeRunde() {
  runde = null;
  clearTimeout(weiterZeit);
  stoppeVorlesen();
  $('runde').hidden = true;
  $('r-buehne').replaceChildren();
  document.querySelector('main').inert = document.querySelector('.leiste').inert = false;
  zeige('start');
}
$('r-ende').onclick = beendeRunde; // jede Antwort ist schon gespeichert

/* ---------- Mehr: Stimme ---------- */

const PROBE = 'Merhaba! Bugün hava çok güzel.';

async function zeigeStimme() {
  const an = Boolean(schluessel());
  $('s-form').hidden = an;
  $('s-aktiv').hidden = !an;
  $('s-stimme').value = sprecher();
  $('s-stand').textContent = an ? 'Die natürliche Google-Stimme ist aktiv.'
    : 'Zurzeit spricht die einfache Stimme des iPhones. Mit einem Google-Schlüssel klingt es natürlicher.';
  if (!an) return;
  const n = await S.zaehleAufnahmen().catch(() => 0);
  $('s-stand').textContent = `Die natürliche Google-Stimme ist aktiv. ${anzahl(n, 'Aufnahme', 'Aufnahmen')} gespeichert.`;
}

$('s-form').onsubmit = async (e) => {
  e.preventDefault();
  const wert = $('s-schluessel').value.replace(/\s/g, '');
  if (!wert) return melde('Bitte zuerst den Schlüssel einfügen.');
  bereiteTonVor();
  $('s-speichern').disabled = true;
  try {
    await S.holeAufnahme(PROBE, wert, sprecher()); // erst prüfen, dann merken
    merke('google', wert);
    $('s-schluessel').value = '';
    await liesVor(PROBE);
    melde('Die Google-Stimme ist eingerichtet.');
  } catch (fehler) {
    await frage('Das hat nicht geklappt', fehler instanceof S.StimmeFehler ? fehler.message : 'Google ist nicht erreichbar. Prüfe deine Internetverbindung.', [[null, 'OK', 'haupt']]);
  } finally {
    $('s-speichern').disabled = false;
    zeigeStimme();
  }
};
$('s-stimme').onchange = async () => { merke('sprecher', $('s-stimme').value); await liesVor(PROBE); zeigeStimme(); };
$('s-test').onclick = () => liesVor(PROBE);
$('s-leeren').onclick = async () => {
  if (!(await frage('Aufnahmen neu laden?', 'Alle gespeicherten Aufnahmen werden gelöscht und beim nächsten Vorlesen neu von Google geholt. Deine Karten bleiben.', [[true, 'Neu laden', 'haupt'], [null, 'Abbrechen']]))) return;
  await S.loescheAufnahmen().catch(speicherFehler);
  zeigeStimme();
};
$('s-weg').onclick = async () => {
  if (!(await frage('Schlüssel entfernen?', 'Danach spricht wieder die einfache Stimme des iPhones.', [[true, 'Entfernen', 'gefahr'], [null, 'Abbrechen']]))) return;
  try { localStorage.removeItem('tk-google'); } catch { /* egal */ }
  zeigeStimme();
};

/* ---------- Backup ---------- */

function zeigeBackup() {
  zeigeStimme();
  const letztes = gemerkt('backup');
  $('letztes').textContent = `${anzahl(karten.length)} in der App. ` + (letztes
    ? `Letzter Export: ${new Date(letztes).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' })}.`
    : 'Noch kein Export.');
  $('export').disabled = !karten.length;
}

$('export').onclick = async () => {
  const datei = new File([L.alsBackup(karten)], `tuerkisch-karten-${L.heute()}.json`, { type: 'application/json' });
  let geteilt = false;
  // iPhone: Teilen-Menü mit „In Dateien sichern“. Am Computer: normaler Download.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [datei] })) {
    try {
      await navigator.share({ files: [datei] });
      geteilt = true;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  if (!geteilt) {
    const url = URL.createObjectURL(datei);
    const a = el('a', { href: url, download: datei.name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  merke('backup', new Date().toISOString());
  zeigeBackup();
  melde(`${anzahl(karten.length)} exportiert`);
};

$('import').onclick = () => $('datei').click();
$('datei').onchange = async () => {
  const datei = $('datei').files[0];
  $('datei').value = '';
  if (!datei) return;
  let backup;
  try {
    backup = L.leseBackup(await datei.text());
    if (!backup.karten.length) throw new Error('Das Backup enthält keine Karten.');
  } catch (e) {
    return frage('Import nicht möglich', e.message, [[null, 'OK', 'haupt']]);
  }
  const fehlende = L.fehlendeKarten(karten, backup.karten);
  let art = 'ergaenzen';
  if (karten.length) {
    art = await frage('Backup importieren',
      `Im Backup: ${anzahl(backup.karten.length)}\nIn der App: ${anzahl(karten.length)}\n\n` +
      'Ergänzen fügt nur fehlende Karten hinzu und lässt vorhandene unverändert. Ersetzen löscht zuerst alle Karten in der App.',
      [['ergaenzen', `Ergänzen (${fehlende.length} neu)`, 'haupt'], ['ersetzen', 'Alles ersetzen', 'gefahr'], [null, 'Abbrechen']]);
  }
  if (!art) return;
  try {
    if (art === 'ersetzen') {
      await DB.ersetzeAlle(backup.karten);
      karten = backup.karten;
    } else {
      await DB.speichere(fehlende);
      karten.push(...fehlende);
    }
  } catch (e) { return speicherFehler(e); }
  zeigeBackup();
  const n = art === 'ersetzen' ? karten.length : fehlende.length;
  melde(`${anzahl(n)} importiert` + (backup.ungueltig ? `, ${backup.ungueltig} ungültige übersprungen` : ''), 4000);
};

/* ---------- Tastatur auf dem iPhone ---------- */

const vv = window.visualViewport;
function pruefeTastatur() {
  const hoehe = Math.max(0, innerHeight - vv.height * vv.scale);
  document.body.classList.toggle('kb', hoehe > 120);
  document.documentElement.style.setProperty('--tastatur', (hoehe > 120 ? Math.round(hoehe) : 0) + 'px');
}
vv?.addEventListener('resize', pruefeTastatur);

/* ---------- Offline und Updates ---------- */

async function richteOfflineEin() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.register('./sw.js');
    let wartend = null;
    const pruefe = () => {
      if (reg.waiting && navigator.serviceWorker.controller) {
        wartend = reg.waiting;
        $('update').hidden = false;
      }
    };
    pruefe();
    reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', pruefe));
    $('update-los').onclick = () => {
      navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
      wartend?.postMessage('aktualisieren');
    };
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) reg.update().catch(() => {});
    });
  } catch (e) {
    console.warn('Offline-Modus nicht verfügbar', e);
  }
}

/* ---------- Start der App ---------- */

document.addEventListener('visibilitychange', async () => {
  // Beim Zurückkehren neu laden: Vielleicht ist ein neuer Tag angebrochen.
  if (document.hidden || runde || bearbeitet || speichertGerade) return;
  try { karten = await DB.ladeAlle(); } catch { /* alter Stand bleibt */ }
  aktualisiere();
});

const amHandy = /iPhone|iPad|iPod/.test(navigator.userAgent);
$('install').hidden = !amHandy || navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

richteOfflineEin();
try {
  karten = await DB.ladeAlle();
  navigator.storage?.persist?.().catch(() => {}); // Browser bitten, die Karten dauerhaft zu behalten
} catch (e) {
  speicherFehler(e);
}
zeige('start');
