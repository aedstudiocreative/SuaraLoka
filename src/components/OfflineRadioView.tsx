import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Radio,
  Search,
  Waves,
  Send,
  Mic,
  MicOff,
  Usb,
  Bluetooth,
  Network,
  Cable,
  WifiOff,
  Volume2,
  Play,
  Square,
  Signal,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';
import {
  OfflineRadioEngine,
  RF_BAND_CHANNELS,
  type AudioDeviceOption,
  type DetectedRfSignal,
  type OfflineRfMessage,
  type RfBandId,
} from '../lib/offlineRadioEngine';
import type { Channel, HtConnectionMethod, HtGatewayNode } from '../types/comms';

interface OfflineRadioViewProps {
  callsign: string;
  isOffline: boolean;
  wsConnected: boolean;
  channels: Channel[];
  htGateways: HtGatewayNode[];
  onArchiveRfPacket: (packet: OfflineRfMessage) => void;
  onRegisterGateway: (payload: {
    gatewayName: string;
    channelId: string;
    frequencyMhz: string;
    bridgeMode: HtGatewayNode['bridgeMode'];
  }) => void;
  onUnregisterGateway: () => void;
  onGatewayStateChange: (htState: HtGatewayNode['htState']) => void;
  onForwardHtPcmToLan: (channelId: string, pcmInt16: Int16Array, sampleRate: number) => void;
  onBindGatewayAudioSink: (
    handler: ((channelId: string, pcmBytes: Uint8Array, sampleRate: number) => void) | null
  ) => void;
  onJoinGatewayChannel: (channelId: string) => void;
}

export const OfflineRadioView: React.FC<OfflineRadioViewProps> = ({
  callsign,
  isOffline,
  wsConnected,
  channels,
  htGateways,
  onArchiveRfPacket,
  onRegisterGateway,
  onUnregisterGateway,
  onGatewayStateChange,
  onForwardHtPcmToLan,
  onBindGatewayAudioSink,
  onJoinGatewayChannel,
}) => {
  const engineRef = useRef<OfflineRadioEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new OfflineRadioEngine();
  }
  const engine = engineRef.current;

  // 3 Physical HT Connection Methods
  const [htMethod, setHtMethod] = useState<HtConnectionMethod>('audio-vox');

  // Audio Devices & Method 1 (Audio / VOX) state
  const [audioDevices, setAudioDevices] = useState<AudioDeviceOption[]>([]);
  const [selectedInputId, setSelectedInputId] = useState<string>('');
  const [selectedOutputId, setSelectedOutputId] = useState<string>('');
  const [speakerPassthrough, setSpeakerPassthrough] = useState<boolean>(false);
  const [voxPreTone, setVoxPreTone] = useState<boolean>(true);
  const [voxPreToneMs, setVoxPreToneMs] = useState<number>(180);
  const [htCablePttActive, setHtCablePttActive] = useState<boolean>(false);

  // Method 2 (USB Serial & Bluetooth BLE) state
  const [serialBaud, setSerialBaud] = useState<number>(9600);
  const [serialProtocol, setSerialProtocol] = useState<'at' | 'sa818'>('at');
  const [serialConnected, setSerialConnected] = useState(false);
  const [serialStatusText, setSerialStatusText] = useState<string | null>(null);
  const [serialPttLocked, setSerialPttLocked] = useState(false);
  const [btConnected, setBtConnected] = useState(false);
  const [btDeviceName, setBtDeviceName] = useState<string | null>(null);

  // Method 3 (LAN RoIP Gateway) state
  const [gatewayActive, setGatewayActive] = useState(false);
  const [gatewayName, setGatewayName] = useState(`Gateway-${callsign}`);
  const [gatewayChannelId, setGatewayChannelId] = useState<string>(channels[0]?.id || 'ch-umum');
  const [gatewayBridgeMode, setGatewayBridgeMode] = useState<HtGatewayNode['bridgeMode']>('audio-vox');
  const [gatewayLastActivity, setGatewayLastActivity] = useState<'idle' | 'rx-from-ht' | 'tx-to-ht'>('idle');

  // Tuner & Scanner state
  const [selectedBand, setSelectedBand] = useState<RfBandId>('pmr446');
  const [tunedFreqMhz, setTunedFreqMhz] = useState<string>('446.00625');
  const [customFreqInput, setCustomFreqInput] = useState<string>('446.00625');
  const [isScanning, setIsScanning] = useState(false);
  const [scanSpeedMs, setScanSpeedMs] = useState<number>(220);
  const [squelchDb, setSquelchDb] = useState<number>(-48);
  const [rfMonitorMic, setRfMonitorMic] = useState(false);
  const [beaconActive, setBeaconActive] = useState(false);
  const [playAcousticFsk, setPlayAcousticFsk] = useState(true);

  const [liveDbFs, setLiveDbFs] = useState<number>(-96);
  const [livePeakHz, setLivePeakHz] = useState<number>(0);
  const [detectedSignals, setDetectedSignals] = useState<Record<string, DetectedRfSignal>>({});
  const [rfMessages, setRfMessages] = useState<OfflineRfMessage[]>([]);
  const [txText, setTxText] = useState('');
  const [micError, setMicError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const tunedFreqRef = useRef(tunedFreqMhz);
  tunedFreqRef.current = tunedFreqMhz;
  const squelchOpenRef = useRef(false);
  const gatewayActiveRef = useRef(gatewayActive);
  gatewayActiveRef.current = gatewayActive;
  const gatewayChannelRef = useRef(gatewayChannelId);
  gatewayChannelRef.current = gatewayChannelId;

  const bandChannels = useMemo(
    () => RF_BAND_CHANNELS.filter((c) => c.band === selectedBand),
    [selectedBand]
  );

  const audioInputDevices = useMemo(
    () => audioDevices.filter((d) => d.kind === 'audioinput'),
    [audioDevices]
  );
  const audioOutputDevices = useMemo(
    () => audioDevices.filter((d) => d.kind === 'audiooutput'),
    [audioDevices]
  );

  const refreshDevices = async () => {
    const list = await engine.listAudioDevices();
    setAudioDevices(list);
  };

  useEffect(() => {
    refreshDevices();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Wire callbacks from OfflineRadioEngine
  useEffect(() => {
    engine.setCallbacks(
      (packet) => {
        setRfMessages((prev) => [packet, ...prev].slice(0, 80));
        onArchiveRfPacket(packet);
      },
      (freqMhz, senderCallsign, rssiDbm) => {
        const preset = RF_BAND_CHANNELS.find((c) => c.freqMhz === freqMhz);
        setDetectedSignals((prev) => ({
          ...prev,
          [freqMhz]: {
            freqMhz,
            label: preset?.label || `Frekuensi ${freqMhz}`,
            rssiDbm,
            snrDb: Math.max(4, Math.round(96 + rssiDbm)),
            source: 'Offline Mesh',
            modulation: 'FM / AFSK',
            callsign: senderCallsign,
            lastSeenAt: Date.now(),
            activeNow: true,
          },
        }));
      }
    );
  }, [engine, onArchiveRfPacket]);

  // Wire LAN Gateway RoIP audio bridge (both RX HT -> LAN and LAN -> TX HT)
  useEffect(() => {
    if (!gatewayActive) {
      engine.setRxPcmCallback(null);
      onBindGatewayAudioSink(null);
      return;
    }

    // Forward physical HT audio to LAN channel when squelch opens
    engine.setRxPcmCallback((pcmInt16, sampleRate) => {
      if (!gatewayActiveRef.current || !squelchOpenRef.current) return;
      onForwardHtPcmToLan(gatewayChannelRef.current, pcmInt16, sampleRate);
    });

    // Forward incoming LAN channel audio out to physical HT cable (+ optional serial PTT)
    let txIdleTimer: number | null = null;
    onBindGatewayAudioSink((incomingChannelId, pcmBytes, sampleRate) => {
      if (!gatewayActiveRef.current || incomingChannelId !== gatewayChannelRef.current) return;
      setGatewayLastActivity('tx-to-ht');
      onGatewayStateChange('tx-to-ht');
      engine.setSerialPtt(true).catch(() => {});
      engine.playPcmToHtCable(pcmBytes, sampleRate, voxPreTone).catch(() => {});

      if (txIdleTimer) window.clearTimeout(txIdleTimer);
      txIdleTimer = window.setTimeout(() => {
        engine.setSerialPtt(false).catch(() => {});
        if (gatewayActiveRef.current) {
          setGatewayLastActivity('idle');
          onGatewayStateChange('idle');
        }
      }, 650);
    });

    return () => {
      if (txIdleTimer) window.clearTimeout(txIdleTimer);
      engine.setRxPcmCallback(null);
      onBindGatewayAudioSink(null);
    };
  }, [
    gatewayActive,
    engine,
    voxPreTone,
    onBindGatewayAudioSink,
    onForwardHtPcmToLan,
    onGatewayStateChange,
  ]);

  // Periodic active carrier decay
  useEffect(() => {
    const t = setInterval(() => {
      const now = Date.now();
      setDetectedSignals((prev) => {
        let changed = false;
        const next: Record<string, DetectedRfSignal> = {};
        for (const [k, sig] of Object.entries(prev) as Array<[string, DetectedRfSignal]>) {
          const stillActive = now - sig.lastSeenAt < 4500;
          if (sig.activeNow !== stillActive) changed = true;
          next[k] = { ...sig, activeNow: stillActive };
        }
        return changed ? next : prev;
      });
    }, 1000);
    return () => clearInterval(t);
  }, []);

  // Beacon transmitter loop
  useEffect(() => {
    if (!beaconActive) return;
    engine.broadcastCarrierBeacon(tunedFreqMhz, callsign);
    const t = setInterval(() => {
      engine.broadcastCarrierBeacon(tunedFreqRef.current, callsign);
    }, 1200);
    return () => clearInterval(t);
  }, [beaconActive, tunedFreqMhz, callsign, engine]);

  // Frequency Scanner loop
  useEffect(() => {
    if (!isScanning) return;
    let idx = Math.max(
      0,
      bandChannels.findIndex((c) => c.freqMhz === tunedFreqRef.current)
    );

    const timer = setInterval(() => {
      idx = (idx + 1) % bandChannels.length;
      const nextCh = bandChannels[idx];
      setTunedFreqMhz(nextCh.freqMhz);
      setCustomFreqInput(nextCh.freqMhz);

      if (serialConnected) {
        engine.tuneSerialFrequency(nextCh.freqMhz, serialProtocol);
      }

      const known = detectedSignals[nextCh.freqMhz];
      if (known && known.activeNow) {
        setIsScanning(false);
      }
    }, scanSpeedMs);

    return () => clearInterval(timer);
  }, [isScanning, bandChannels, scanSpeedMs, serialConnected, serialProtocol, engine, detectedSignals]);

  // Live Web Audio RF Spectrum Renderer & Carrier Detector
  useEffect(() => {
    let rafId = 0;
    let lastMeasure = 0;
    let prevSquelchOpen = false;

    const draw = (now: number) => {
      const canvas = canvasRef.current;
      const sample = engine.sampleAudioSpectrum();

      if (now - lastMeasure > 110 && rfMonitorMic) {
        lastMeasure = now;
        setLiveDbFs(sample.dbFs);
        setLivePeakHz(sample.peakHz);

        const open = sample.dbFs > squelchDb;
        squelchOpenRef.current = open;

        if (gatewayActiveRef.current && open !== prevSquelchOpen) {
          prevSquelchOpen = open;
          const nextGwState = open ? 'rx-from-ht' : 'idle';
          setGatewayLastActivity(nextGwState);
          onGatewayStateChange(nextGwState);
        }

        if (open) {
          const freq = tunedFreqRef.current;
          const preset = RF_BAND_CHANNELS.find((c) => c.freqMhz === freq);
          setDetectedSignals((prev) => ({
            ...prev,
            [freq]: {
              freqMhz: freq,
              label: preset?.label || `RF ${freq}`,
              rssiDbm: sample.dbFs,
              snrDb: Math.max(2, sample.dbFs - squelchDb),
              source: gatewayActiveRef.current ? 'Gateway HT' : 'RF Audio/Mic',
              modulation: sample.peakHz > 0 ? `FM (${sample.peakHz} Hz)` : 'FM Carrier',
              callsign: 'Audio HT Masuk',
              lastSeenAt: Date.now(),
              activeNow: true,
            },
          }));
          if (isScanning) {
            setIsScanning(false);
          }
        }
      }

      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          ctx.clearRect(0, 0, w, h);
          const isDark = document.documentElement.classList.contains('dark');

          ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.12)' : 'rgba(100,116,139,0.15)';
          ctx.lineWidth = 1;
          for (let y = 1; y < 4; y++) {
            ctx.beginPath();
            ctx.moveTo(0, (h / 4) * y);
            ctx.lineTo(w, (h / 4) * y);
            ctx.stroke();
          }

          const bins = sample.bins;
          const count = 64;
          const step = bins.length > 0 ? Math.max(1, Math.floor(bins.length / 2 / count)) : 1;
          const barW = Math.max(2, (w - (count - 1) * 2) / count);

          for (let i = 0; i < count; i++) {
            const val = bins.length > 0 ? bins[Math.min(i * step, bins.length - 1)] / 255 : 0;
            const barH = Math.max(2, val * (h - 8));
            const x = i * (barW + 2);
            const y = h - barH;
            const open = sample.dbFs > squelchDb;

            ctx.fillStyle = open
              ? '#f59e0b'
              : isDark
              ? 'rgba(56,189,248,0.45)'
              : 'rgba(14,165,233,0.5)';
            ctx.fillRect(x, y, barW, barH);
          }
        }
      }
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [engine, rfMonitorMic, squelchDb, isScanning, onGatewayStateChange]);

  useEffect(() => {
    return () => {
      if (gatewayActiveRef.current) {
        onUnregisterGateway();
      }
      engine.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleToggleMicMonitor = async () => {
    setMicError(null);
    if (rfMonitorMic) {
      engine.stopAudioRfMonitor();
      setRfMonitorMic(false);
      squelchOpenRef.current = false;
      setLiveDbFs(-96);
      setLivePeakHz(0);
    } else {
      try {
        await engine.startAudioRfMonitor({
          inputDeviceId: selectedInputId || undefined,
          passthroughSpeaker: speakerPassthrough,
        });
        setRfMonitorMic(true);
        await refreshDevices();
      } catch (err) {
        setMicError(
          err instanceof Error
            ? `Gagal mengaktifkan input audio HT: ${err.message}`
            : 'Izin mikrofon / audio interface ditolak.'
        );
      }
    }
  };

  const handleStartCablePtt = async () => {
    setMicError(null);
    try {
      await engine.startHtCablePtt({ voxPreTone, preToneMs: voxPreToneMs });
      setHtCablePttActive(true);
    } catch (err) {
      setMicError(
        err instanceof Error ? `Gagal memulai PTT kabel HT: ${err.message}` : 'Gagal akses mikrofon.'
      );
    }
  };

  const handleStopCablePtt = async () => {
    await engine.stopHtCablePtt();
    setHtCablePttActive(false);
  };

  const handleConnectSerial = async () => {
    if (serialConnected) {
      await engine.disconnectSerialRadio();
      setSerialConnected(false);
      setSerialPttLocked(false);
      setSerialStatusText(null);
      return;
    }
    const ok = await engine.connectSerialRadio(serialBaud, (line) => {
      setSerialStatusText(line);
      const packet: OfflineRfMessage = {
        id: `ser-${Date.now()}`,
        freqMhz: tunedFreqRef.current,
        senderCallsign: 'Radio Serial USB',
        kind: 'serial',
        content: line,
        rssiDbm: -52,
        timestamp: Date.now(),
      };
      setRfMessages((prev) => [packet, ...prev].slice(0, 80));
      onArchiveRfPacket(packet);
    });
    if (ok) {
      setSerialConnected(true);
      setSerialStatusText(`Terhubung pada ${tunedFreqMhz} MHz (${serialBaud} bps)`);
      await engine.tuneSerialFrequency(tunedFreqMhz, serialProtocol);
    } else {
      setSerialStatusText('Port serial tidak dipilih atau Web Serial tidak didukung browser ini.');
    }
  };

  const handleToggleSerialPtt = async () => {
    const next = !serialPttLocked;
    setSerialPttLocked(next);
    await engine.setSerialPtt(next);
    setSerialStatusText(next ? 'PTT Hardware Aktif (RTS/DTR HIGH)' : 'PTT Hardware Dilepas (RX)');
  };

  const handleConnectBluetooth = async () => {
    if (btConnected) {
      engine.disconnectBluetoothTnc();
      setBtConnected(false);
      setBtDeviceName(null);
      return;
    }
    const res = await engine.connectBluetoothTnc(
      (line) => {
        const packet: OfflineRfMessage = {
          id: `ble-${Date.now()}`,
          freqMhz: tunedFreqRef.current,
          senderCallsign: btDeviceName || 'Bluetooth TNC',
          kind: 'bluetooth',
          content: line,
          rssiDbm: -54,
          timestamp: Date.now(),
        };
        setRfMessages((prev) => [packet, ...prev].slice(0, 80));
        onArchiveRfPacket(packet);
      },
      () => {
        setBtConnected(false);
        setBtDeviceName(null);
      }
    );
    if (res.ok) {
      setBtConnected(true);
      setBtDeviceName(res.deviceName || 'BLE TNC');
    } else {
      setSerialStatusText('Koneksi Bluetooth BLE dibatalkan atau tidak didukung perangkat ini.');
    }
  };

  const handleToggleGatewayHost = async () => {
    if (!wsConnected) {
      setMicError('Gateway LAN memerlukan koneksi ke server lokal SuaraLoka.');
      return;
    }
    if (gatewayActive) {
      setGatewayActive(false);
      onUnregisterGateway();
      setGatewayLastActivity('idle');
      return;
    }

    setMicError(null);
    if (!rfMonitorMic) {
      try {
        await engine.startAudioRfMonitor({
          inputDeviceId: selectedInputId || undefined,
          passthroughSpeaker: speakerPassthrough,
        });
        setRfMonitorMic(true);
      } catch (err) {
        setMicError(
          err instanceof Error
            ? `Gateway memerlukan izin audio input HT: ${err.message}`
            : 'Izin mikrofon / line-in ditolak.'
        );
        return;
      }
    }

    onRegisterGateway({
      gatewayName: gatewayName.trim() || `Gateway-${callsign}`,
      channelId: gatewayChannelId,
      frequencyMhz: tunedFreqMhz,
      bridgeMode: gatewayBridgeMode,
    });
    setGatewayActive(true);
  };

  const handleTuneManual = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(customFreqInput);
    if (!Number.isFinite(num) || num < 100 || num > 999) return;
    const formatted = num.toFixed(5);
    setTunedFreqMhz(formatted);
    setIsScanning(false);
    if (serialConnected) {
      engine.tuneSerialFrequency(formatted, serialProtocol);
    }
    if (btConnected) {
      engine.writeBluetoothText(`AT+FREQ=${formatted}\n`);
    }
  };

  const handleSendRfMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!txText.trim()) return;
    const pkt = await engine.transmitFskAcousticAndMesh({
      freqMhz: tunedFreqMhz,
      callsign,
      text: txText.trim(),
      playAcousticFsk,
    });
    setRfMessages((prev) => [pkt, ...prev].slice(0, 80));
    onArchiveRfPacket(pkt);
    setTxText('');
  };

  const activeSignalsList = (Object.values(detectedSignals) as DetectedRfSignal[]).sort(
    (a, b) => Number(b.activeNow) - Number(a.activeNow) || b.lastSeenAt - a.lastSeenAt
  );

  const squelchOpen = rfMonitorMic && liveDbFs > squelchDb;

  const methodTabs: Array<{
    id: HtConnectionMethod;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'audio-vox', label: '1. Kabel Audio / VOX', icon: Cable },
    { id: 'usb-bluetooth', label: '2. USB / Bluetooth', icon: Usb },
    { id: 'lan-gateway', label: '3. Gateway LAN (RoIP)', icon: Network },
  ];

  return (
    <div className="max-w-6xl mx-auto w-full p-4 sm:p-6 space-y-5">
      {/* Header & Pemilih Metode Koneksi HT Fisik */}
      <div className="p-4 sm:p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg border border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 flex items-center justify-center shrink-0">
              <Waves className="w-5 h-5 text-amber-600 dark:text-amber-400" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  Integrasi HT Fisik & Pemindai Frekuensi RF
                </h1>
                <span className="text-slate-400" aria-hidden="true">
                  ·
                </span>
                <span className="font-medium text-emerald-700 dark:text-emerald-400">
                  {isOffline ? 'Mode Offline Aktif' : 'Siap Offline & Gateway LAN'}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Pilih salah satu dari 3 metode penghubung HT fisik (Kabel Audio VOX, USB Serial/Bluetooth TNC, atau Gateway LAN RoIP).
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleToggleMicMonitor}
            className={`inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              rfMonitorMic
                ? 'border-emerald-500 bg-emerald-50 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {rfMonitorMic ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
            <span>{rfMonitorMic ? 'Detektor Audio HT Aktif' : 'Aktifkan Detektor Audio'}</span>
          </button>
        </div>

        {/* Segmented Control: Pilih Metode 1, 2, atau 3 */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
          {methodTabs.map((m) => {
            const Icon = m.icon;
            const active = htMethod === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setHtMethod(m.id)}
                className={`inline-flex items-center justify-center gap-2 min-h-[40px] px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>

        {/* Panel Konfigurasi Metode Terpilih */}
        {htMethod === 'audio-vox' && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
            <div className="md:col-span-4 space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Input Audio dari HT (Mic / Line-In)
                </label>
                <button
                  type="button"
                  onClick={refreshDevices}
                  className="text-[11px] text-amber-700 dark:text-amber-400 hover:underline inline-flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Muat Ulang</span>
                </button>
              </div>
              <select
                value={selectedInputId}
                onChange={(e) => setSelectedInputId(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200"
              >
                <option value="">Perangkat Input Bawaan</option>
                {audioInputDevices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-4 space-y-1">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Output Audio ke HT (Speaker / USB Soundcard)
              </label>
              <select
                value={selectedOutputId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedOutputId(id);
                  engine.setOutputDevice(id);
                }}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200"
              >
                <option value="">Perangkat Output Bawaan</option>
                {audioOutputDevices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col gap-1 text-[11px] text-slate-600 dark:text-slate-300">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={speakerPassthrough}
                    onChange={(e) => {
                      setSpeakerPassthrough(e.target.checked);
                      engine.setSpeakerPassthrough(e.target.checked);
                    }}
                    className="accent-amber-600 rounded"
                  />
                  <span>Pantau Suara HT ke Speaker</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={voxPreTone}
                    onChange={(e) => setVoxPreTone(e.target.checked)}
                    className="accent-amber-600 rounded"
                  />
                  <span>Nada Buka VOX ({voxPreToneMs} ms)</span>
                </label>
              </div>

              <button
                type="button"
                onMouseDown={handleStartCablePtt}
                onMouseUp={handleStopCablePtt}
                onMouseLeave={handleStopCablePtt}
                onTouchStart={(e) => {
                  e.preventDefault();
                  handleStartCablePtt();
                }}
                onTouchEnd={(e) => {
                  e.preventDefault();
                  handleStopCablePtt();
                }}
                className={`inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 text-xs font-semibold rounded-lg transition-colors select-none whitespace-nowrap ${
                  htCablePttActive
                    ? 'bg-rose-600 text-white'
                    : 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950 hover:opacity-90'
                }`}
              >
                <Mic className="w-4 h-4" />
                <span>{htCablePttActive ? 'Memancar ke HT (VOX)...' : 'Tahan Bicara ke HT'}</span>
              </button>
            </div>
          </div>
        )}

        {htMethod === 'usb-bluetooth' && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-3">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Baud Rate Serial
                </label>
                <select
                  value={serialBaud}
                  onChange={(e) => setSerialBaud(Number(e.target.value))}
                  disabled={serialConnected}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                >
                  <option value={9600}>9600 bps</option>
                  <option value={19200}>19200 bps</option>
                  <option value={38400}>38400 bps</option>
                  <option value={115200}>115200 bps</option>
                </select>
              </div>

              <div className="md:col-span-3">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Protokol Modul RF
                </label>
                <select
                  value={serialProtocol}
                  onChange={(e) => setSerialProtocol(e.target.value as 'at' | 'sa818')}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                >
                  <option value="at">Standar AT+FREQ / TNC</option>
                  <option value="sa818">SA818 / DRA818 UHF-VHF</option>
                </select>
              </div>

              <div className="md:col-span-6 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleConnectSerial}
                  className={`inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                    serialConnected
                      ? 'border-sky-500 bg-sky-50 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300'
                      : 'border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Usb className="w-3.5 h-3.5" />
                  <span>{serialConnected ? 'Putus Serial USB' : 'Hubungkan Serial USB'}</span>
                </button>

                {serialConnected && (
                  <button
                    type="button"
                    onClick={handleToggleSerialPtt}
                    className={`inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                      serialPttLocked
                        ? 'bg-rose-600 text-white'
                        : 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                    }`}
                  >
                    <Radio className="w-3.5 h-3.5" />
                    <span>{serialPttLocked ? 'Lepas PTT (RTS)' : 'Kunci PTT Hardware'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleConnectBluetooth}
                  className={`inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                    btConnected
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-800 dark:bg-indigo-500/15 dark:text-indigo-300'
                      : 'border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Bluetooth className="w-3.5 h-3.5" />
                  <span>
                    {btConnected
                      ? `Putus BLE (${btDeviceName || 'TNC'})`
                      : 'Hubungkan Bluetooth BLE'}
                  </span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span>
                Web Serial mendukung kontrol pin RTS/DTR untuk PTT optocoupler & modul SA818/DRA818.
                {!engine.isSerialSupported() && ' (Browser ini tidak mendukung Web Serial; gunakan Chrome Desktop/OTG atau Mode Gateway LAN).'}
              </span>
              {btConnected && <span>BLE Aktif: {btDeviceName}</span>}
            </div>
          </div>
        )}

        {htMethod === 'lan-gateway' && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-3">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Nama Stasiun Gateway
                </label>
                <input
                  type="text"
                  value={gatewayName}
                  onChange={(e) => setGatewayName(e.target.value)}
                  disabled={gatewayActive}
                  maxLength={40}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="md:col-span-4">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Jembatankan ke Kanal SuaraLoka
                </label>
                <select
                  value={gatewayChannelId}
                  onChange={(e) => setGatewayChannelId(e.target.value)}
                  disabled={gatewayActive}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                >
                  {channels.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      {ch.name} ({ch.frequencyMhz} MHz)
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Interface HT
                </label>
                <select
                  value={gatewayBridgeMode}
                  onChange={(e) =>
                    setGatewayBridgeMode(e.target.value as HtGatewayNode['bridgeMode'])
                  }
                  disabled={gatewayActive}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                >
                  <option value="audio-vox">Kabel Audio + VOX</option>
                  <option value="usb-serial">USB Serial RTS</option>
                  <option value="hybrid">Hybrid Audio + Serial</option>
                </select>
              </div>

              <div className="md:col-span-3 flex justify-end">
                <button
                  type="button"
                  onClick={handleToggleGatewayHost}
                  disabled={!wsConnected && !gatewayActive}
                  className={`w-full inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap disabled:opacity-40 ${
                    gatewayActive
                      ? 'bg-rose-600 text-white hover:bg-rose-700'
                      : 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950 hover:opacity-90'
                  }`}
                >
                  <Network className="w-3.5 h-3.5" />
                  <span>{gatewayActive ? 'Hentikan Host Gateway' : 'Aktifkan Host Gateway'}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
              <span>
                Status Jembatan:{' '}
                <strong className="font-semibold">
                  {!gatewayActive
                    ? 'Tidak Aktif (Siap dijadikan Host atau Klien)'
                    : gatewayLastActivity === 'rx-from-ht'
                    ? 'Menerima Suara dari HT Fisik -> LAN'
                    : gatewayLastActivity === 'tx-to-ht'
                    ? 'Meneruskan Suara dari LAN -> HT Fisik'
                    : `Aktif Siaga (${tunedFreqMhz} MHz <-> Kanal LAN)`}
                </strong>
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Gateway aktif di LAN: {htGateways.length} node
              </span>
            </div>

            {htGateways.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {htGateways.map((gw) => (
                  <div
                    key={gw.id}
                    className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {gw.gatewayName} · {gw.frequencyMhz} MHz
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        Kanal: {gw.channelName} ·{' '}
                        {gw.htState === 'rx-from-ht'
                          ? 'HT RX -> LAN'
                          : gw.htState === 'tx-to-ht'
                          ? 'LAN TX -> HT'
                          : 'Siaga'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onJoinGatewayChannel(gw.channelId)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-md bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950 whitespace-nowrap shrink-0"
                    >
                      <span>Gabung</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {micError && (
        <div className="px-4 py-2.5 rounded-lg border border-rose-200 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300">
          {micError}
        </div>
      )}

      {serialStatusText && (
        <div className="px-4 py-2 rounded-lg border border-sky-200 dark:border-sky-500/30 bg-sky-50/70 dark:bg-sky-500/10 text-xs font-mono text-sky-800 dark:text-sky-300">
          Perangkat Keras RF: {serialStatusText}
        </div>
      )}

      {/* Tuner Frekuensi & Spektrum Real-Time */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 p-4 sm:p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Frekuensi Terpilih</div>
              <div className="text-2xl sm:text-3xl font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                {tunedFreqMhz}{' '}
                <span className="text-xs font-normal text-slate-400 uppercase">MHz</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setIsScanning((v) => !v)}
                className={`inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  isScanning
                    ? 'bg-rose-600 text-white hover:bg-rose-700'
                    : 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950 hover:opacity-90'
                }`}
              >
                {isScanning ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{isScanning ? 'Hentikan Pindai' : 'Pindai Frekuensi'}</span>
              </button>

              <button
                type="button"
                onClick={() => setBeaconActive((v) => !v)}
                className={`inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  beaconActive
                    ? 'border-amber-500 bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
                title="Pancarkan sinyal pembawa offline agar pemindai lain dapat mendeteksi frekuensi ini"
              >
                <Radio className="w-3.5 h-3.5" />
                <span>{beaconActive ? 'Beacon Aktif' : 'Pancarkan Beacon'}</span>
              </button>
            </div>
          </div>

          {/* Live Spectrum Analyzer */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              <span>
                Squelch: {squelchOpen ? 'TERBUKA (Sinyal Masuk)' : 'Tertutup'} · {liveDbFs} dBFS
              </span>
              <span>Puncak Audio: {livePeakHz > 0 ? `${livePeakHz} Hz` : '-'}</span>
            </div>
            <canvas
              ref={canvasRef}
              width={640}
              height={88}
              className="w-full h-[88px] rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
            />
          </div>

          {/* Kontrol Band, Manual Frequency & Squelch */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Pita Frekuensi Radio
              </label>
              <div className="flex items-center gap-1 p-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                {[
                  { id: 'pmr446' as RfBandId, label: 'PMR446' },
                  { id: 'ism433' as RfBandId, label: 'ISM 433' },
                  { id: 'vhf144' as RfBandId, label: 'VHF 144' },
                ].map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setSelectedBand(b.id)}
                    className={`flex-1 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                      selectedBand === b.id
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={handleTuneManual}>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Setel Frekuensi Manual (MHz)
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={customFreqInput}
                  onChange={(e) => setCustomFreqInput(e.target.value)}
                  className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  Tala
                </button>
              </div>
            </form>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="flex items-center gap-2">
              <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
                Ambang Squelch:
              </span>
              <input
                type="range"
                min={-75}
                max={-15}
                value={squelchDb}
                onChange={(e) => setSquelchDb(Number(e.target.value))}
                className="flex-1 accent-amber-600"
              />
              <span className="font-mono tabular-nums w-14 text-right text-slate-700 dark:text-slate-200">
                {squelchDb} dB
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Kecepatan Pindai:</span>
              <select
                value={scanSpeedMs}
                onChange={(e) => setScanSpeedMs(Number(e.target.value))}
                className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200"
              >
                <option value={130}>Cepat (130 ms)</option>
                <option value={220}>Normal (220 ms)</option>
                <option value={450}>Teliti (450 ms)</option>
              </select>
            </div>
          </div>

          {/* Grid Saluran Band Terpilih */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
              Daftar Kanal Pita {selectedBand.toUpperCase()}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {bandChannels.map((ch) => {
                const isTuned = ch.freqMhz === tunedFreqMhz;
                const sig = detectedSignals[ch.freqMhz];
                return (
                  <button
                    key={ch.freqMhz}
                    type="button"
                    onClick={() => {
                      setTunedFreqMhz(ch.freqMhz);
                      setCustomFreqInput(ch.freqMhz);
                      setIsScanning(false);
                      if (serialConnected) {
                        engine.tuneSerialFrequency(ch.freqMhz, serialProtocol);
                      }
                    }}
                    className={`p-2 rounded-lg border text-left transition-colors ${
                      isTuned
                        ? 'border-amber-500 bg-amber-50/70 dark:bg-amber-500/15'
                        : sig?.activeNow
                        ? 'border-emerald-400 dark:border-emerald-500/60 bg-emerald-50/50 dark:bg-emerald-500/10'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-200 truncate">
                        {ch.label}
                      </span>
                      {sig?.activeNow && (
                        <Signal className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      )}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                      {ch.freqMhz}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Kolom Kanan: Frekuensi Aktif Terdeteksi + Interaksi RF */}
        <div className="lg:col-span-5 flex flex-col gap-5">
          {/* Frekuensi Aktif Terdeteksi */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <Search className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Frekuensi Aktif Terdeteksi ({activeSignalsList.length})
                </h2>
              </div>
              <WifiOff className="w-3.5 h-3.5 text-slate-400" />
            </div>

            {activeSignalsList.length === 0 ? (
              <div className="p-4 rounded-lg border border-dashed border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
                Belum ada frekuensi aktif terdeteksi. Jalankan <strong>Pindai Frekuensi</strong>, aktifkan <strong>Detektor Audio</strong>, atau pancarkan <strong>Beacon</strong>.
              </div>
            ) : (
              <div className="space-y-2 max-h-52 overflow-y-auto">
                {activeSignalsList.map((sig) => (
                  <div
                    key={sig.freqMhz}
                    className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs">
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                          {sig.freqMhz} MHz
                        </span>
                        <span className="text-slate-400">·</span>
                        <span
                          className={
                            sig.activeNow
                              ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                              : 'text-slate-500 dark:text-slate-400'
                          }
                        >
                          {sig.activeNow ? 'Aktif' : 'Terakhir Terdeteksi'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate font-mono tabular-nums">
                        {sig.callsign || sig.label} · {sig.rssiDbm} dBm · {sig.source}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setTunedFreqMhz(sig.freqMhz);
                        setCustomFreqInput(sig.freqMhz);
                        setIsScanning(false);
                      }}
                      className="px-2.5 py-1.5 text-xs font-semibold rounded-md bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950 whitespace-nowrap shrink-0"
                    >
                      Interaksi
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Interaksi & Kirim Paket FSK / Pesan RF pada Frekuensi Terpilih */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex-1 flex flex-col">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Interaksi Frekuensi {tunedFreqMhz} MHz
              </h2>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={playAcousticFsk}
                  onChange={(e) => setPlayAcousticFsk(e.target.checked)}
                  className="accent-amber-600 rounded"
                />
                <Volume2 className="w-3.5 h-3.5" />
                <span>Nada AFSK</span>
              </label>
            </div>

            <div className="flex-1 min-h-[140px] max-h-56 overflow-y-auto space-y-2 mb-3">
              {rfMessages.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                  Belum ada pertukaran sinyal pada frekuensi ini.
                </p>
              ) : (
                rfMessages.map((m) => (
                  <div
                    key={m.id}
                    className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60"
                  >
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mb-0.5">
                      <span className="font-sans font-semibold text-slate-800 dark:text-slate-200">
                        {m.senderCallsign} · {m.freqMhz} MHz
                      </span>
                      <span>
                        {new Date(m.timestamp).toLocaleTimeString('id-ID', {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </span>
                    </div>
                    <p className="text-xs text-slate-700 dark:text-slate-200">{m.content}</p>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handleSendRfMessage} className="flex items-center gap-2">
              <input
                type="text"
                value={txText}
                onChange={(e) => setTxText(e.target.value)}
                placeholder={`Kirim paket RF ke ${tunedFreqMhz} MHz...`}
                className="flex-1 min-w-0 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
              <button
                type="submit"
                disabled={!txText.trim()}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950 disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Pancarkan</span>
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};
