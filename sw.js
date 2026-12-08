/* Teenindustöötaja: avab krüpteeritud failid brauseris. Leht elab aadressil ./leht/,
   aga sellist kausta serveris ei ole. Iga päring ./leht/<fail> loetakse kaardist,
   fail tuuakse kaustast ./x/ ja dekrüpteeritakse siin parooliga tehtud võtmega. */
const BASE = new URL('./', self.location).pathname;
const LEHT = BASE + 'leht/';
let kaart = null, voti = null;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('message', e => { if (e.data === 'unusta') { kaart = null; voti = null; } });

function db() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('lukk', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('v');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function loeVoti() {
  const d = await db();
  return new Promise(res => { const r = d.transaction('v').objectStore('v').get('k'); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); });
}
async function kustutaVoti() {
  const d = await db();
  return new Promise(res => { const t = d.transaction('v', 'readwrite'); t.objectStore('v').delete('k'); t.oncomplete = res; t.onerror = res; });
}
async function ava(buf) {
  const b = new Uint8Array(buf);
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, voti, b.slice(12));
}
async function valmis() {
  if (!voti) voti = await loeVoti();
  if (!voti) return false;
  if (!kaart) {
    const r = await fetch(BASE + 'kaart.bin', { cache: 'no-cache' });
    try { kaart = JSON.parse(new TextDecoder().decode(await ava(await r.arrayBuffer()))); }
    catch (e) { voti = null; kaart = null; await kustutaVoti(); return false; }
  }
  return true;
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(LEHT)) return;
  e.respondWith(vasta(e.request, url));
});

async function vasta(req, url) {
  if (!(await valmis())) return Response.redirect(BASE, 302);
  let rel = decodeURIComponent(url.pathname.slice(LEHT.length)) || 'index.html';
  if (rel.endsWith('/')) rel += 'index.html';
  const k = kaart[rel];
  if (!k) return new Response('Not found', { status: 404 });
  const r = await fetch(BASE + 'x/' + k[0]);
  if (!r.ok) return new Response('Not found', { status: 404 });
  let sisu;
  try { sisu = new Uint8Array(await ava(await r.arrayBuffer())); }
  catch (e) { kaart = null; return Response.redirect(BASE, 302); }
  const pais = { 'Content-Type': k[1], 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
  const vahemik = req.headers.get('Range');
  if (vahemik) {
    const m = /bytes=(\d*)-(\d*)/.exec(vahemik);
    let a = m && m[1] ? +m[1] : 0, l = m && m[2] ? +m[2] : sisu.length - 1;
    if (m && !m[1] && m[2]) { a = sisu.length - +m[2]; l = sisu.length - 1; }
    l = Math.min(l, sisu.length - 1);
    return new Response(sisu.slice(a, l + 1), { status: 206, headers: { ...pais, 'Content-Range': `bytes ${a}-${l}/${sisu.length}`, 'Accept-Ranges': 'bytes', 'Content-Length': String(l - a + 1) } });
  }
  return new Response(sisu, { headers: { ...pais, 'Accept-Ranges': 'bytes', 'Content-Length': String(sisu.length) } });
}
