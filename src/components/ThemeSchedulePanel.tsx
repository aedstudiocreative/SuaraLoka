import React, { useEffect, useState } from 'react';
import { Sun, Moon, Clock, Wifi, X } from 'lucide-react';
import type { ThemeMode, UdpTelemetry } from '../types/comms';

interface ThemeScheduleModalProps {
  open: boolean;
  themeMode: ThemeMode;
  resolvedDark: boolean;
  darkStartHour: number;
  darkEndHour: number;
  udpTelemetry: UdpTelemetry;
  onClose: () => void;
  onChangeThemeMode: (mode: ThemeMode) => void;
  onChangeScheduleHours: (startHour: number, endHour: number) => void;
}

export const ThemeScheduleModal: React.FC<ThemeScheduleModalProps> = ({
  open,
  themeMode,
  resolvedDark,
  darkStartHour,
  darkEndHour,
  udpTelemetry,
  onClose,
  onChangeThemeMode,
  onChangeScheduleHours,
}) => {
  const [localTime, setLocalTime] = useState(() => new Date());

  useEffect(() => {
    if (!open) return;
    const t = setInterval(() => setLocalTime(new Date()), 1000);
    return () => clearInterval(t);
  }, [open]);

  if (!open) return null;

  const formattedClock = localTime.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px] flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Tampilan Otomatis & Jaringan UDP Lokal
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Pengaturan Mode Gelap Otomatis Berdasarkan Waktu Lokal */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <span>Mode Gelap Otomatis (Waktu Lokal)</span>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                Jam lokal: {formattedClock}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'auto' as ThemeMode, label: 'Otomatis Waktu', icon: Clock },
                { id: 'light' as ThemeMode, label: 'Mode Terang', icon: Sun },
                { id: 'dark' as ThemeMode, label: 'Mode Gelap', icon: Moon },
              ].map((opt) => {
                const Icon = opt.icon;
                const active = themeMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeThemeMode(opt.id)}
                    className={`px-3 py-2 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                      active
                        ? 'border-slate-900 bg-slate-900 text-white dark:border-amber-500 dark:bg-amber-500/15 dark:text-amber-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {themeMode === 'auto' && (
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                  <span>Jadwal aktif Mode Gelap:</span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {String(darkStartHour).padStart(2, '0')}:00 – {String(darkEndHour).padStart(2, '0')}:00
                    ({resolvedDark ? 'Malam · Gelap' : 'Siang · Terang'})
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Mulai Gelap (Jam)
                    </label>
                    <select
                      value={darkStartHour}
                      onChange={(e) => onChangeScheduleHours(Number(e.target.value), darkEndHour)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    >
                      {Array.from({ length: 24 }, (_, h) => (
                        <option key={h} value={h}>
                          {String(h).padStart(2, '0')}:00
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Kembali Terang (Jam)
                    </label>
                    <select
                      value={darkEndHour}
                      onChange={(e) => onChangeScheduleHours(darkStartHour, Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    >
                      {Array.from({ length: 24 }, (_, h) => (
                        <option key={h} value={h}>
                          {String(h).padStart(2, '0')}:00
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Info Protokol UDP Jaringan Lokal */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Wifi className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>Diagnostik Protokol UDP4 Jaringan Lokal</span>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs font-mono tabular-nums">
              <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400">Soket UDP4</div>
                <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  Port {udpTelemetry.boundPort}
                </div>
              </div>
              <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400">Multicast Grup</div>
                <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {udpTelemetry.multicastGroup}
                </div>
              </div>
              <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400">Paket Terkirim / Diterima</div>
                <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {udpTelemetry.packetsSent} / {udpTelemetry.packetsReceived}
                </div>
              </div>
              <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400">Latensi UDP Terakhir</div>
                <div className="font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                  {udpTelemetry.lastUdpRttMs !== null ? `${udpTelemetry.lastUdpRttMs} ms` : 'Menunggu TX'}
                </div>
              </div>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Mode transport aktif: {udpTelemetry.transportMode}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
