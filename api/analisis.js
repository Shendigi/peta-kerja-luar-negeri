// POST /api/analisis
// Membuat analisis naratif personal untuk report Peta Kerja Luar Negeri lewat Vercel AI Gateway.
// Kunci TIDAK pernah ada di kode: dibaca dari environment variable AI_GATEWAY_API_KEY di Vercel.
//
// Environment variables (Vercel → Settings → Environment Variables):
//   AI_GATEWAY_API_KEY  (wajib)  kunci AI Gateway
//   AI_MODEL            (opsional) id model "pembuat/model", default di bawah. Cek daftar: https://ai-gateway.vercel.sh/v1/models
//   ALLOWED_ORIGINS     (opsional) daftar origin dipisah koma yang boleh memanggil API ini

const GATEWAY_URL = 'https://ai-gateway.vercel.sh/v1/chat/completions';
const DEFAULT_MODEL = 'anthropic/claude-haiku-5.5';
const DEFAULT_ORIGINS = 'https://ahend84.orderhero.id';

// Batas sederhana per IP (per instance serverless; bukan jaminan mutlak, tapi menahan penyalahgunaan iseng).
const WINDOW_MS = 60 * 60 * 1000; // 1 jam
const MAX_PER_WINDOW = 8;
const hits = new Map();

function rateLimited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  if (list.length >= MAX_PER_WINDOW) { hits.set(ip, list); return true; }
  list.push(now); hits.set(ip, list);
  return false;
}

function allowedOrigins() {
  return (process.env.ALLOWED_ORIGINS || DEFAULT_ORIGINS).split(',').map((s) => s.trim()).filter(Boolean);
}

const clip = (v, n) => String(v ?? '').slice(0, n);
const num = (v, lo, hi) => { const x = Number(v); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : null; };

// Hanya ambil field yang dikenal, dengan panjang terbatas — isi dari browser tidak dipercaya.
export function sanitize(body) {
  if (!body || typeof body !== 'object') throw new Error('Body tidak valid');
  const p = body.profile || {};
  const routes = Array.isArray(body.routes) ? body.routes.slice(0, 3) : [];
  if (!routes.length) throw new Error('Tidak ada data jalur');
  return {
    profile: {
      nama: clip(p.nama, 40),
      umur: num(p.umur, 15, 65),
      pendidikan: clip(p.pendidikan, 30),
      bidang: clip(p.bidang, 60),
      pengalaman: num(p.pengalaman, 0, 40),
      bahasa: clip(p.bahasa, 160),
      dana: num(p.dana, 0, 10000),
      targetBulan: num(p.targetBulan, 1, 60),
      jamBelajar: num(p.jamBelajar, 0, 12),
    },
    routes: routes.map((r) => ({
      nama: clip(r.nama, 80),
      skor: num(r.skor, 0, 100),
      siapBulan: num(r.siapBulan, 0, 60),
      biaya: clip(r.biaya, 40),
      cocok: (Array.isArray(r.cocok) ? r.cocok : []).slice(0, 6).map((t) => clip(t, 140)),
      gap: (Array.isArray(r.gap) ? r.gap : []).slice(0, 6).map((t) => clip(t, 140)),
    })),
  };
}

export function buildMessages(data) {
  const system = [
    'Kamu konsultan perencanaan kerja luar negeri yang NETRAL untuk calon pekerja migran Indonesia.',
    'Tulis dalam Bahasa Indonesia yang santai tapi sopan, sapa dengan "kamu".',
    'Aturan wajib: jangan menjanjikan pasti berangkat atau penghasilan tertentu; jangan menyebut atau merekomendasikan nama LPK/agen/perusahaan;',
    'jangan menambah angka biaya/gaji/syarat yang tidak ada di data; ingatkan bahwa syarat harus dicek ke sumber resmi (KemenP2MI/BP2MI, Disnaker, kedutaan).',
    'Format jawaban persis 3 bagian dengan judul berikut, total 150–250 kata, teks biasa tanpa markdown:',
    'Kenapa jalur ini paling masuk akal:',
    'Yang paling perlu kamu waspadai:',
    '3 langkah untuk 7 hari ke depan:',
  ].join(' ');
  return [
    { role: 'system', content: system },
    { role: 'user', content: 'Data profil dan hasil perhitungan app (JSON):\n' + JSON.stringify(data) },
  ];
}

export default async function handler(req, res) {
  const origin = req.headers.origin || '';
  const allowed = allowedOrigins();
  if (allowed.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (req.method === 'OPTIONS') return res.status(allowed.includes(origin) ? 204 : 403).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Gunakan POST' });
  if (!allowed.includes(origin)) return res.status(403).json({ error: 'Origin tidak diizinkan' });

  const key = process.env.AI_GATEWAY_API_KEY;
  if (!key) return res.status(500).json({ error: 'Server belum dikonfigurasi (AI_GATEWAY_API_KEY kosong)' });

  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  if (rateLimited(ip)) return res.status(429).json({ error: 'Terlalu banyak permintaan. Coba lagi nanti.' });

  let data;
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    data = sanitize(body);
  } catch (e) {
    return res.status(400).json({ error: e.message || 'Data tidak valid' });
  }

  try {
    const r = await fetch(GATEWAY_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: process.env.AI_MODEL || DEFAULT_MODEL,
        messages: buildMessages(data),
        max_tokens: 700,
        temperature: 0.4,
      }),
    });
    if (!r.ok) {
      const detail = (await r.text()).slice(0, 300);
      console.error('AI Gateway error', r.status, detail);
      let tipe = null; try { tipe = String(JSON.parse(detail)?.error?.type || '').replace(/[^a-z_]/gi, '').slice(0, 40) || null; } catch {}
      return res.status(502).json({ error: 'Layanan AI sedang bermasalah. Coba lagi sebentar lagi.', kode: r.status, tipe });
    }
    const j = await r.json();
    const text = j?.choices?.[0]?.message?.content;
    if (!text) return res.status(502).json({ error: 'Jawaban AI kosong.' });
    return res.status(200).json({ text: String(text).trim() });
  } catch (e) {
    console.error('AI Gateway fetch failed', e);
    return res.status(502).json({ error: 'Tidak bisa menghubungi layanan AI.' });
  }
}
