import React, { useEffect, useState } from 'react';
import { Volume2, VolumeX, Radio, Headphones, Plus, X, ArrowRight } from 'lucide-react';
import type { AudioPanMode, Channel, SplitChannelConfig } from '../types/comms';
import type { WalkieAudioEngine } from '../lib/audioEngine';

interface AudioSplitterPanelProps {
  channels: Channel[];
  activeChannelId: string;
  splitConfigs: SplitChannelConfig[];
  audioEngine: WalkieAudioEngine;
  onUpdateConfig: (channelId: string, patch: Partial<SplitChannelConfig>) => void;
  onRemoveMonitored: (channelId: string) => void;
  onAddMonitored: (channelId: string) => void;
  onSetActiveTxChannel: (channelId: string) => void;
  onGoToTransceiver?: () => void;
}

export const AudioSplitterPanel: React.FC<AudioSplitterPanelProps> = ({
  channels,
  activeChannelId,
  splitConfigs,
  audioEngine,
  onUpdateConfig,
  onRemoveMonitored,
  onAddMonitored,
  onSetActiveTxChannel,
  onGoToTransceiver,
}) => {
  const [levels, setLevels] = useState<Record<string, number>>({});
  const [showAddMenu, setShowAddMenu] = useState(false);

  // Sample real Web Audio AnalyserNode levels per monitored channel
  useEffect(() => {
    let rafId = 0;
    let lastUpdate = 0;

    const tick = (now: number) => {
      if (now - lastUpdate > 65) {
        const next: Record<string, number> = {};
        for (const cfg of splitConfigs) {
          next[cfg.channelId] = audioEngine.getChannelLevel(cfg.channelId);
        }
        setLevels(next);
        lastUpdate = now;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [splitConfigs, audioEngine]);

  const unmonitoredChannels = channels.filter(
    (ch) => !splitConfigs.some((cfg) => cfg.channelId === ch.id)
  );

  return (
    <div className="max-w-5xl mx-auto w-full p-4 sm:p-6 space-y-5">
      {/* Header Halaman Pemisahan Kanal Audio */}
      <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg border border-sky-500/30 bg-sky-50 dark:bg-sky-500/10 flex items-center justify-center shrink-0">
            <Headphones className="w-5 h-5 text-sky-600 dark:text-sky-400" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Pemisahan Kanal Audio ({splitConfigs.length} jalur aktif)
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Pantau beberapa percakapan bersamaan dengan pengatur volume, posisi stereo Kiri/Tengah/Kanan, dan kontrol Solo independen.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <button
              type="button"
              disabled={unmonitoredChannels.length === 0}
              onClick={() => setShowAddMenu((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950 hover:opacity-90 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Jalur Pantau</span>
            </button>

            {showAddMenu && unmonitoredChannels.length > 0 && (
              <div className="absolute right-0 mt-1.5 w-64 z-20 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-1.5">
                {unmonitoredChannels.map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => {
                      onAddMonitored(ch.id);
                      setShowAddMenu(false);
                    }}
                    className="w-full text-left px-3 py-2 rounded-md text-xs hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between gap-2"
                  >
                    <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                      {ch.name}
                    </span>
                    <span className="font-mono text-slate-500 dark:text-slate-400 shrink-0">
                      {ch.frequencyMhz}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {onGoToTransceiver && (
            <button
              type="button"
              onClick={onGoToTransceiver}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <span>Buka Konsol PTT</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Grid Jalur Audio Aktif */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {splitConfigs.map((cfg) => {
          const ch = channels.find((c) => c.id === cfg.channelId);
          if (!ch) return null;
          const isTxTarget = ch.id === activeChannelId;
          const vu = levels[ch.id] || 0;
          const panLabels: Array<{ value: AudioPanMode; label: string }> = [
            { value: -1, label: 'Kiri' },
            { value: 0, label: 'Tengah' },
            { value: 1, label: 'Kanan' },
          ];

          return (
            <div
              key={ch.id}
              className={`rounded-xl border p-4 transition-colors ${
                isTxTarget
                  ? 'border-amber-500/60 bg-white dark:bg-slate-900'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90'
              }`}
            >
              <div className="flex items-start justify-between gap-2 mb-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {ch.name}
                    </span>
                    {isTxTarget && (
                      <span className="text-xs font-mono font-semibold text-amber-700 dark:text-amber-400 shrink-0">
                        · Target TX
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                    {ch.frequencyMhz} MHz · {vu > 0.04 ? 'RX Aktif' : 'Siaga'}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {!isTxTarget && (
                    <button
                      type="button"
                      onClick={() => onSetActiveTxChannel(ch.id)}
                      title="Jadikan target bicara (TX)"
                      className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-amber-500 hover:text-amber-700 dark:hover:text-amber-400 whitespace-nowrap"
                    >
                      Pilih TX
                    </button>
                  )}
                  {splitConfigs.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onRemoveMonitored(ch.id)}
                      title="Lepas jalur pantau"
                      className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-md"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Real-time Audio VU Bar */}
              <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden mb-3.5">
                <div
                  className={`h-full transition-all duration-75 ${
                    vu > 0.7 ? 'bg-amber-500' : 'bg-emerald-500'
                  }`}
                  style={{ width: `${Math.round(vu * 100)}%` }}
                />
              </div>

              {/* Volume Slider + Mute/Solo */}
              <div className="flex items-center gap-2.5 mb-3">
                <button
                  type="button"
                  onClick={() => onUpdateConfig(ch.id, { muted: !cfg.muted })}
                  className={`p-2 rounded-md border text-xs shrink-0 ${
                    cfg.muted
                      ? 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                  title={cfg.muted ? 'Bunyikan kanal' : 'Bisukan kanal'}
                >
                  {cfg.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>

                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(cfg.volume * 100)}
                  onChange={(e) =>
                    onUpdateConfig(ch.id, { volume: Number(e.target.value) / 100 })
                  }
                  aria-label={`Volume ${ch.name}`}
                  className="flex-1 accent-amber-600 dark:accent-amber-500 h-1.5 cursor-pointer"
                />

                <span className="w-10 text-right text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  {Math.round(cfg.volume * 100)}%
                </span>

                <button
                  type="button"
                  onClick={() => onUpdateConfig(ch.id, { solo: !cfg.solo })}
                  className={`px-2.5 py-1.5 text-xs font-semibold rounded-md border shrink-0 transition-colors ${
                    cfg.solo
                      ? 'border-amber-500 bg-amber-500 text-white dark:text-slate-950'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  Solo
                </button>
              </div>

              {/* Stereo Pan Routing (Kiri / Tengah / Kanan) */}
              <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-100 dark:border-slate-800">
                <span className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <Radio className="w-3.5 h-3.5" />
                  <span>Posisi Stereo</span>
                </span>
                <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-0.5">
                  {panLabels.map((item) => {
                    const active = cfg.pan === item.value;
                    return (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => onUpdateConfig(ch.id, { pan: item.value })}
                        className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
