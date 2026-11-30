# Deploy CYBER HACKER

| Cara | Biaya | Online | Multiplayer | Progres pemain |
|---|---|---|---|---|
| **A. Vercel + Supabase** (disarankan) | Gratis, tanpa kartu | 24/7 | Ya | Permanen (Postgres) |
| B. VPS Biznet Gio | Bayar bulanan, tanpa kartu kredit | 24/7 | Ya | Permanen |
| C. PC sendiri + Cloudflare Tunnel | Gratis | Selama PC menyala | Ya | Permanen di PC |

---

## A. Vercel + Supabase

```
Browser pemain ──▶ Vercel
                    ├─ halaman game (dist/, CDN)
                    └─ /api/*  → fungsi Vercel (api/index.js: misi, skor, toko, multiplayer)
                                   │ database                 │ "poke" real-time
                                   ▼                          ▼
                          Supabase Postgres         Supabase Realtime ──▶ browser pemain
```

- Semua jawaban dan skor tetap dicek di server (fungsi Vercel). Jawaban tidak pernah dikirim ke browser.
- Supabase Realtime hanya mengirim sinyal "ada data baru". Data asli diambil browser dari `/api/mp/poll` yang memerlukan login, sehingga pesan palsu di channel tidak bisa mengubah skor.
- Tabel dibuat **otomatis** saat server pertama kali berjalan, jadi tidak perlu menjalankan SQL. Row Level Security diaktifkan, sehingga API publik Supabase (anon key) tidak bisa membaca atau mengubah tabel.

### Langkah 1: Buat project Supabase

1. Login di <https://supabase.com> (bisa pakai GitHub) → **New project**.
   - **Name:** `cyber-hacker`
   - **Database Password:** klik **Generate**, lalu **simpan** di tempat aman.
   - **Region:** **Southeast Asia (Singapore)**
   - Klik **Create new project** dan tunggu sekitar 1–2 menit.
2. Klik tombol **Connect** di bagian atas → tab **Connection String** → pilih **Transaction pooler** (port **6543**).
   Salin URI-nya, lalu ganti `[YOUR-PASSWORD]` dengan password tadi. Hasilnya seperti:
   `postgresql://postgres.abcdxyz:PASSWORD@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres`
   Ini adalah **`DATABASE_URL`**. Rahasiakan: jangan dikirim ke chat, jangan di-commit.
3. Buka **Project Settings → API Keys** (atau **Data API**). Catat:
   - **Project URL**, misalnya `https://abcdxyz.supabase.co` → ini **`SUPABASE_URL`**
   - **anon / publishable key** → ini **`SUPABASE_ANON_KEY`**. Key ini memang publik.
4. Buka **Project Settings → Realtime**. Jika ada opsi **Allow public access** / *private channels only*, pastikan channel **publik diizinkan**.

### Langkah 2: Deploy di Vercel

1. Login di <https://vercel.com> dengan GitHub → **Add New… → Project** → **Import** repository `cyber-hacker`.
2. **Framework Preset:** `Other`. Build, output, fungsi API dan region Singapore (`sin1`) sudah diatur di `vercel.json`.
3. Buka **Environment Variables**, lalu tambahkan:

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | URI Transaction pooler dari Langkah 1 |
   | `SUPABASE_URL` | Project URL |
   | `SUPABASE_ANON_KEY` | anon / publishable key |

   **Jangan** isi `SERVER_URL` (API sudah berada di domain yang sama).
4. Klik **Deploy**. Setelah selesai, buka URL-nya, misalnya `https://cyber-hacker.vercel.app`.

### Langkah 3: Tes

1. Buka `https://NAMA-ANDA.vercel.app/api/health` → harus tampil `{"ok":true,...}`.
2. Buka URL utama → daftar operator → mainkan misi **B1**.
3. Buka **Arena** dari dua perangkat (misalnya PC dan HP) → buat room di satu perangkat, lalu gabung dari perangkat lain.

### Jika ada masalah

| Gejala | Penyebab | Solusi |
|---|---|---|
| `/api/health` → `Internal server error` | `DATABASE_URL` salah | Cek password dan pastikan memakai **Transaction pooler** port **6543**. Lihat Vercel → Project → **Logs** |
| Arena lambat bereaksi (2–3 detik) | Realtime belum tersambung | Cek `SUPABASE_URL` / `SUPABASE_ANON_KEY` dan pengaturan Realtime. Tanpa Realtime game tetap jalan, hanya lebih lambat |
| Build gagal `SERVER_URL is invalid` | Variabel `SERVER_URL` terisi | Hapus variabel itu, lalu **Redeploy** |

### Update setelah deploy
Cukup `git push`. Vercel otomatis build dan deploy ulang, dan data pemain di Supabase tetap aman.

### Batasan paket gratis
- **Supabase:** project **dijeda setelah 7 hari tanpa aktivitas**. Aktifkan lagi lewat dashboard (**Restore project**), datanya tidak hilang. Batasnya database 500 MB dan sekitar 200 koneksi Realtime bersamaan.
- **Vercel Hobby:** ada kuota bulanan jumlah pemanggilan fungsi. Arena memanggil `/api/mp/poll` secara berkala, jadi untuk pemakaian kecil sampai sedang masih cukup.

---

## B. VPS Biznet Gio

Satu perintah setup di VPS Ubuntu. Lihat [deploy/biznetgio/README.md](deploy/biznetgio/README.md).
Tanpa `DATABASE_URL`, server memakai database PGlite bawaan di `/var/lib/cyber-hacker`. Jika ingin memakai database Supabase, tambahkan `DATABASE_URL=...` ke `/etc/cyber-hacker.env`.

---

## C. Online dari PC sendiri (Cloudflare Tunnel)

1. Pasang cloudflared (sekali saja):
   ```powershell
   winget install Cloudflare.cloudflared
   ```
2. Double-click **`start-online.bat`** di folder project.
3. Tunggu tulisan `PUBLIC LINK: https://xxxx.trycloudflare.com`. Link otomatis tersalin ke clipboard dan terbuka di browser. Bagikan link itu.
4. Biarkan jendela terbuka. Tutup jendela (atau tekan Ctrl+C) untuk offline. Link **berganti** setiap kali dijalankan ulang.

---

## Variabel lingkungan

| Variabel | Fungsi |
|---|---|
| `DATABASE_URL` | Postgres (Supabase). Kosong = PGlite lokal di `database/data/pgdata` |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | Sinyal real-time multiplayer lewat Supabase Realtime. Kosong = Server-Sent Events dari server sendiri |
| `SUPABASE_SERVICE_ROLE_KEY` | Opsional. Dipakai server untuk mengirim sinyal; default memakai anon key |
| `SERVER_URL` | Hanya saat build Vercel, jika API berada di domain lain (misalnya VPS) |
| `ALLOWED_ORIGINS` | Domain frontend lain yang boleh memakai server ini (dipisahkan koma) |
| `PORT`, `HOST`, `TRUST_PROXY`, `DB_DIR` | Pengaturan server Node biasa |

## Uji build Vercel di komputer sendiri (opsional)

```powershell
node scripts/build-vercel.mjs
```
Hasilnya ada di folder `dist/`.
