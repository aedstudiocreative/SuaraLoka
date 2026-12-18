# SuaraLoka — Aplikasi Walkie-Talkie LAN UDP & Integrasi HT Fisik

**SuaraLoka** adalah aplikasi komunikasi suara *walkie-talkie* real-time lintas perangkat (Web, PWA, dan Android APK via Capacitor) yang beroperasi di jaringan lokal menggunakan protokol **UDP4** untuk latensi sangat rendah, dilengkapi dukungan **enkripsi grup end-to-end AES-256-GCM**, **pemisahan jalur audio stereo**, **mode radio frekuensi offline**, serta **3 metode penghubung HT (Handy Talky) fisik**.

---

## Fitur Utama

1. **Komunikasi Suara Real-Time via UDP4 LAN**
   - Server Node.js + Express menjembatani frame audio PCM `16 kHz` biner WebSocket ke soket `dgram` (`udp4` multicast `239.255.42.99` port `41234`) untuk latensi suara minimal di jaringan Wi-Fi/LAN lokal.
   - Mendukung tombol **Push-to-Talk (PTT)** sentuh, **Spacebar**, mode **Kunci PTT**, loop uji mikrofon, dan nada **Roger Beep**.

2. **Grup Obrolan Terenkripsi End-to-End (AES-256-GCM)**
   - Kunci diturunkan sepenuhnya di sisi perangkat pengguna memakai **Web Crypto API (`PBKDF2-SHA256`, 100.000 iterasi)** dan mengenkripsi frame audio maupun pesan teks dengan **AES-256-GCM**.
   - Tersedia kanal uji bawaan `Grup Keamanan E2EE` dengan frasa sandi uji: `loka2026`.

3. **Indikator Status Online Anggota Real-Time**
   - Memantau daftar anggota di setiap kanal secara langsung dengan status `Siaga (Online)`, `Bicara (TX)`, `Sibuk`, atau `Offline`.

4. **Pemisahan Kanal Audio (Multi-Jalur Stereo)**
   - Mengelola dan mendengarkan beberapa kanal secara bersamaan pada tab **Audio**.
   - Setiap jalur memiliki kontrol **Volume independen**, **Panning Stereo (`Kiri` / `Tengah` / `Kanan`)**, **Mute**, **Solo**, serta **VU meter spektrum real-time**.

5. **Panggilan Terjadwal & Notifikasi Push**
   - Penjadwalan briefing kanal dengan pengingat otomatis, nada panggil interaktif, dan notifikasi push melalui **Service Worker** (`/public/sw.js`).

6. **Mode Gelap Otomatis Berdasarkan Waktu Lokal**
   - Menyesuaikan tema Terang/Gelap otomatis mengikuti jam lokal perangkat pengguna (bawaan `18:00 – 06:00`), dengan opsi ubah rentang jam dan mode manual.

7. **Arsip Obrolan Cepat dengan Indeks Lokal**
   - Seluruh percakapan terbuka, log transmisi suara, paket RF, serta pesan terenkripsi yang telah dibuka kuncinya diindeks di **IndexedDB** menggunakan *inverted token index* untuk pencarian milidetik secara offline dan ekspor JSON.

8. **Mode Offline Pemindai Frekuensi & 3 Metode Koneksi HT Fisik**
   - Tersedia pemindai pita frekuensi **PMR446**, **ISM 433 MHz**, dan **VHF 144 MHz** dengan *Live FFT Spectrum Analyzer*, ambang *Squelch (dBFS)*, beacon offline (*BroadcastChannel*), dan interaksi paket AFSK.
   - Pengguna dapat memilih salah satu dari **3 metode koneksi HT fisik** pada tab **Radio RF**.

9. **Navigasi Mobile & Native Android**
   - Mendukung gestur **Tarik untuk Menyegarkan (Pull-to-Refresh)**, navigasi bawah 6 tab ringkas, serta dialog konfirmasi saat menekan tombol **Kembali (Back)** untuk keluar aplikasi.

---

## 3 Metode Penghubung ke HT Fisik (Tab `Radio RF`)

Karena ponsel/browser tidak memiliki pemancar RF VHF/UHF bawaan, SuaraLoka menyediakan 3 pilihan metode perantara sesuai perangkat keras yang Anda miliki:

### Metode 1: Kabel Audio / VOX HT (`audio-vox`)
Cocok untuk hampir semua HT (Baofeng, Icom, Yaesu, Alinco, Motorola) menggunakan kabel audio **TRRS 3.5mm** atau **USB-C Soundcard Adapter** ke jack mic/speaker HT (K-plug).
- Pilih **Perangkat Input Audio** (dari speaker HT) dan **Perangkat Output Audio** (ke mic HT).
- Aktifkan **VOX** pada HT fisik agar HT otomatis memancar saat menerima audio.
- Aktifkan **Detektor Audio** untuk memantau squelch & spektrum sinyal masuk dari HT, serta tahan tombol **Tahan Bicara ke HT** (dilengkapi *Nada Buka VOX* 180 ms opsional) untuk berbicara ke HT.

### Metode 2: USB Serial / Bluetooth BLE TNC (`usb-bluetooth`)
Cocok untuk modul transceiver atau TNC eksternal seperti **SA818 / DRA818**, **Mobilinkd TNC**, **Arduino/ESP32 TNC**, atau adapter kabel **FTDI/CP2102/CH340** dengan rangkaian PTT optocoupler.
- **USB Serial (`Web Serial API`)**: Pilih baud rate (`9600–115200 bps`), pilih protokol (`AT+FREQ` atau `SA818/DRA818 AT+DMOSETGROUP`), hubungkan port, lalu gunakan **Kunci PTT Hardware** yang mengendalikan pin **RTS/DTR** secara nyata.
- **Bluetooth BLE (`Web Bluetooth API`)**: Hubungkan perangkat TNC/adapter Bluetooth yang memakai *Nordic UART Service* atau *HM-10 BLE UART* untuk mengirim & menerima paket teks serta perintah frekuensi secara nirkabel.

### Metode 3: Gateway LAN / RoIP Bridge (`lan-gateway`)
Menjadikan satu unit PC, laptop, atau Raspberry Pi (yang terhubung ke HT fisik via Kabel Audio VOX atau USB Serial) sebagai **Host Gateway RoIP** di jaringan Wi-Fi/LAN lokal.
- Pada perangkat Host: Pilih **Kanal SuaraLoka** yang dijembatankan, masukkan nama stasiun gateway, lalu tekan **Aktifkan Host Gateway**.
  - **HT Fisik → LAN**: Saat HT menerima suara (*squelch terbuka*), audio otomatis disiarkan via UDP4/WebSocket ke semua ponsel di kanal tersebut.
  - **LAN → HT Fisik**: Saat ponsel lain di LAN berbicara pada kanal tersebut, komputer Host memutar audionya ke kabel mic HT dan mengaktifkan PTT secara otomatis.
- Pada perangkat Klien (HP/APK): Buka daftar **Gateway aktif di LAN** lalu tekan **Gabung** untuk langsung berbicara ke HT fisik lewat konsol PTT biasa.

---

## Arsitektur & Teknologi

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide React
- **Audio Engine**: Web Audio API (`AudioContext`, `StereoPannerNode`, `GainNode`, `AnalyserNode`, `ScriptProcessorNode`, `setSinkId`)
- **Backend & Jaringan**: Express.js, WebSocket (`ws`), Node.js `dgram` (UDP4 Multicast/Loopback)
- **Keamanan & Penyimpanan**: Web Crypto API (PBKDF2 + AES-256-GCM), IndexedDB (`suaraloka_archive_db`), Service Worker (`/public/sw.js`)
- **Mobile Native**: Capacitor 7 (`@capacitor/core`, `@capacitor/app`, `@capacitor/android`)

---

## Cara Menjalankan di Lokal (Server LAN UDP)

Prasyarat: **Node.js 20+** atau **22+**

1. **Instal dependensi**
   ```bash
   npm install --legacy-peer-deps
   ```
2. **Jalankan server pengembangan (HTTP + WebSocket + UDP4 pada port `3000` & UDP `41234`)**
   ```bash
   npm run dev
   ```
3. **Akses dari perangkat lain di jaringan Wi-Fi / LAN yang sama**
   - Buka alamat IP lokal yang ditampilkan pada terminal atau panel **Kanal & Anggota** (contoh: `http://192.168.1.10:3000`).

---

## Build APK Android Native (GitHub Actions)

Repositori sudah dilengkapi proyek Capacitor Android (`/android`) dan alur kerja otomatis di `.github/workflows/build-apk.yml`:

1. Push seluruh perubahan ke branch `main` atau `master` di GitHub (atau jalankan manual melalui tab **Actions → Build Native Android APK → Run workflow**).
2. GitHub Actions akan menjalankan build web (`npm run build`), sinkronisasi aset Capacitor (`npx cap sync android`), dan mengompilasi `./gradlew assembleDebug`.
3. Unduh hasil file `SuaraLoka-v1.0-debug.apk` dari bagian **Artifacts** (`SuaraLoka-Native-APK`).

Sinkronisasi manual di lokal:
```bash
npm run cap:sync
```

---

## Deployment Cloudflare Pages

Konfigurasi Cloudflare Pages tersedia di `wrangler.toml`, `public/_headers`, dan `functions/` (`/ws` & `/api/network-info`):

```bash
npm run build
npx wrangler pages deploy dist
```

---

## Lisensi & Hak Cipta

Copyright @ 2026 | Aed Studio Creative
