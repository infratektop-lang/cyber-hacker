# Deploy CYBER HACKER

## Rekomendasi 24/7: VPS Biznet Gio

Semua fitur jalan (multiplayer, progres permanen), server di Indonesia, bayar tanpa kartu kredit. Cukup satu perintah di VPS. Panduan lengkap: [deploy/biznetgio/README.md](deploy/biznetgio/README.md).

---

## Cara tercepat: online dari PC ini (Cloudflare Tunnel) — gratis, tanpa akun, tanpa kartu

1. Pastikan cloudflared terpasang (sekali saja):
   ```powershell
   winget install Cloudflare.cloudflared
   ```
2. Double-click **`start-online.bat`** di folder project.
3. Tunggu tulisan `PUBLIC LINK: https://xxxx.trycloudflare.com`. Link otomatis tersalin ke clipboard dan terbuka di browser. Bagikan link itu: bisa dibuka dari HP, multiplayer ikut jalan.
4. Biarkan jendela tetap terbuka. Tutup jendela (atau Ctrl+C) untuk offline.

Catatan:
- Game hanya online selama PC menyala dan jendela itu terbuka.
- Link **berganti** setiap kali `start-online.bat` dijalankan ulang.
- Progres pemain tersimpan permanen di `database\data` pada PC ini.
- Log server dan tunnel ada di `database\data\*.log`.

---

# Vercel + Hugging Face Spaces (online 24/7)

Vercel cocok untuk halaman game (HTML/CSS/JS), tetapi **tidak bisa** menjalankan server game karena:
- Vercel tidak mendukung koneksi WebSocket yang dipakai multiplayer (Socket.IO).
- File di Vercel terhapus di setiap request, jadi database SQLite (progres pemain) akan hilang.

Karena itu deploy dibagi dua:

```
 Browser pemain
   │  halaman game (HTML/JS/CSS)          ┌──────────────────────────────┐
   ├─────────────────────────────────────▶│ Vercel  (frontend/)          │
   │                                      └──────────────────────────────┘
   │  API /api/* + multiplayer WebSocket  ┌──────────────────────────────┐
   └─────────────────────────────────────▶│ Hugging Face Space (Docker)  │
                                          │ Express + Socket.IO + SQLite │
                                          └──────────────────────────────┘
```

| File | Fungsi |
|---|---|
| `vercel.json` + `scripts/build-vercel.mjs` | Build frontend untuk Vercel, memasang `SERVER_URL` dan CSP |
| `deploy/huggingface/Dockerfile` | Server untuk Hugging Face Space. Kode diambil langsung dari GitHub saat build |
| `deploy/huggingface/README.md` | Konfigurasi Space (`sdk: docker`, `app_port: 7860`) |
| `render.yaml` | Alternatif: server di Render (butuh verifikasi kartu) |

Repository GitHub: <https://github.com/infratektop-lang/cyber-hacker> (harus **public** agar Space bisa mengambil kodenya).

---

## Langkah 1 — Upload project ke GitHub ✅ (sudah selesai)

Untuk update berikutnya, jalankan dari folder project:
```powershell
cd "C:\Users\Laip\Game hacking simulator"
```
```powershell
git add .
```
```powershell
git commit -m "update"
```
```powershell
git push
```

## Langkah 2 — Server di Hugging Face Spaces

1. Daftar/login di <https://huggingface.co/join> (gratis, tanpa kartu).
2. Buka <https://huggingface.co/new-space>:
   - **Space name:** `cyber-hacker`
   - **Select the Space SDK:** **Docker** → template **Blank**
   - **Space hardware:** **CPU basic · Free**
   - **Visibility:** **Public** (wajib agar game bisa diakses pemain)
   - Klik **Create Space**.
3. Di halaman Space, buka tab **Files** → klik file **README.md** → **Edit** → ganti seluruh isinya dengan isi `deploy/huggingface/README.md` dari project ini → **Commit changes to main**.
4. Masih di tab **Files** → **+ Add file → Create a new file** → nama file `Dockerfile` → tempel isi `deploy/huggingface/Dockerfile` → **Commit new file to main**.
5. Buka **Settings → Variables and secrets → New variable**:
   - Name: `ALLOWED_ORIGINS`
   - Value: `https://example.com` (sementara, diganti di Langkah 4)
6. Tunggu status di atas berubah dari **Building** menjadi **Running** (sekitar 2–5 menit). Kalau error, buka tab **Logs**.
7. Cari URL langsung server: klik menu **⋮ → Embed this Space** → salin **Direct URL**, bentuknya `https://USERNAME-cyber-hacker.hf.space`.
8. Cek di browser: Direct URL + `/api/health` → harus tampil `{"ok":true,...}`.

> Game lengkap juga bisa langsung dimainkan lewat Direct URL tersebut, meski tanpa Vercel.

## Langkah 3 — Game di Vercel

1. Login ke <https://vercel.com> (bisa pakai akun GitHub) → **Add New… → Project** → **Import** repository `cyber-hacker`.
2. **Framework Preset:** `Other`. **Root Directory:** biarkan. Build dan output sudah diatur di `vercel.json`.
3. **Environment Variables** → tambahkan:
   - Name: `SERVER_URL`
   - Value: Direct URL Space dari Langkah 2 (tanpa `/` di akhir), misalnya `https://USERNAME-cyber-hacker.hf.space`
4. Klik **Deploy**. Catat URL-nya, misalnya `https://cyber-hacker.vercel.app`.

Jika build gagal dengan pesan `SERVER_URL is missing or invalid`, isi variabel di atas lalu **Redeploy**.

## Langkah 4 — Izinkan domain Vercel di server

1. Hugging Face → Space → **Settings → Variables and secrets** → edit `ALLOWED_ORIGINS`.
2. Isi dengan URL Vercel, misalnya `https://cyber-hacker.vercel.app`. Untuk beberapa domain, pisahkan dengan koma.
3. Simpan. Space akan restart otomatis.

## Langkah 5 — Tes

1. Buka URL Vercel → daftar operator → mainkan misi B1.
2. Buka **Arena** → status harus **● ONLINE**. Coba dari HP/browser lain untuk multiplayer.

Kalau muncul *Cannot reach the CYBER HACKER server* atau arena **offline**:
- Pastikan Direct URL + `/api/health` bisa dibuka dan Space berstatus **Running**.
- Pastikan `ALLOWED_ORIGINS` sama persis dengan URL Vercel (`https://`, tanpa `/` di akhir).
- Preview deployment Vercel (URL acak per commit) tidak otomatis diizinkan. Pakai URL production atau tambahkan ke `ALLOWED_ORIGINS`.

## Update setelah deploy

- **Vercel** otomatis deploy ulang setiap `git push`.
- **Hugging Face Space** tidak otomatis. Setelah `git push`, buka Space → **Settings → Factory rebuild** agar kode terbaru diambil dari GitHub.

## Batasan paket gratis Hugging Face

- **Tidur saat idle:** Space gratis tidur setelah sekitar 48 jam tanpa pengunjung. Pengunjung berikutnya menunggu Space bangun.
- **Progres tidak permanen:** penyimpanan Space gratis bersifat sementara, jadi database SQLite **ter-reset setiap Space restart atau rebuild** (XP, coins, leaderboard hilang). Untuk penyimpanan permanen, pindahkan database ke PostgreSQL gratis (misalnya Neon) — lihat README bagian 7.

## Alternatif: Render

`render.yaml` tetap tersedia. Render meminta verifikasi kartu (otorisasi sementara $1, tidak ditagih). Gunakan **New → Web Service**, Build `npm install --omit=dev`, Start `npm start`, env `NODE_VERSION=24`, `TRUST_PROXY=1`, `ALLOWED_ORIGINS=<URL Vercel>`.

## Uji build Vercel di komputer sendiri (opsional)

```powershell
$env:SERVER_URL = "http://localhost:3300"; node scripts/build-vercel.mjs
```
Jalankan server dengan `ALLOWED_ORIGINS=http://localhost:5300` di port 3300, lalu buka hasil build dengan `node scripts/serve-dist.mjs 5300`.
