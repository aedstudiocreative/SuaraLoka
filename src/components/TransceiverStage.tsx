import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Lock,
  Unlock,
  Send,
  KeyRound,
  Volume2,
  ShieldCheck,
  Radio,
} from 'lucide-react';
import type { Channel, DispatchMessage, UdpTelemetry } from '../types/comms';
import type { WalkieAudioEngine } from '../lib/audioEngine';

interface TransceiverStageProps {
  channel: Channel;
  isUnlocked: boolean;
  keyFingerprint?: string;
  messages: DispatchMessage[];
  decryptedCache: Record<string, string>;
  isTransmitting: boolean;
  txElapsedMs: number;
  micError: string | null;
  loopback: boolean;
  rogerBeep: boolean;
  udpTelemetry: UdpTelemetry;
  audioEngine: WalkieAudioEngine;
  onStartTx: () => void;
  onStopTx: () => void;
  onToggleLoopback: () => void;
  onToggleRogerBeep: () => void;
  onUnlockChannel: (passphrase: string) => Promise<boolean>;
  onSendMessage: (text: string) => void;
}

export const TransceiverStage: React.FC<TransceiverStageProps> = ({
  channel,
  isUnlocked,
  keyFingerprint,
  messages,
  decryptedCache,
  isTransmitting,
  txElapsedMs,
  micError,
  loopback,
  rogerBeep,
  udpTelemetry,
  audioEngine,
  onStartTx,
  onStopTx,
  onToggleLoopback,
  onToggleRogerBeep,
  onUnlockChannel,
  onSendMessage,
}) => {
  const [passphraseInput, setPassphraseInput] = useState('');
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [textDraft, setTextDraft] = useState('');
  const [txLocked, setTxLocked] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const feedEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, channel.id]);

  // Real-time Spectrum / Audio Visualizer Canvas
  useEffect(() => {
    let rafId = 0;
    const render = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          ctx.clearRect(0, 0, w, h);

          const isDark = document.documentElement.classList.contains('dark');
          const txSpec = audioEngine.getTxSpectrum();
          const rxSpec = audioEngine.getChannelSpectrum(channel.id);
          const data = isTransmitting && txSpec.length > 0 ? txSpec : rxSpec;

          // Subtle baseline
          ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.2)' : 'rgba(100,116,139,0.2)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(0, h / 2);
          ctx.lineTo(w, h / 2);
          ctx.stroke();

          const barCount = 48;
          const gap = 3;
          const barW = Math.max(2, (w - gap * (barCount - 1)) / barCount);

          for (let i = 0; i < barCount; i++) {
            const val = data.length > 0 ? data[Math.min(i * 2, data.length - 1)] / 255 : 0;
            const barH = Math.max(3, val * (h - 10));
            const x = i * (barW + gap);
            const y = (h - barH) / 2;

            if (isTransmitting) {
              ctx.fillStyle = val > 0.65 ? '#dc2626' : '#f59e0b';
            } else if (data.length > 0 && val > 0.05) {
              ctx.fillStyle = isDark ? '#10b981' : '#059669';
            } else {
              ctx.fillStyle = isDark ? 'rgba(71,85,105,0.45)' : 'rgba(203,213,225,0.8)';
            }
            ctx.fillRect(x, y, barW, barH);
          }
        }
      }
      rafId = requestAnimationFrame(render);
    };
    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [audioEngine, channel.id, isTransmitting]);

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passphraseInput.trim()) return;
    setUnlockBusy(true);
    setUnlockError(null);
    const ok = await onUnlockChannel(passphraseInput.trim());
    setUnlockBusy(false);
    if (!ok) {
      setUnlockError('Frasa sandi tidak cocok dengan sidik kunci kanal.');
    } else {
      setPassphraseInput('');
    }
  };

  const handleSendText = (e: React.FormEvent) => {
    e.preventDefault();
    if (!textDraft.trim()) return;
    onSendMessage(textDraft.trim());
    setTextDraft('');
  };

  const formatDuration = (ms: number) => {
    const secs = ms / 1000;
    return `${secs.toFixed(1)} dtk`;
  };

  const channelMessages = messages.filter((m) => m.channelId === channel.id);

  return (
    <div className="flex-1 flex flex-col min-w-0 bg-white dark:bg-slate-950">
      {/* Header Transceiver Kanal Aktif */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100 truncate">
              {channel.name}
            </h1>
            {channel.isEncrypted && (
              <span
                className={`inline-flex items-center gap-1 text-xs font-medium ${
                  isUnlocked
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {isUnlocked ? <ShieldCheck className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                <span>{isUnlocked ? 'Terenkripsi Terbuka' : 'Terkunci AES-256'}</span>
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
            {channel.description}
          </p>
        </div>

        {/* Telemetry Real UDP */}
        <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
          <div>
            <span className="text-slate-400 dark:text-slate-500">Frekuensi </span>
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {channel.frequencyMhz} MHz
            </span>
          </div>
          <div>
            <span className="text-slate-400 dark:text-slate-500">UDP </span>
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              :{udpTelemetry.boundPort + channel.udpPortOffset}
            </span>
          </div>
          <div>
            <span className="text-slate-400 dark:text-slate-500">Latensi </span>
            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
              {udpTelemetry.lastUdpRttMs !== null ? `${udpTelemetry.lastUdpRttMs} ms` : 'Siap'}
            </span>
          </div>
        </div>
      </div>

      {/* Panel Kunci Grup Terenkripsi jika belum dibuka */}
      {channel.isEncrypted && !isUnlocked && (
        <div className="mx-5 mt-4 p-4 rounded-lg border border-amber-300 dark:border-amber-500/40 bg-amber-50/70 dark:bg-amber-500/10">
          <div className="flex items-start gap-3">
            <KeyRound className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Grup Obrolan Terenkripsi End-to-End (AES-256-GCM)
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                Masukkan frasa sandi grup untuk mendekripsi paket suara UDP dan pesan teks secara lokal di perangkat Anda.
                {channel.keyFingerprint && (
                  <span className="ml-1 font-mono text-slate-700 dark:text-slate-200">
                    Sidik kunci: {channel.keyFingerprint}
                  </span>
                )}
              </p>
              <form onSubmit={handleUnlockSubmit} className="mt-3 flex flex-wrap items-center gap-2">
                <input
                  type="password"
                  value={passphraseInput}
                  onChange={(e) => setPassphraseInput(e.target.value)}
                  placeholder="Masukkan frasa sandi grup..."
                  className="flex-1 min-w-[200px] px-3 py-1.5 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
                <button
                  type="submit"
                  disabled={unlockBusy}
                  className="px-4 py-1.5 text-xs font-semibold rounded-md bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950 hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {unlockBusy ? 'Memverifikasi...' : 'Buka Kunci Kanal'}
                </button>
              </form>
              {unlockError && (
                <p className="text-xs text-rose-600 dark:text-rose-400 mt-1.5">{unlockError}</p>
              )}
            </div>
          </div>
        </div>
      )}

      {channel.isEncrypted && isUnlocked && (
        <div className="mx-5 mt-3 px-3.5 py-2 rounded-md border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/60 dark:bg-emerald-500/10 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300">
            <Unlock className="w-3.5 h-3.5 shrink-0" />
            <span>Enkripsi AES-256-GCM aktif pada jalur suara UDP dan pesan teks.</span>
          </div>
          <span className="font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">
            Sidik Kunci: {keyFingerprint || channel.keyFingerprint}
          </span>
        </div>
      )}

      {/* Zona Utama: Visualisasi Spektrum + Push-To-Talk */}
      <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/30 shrink-0">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
              <Radio className={`w-4 h-4 ${isTransmitting ? 'text-rose-600 dark:text-rose-400' : 'text-slate-400'}`} />
              <span>
                {isTransmitting
                  ? 'Sedang Mengirim Suara Real-Time (TX)'
                  : 'Kanal Siaga Menerima Paket Suara UDP (RX)'}
              </span>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {isTransmitting
                ? `Durasi TX: ${formatDuration(txElapsedMs)}`
                : `Paket UDP: ${udpTelemetry.packetsSent} terkirim · ${udpTelemetry.packetsReceived} diterima`}
            </span>
          </div>

          <canvas
            ref={canvasRef}
            width={720}
            height={60}
            className="w-full h-[60px] rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800 mb-3"
          />

          {micError && (
            <div className="mb-3 px-3 py-2 rounded-md border border-rose-200 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300">
              {micError}
            </div>
          )}

          {/* Kontrol PTT & Utilitas Audio */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={channel.isEncrypted && !isUnlocked}
                onMouseDown={() => {
                  if (!txLocked) onStartTx();
                }}
                onMouseUp={() => {
                  if (!txLocked) onStopTx();
                }}
                onMouseLeave={() => {
                  if (isTransmitting && !txLocked) onStopTx();
                }}
                onTouchStart={(e) => {
                  e.preventDefault();
                  if (!txLocked) onStartTx();
                }}
                onTouchEnd={(e) => {
                  e.preventDefault();
                  if (!txLocked) onStopTx();
                }}
                onClick={() => {
                  if (txLocked) {
                    if (isTransmitting) onStopTx();
                    else onStartTx();
                  }
                }}
                className={`inline-flex items-center gap-2.5 px-6 py-3 rounded-lg text-sm font-semibold transition-all select-none whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  isTransmitting
                    ? 'bg-rose-600 text-white shadow-sm scale-[0.99]'
                    : 'bg-slate-900 text-white hover:bg-slate-800 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400'
                }`}
              >
                {isTransmitting ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                <span>
                  {isTransmitting
                    ? txLocked
                      ? 'Mengirim (Klik untuk Berhenti)'
                      : 'Sedang Mengirim Suara...'
                    : txLocked
                    ? 'Mulai Bicara (Mode Kunci)'
                    : 'Tahan untuk Bicara (Spasi)'}
                </span>
              </button>

              <button
                type="button"
                disabled={channel.isEncrypted && !isUnlocked}
                onClick={() => {
                  const next = !txLocked;
                  setTxLocked(next);
                  if (!next && isTransmitting) onStopTx();
                }}
                className={`px-3.5 py-2.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  txLocked
                    ? 'border-amber-500 bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/50'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                Kunci PTT: {txLocked ? 'Aktif' : 'Mati'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onToggleLoopback}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  loopback
                    ? 'border-sky-500 bg-sky-50 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/50'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
                title="Dengarkan suara Anda sendiri melalui jalur UDP lokal untuk pengujian"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>Uji Pantul: {loopback ? 'Aktif' : 'Mati'}</span>
              </button>

              <button
                type="button"
                onClick={onToggleRogerBeep}
                className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  rogerBeep
                    ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                Nada Roger: {rogerBeep ? 'Aktif' : 'Mati'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Log Percakapan & Transmisi Kanal */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-2.5 min-h-[220px]">
        {channelMessages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-8">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Belum ada aktivitas suara atau pesan teks di {channel.name}.
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Tahan tombol bicara atau ketik pesan di bawah untuk memulai komunikasi real-time.
            </p>
          </div>
        ) : (
          channelMessages.map((msg) => {
            const timeLabel = new Date(msg.timestamp).toLocaleTimeString('id-ID', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            });

            const displayContent = msg.encryptedPayload
              ? decryptedCache[msg.id] ?? '[Pesan terenkripsi AES-256-GCM · Buka kunci untuk membaca]'
              : msg.content;

            const isDecryptionLocked =
              Boolean(msg.encryptedPayload) && decryptedCache[msg.id] === undefined;

            return (
              <div
                key={msg.id}
                className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70"
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {msg.senderCallsign}
                    </span>
                    <span aria-hidden="true" className="text-slate-400">·</span>
                    <span className="text-slate-500 dark:text-slate-400">
                      {msg.kind === 'voice-log'
                        ? `Transmisi Suara (${((msg.durationMs || 0) / 1000).toFixed(1)} dtk)`
                        : msg.kind === 'call-alert'
                        ? 'Panggilan Terjadwal'
                        : 'Pesan Teks'}
                    </span>
                    {msg.encryptedPayload && (
                      <>
                        <span aria-hidden="true" className="text-slate-400">·</span>
                        <span className="text-emerald-700 dark:text-emerald-400">AES-256</span>
                      </>
                    )}
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                    {timeLabel}
                  </span>
                </div>
                <p
                  className={`text-sm ${
                    isDecryptionLocked
                      ? 'italic text-amber-700 dark:text-amber-400'
                      : 'text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {displayContent}
                </p>
              </div>
            );
          })
        )}
        <div ref={feedEndRef} />
      </div>

      {/* Form Pesan Teks */}
      <form
        onSubmit={handleSendText}
        className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-2.5"
      >
        <input
          type="text"
          value={textDraft}
          onChange={(e) => setTextDraft(e.target.value)}
          disabled={channel.isEncrypted && !isUnlocked}
          placeholder={
            channel.isEncrypted && !isUnlocked
              ? 'Buka kunci grup terenkripsi terlebih dahulu...'
              : `Kirim pesan ${channel.isEncrypted ? 'terenkripsi ' : ''}ke ${channel.name}...`
          }
          className="flex-1 min-w-0 px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500 disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={!textDraft.trim() || (channel.isEncrypted && !isUnlocked)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950 hover:opacity-90 disabled:opacity-40 whitespace-nowrap shrink-0"
        >
          <Send className="w-3.5 h-3.5" />
          <span>Kirim</span>
        </button>
      </form>
    </div>
  );
};
