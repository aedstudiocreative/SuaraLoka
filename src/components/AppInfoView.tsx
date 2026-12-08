import React, { useState } from 'react';
import {
  Info,
  BookOpen,
  FileText,
  Radio,
  Lock,
  Headphones,
  BellRing,
  Database,
  Clock,
  ShieldCheck,
  Wifi,
  Waves,
  Download,
} from 'lucide-react';

type InfoSection = 'usage' | 'terms';

export const AppInfoView: React.FC = () => {
  const [section, setSection] = useState<InfoSection>('usage');

  const usageSteps = [
    {
      icon: Wifi,
      title: '1. Koneksi Jaringan Lokal (LAN / Wi-Fi)',
      desc: 'Buka URL jaringan lokal yang tampil pada panel Kanal & Anggota di perangkat lain dalam jaringan Wi-Fi atau LAN yang sama. Setiap perangkat langsung terhubung ke soket UDP4 untuk latensi suara minimal.',
    },
    {
      icon: Radio,
      title: '2. Komunikasi Suara Real-Time (Push-to-Talk)',
      desc: 'Pilih kanal tujuan seperti Kanal Umum LAN, lalu tahan tombol "Tahan untuk Bicara" atau tekan terus tombol Spasi di keyboard. Aktifkan "Kunci PTT" jika ingin berbicara terus-menerus tanpa menahan tombol.',
    },
    {
      icon: Lock,
      title: '3. Grup Obrolan Terenkripsi AES-256-GCM',
      desc: 'Buat kanal baru dengan opsi enkripsi aktif atau buka kanal terkunci (contoh frasa sandi uji: loka2026). Kunci diturunkan secara lokal via PBKDF2-SHA256 sehingga audio dan teks hanya dapat dibaca anggota pemilik frasa sandi.',
    },
    {
      icon: Headphones,
      title: '4. Pemisahan Kanal Audio (Multi-Jalur)',
      desc: 'Buka tab Pemisahan Audio di navigasi bawah untuk memantau beberapa kanal sekaligus. Atur volume masing-masing jalur, arahkan posisi stereo ke Kiri, Tengah, atau Kanan, serta gunakan Mute atau Solo sesuai kebutuhan.',
    },
    {
      icon: BellRing,
      title: '5. Panggilan Terjadwal & Notifikasi Push',
      desc: 'Masuk ke tab Jadwal di navigasi bawah, izinkan notifikasi push browser, lalu buat jadwal briefing kanal. Saat waktu tiba, sistem memicu notifikasi push beserta nada panggil interaktif.',
    },
    {
      icon: Database,
      title: '6. Arsip Indeks Lokal & Mode Gelap Otomatis',
      desc: 'Seluruh teks dan log suara tersimpan di IndexedDB perangkat dan dapat dicari seketika lewat tab Arsip. Gunakan tombol tema di pojok kanan atas untuk mengatur Mode Gelap otomatis berdasarkan jam lokal Anda.',
    },
    {
      icon: Waves,
      title: '7. Mode Offline & Pemindai Frekuensi Radio (Radio RF)',
      desc: 'Saat tidak ada jaringan internet atau server, buka tab Radio RF untuk memindai pita frekuensi (PMR446, ISM 433, VHF 144), mendeteksi sinyal aktif lewat Detektor Audio / Mesh Offline / Radio Serial USB, dan berinteraksi langsung.',
    },
  ];

  const termsList = [
    {
      icon: ShieldCheck,
      title: '1. Cakupan Jaringan & Privasi Enkripsi',
      desc: 'SuaraLoka dirancang untuk komunikasi suara dan teks di dalam jaringan lokal (LAN/Wi-Fi). Untuk kanal terenkripsi AES-256-GCM, pengguna bertanggung jawab penuh menjaga kerahasiaan dan membagikan frasa sandi grup secara aman. Frasa sandi yang hilang tidak dapat dipulihkan oleh sistem.',
    },
    {
      icon: Radio,
      title: '2. Etika Komunikasi Kanal Bersama',
      desc: 'Gunakan kanal terbuka secara tertib, hindari transmisi suara berlebih yang mengganggu anggota lain, dan manfaatkan indikator status (Siaga / Sibuk) agar koordinasi tim tetap jelas.',
    },
    {
      icon: BellRing,
      title: '3. Izin Perangkat (Mikrofon & Notifikasi)',
      desc: 'Fitur walkie-talkie memerlukan izin akses mikrofon browser saat menekan tombol bicara, sedangkan panggilan terjadwal memerlukan izin notifikasi browser agar pengingat push dapat ditampilkan.',
    },
    {
      icon: Database,
      title: '4. Penyimpanan Data & Arsip Lokal',
      desc: 'Arsip pencarian cepat disimpan di penyimpanan lokal browser (IndexedDB) pada masing-masing perangkat. Pengguna dapat mengekspor atau menghapus seluruh arsip lokal kapan saja melalui menu Arsip.',
    },
    {
      icon: Clock,
      title: '5. Ketersediaan Layanan',
      desc: 'Kualitas latensi rendah bergantung pada kestabilan jaringan lokal dan perangkat keras audio pengguna. Pengembang tidak bertanggung jawab atas gangguan komunikasi akibat putusnya jaringan lokal atau pemblokiran port UDP oleh firewall perangkat.',
    },
  ];

  return (
    <div className="max-w-4xl mx-auto w-full p-4 sm:p-6 space-y-5">
      {/* Header Tentang Aplikasi */}
      <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-lg border border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 flex items-center justify-center shrink-0">
            <Info className="w-5 h-5 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Tentang SuaraLoka
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
              SuaraLoka adalah konsol walkie-talkie jaringan lokal berbasis protokol UDP4 dan WebSocket biner yang dirancang untuk komunikasi suara latensi sangat rendah, dilengkapi grup terenkripsi AES-256-GCM, pemisahan jalur audio stereo, panggilan terjadwal dengan notifikasi push, mode gelap otomatis waktu lokal, dan arsip indeks lokal cepat.
            </p>
          </div>
        </div>

        {/* Segmented Control: Cara Penggunaan / S&K + Unduh Paket Cloudflare */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 w-fit">
            <button
              type="button"
              onClick={() => setSection('usage')}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                section === 'usage'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <BookOpen className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <span>Cara Penggunaan</span>
            </button>
            <button
              type="button"
              onClick={() => setSection('terms')}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                section === 'terms'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <FileText className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <span>Syarat & Ketentuan (S&K)</span>
            </button>
          </div>

          <a
            href="/suaraloka-cloudflare-deploy.zip"
            download="suaraloka-cloudflare-deploy.zip"
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950 hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            <span>Unduh Paket Cloudflare (.zip)</span>
          </a>
        </div>
      </div>

      {/* Konten Panduan atau S&K */}
      {section === 'usage' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {usageSteps.map((step) => {
            const Icon = step.icon;
            return (
              <div
                key={step.title}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-start gap-3"
              >
                <div className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 flex items-center justify-center shrink-0">
                  <Icon className="w-4 h-4 text-slate-700 dark:text-amber-400" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {step.title}
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                    {step.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800">
          {termsList.map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.title} className="p-4 flex items-start gap-3.5">
                <div className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 flex items-center justify-center shrink-0">
                  <Icon className="w-4 h-4 text-slate-700 dark:text-amber-400" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {item.title}
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                    {item.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <footer className="pt-2 pb-1 text-center text-xs text-slate-500 dark:text-slate-400">
        Copyright @ 2026 | Aed Studio Creative
      </footer>
    </div>
  );
};
