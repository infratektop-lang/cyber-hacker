# Android app (Trusted Web Activity) – CYBER HACKER

Aplikasi Android ini membuka `https://cyber-hacker-one.vercel.app` dalam layar penuh. Update game di Vercel langsung ikut ke aplikasi,
jadi **build ulang hanya perlu** saat nama, ikon, warna, atau versi aplikasi berubah.

| | |
|---|---|
| Package name | `id.sobatit.cyberhacker` |
| Versi | lihat `appVersionName` / `appVersionCode` di `twa-manifest.json` dan `app/build.gradle` |
| Kunci upload | `upload-key.keystore`, alias `upload`, password di `KEYSTORE-PASSWORD.txt` (keduanya **tidak** ada di Git, simpan cadangannya) |
| Digital Asset Links | `frontend/.well-known/assetlinks.json` |

## Build ulang (Windows, PowerShell)

Butuh JDK 17 (`C:\Program Files\Java\jdk-17`) dan Android SDK (`%LOCALAPPDATA%\Android\Sdk`).

1. Naikkan versi di `app/build.gradle` (`versionCode` +1 dan `versionName`), karena Play Store menolak kode versi yang sama.
2. Build:
   ```powershell
   $env:JAVA_HOME = 'C:\Program Files\Java\jdk-17'; $env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
   .\gradlew.bat bundleRelease --no-daemon
   ```
3. Tanda tangani (password diminta di layar):
   ```powershell
   Copy-Item app\build\outputs\bundle\release\app-release.aab app-release-bundle.aab -Force
   & 'C:\Program Files\Java\jdk-17\bin\jarsigner.exe' -keystore upload-key.keystore -sigalg SHA256withRSA -digestalg SHA-256 app-release-bundle.aab upload
   ```
4. Upload `app-release-bundle.aab` ke Play Console.

## Setelah upload pertama ke Play Console

Google menandatangani ulang aplikasi dengan **App signing key** miliknya. Salin **SHA-256 certificate fingerprint** dari
Play Console → *Test and release → App integrity → App signing*, lalu tambahkan ke `sha256_cert_fingerprints`
di `frontend/.well-known/assetlinks.json` (pertahankan fingerprint upload key yang sudah ada). Push ke GitHub, maka Vercel deploy otomatis.
Tanpa langkah ini, aplikasi dari Play Store akan menampilkan address bar browser di bagian atas.

Cek hubungan situs dan aplikasi:
`https://digitalassetlinks.googleapis.com/v1/assetlinks:check?source.web.site=https://cyber-hacker-one.vercel.app&relation=delegate_permission/common.handle_all_urls&target.android_app.package_name=id.sobatit.cyberhacker&target.android_app.certificate.sha256_fingerprint=<FINGERPRINT>`
