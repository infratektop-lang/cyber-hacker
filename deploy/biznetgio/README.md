# Deploy CYBER HACKER di Biznet Gio (VPS NEO Lite)

Server game (Express + Socket.IO + SQLite) berjalan 24/7 di VPS Indonesia. Multiplayer jalan, progres pemain permanen, tanpa perubahan kode.

```
Pemain ──https/wss──▶ VPS Biznet Gio
                       Nginx (HTTPS Let's Encrypt) → Node.js :3000 → SQLite (/var/lib/cyber-hacker)
          (opsional) Vercel menyajikan halaman, VPS tetap jadi server
```

## 1. Buat VPS

1. Daftar di <https://www.biznetgio.com>. Bayar dengan transfer bank, virtual account, atau e-wallet.
2. Buat **NEO Lite** baru:
   - **OS:** Ubuntu **24.04** (22.04 juga bisa)
   - **Ukuran:** paling kecil sudah cukup (1 vCPU / 1 GB RAM)
   - **Lokasi:** Jakarta (atau yang tersedia)
   - **Login:** buat password root (atau SSH key). Simpan baik-baik.
3. Tunggu VPS aktif, lalu catat **IP publik**-nya, misalnya `103.x.x.x`.
4. Kalau panel memiliki pengaturan **Firewall / Security Group**, buka port **22, 80, 443** (TCP).

## 2. Jalankan skrip setup (sekali saja)

Dari PowerShell di PC Anda:

```powershell
ssh root@103.x.x.x
```

Ganti dengan IP VPS Anda. Ketik `yes` saat ditanya fingerprint, lalu masukkan password root.

Setelah masuk ke VPS, tempel satu perintah ini:

```bash
curl -fsSL https://raw.githubusercontent.com/infratektop-lang/cyber-hacker/main/deploy/biznetgio/setup.sh | bash
```

Skrip berjalan sekitar 2–4 menit. Isinya:
- install Node.js 24, Nginx, Certbot, dan firewall UFW
- mengambil kode dari GitHub ke `/opt/cyber-hacker`
- menjalankan game sebagai service yang otomatis hidup lagi kalau crash atau VPS restart
- memasang HTTPS gratis dari Let's Encrypt (dengan menjalankan skrip ini, Anda menyetujui syarat layanan Let's Encrypt)

Di akhir akan muncul:

```
CYBER HACKER is online:  https://103-x-x-x.sslip.io
```

Buka alamat itu dari HP atau PC. Game sudah langsung bisa dimainkan, termasuk multiplayer.

> `sslip.io` adalah alamat gratis yang dibuat otomatis dari IP VPS, jadi tidak perlu membeli domain.
> Kalau punya domain sendiri (misalnya `.my.id`), buat **A record** ke IP VPS, lalu jalankan ulang:
> `curl -fsSL https://raw.githubusercontent.com/infratektop-lang/cyber-hacker/main/deploy/biznetgio/setup.sh | DOMAIN=game.namaanda.my.id bash`

## 3. (Opsional) Pakai alamat vercel.app juga

1. Di Vercel → **Import** repository `cyber-hacker` → Environment Variable `SERVER_URL` = alamat dari langkah 2 (misalnya `https://103-x-x-x.sslip.io`, tanpa `/` di akhir) → **Deploy**.
2. Izinkan domain Vercel di VPS:
   ```bash
   ALLOWED_ORIGINS=https://cyber-hacker.vercel.app bash /opt/cyber-hacker/deploy/biznetgio/update.sh
   ```
   Ganti dengan URL Vercel Anda. Untuk beberapa domain, pisahkan dengan koma.

## Update setelah `git push`

```bash
ssh root@103.x.x.x
bash /opt/cyber-hacker/deploy/biznetgio/update.sh
```

Progres pemain tidak hilang saat update.

## Perintah berguna (di VPS)

| Perintah | Fungsi |
|---|---|
| `systemctl status cyber-hacker` | Cek server berjalan |
| `journalctl -u cyber-hacker -f` | Lihat log langsung (Ctrl+C untuk keluar) |
| `systemctl restart cyber-hacker` | Restart server |
| `cp /var/lib/cyber-hacker/cyberhacker.db ~/backup-$(date +%F).db` | Backup database |
| `cat /etc/cyber-hacker.env` | Lihat pengaturan |

## Jika ada masalah

- **HTTPS gagal:** pastikan port 80 dan 443 terbuka di panel Biznet Gio, lalu jalankan ulang skrip setup. Game tetap bisa dibuka lewat `http://` sementara itu.
- **Halaman tidak terbuka:** jalankan `systemctl status cyber-hacker` dan `journalctl -u cyber-hacker -n 50`, lalu kirim hasilnya.
- **Arena offline di versi Vercel:** pastikan `ALLOWED_ORIGINS` sama persis dengan URL Vercel (pakai `https://`, tanpa `/` di akhir).
