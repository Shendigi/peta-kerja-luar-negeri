# Peta Kerja Luar Negeri

Web app perencanaan kerja ke luar negeri yang netral (8 jalur, rencana 6 bulan, cek LPK/agen), dijual lewat OrderHero, plus API **analisis AI personal** lewat Vercel AI Gateway.

## Isi repo

| Path | Fungsi |
|---|---|
| `src/app.html` | Web app (satu file). Dipasang di OrderHero sebagai halaman akses pembeli. **Tidak** di-deploy ke Vercel (lihat `.vercelignore`). |
| `api/analisis.js` | Fungsi serverless Vercel `POST /api/analisis` → memanggil AI Gateway dan mengembalikan analisis naratif. |
| `tests/` | Uji otomatis API (`npm test`). |

## Deploy API ke Vercel

1. Vercel → **Add New → Project** → impor repo ini. Framework: **Other**. Tanpa build command.
2. **Settings → Environment Variables**:
   - `AI_GATEWAY_API_KEY` — kunci AI Gateway (**wajib**, jangan pernah ditulis di kode atau di chat).
   - `AI_MODEL` — opsional, default `anthropic/claude-haiku-5.5`. Daftar model: https://ai-gateway.vercel.sh/v1/models
   - `ALLOWED_ORIGINS` — opsional, default `https://ahend84.orderhero.id`. Tambahkan domain lain dipisah koma.
3. Deploy. Alamat API: `https://<nama-project>.vercel.app/api/analisis`.

## Mengaktifkan fitur AI di web app

Di `src/app.html`, isi `const AI_API_URL='https://<nama-project>.vercel.app/api/analisis';`, lalu unggah ulang HTML-nya ke halaman akses OrderHero. Selama `AI_API_URL` kosong, kartu AI disembunyikan.

## Pengaman

- Kunci hanya ada di environment variable server.
- Hanya origin di `ALLOWED_ORIGINS` yang dilayani (CORS + cek origin).
- Batas 8 permintaan/jam per IP (per instance).
- Input dari browser dibersihkan & dipotong; prompt melarang janji keberangkatan/penghasilan dan menyebut nama LPK.
- Hasil analisis disimpan di perangkat pembeli, jadi membuka ulang report tidak memanggil AI lagi.
