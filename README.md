# CYBER HACKER — Enter the Digital Underground

Game HTML5 berbasis browser bertema **Cyber Security Hacking Simulator**. Pemain berperan sebagai *ethical hacker* yang menyelesaikan misi pada **lingkungan virtual yang 100% fiktif**: terminal simulasi, network scanner, password cracking, analisis malware, digital forensics, firewall defense, Capture The Flag, dan arena multiplayer real-time.

> ⚠️ **Keamanan & etika.** Semua host, IP, akun, dan serangan di game ini adalah simulasi. IP eksternal memakai rentang dokumentasi resmi (`192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24`) yang tidak bisa dirutekan di internet. Tidak ada perintah yang menyentuh jaringan, file, atau perangkat nyata. Jangan pernah menguji sistem yang bukan milik Anda atau tanpa izin tertulis.

---

## 1. Fitur

| Area | Isi |
|---|---|
| **Dashboard SOC** | Ring progres, Live Cyber Map, grafik peringkat, donut kategori, log submit flag global, SIEM alerts, daily/weekly event, status bar (CPU/RAM/NET/HEAT/jam/ticker) |
| **Hacker Terminal** | 40+ perintah simulasi: `help whoami ls cd cat grep find ipconfig ping traceroute scan nmap netstat ps kill firewall status ssh ftp telnet curl decode encode xor hash submit hint` … riwayat ↑/↓, autocomplete TAB, sandbox free-play |
| **Network Scanner** | Topologi interaktif (SVG), ping sweep, port scan, inspeksi traffic, perbandingan asset inventory, flag perangkat mencurigakan |
| **Password Challenge** | Profil OSINT, hash fiktif SIMHASH-64, dictionary attack + mutation rules (capitalize, leet, tahun, simbol, kombinasi kata) yang hanya berjalan di dataset lokal, Strength Analyzer, ranking kekuatan password |
| **Malware Analysis** | Static analysis (entropy, imports, strings), sandbox detonation, klasifikasi 9 tipe malware, karantina, clean system |
| **Digital Forensics** | Banyak sumber log, bookmark evidence, pertanyaan investigasi, penyusunan kronologi insiden |
| **Firewall Defense** | Traffic real-time, inspeksi paket, blok manual, rule (subnet / port / rate / keyword), integritas server |
| **Capture The Flag** | Cryptography (Caesar, Base64/Hex, Vigenère, XOR), Steganography (bit-plane viewer, file carving), Network/packet analysis, Password puzzle, Web Security Quiz |
| **Misi** | 5 tier (Beginner → Expert) × 7 misi = **35 misi**, masing-masing dengan briefing, objektif, petunjuk, batas waktu, skor bintang, XP & coins |
| **Progres** | XP, level & rank, coins, 17 achievement, daily mission (x2 XP), weekly challenge, progres tersimpan di PostgreSQL |
| **Hacker Shop** | 6 tool dengan efek gameplay nyata + avatar premium (mata uang virtual) |
| **Multiplayer** | Create/Join room via kode, public matchmaking, nickname & avatar, chat lobby/room, challenge pemain, Team Battle, mode **Hacker vs Hacker**, **Red vs Blue**, **CTF Battle**, **Speed Hacking**, scoreboard real-time, rating Elo |
| **Leaderboard** | Global XP, Arena Rating, Weekly XP, statistik win/loss |
| **Efek** | Matrix digital rain, glitch, scanline CRT, animasi loading hacking, sound effect prosedural (Web Audio, tanpa file) |
| **Responsif** | Desktop & HP (navigasi bawah, tombol cepat terminal) |

## 2. Teknologi

- **Frontend:** HTML5, CSS3, JavaScript (ES Modules, tanpa build step). Phaser tidak dipakai karena semua gameplay berbasis UI/DOM/Canvas/SVG ringan — bisa ditambahkan nanti untuk mode berbasis sprite.
- **Backend:** Node.js, Express 4. Multiplayer lewat HTTP + database (bisa jalan di server biasa maupun serverless Vercel), sinyal real-time lewat Supabase Realtime atau Server-Sent Events.
- **Database:** PostgreSQL. Online memakai Supabase (`DATABASE_URL`); lokal tanpa instalasi apa pun memakai PGlite (Postgres dalam WebAssembly) di `database/data/pgdata`. Semua SQL ada di `database/repo.js` dan `multiplayer/service.js`.

## 3. Menjalankan di Windows 11

### Prasyarat
1. **Node.js 22.13 atau lebih baru** (disarankan versi LTS terbaru). Unduh dari <https://nodejs.org> lalu install (centang "Add to PATH").
2. Cek di PowerShell:
   ```powershell
   node --version
   ```

### Instalasi
Buka PowerShell di folder project, lalu:
```powershell
npm install
```

### Menjalankan
```powershell
npm start
```
Buka **http://localhost:3000** di browser (Chrome/Edge/Firefox).

Mode pengembangan (auto-restart saat file berubah):
```powershell
npm run dev
```

### Main dari HP (Wi-Fi yang sama)
Saat server berjalan, terminal menampilkan alamat `Network: http://192.168.x.x:3000`. Buka alamat itu di browser HP. Jika tidak bisa diakses, izinkan Node.js di **Windows Defender Firewall** (Private network) saat diminta, atau jalankan sebagai Administrator:
```powershell
New-NetFirewallRule -DisplayName "CYBER HACKER 3000" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private
```

### Mengganti port
```powershell
$env:PORT = "8080"; npm start
```

### Test otomatis
```powershell
npm test
```
Menjalankan 47 test: semua 35 misi (jawaban benar lulus & salah gagal), kebocoran jawaban, kesesuaian puzzle, API end-to-end (registrasi, auth, anti-cheat, shop), dan multiplayer dua pemain.

### Reset database
Hentikan server, lalu hapus folder `database\data`. Database baru dibuat otomatis saat server dijalankan lagi.

### Deploy online (Vercel + Supabase)
Lihat panduan lengkap di [DEPLOY.md](DEPLOY.md). Ringkasnya: halaman game dan API (`api/index.js`) di Vercel, database dan sinyal real-time di Supabase. Env: `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`. Alternatif: VPS Biznet Gio (`deploy/biznetgio/`) atau PC sendiri dengan `start-online.bat`.

## 4. Cara Bermain (singkat)

1. Buat identitas operator (nickname + avatar). Tidak ada email/password — progres terikat ke token acak di browser ini.
2. **Start New Game** → misi B1 *Hello, Operator* (tutorial terminal: `whoami`, `ls`, `cat notes.txt`, `submit FLAG{...}`).
3. Selesaikan 5 misi di satu tier untuk membuka tier berikutnya.
4. Skor = akurasi (70%) + kecepatan (20%) + tanpa hint (10%). Hint mengurangi skor. Replay memberi 25% reward.
5. Belanja tool di **Hacker Shop**, ikuti **Daily Mission** (x2 XP) dan **Weekly Challenge**.
6. **Arena**: Quick Match, buat room (bagikan kode 5 huruf), atau tantang pemain online. Room dengan 1 pemain = practice (tidak di-ranking). Untuk mencoba sendiri, buka game di browser kedua / HP.

## 5. Struktur Project

```
Game hacking simulator/
├── backend/                 # Express server & REST API
│   ├── app.js               # Express app (dipakai server.js dan fungsi Vercel)
│   ├── server.js            # entry point server Node biasa (npm start)
│   ├── config.js
│   ├── middleware/          # security headers, rate limit, auth token
│   ├── routes/api.js        # /api/* (player, mission, shop, leaderboard)
│   └── services/            # validator.js (cek jawaban), progress.js (XP/level/achievement)
├── api/index.js             # entry fungsi serverless Vercel
├── multiplayer/             # Multiplayer engine (stateless, state di database)
│   ├── service.js           # /api/mp: presence, room, matchmaking, chat, challenge, poll
│   ├── engine.js            # mode & logika match, skor, Elo (fungsi murni, jam server)
│   ├── bus.js               # sinyal "poke" real-time (Supabase Realtime / SSE)
│   └── challengeGen.js      # generator tantangan + validasi di server
├── database/                # schema.js, db.js (Postgres / PGlite), repo.js (semua query)
├── missions/                # Mission data (SERVER ONLY: payload, jawaban, hint)
│   ├── tier1.js … tier5.js
│   ├── helpers.js           # generator log/packet/hexdump fiktif
│   └── index.js
├── shared/                  # Kode dipakai server & browser (ES modules)
│   ├── levels.js items.js avatars.js achievements.js
│   ├── codec.js simhash.js rng.js
│   └── firewallGen.js       # traffic deterministik (diverifikasi ulang di server)
├── frontend/                # Client
│   ├── index.html
│   ├── css/                 # main, effects, components, games
│   ├── assets/              # favicon (avatar dibuat prosedural)
│   └── js/
│       ├── app.js           # boot & routing
│       ├── core/            # api, store, router, ui helpers
│       ├── audio/sfx.js     # sound effect prosedural (Web Audio)
│       ├── effects/         # matrix rain
│       ├── engine/terminal.js   # Game engine: Hacker Terminal Simulator
│       ├── components/      # hud, avatar, charts, toolkit, strength
│       ├── games/           # missionRunner + 7 mini-game
│       ├── multiplayer/     # client multiplayer (HTTP + push)
│       └── views/           # dashboard, missions, shop, leaderboard, profile, settings, arena
├── tests/                   # node:test
└── package.json
```

## 6. Keamanan Aplikasi

- **Simulasi terisolasi:** terminal, scanner, dan cracker hanya membaca data fiktif di memori. IP di luar skenario dijawab "outside the simulation sandbox".
- **Jawaban di server:** daftar misi publik tidak memuat payload, jawaban, atau hint. Payload dikirim saat misi dimulai; jawaban tidak pernah dikirim. Hint diambil dari server satu per satu dan dicatat.
- **Anti manipulasi skor:** XP/coins dihitung server. Session misi menyimpan waktu mulai, hint, dan jumlah percobaan; submit terlalu cepat (di bawah `minTime`) atau lewat batas waktu ditolak; jumlah percobaan dibatasi. Firewall Defense memakai seed dari server dan server menghitung ulang skor dari keputusan pemain. Leaderboard hanya berisi data server.
- **Multiplayer:** semua tantangan dibuat & divalidasi di server (jawaban tidak dikirim ke klien), rate limit jawaban/chat/undangan, validasi kode room/mode, satu koneksi aktif per akun.
- **Input & HTTP:** validasi nickname (regex), batas ukuran body 64 KB, query SQL berparameter, teks pengguna dirender dengan `textContent` (anti-XSS), header keamanan (CSP, X-Frame-Options, nosniff, Referrer-Policy), rate limit API.
- **Kredensial:** tidak ada password asli. Token perangkat acak 256-bit, server hanya menyimpan hash SHA-256-nya.

Catatan: puzzle tipe terminal/CTF memang membawa datanya ke browser (misalnya file berisi flag yang di-encode), karena itulah puzzle-nya. Pemain yang membaca network traffic browser bisa melihatnya; validasi waktu & percobaan tetap membatasi penyalahgunaan leaderboard.

## 7. Mengembangkan Lebih Lanjut

- **Misi baru:** tambahkan objek ke `missions/tierN.js` (field: `id, tier, type, title, briefing, objectives, timeLimit, hints, validate, payload`). Tipe yang didukung: `terminal, network, password, malware, forensics, firewall, ctf`. Jalankan `npm test` untuk memastikan misi valid.
- **Perintah terminal baru:** tambahkan entri di objek `COMMANDS` pada `frontend/js/engine/terminal.js`.
- **Item shop:** tambahkan di `shared/items.js`, lalu implementasikan efeknya di game terkait (dan di server jika memengaruhi skor).
- **Ide roadmap:** akun login (OAuth), i18n Bahasa Indonesia penuh, editor misi, replay match, turnamen, PWA offline.
