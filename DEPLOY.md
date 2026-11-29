# Deploy CYBER HACKER: Vercel + Render

Vercel cocok untuk halaman game (HTML/CSS/JS), tetapi **tidak bisa** menjalankan server game karena:
- Vercel tidak mendukung koneksi WebSocket yang dipakai multiplayer (Socket.IO).
- File di Vercel terhapus di setiap request, jadi database SQLite (progres pemain) akan hilang.

Karena itu deploy dibagi dua:

```
 Browser pemain
   │  halaman game (HTML/JS/CSS)          ┌──────────────────────────┐
   ├─────────────────────────────────────▶│ Vercel  (frontend/)      │
   │                                      └──────────────────────────┘
   │  API /api/* + multiplayer WebSocket  ┌──────────────────────────┐
   └─────────────────────────────────────▶│ Render  (backend Node)   │
                                          │ Express + Socket.IO +    │
                                          │ SQLite                   │
                                          └──────────────────────────┘
```

Semua konfigurasi sudah ada di project:

| File | Fungsi |
|---|---|
| `vercel.json` | Build command, output folder `dist`, security header |
| `scripts/build-vercel.mjs` | Menyalin `frontend/` + `shared/` ke `dist/`, memasang `SERVER_URL` dan CSP |
| `render.yaml` | Blueprint server Render (start command, health check, env var) |

Yang Anda butuhkan (semuanya gratis): akun **GitHub**, **Render** (render.com), dan **Vercel** (vercel.com). Login dan pembuatan akun dilakukan sendiri oleh Anda.

---

## Langkah 1 — Upload project ke GitHub

Render dan Vercel mengambil kode dari GitHub. Di komputer ini **Git belum terpasang**.

1. Install Git: <https://git-scm.com/download/win> (atau GitHub Desktop: <https://desktop.github.com>).
2. Buat repository baru (kosong) di <https://github.com/new>, misalnya `cyber-hacker`. Boleh *Private*.
3. Buka PowerShell di folder project, lalu jalankan satu per satu (ganti `USERNAME`):
   ```powershell
   git init
   ```
   ```powershell
   git add .
   ```
   ```powershell
   git commit -m "CYBER HACKER initial version"
   ```
   ```powershell
   git branch -M main
   ```
   ```powershell
   git remote add origin https://github.com/USERNAME/cyber-hacker.git
   ```
   ```powershell
   git push -u origin main
   ```
   `node_modules/`, `dist/`, dan database lokal tidak ikut ter-upload (sudah diatur di `.gitignore`).

## Langkah 2 — Deploy server ke Render

1. Login ke <https://dashboard.render.com> (bisa login dengan GitHub).
2. **New → Blueprint** → pilih repository `cyber-hacker` → Render membaca `render.yaml`.
3. Saat diminta nilai `ALLOWED_ORIGINS`, isi sementara `https://example.com` (diganti di Langkah 4).
4. Klik **Apply / Deploy** dan tunggu sampai status **Live**.
5. Catat URL server, misalnya `https://cyber-hacker-server.onrender.com`.
6. Cek: buka `https://cyber-hacker-server.onrender.com/api/health` → harus tampil `{"ok":true,...}`.

> Server di Render juga bisa langsung dimainkan lewat URL-nya sendiri (game lengkap di satu alamat), meski tanpa Vercel.

## Langkah 3 — Deploy game ke Vercel

1. Login ke <https://vercel.com> → **Add New… → Project** → **Import** repository `cyber-hacker`.
2. **Framework Preset:** `Other`. **Root Directory:** biarkan (root project). Build & output sudah diatur di `vercel.json`.
3. Buka **Environment Variables**, tambahkan:
   - Name: `SERVER_URL`
   - Value: URL Render dari Langkah 2 (tanpa `/` di akhir), misalnya `https://cyber-hacker-server.onrender.com`
4. Klik **Deploy**. Setelah selesai, catat URL-nya, misalnya `https://cyber-hacker.vercel.app`.

Jika build gagal dengan pesan `SERVER_URL is missing or invalid`, berarti Langkah 3.3 belum diisi. Isi, lalu **Redeploy**.

## Langkah 4 — Izinkan domain Vercel di server

Server hanya menerima API dan WebSocket dari domain yang diizinkan.

1. Render → service `cyber-hacker-server` → **Environment**.
2. Ubah `ALLOWED_ORIGINS` menjadi URL Vercel Anda, misalnya:
   ```
   https://cyber-hacker.vercel.app
   ```
   Beberapa domain dipisah koma (misalnya ditambah domain custom): `https://cyber-hacker.vercel.app,https://game.sobatit.id`
3. **Save Changes** → Render otomatis restart.

## Langkah 5 — Tes

1. Buka URL Vercel. Kunjungan pertama setelah server lama idle bisa memakan waktu hingga ±1 menit (boot screen menampilkan *Waking up the game server…*).
2. Daftar operator → mainkan misi B1.
3. Buka **Arena** → status harus **● ONLINE**. Coba dari HP/browser lain untuk multiplayer.

Kalau muncul error *Cannot reach the CYBER HACKER server* atau arena **offline**:
- Pastikan `/api/health` di Render bisa dibuka.
- Pastikan `ALLOWED_ORIGINS` sama persis dengan URL Vercel (pakai `https://`, tanpa `/` di akhir).
- Preview deployment Vercel (URL acak per commit) tidak otomatis diizinkan. Pakai URL production, atau tambahkan URL preview ke `ALLOWED_ORIGINS`.

## Batasan paket gratis Render (penting)

- **Tidur saat idle:** setelah ±15 menit tanpa pengunjung server tidur; pengunjung berikutnya menunggu ±1 menit.
- **Progres tidak permanen:** paket gratis tidak punya disk tetap, jadi database SQLite **ter-reset setiap server restart atau redeploy** (XP, coins, leaderboard hilang).
  Agar permanen: upgrade ke paket berbayar Render dengan **Persistent Disk** (lihat bagian yang dikomentari di `render.yaml`, lalu set env `DB_DIR=/var/data`), atau pindah ke PostgreSQL (lihat README bagian 7).

## Update game setelah deploy

Cukup push perubahan ke GitHub. Render dan Vercel otomatis deploy ulang:
```powershell
git add .
```
```powershell
git commit -m "update"
```
```powershell
git push
```

## Uji build Vercel di komputer sendiri (opsional)

```powershell
$env:SERVER_URL = "http://localhost:3300"; node scripts/build-vercel.mjs
```
Lalu jalankan server dengan `ALLOWED_ORIGINS=http://localhost:5300` di port 3300 dan buka hasil build dengan `node scripts/serve-dist.mjs 5300`.
