import React, { useEffect, useState } from 'react';
import { Bell, BellRing, CalendarClock, PhoneIncoming, Trash2, CheckCircle2 } from 'lucide-react';
import type { Channel, ScheduledCall } from '../types/comms';
import type { PushPermissionState } from '../lib/notifications';

interface CallSchedulerViewProps {
  channels: Channel[];
  scheduledCalls: ScheduledCall[];
  pushPermission: PushPermissionState;
  onRequestPush: () => void;
  onScheduleCall: (payload: {
    channelId: string;
    title: string;
    scheduledAt: number;
    remindBeforeSec: number;
  }) => void;
  onTriggerInstantCall: (channelId: string, title: string) => void;
  onUpdateCallStatus: (callId: string, status: ScheduledCall['status']) => void;
  onJoinChannel: (channelId: string) => void;
}

export const CallSchedulerView: React.FC<CallSchedulerViewProps> = ({
  channels,
  scheduledCalls,
  pushPermission,
  onRequestPush,
  onScheduleCall,
  onTriggerInstantCall,
  onUpdateCallStatus,
  onJoinChannel,
}) => {
  const [channelId, setChannelId] = useState(channels[0]?.id || 'ch-umum');
  const [title, setTitle] = useState('');
  const [delayPresetSec, setDelayPresetSec] = useState<number | 'custom'>(30);
  const [customDateTime, setCustomDateTime] = useState(() => {
    const d = new Date(Date.now() + 5 * 60000);
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 16);
  });
  const [remindBeforeSec, setRemindBeforeSec] = useState(10);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const targetTs =
      delayPresetSec === 'custom'
        ? new Date(customDateTime).getTime()
        : Date.now() + delayPresetSec * 1000;

    if (!Number.isFinite(targetTs) || targetTs <= Date.now()) return;
    onScheduleCall({
      channelId,
      title: title.trim(),
      scheduledAt: targetTs,
      remindBeforeSec: delayPresetSec === 10 ? 5 : remindBeforeSec,
    });
    setTitle('');
  };

  const formatCountdown = (targetTs: number) => {
    const diff = Math.max(0, Math.floor((targetTs - nowMs) / 1000));
    const hrs = Math.floor(diff / 3600);
    const mins = Math.floor((diff % 3600) / 60);
    const secs = diff % 60;
    if (hrs > 0) {
      return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const sortedCalls = [...scheduledCalls].sort((a, b) => b.scheduledAt - a.scheduledAt);

  return (
    <div className="max-w-5xl mx-auto w-full p-6 space-y-6">
      {/* Status Izin Notifikasi Push */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <BellRing className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Integrasi Notifikasi Push Panggilan Terjadwal
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Status izin browser:{' '}
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {pushPermission === 'granted'
                  ? 'Aktif (Notifikasi Push Diizinkan)'
                  : pushPermission === 'denied'
                  ? 'Diblokir oleh Pengaturan Browser'
                  : pushPermission === 'unsupported'
                  ? 'Tidak Didukung Browser'
                  : 'Menunggu Persetujuan Anda'}
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {pushPermission !== 'granted' && pushPermission !== 'unsupported' && (
            <button
              type="button"
              onClick={onRequestPush}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950 hover:opacity-90 whitespace-nowrap shrink-0"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>Aktifkan Notifikasi Push</span>
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              onTriggerInstantCall(
                channelId,
                title.trim() || 'Panggilan Koordinasi Cepat'
              )
            }
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <PhoneIncoming className="w-3.5 h-3.5" />
            <span>Uji Panggilan Masuk Sekarang</span>
          </button>
        </div>
      </div>

      {/* Form Jadwalkan Panggilan */}
      <form
        onSubmit={handleSubmit}
        className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4"
      >
        <div className="flex items-center gap-2">
          <CalendarClock className="w-4 h-4 text-slate-500 dark:text-slate-400" />
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Jadwalkan Panggilan Masuk Kanal
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Topik / Agenda Panggilan
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Briefing Pergantian Shift Malam"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Kanal Tujuan
            </label>
            <select
              value={channelId}
              onChange={(e) => setChannelId(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
            >
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.name} ({ch.frequencyMhz} MHz)
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Waktu Mulai Panggilan
            </label>
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: '+10 Detik', val: 10 as const },
                { label: '+30 Detik', val: 30 as const },
                { label: '+2 Menit', val: 120 as const },
                { label: 'Pilih Tanggal', val: 'custom' as const },
              ].map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => setDelayPresetSec(opt.val)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                    delayPresetSec === opt.val
                      ? 'border-slate-900 bg-slate-900 text-white dark:border-amber-500 dark:bg-amber-500/15 dark:text-amber-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {delayPresetSec === 'custom' && (
              <input
                type="datetime-local"
                value={customDateTime}
                onChange={(e) => setCustomDateTime(e.target.value)}
                className="mt-2.5 w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            )}
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex-1 min-w-[160px]">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Pengingat Awal
              </label>
              <select
                value={remindBeforeSec}
                onChange={(e) => setRemindBeforeSec(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value={5}>5 detik sebelum mulai</option>
                <option value={15}>15 detik sebelum mulai</option>
                <option value={60}>1 menit sebelum mulai</option>
                <option value={300}>5 menit sebelum mulai</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={!title.trim()}
              className="px-5 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950 hover:opacity-90 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              Simpan Jadwal
            </button>
          </div>
        </div>
      </form>

      {/* Daftar Jadwal Panggilan */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Antrean Panggilan Terjadwal ({sortedCalls.length})
          </h3>
        </div>

        {sortedCalls.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            Belum ada panggilan terjadwal. Gunakan formulir di atas untuk menjadwalkan briefing atau panggil masuk langsung.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {sortedCalls.map((call) => {
              const timeStr = new Date(call.scheduledAt).toLocaleString('id-ID', {
                day: '2-digit',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              });
              const isRinging = call.status === 'ringing';
              const isScheduled = call.status === 'scheduled';

              return (
                <div
                  key={call.id}
                  className={`px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 ${
                    isRinging ? 'bg-amber-50/70 dark:bg-amber-500/10' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {call.title}
                      </span>
                      <span className="text-xs text-slate-400">·</span>
                      <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                        {call.channelName}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      <span>{timeStr}</span>
                      <span aria-hidden="true">·</span>
                      <span>Oleh {call.organizer}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          isRinging
                            ? 'text-rose-600 dark:text-rose-400 font-semibold'
                            : isScheduled
                            ? 'text-amber-700 dark:text-amber-400 font-semibold'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }
                      >
                        {isRinging
                          ? 'Berdering Sekarang'
                          : isScheduled
                          ? `Hitung mundur ${formatCountdown(call.scheduledAt)}`
                          : call.status === 'completed'
                          ? 'Selesai'
                          : 'Dibatalkan'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {(isScheduled || isRinging) && (
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateCallStatus(call.id, 'completed');
                          onJoinChannel(call.channelId);
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-md bg-emerald-600 text-white hover:bg-emerald-700 whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Gabung Kanal</span>
                      </button>
                    )}
                    {isScheduled && (
                      <button
                        type="button"
                        onClick={() => onUpdateCallStatus(call.id, 'dismissed')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-rose-600"
                        title="Batalkan jadwal"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Batal</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
