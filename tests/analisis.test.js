import { test } from 'node:test';
import assert from 'node:assert/strict';
import handler, { sanitize, buildMessages } from '../api/analisis.js';

function mockRes() {
  const r = { statusCode: 200, headers: {}, body: undefined, ended: false };
  r.setHeader = (k, v) => { r.headers[k] = v; };
  r.status = (c) => { r.statusCode = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  r.end = () => { r.ended = true; return r; };
  return r;
}
const ORIGIN = 'https://ahend84.orderhero.id';
const body = {
  profile: { nama: 'Andi', umur: 27, pendidikan: 'SMA/SMK', bidang: 'Listrik', pengalaman: 4, bahasa: 'Inggris: dasar', dana: 15, targetBulan: 9, jamBelajar: 2 },
  routes: [{ nama: 'Timur Tengah', skor: 100, siapBulan: 3, biaya: 'Rp 5–20 jt', cocok: ['Umur masuk'], gap: ['Buat paspor'] }],
};
let ipN = 0;
const req = (over = {}) => ({ method: 'POST', headers: { origin: ORIGIN, 'x-forwarded-for': '10.0.0.' + (++ipN) }, body, ...over });

test('sanitize membuang field asing & memotong teks panjang', () => {
  const d = sanitize({ ...body, profile: { ...body.profile, nama: 'x'.repeat(500), evil: 'drop' } });
  assert.equal(d.profile.nama.length, 40);
  assert.equal(d.profile.evil, undefined);
});
test('sanitize menolak tanpa jalur', () => {
  assert.throws(() => sanitize({ profile: {} }), /jalur/);
});
test('prompt memuat aturan anti-janji', () => {
  const m = buildMessages(sanitize(body));
  assert.match(m[0].content, /jangan menjanjikan pasti berangkat/);
});
test('origin asing ditolak', async () => {
  process.env.AI_GATEWAY_API_KEY = 'test';
  const res = mockRes();
  await handler(req({ headers: { origin: 'https://evil.example', 'x-forwarded-for': '1.1.1.1' } }), res);
  assert.equal(res.statusCode, 403);
});
test('tanpa kunci → 500 yang jelas', async () => {
  delete process.env.AI_GATEWAY_API_KEY;
  const res = mockRes();
  await handler(req(), res);
  assert.equal(res.statusCode, 500);
});
test('sukses: memanggil gateway dengan Bearer dari env & mengembalikan teks', async () => {
  process.env.AI_GATEWAY_API_KEY = 'kunci-dari-env';
  let seen;
  globalThis.fetch = async (url, opt) => { seen = { url, opt }; return { ok: true, json: async () => ({ choices: [{ message: { content: ' Halo Andi ' } }] }) }; };
  const res = mockRes();
  await handler(req(), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.text, 'Halo Andi');
  assert.equal(seen.url, 'https://ai-gateway.vercel.sh/v1/chat/completions');
  assert.equal(seen.opt.headers.Authorization, 'Bearer kunci-dari-env');
  assert.equal(res.headers['Access-Control-Allow-Origin'], ORIGIN);
});
test('gateway error → 502 tanpa membocorkan detail', async () => {
  process.env.AI_GATEWAY_API_KEY = 'k';
  globalThis.fetch = async () => ({ ok: false, status: 401, text: async () => 'invalid key secret-detail' });
  const res = mockRes();
  await handler(req(), res);
  assert.equal(res.statusCode, 502);
  assert.doesNotMatch(JSON.stringify(res.body), /secret-detail/);
});
test('rate limit: permintaan ke-9 dari IP sama → 429', async () => {
  process.env.AI_GATEWAY_API_KEY = 'k';
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: 'ok' } }] }) });
  let last;
  for (let i = 0; i < 9; i++) { last = mockRes(); await handler(req({ headers: { origin: ORIGIN, 'x-forwarded-for': '9.9.9.9' } }), last); }
  assert.equal(last.statusCode, 429);
});
