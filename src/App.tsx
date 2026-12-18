import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Moon,
  Sun,
  Clock,
  PhoneIncoming,
  X,
  Check,
  Radio,
  Headphones,
  CalendarClock,
  Database,
  Info,
  Waves,
  RefreshCw,
  LogOut,
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import type {
  AudioPanMode,
  Channel,
  ChannelMember,
  DispatchMessage,
  HtGatewayNode,
  MemberStatus,
  ScheduledCall,
  SplitChannelConfig,
  ThemeMode,
  UdpTelemetry,
} from './types/comms';
import { WalkieAudioEngine } from './lib/audioEngine';
import {
  decryptAudioFrame,
  decryptText,
  deriveGroupKey,
  encryptAudioFrame,
  encryptText,
} from './lib/crypto';
import { indexArchiveEntry, initArchiveIndex, rebuildLocalIndex } from './lib/localArchiveIndex';
import {
  getNotificationPermission,
  registerNotificationWorker,
  requestNotificationPermission,
  sendPushNotification,
  type PushPermissionState,
} from './lib/notifications';
import { ChannelSidebar } from './components/ChannelSidebar';
import { TransceiverStage } from './components/TransceiverStage';
import { AudioSplitterPanel } from './components/AudioSplitterPanel';
import { CallSchedulerView } from './components/CallSchedulerView';
import { ArchiveSearchView } from './components/ArchiveSearchView';
import { AppInfoView } from './components/AppInfoView';
import { OfflineRadioView } from './components/OfflineRadioView';
import { ThemeScheduleModal } from './components/ThemeSchedulePanel';
import { CreateChannelModal } from './components/CreateChannelModal';

type ActiveTab = 'console' | 'splitter' | 'radio' | 'scheduler' | 'archive' | 'info';

const OFFLINE_FALLBACK_CHANNELS: Channel[] = [
  {
    id: 'ch-umum',
    name: 'Kanal Umum LAN',
    frequencyMhz: '446.00625',
    description: 'Komunikasi terbuka seluruh perangkat di jaringan lokal',
    isEncrypted: false,
    createdBy: 'Sistem',
    createdAt: Date.now(),
    udpPortOffset: 0,
  },
];

interface DerivedKeyInfo {
  key: CryptoKey;
  fingerprint: string;
}

function safeGetStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Abaikan jika penyimpanan lokal dibatasi
  }
}

function evaluateIsNight(hour: number, startHour: number, endHour: number): boolean {
  if (startHour === endHour) return false;
  if (startHour > endHour) {
    return hour >= startHour || hour < endHour;
  }
  return hour >= startHour && hour < endHour;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('console');
  const [isOffline, setIsOffline] = useState<boolean>(() => !navigator.onLine);
  const [wsConnected, setWsConnected] = useState(false);
  const [selfId, setSelfId] = useState<string | null>(null);
  const [channels, setChannels] = useState<Channel[]>(OFFLINE_FALLBACK_CHANNELS);
  const [members, setMembers] = useState<ChannelMember[]>([]);
  const [messages, setMessages] = useState<DispatchMessage[]>([]);
  const [scheduledCalls, setScheduledCalls] = useState<ScheduledCall[]>([]);
  const [htGateways, setHtGateways] = useState<HtGatewayNode[]>([]);
  const [activeChannelId, setActiveChannelId] = useState<string>('ch-umum');
  const gatewayAudioHandlerRef = useRef<
    ((channelId: string, pcmBytes: Uint8Array, sampleRate: number) => void) | null
  >(null);

  // Split Audio Mixer state
  const [splitConfigs, setSplitConfigs] = useState<SplitChannelConfig[]>([
    { channelId: 'ch-umum', volume: 0.9, pan: 0, muted: false, solo: false },
  ]);

  // Real UDP telemetry
  const [udpTelemetry, setUdpTelemetry] = useState<UdpTelemetry>({
    boundPort: 41234,
    multicastGroup: '239.255.42.99',
    localLanIps: [],
    packetsSent: 0,
    packetsReceived: 0,
    bytesTransferred: 0,
    lastUdpRttMs: null,
    transportMode: 'UDP4 + WebSocket Binary',
  });
  const [lanUrls, setLanUrls] = useState<string[]>([]);

  // Encryption keys held exclusively in client memory
  const channelKeysRef = useRef<Map<string, DerivedKeyInfo>>(new Map());
  const [unlockedVersion, setUnlockedVersion] = useState(0);
  const [decryptedCache, setDecryptedCache] = useState<Record<string, string>>({});

  // Audio & PTT state
  const audioEngineRef = useRef<WalkieAudioEngine | null>(null);
  if (!audioEngineRef.current) {
    audioEngineRef.current = new WalkieAudioEngine();
  }
  const audioEngine = audioEngineRef.current;

  const [isTransmitting, setIsTransmitting] = useState(false);
  const [txElapsedMs, setTxElapsedMs] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);
  const [loopback, setLoopback] = useState(false);
  const [rogerBeep, setRogerBeep] = useState(true);
  const txStartTimeRef = useRef<number>(0);
  const txSeqRef = useRef<number>(0);
  const isTxRef = useRef(false);

  // Notifications & Ringing Call state
  const [pushPermission, setPushPermission] = useState<PushPermissionState>(() =>
    getNotificationPermission()
  );
  const [ringingCall, setRingingCall] = useState<ScheduledCall | null>(null);

  // Local IndexedDB Archive version counter
  const [archiveVersion, setArchiveVersion] = useState(0);

  // Modals & Pull-to-Refresh
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showThemeModal, setShowThemeModal] = useState(false);
  const [showExitModal, setShowExitModal] = useState(false);
  const [appExited, setAppExited] = useState(false);

  const [pullDistance, setPullDistance] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const touchStartYRef = useRef<number | null>(null);
  const pullEligibleRef = useRef<boolean>(false);
  const mainContainerRef = useRef<HTMLElement | null>(null);

  // Automatic Local-Time Dark Mode
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    const saved = safeGetStorage('suaraloka_theme_mode');
    return saved === 'light' || saved === 'dark' || saved === 'auto' ? saved : 'auto';
  });
  const [darkStartHour, setDarkStartHour] = useState<number>(() =>
    Number(safeGetStorage('suaraloka_dark_start') || 18)
  );
  const [darkEndHour, setDarkEndHour] = useState<number>(() =>
    Number(safeGetStorage('suaraloka_dark_end') || 6)
  );
  const [resolvedDark, setResolvedDark] = useState<boolean>(() =>
    document.documentElement.classList.contains('dark')
  );

  // WebSocket ref
  const wsRef = useRef<WebSocket | null>(null);
  const activeChannelIdRef = useRef(activeChannelId);
  activeChannelIdRef.current = activeChannelId;
  const channelsRef = useRef(channels);
  channelsRef.current = channels;
  const selfIdRef = useRef(selfId);
  selfIdRef.current = selfId;

  // Apply Dark Mode based on local time or manual override
  useEffect(() => {
    const applyTheme = () => {
      const hour = new Date().getHours();
      const isNight = evaluateIsNight(hour, darkStartHour, darkEndHour);
      const shouldDark = themeMode === 'dark' || (themeMode === 'auto' && isNight);
      setResolvedDark(shouldDark);
      if (shouldDark) {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
    };

    applyTheme();
    safeSetStorage('suaraloka_theme_mode', themeMode);
    safeSetStorage('suaraloka_dark_start', String(darkStartHour));
    safeSetStorage('suaraloka_dark_end', String(darkEndHour));

    const timer = setInterval(applyTheme, 30000);
    return () => clearInterval(timer);
  }, [themeMode, darkStartHour, darkEndHour]);

  // Initialize Local IndexedDB Archive + Service Worker + LAN Info
  useEffect(() => {
    initArchiveIndex().then(() => setArchiveVersion((v) => v + 1));
    registerNotificationWorker();

    fetch('/api/network-info')
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data.lanUrls)) setLanUrls(data.lanUrls);
        if (data.udp) setUdpTelemetry(data.udp);
        if (Array.isArray(data.htGateways)) setHtGateways(data.htGateways);
      })
      .catch(() => {});

    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const handleSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'NOTIFICATION_JOIN_CHANNEL' && event.data.channelId) {
        setActiveChannelId(event.data.channelId);
        setActiveTab('console');
      }
    };
    navigator.serviceWorker?.addEventListener('message', handleSwMessage);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      navigator.serviceWorker?.removeEventListener('message', handleSwMessage);
    };
  }, []);

  // Sync audio splitter config to Web Audio Engine
  useEffect(() => {
    audioEngine.updateSplitConfigs(splitConfigs);
  }, [splitConfigs, audioEngine]);

  const sendWsJson = useCallback((payload: unknown) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  // Index a message into local IndexedDB archive
  const archiveMessageLocally = useCallback(
    async (msg: DispatchMessage, plainOverride?: string) => {
      const ch = channelsRef.current.find((c) => c.id === msg.channelId);
      const text = plainOverride ?? msg.content;
      if (!text && msg.encryptedPayload) return; // Jangan indeks ciphertext mentah
      await indexArchiveEntry({
        id: msg.id,
        channelId: msg.channelId,
        channelName: ch?.name || msg.channelId,
        senderCallsign: msg.senderCallsign,
        kind: msg.kind,
        text,
        isEncrypted: Boolean(msg.encryptedPayload || ch?.isEncrypted),
        durationMs: msg.durationMs,
        udpSeq: msg.udpSeq,
        timestamp: msg.timestamp,
      });
      setArchiveVersion((v) => v + 1);
    },
    []
  );

  // Decrypt any encrypted messages whenever keys change or new messages arrive
  useEffect(() => {
    let cancelled = false;
    const runDecrypt = async () => {
      const updates: Record<string, string> = {};
      for (const msg of messages) {
        if (!msg.encryptedPayload) continue;
        if (decryptedCache[msg.id] !== undefined) continue;
        const keyInfo = channelKeysRef.current.get(msg.channelId);
        if (!keyInfo) continue;
        const plain = await decryptText(keyInfo.key, msg.encryptedPayload);
        if (plain !== null && !cancelled) {
          updates[msg.id] = plain;
          archiveMessageLocally(msg, plain);
        }
      }
      if (!cancelled && Object.keys(updates).length > 0) {
        setDecryptedCache((prev) => ({ ...prev, ...updates }));
      }
    };
    runDecrypt();
    return () => {
      cancelled = true;
    };
  }, [messages, unlockedVersion, decryptedCache, archiveMessageLocally]);

  // WebSocket Connection + Real-time Binary Audio Relay
  useEffect(() => {
    let unmounted = false;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (unmounted) return;
      let ws: WebSocket;
      try {
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      } catch {
        setWsConnected(false);
        return;
      }
      ws.binaryType = 'arraybuffer';
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        const savedCallsign = safeGetStorage('suaraloka_callsign');
        if (savedCallsign) {
          ws.send(JSON.stringify({ type: 'member:update', callsign: savedCallsign }));
        }
      };

      ws.onerror = () => {
        setWsConnected(false);
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!unmounted) {
          reconnectTimer = window.setTimeout(connect, 2500);
        }
      };

      ws.onmessage = async (ev) => {
        // Binary audio datagram received from server UDP4 relay
        if (ev.data instanceof ArrayBuffer) {
          const buf = new Uint8Array(ev.data);
          if (buf.length < 4 || buf[0] !== 0x01) return;
          const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
          const metaLen = view.getUint16(1, false);
          if (metaLen <= 0 || 3 + metaLen >= buf.length) return;

          try {
            const metaStr = new TextDecoder().decode(buf.subarray(3, 3 + metaLen));
            const meta = JSON.parse(metaStr) as {
              channelId: string;
              senderId: string;
              sampleRate: number;
              encrypted: boolean;
              iv?: string;
              udpLatencyMs?: number;
            };
            let audioBytes: Uint8Array = buf.subarray(3 + metaLen);

            if (meta.encrypted) {
              const keyInfo = channelKeysRef.current.get(meta.channelId);
              if (!keyInfo || !meta.iv) return; // Tidak memiliki kunci kanal -> abaikan paket terenkripsi
              const decrypted = await decryptAudioFrame(keyInfo.key, meta.iv, audioBytes);
              if (!decrypted) return;
              audioBytes = decrypted;
            }

            audioEngine.playIncomingPcm(meta.channelId, audioBytes, meta.sampleRate);
            gatewayAudioHandlerRef.current?.(meta.channelId, audioBytes, meta.sampleRate);
          } catch {
            // Abaikan frame audio tidak valid
          }
          return;
        }

        // JSON Control Messages
        try {
          const data = JSON.parse(String(ev.data)) as Record<string, unknown>;
          const type = data.type;

          if (type === 'init') {
            setSelfId(String(data.selfId));
            const initChannels = (data.channels as Channel[]) || [];
            setChannels(initChannels);
            setMembers((data.members as ChannelMember[]) || []);
            const initMsgs = (data.messages as DispatchMessage[]) || [];
            setMessages(initMsgs);
            setScheduledCalls((data.scheduledCalls as ScheduledCall[]) || []);
            if (Array.isArray(data.htGateways)) {
              setHtGateways(data.htGateways as HtGatewayNode[]);
            }
            if (data.udpTelemetry) {
              setUdpTelemetry(data.udpTelemetry as UdpTelemetry);
            }
            for (const m of initMsgs) {
              if (!m.encryptedPayload) {
                archiveMessageLocally(m);
              }
            }
          } else if (type === 'presence:update') {
            setMembers((data.members as ChannelMember[]) || []);
          } else if (type === 'gateway:update') {
            setHtGateways((data.htGateways as HtGatewayNode[]) || []);
          } else if (type === 'channel:created') {
            const ch = data.channel as Channel;
            setChannels((prev) => (prev.some((c) => c.id === ch.id) ? prev : [...prev, ch]));
          } else if (type === 'message:new') {
            const msg = data.message as DispatchMessage;
            setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev.slice(-199), msg]));
            if (!msg.encryptedPayload) {
              archiveMessageLocally(msg);
            }
          } else if (type === 'call:updated') {
            setScheduledCalls((data.scheduledCalls as ScheduledCall[]) || []);
          } else if (type === 'call:reminder') {
            const call = data.call as ScheduledCall;
            setScheduledCalls((data.scheduledCalls as ScheduledCall[]) || []);
            sendPushNotification({
              title: `Pengingat Panggilan: ${call.title}`,
              body: `Akan dimulai di kanal ${call.channelName} dalam beberapa detik.`,
              channelId: call.channelId,
              callId: call.id,
            });
          } else if (type === 'call:ringing') {
            const call = data.call as ScheduledCall;
            setScheduledCalls((data.scheduledCalls as ScheduledCall[]) || []);
            setRingingCall(call);
            audioEngine.playCallRingtone().catch(() => {});
            sendPushNotification({
              title: `Panggilan Masuk: ${call.title}`,
              body: `${call.organizer} memanggil di kanal ${call.channelName}. Klik untuk bergabung.`,
              channelId: call.channelId,
              callId: call.id,
              urgent: true,
            });
          } else if (type === 'telemetry:update') {
            if (data.udpTelemetry) {
              setUdpTelemetry(data.udpTelemetry as UdpTelemetry);
            }
          }
        } catch {
          // Abaikan JSON tidak valid
        }
      };
    };

    connect();
    return () => {
      unmounted = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [audioEngine, archiveMessageLocally]);

  // PTT Transmit Duration Timer
  useEffect(() => {
    if (!isTransmitting) {
      setTxElapsedMs(0);
      return;
    }
    const timer = setInterval(() => {
      setTxElapsedMs(Date.now() - txStartTimeRef.current);
    }, 100);
    return () => clearInterval(timer);
  }, [isTransmitting]);

  const startTransmit = useCallback(async () => {
    if (isTxRef.current) return;
    const targetCh = channelsRef.current.find((c) => c.id === activeChannelIdRef.current);
    if (targetCh?.isEncrypted && !channelKeysRef.current.has(targetCh.id)) {
      setMicError('Kanal terenkripsi masih terkunci. Masukkan frasa sandi terlebih dahulu.');
      return;
    }

    setMicError(null);
    isTxRef.current = true;
    txStartTimeRef.current = Date.now();
    setIsTransmitting(true);
    sendWsJson({ type: 'member:update', status: 'transmitting' });

    try {
      await audioEngine.startTransmit(async (pcmInt16, sampleRate) => {
        const ws = wsRef.current;
        if (!ws || ws.readyState !== WebSocket.OPEN) return;

        const chId = activeChannelIdRef.current;
        const ch = channelsRef.current.find((c) => c.id === chId);
        const keyInfo = ch?.isEncrypted ? channelKeysRef.current.get(chId) : undefined;

        const rawBytes = new Uint8Array(pcmInt16.buffer, pcmInt16.byteOffset, pcmInt16.byteLength);

        // Optional local loopback monitor so user can test mic + stereo splitter solo
        if (audioEngine.isLoopbackOn()) {
          audioEngine.playIncomingPcm(chId, rawBytes, sampleRate);
        }

        let payloadBytes = rawBytes;
        let encrypted = false;
        let iv: string | undefined;

        if (keyInfo) {
          const enc = await encryptAudioFrame(keyInfo.key, rawBytes);
          payloadBytes = enc.cipherBytes;
          iv = enc.ivBase64;
          encrypted = true;
        }

        txSeqRef.current += 1;
        const metaBuf = new TextEncoder().encode(
          JSON.stringify({
            channelId: chId,
            seq: txSeqRef.current,
            sentAt: Date.now(),
            sampleRate,
            encrypted,
            iv,
          })
        );

        const frame = new Uint8Array(3 + metaBuf.length + payloadBytes.length);
        frame[0] = 0x01;
        new DataView(frame.buffer).setUint16(1, metaBuf.length, false);
        frame.set(metaBuf, 3);
        frame.set(payloadBytes, 3 + metaBuf.length);
        ws.send(frame.buffer);
      });
    } catch (err) {
      isTxRef.current = false;
      setIsTransmitting(false);
      sendWsJson({ type: 'member:update', status: 'online' });
      setMicError(
        err instanceof Error
          ? `Akses mikrofon ditolak atau tidak tersedia (${err.message}).`
          : 'Tidak dapat mengakses mikrofon perangkat.'
      );
    }
  }, [audioEngine, sendWsJson]);

  const stopTransmit = useCallback(async () => {
    if (!isTxRef.current) return;
    isTxRef.current = false;
    audioEngine.stopTransmit();
    setIsTransmitting(false);
    sendWsJson({ type: 'member:update', status: 'online' });

    const elapsed = Date.now() - txStartTimeRef.current;
    if (elapsed > 250) {
      const chId = activeChannelIdRef.current;
      const ch = channelsRef.current.find((c) => c.id === chId);
      const summary = `Transmisi suara walkie-talkie via UDP (${(elapsed / 1000).toFixed(1)} detik)`;
      const keyInfo = ch?.isEncrypted ? channelKeysRef.current.get(chId) : undefined;

      if (ch?.isEncrypted && keyInfo) {
        const encryptedPayload = await encryptText(keyInfo.key, summary);
        sendWsJson({
          type: 'message:send',
          channelId: chId,
          kind: 'voice-log',
          content: '',
          encryptedPayload,
          durationMs: elapsed,
          udpSeq: txSeqRef.current,
        });
      } else {
        sendWsJson({
          type: 'message:send',
          channelId: chId,
          kind: 'voice-log',
          content: summary,
          durationMs: elapsed,
          udpSeq: txSeqRef.current,
        });
      }
    }
  }, [audioEngine, sendWsJson]);

  // Spacebar Push-To-Talk Global Listener
  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !e.repeat && activeTab === 'console' && !isTypingTarget(e.target)) {
        e.preventDefault();
        startTransmit();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' && isTxRef.current && !isTypingTarget(e.target)) {
        e.preventDefault();
        stopTransmit();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [activeTab, startTransmit, stopTransmit]);

  const handleSelectChannel = useCallback(
    (channelId: string) => {
      setActiveChannelId(channelId);
      setSplitConfigs((prev) => {
        const exists = prev.some((c) => c.channelId === channelId);
        const next: SplitChannelConfig[] = exists
          ? prev
          : [...prev, { channelId, volume: 0.85, pan: 0, muted: false, solo: false }];
        sendWsJson({
          type: 'member:update',
          activeChannelId: channelId,
          monitoredChannelIds: next.map((c) => c.channelId),
        });
        return next;
      });
    },
    [sendWsJson]
  );

  const handleToggleMonitorChannel = useCallback(
    (channelId: string) => {
      setSplitConfigs((prev) => {
        const exists = prev.some((c) => c.channelId === channelId);
        let next: SplitChannelConfig[];
        if (exists) {
          if (prev.length <= 1) return prev; // Sisakan minimal 1 jalur aktif
          next = prev.filter((c) => c.channelId !== channelId);
        } else {
          // Otomatis distribusikan pan stereo jika menambah jalur baru agar pemisahan terasa langsung
          const suggestedPan: AudioPanMode = prev.length === 1 ? 1 : prev.length % 2 === 0 ? -1 : 0;
          next = [...prev, { channelId, volume: 0.85, pan: suggestedPan, muted: false, solo: false }];
        }
        sendWsJson({
          type: 'member:update',
          monitoredChannelIds: next.map((c) => c.channelId),
        });
        return next;
      });
    },
    [sendWsJson]
  );

  const handleUpdateSplitConfig = useCallback(
    (channelId: string, patch: Partial<SplitChannelConfig>) => {
      setSplitConfigs((prev) =>
        prev.map((cfg) => (cfg.channelId === channelId ? { ...cfg, ...patch } : cfg))
      );
    },
    []
  );

  const handleUpdateSelf = useCallback(
    (updates: { callsign?: string; status?: MemberStatus }) => {
      if (updates.callsign) {
        safeSetStorage('suaraloka_callsign', updates.callsign);
      }
      sendWsJson({ type: 'member:update', ...updates });
    },
    [sendWsJson]
  );

  const handleUnlockChannel = useCallback(
    async (channelId: string, passphrase: string): Promise<boolean> => {
      const ch = channelsRef.current.find((c) => c.id === channelId);
      if (!ch) return false;
      const salt = ch.keySalt || `suaraloka-salt-${ch.id}`;
      const derived = await deriveGroupKey(passphrase, salt);
      if (ch.keyFingerprint && derived.fingerprint !== ch.keyFingerprint) {
        return false;
      }
      channelKeysRef.current.set(ch.id, derived);
      setUnlockedVersion((v) => v + 1);
      return true;
    },
    []
  );

  const handleCreateChannel = useCallback(
    async (payload: {
      name: string;
      description: string;
      isEncrypted: boolean;
      passphrase: string;
    }) => {
      let keySalt: string | undefined;
      let keyFingerprint: string | undefined;

      if (payload.isEncrypted) {
        keySalt = `salt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const derived = await deriveGroupKey(payload.passphrase, keySalt);
        keyFingerprint = derived.fingerprint;
        // Pre-store key for creator once channel arrives? Match via fingerprint on next channel:created or pass salt
        // Simpler: store pending key mapped by keyFingerprint
        pendingCreatedKeyRef.current = { fingerprint: derived.fingerprint, derived };
      }

      sendWsJson({
        type: 'channel:create',
        name: payload.name,
        description: payload.description,
        isEncrypted: payload.isEncrypted,
        keySalt,
        keyFingerprint,
      });
    },
    [sendWsJson]
  );

  const pendingCreatedKeyRef = useRef<{ fingerprint: string; derived: DerivedKeyInfo } | null>(null);
  useEffect(() => {
    const pending = pendingCreatedKeyRef.current;
    if (!pending) return;
    const match = channels.find((c) => c.keyFingerprint === pending.fingerprint);
    if (match && !channelKeysRef.current.has(match.id)) {
      channelKeysRef.current.set(match.id, pending.derived);
      pendingCreatedKeyRef.current = null;
      setUnlockedVersion((v) => v + 1);
      handleSelectChannel(match.id);
    }
  }, [channels, handleSelectChannel]);

  const handleSendMessage = useCallback(
    async (text: string) => {
      const ch = channelsRef.current.find((c) => c.id === activeChannelIdRef.current);
      if (!ch) return;
      const keyInfo = ch.isEncrypted ? channelKeysRef.current.get(ch.id) : undefined;
      if (ch.isEncrypted && keyInfo) {
        const encryptedPayload = await encryptText(keyInfo.key, text);
        sendWsJson({
          type: 'message:send',
          channelId: ch.id,
          kind: 'text',
          content: '',
          encryptedPayload,
        });
      } else {
        sendWsJson({
          type: 'message:send',
          channelId: ch.id,
          kind: 'text',
          content: text,
        });
      }
    },
    [sendWsJson]
  );

  const handleForwardHtPcmToLan = useCallback(
    async (channelId: string, pcmInt16: Int16Array, sampleRate: number) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;

      const ch = channelsRef.current.find((c) => c.id === channelId);
      const keyInfo = ch?.isEncrypted ? channelKeysRef.current.get(channelId) : undefined;
      if (ch?.isEncrypted && !keyInfo) return;

      const rawBytes = new Uint8Array(pcmInt16.buffer, pcmInt16.byteOffset, pcmInt16.byteLength);
      let payloadBytes = rawBytes;
      let encrypted = false;
      let iv: string | undefined;

      if (keyInfo) {
        const enc = await encryptAudioFrame(keyInfo.key, rawBytes);
        payloadBytes = enc.cipherBytes;
        iv = enc.ivBase64;
        encrypted = true;
      }

      txSeqRef.current += 1;
      const metaBuf = new TextEncoder().encode(
        JSON.stringify({
          channelId,
          seq: txSeqRef.current,
          sentAt: Date.now(),
          sampleRate,
          encrypted,
          iv,
        })
      );

      const frame = new Uint8Array(3 + metaBuf.length + payloadBytes.length);
      frame[0] = 0x01;
      new DataView(frame.buffer).setUint16(1, metaBuf.length, false);
      frame.set(metaBuf, 3);
      frame.set(payloadBytes, 3 + metaBuf.length);
      ws.send(frame.buffer);
    },
    []
  );

  const unlockedChannelIds = useMemo(() => {
    void unlockedVersion;
    return new Set(channelKeysRef.current.keys());
  }, [unlockedVersion]);

  const activeChannel = useMemo(
    () => channels.find((c) => c.id === activeChannelId) || channels[0],
    [channels, activeChannelId]
  );

  const selfMember = useMemo(
    () => members.find((m) => m.id === selfId) || null,
    [members, selfId]
  );

  const handlePullRefresh = useCallback(async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      await Promise.all([
        fetch('/api/network-info')
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (data) {
              if (Array.isArray(data.lanUrls)) setLanUrls(data.lanUrls);
              if (data.udp) setUdpTelemetry(data.udp);
            }
          })
          .catch(() => {}),
        rebuildLocalIndex().then(() => setArchiveVersion((v) => v + 1)),
      ]);
      sendWsJson({ type: 'telemetry:ping', clientTs: Date.now() });
    } finally {
      setTimeout(() => {
        setIsRefreshing(false);
        setPullDistance(0);
      }, 350);
    }
  }, [isRefreshing, sendWsJson]);

  const handleTouchStartMain = useCallback(
    (e: React.TouchEvent<HTMLElement>) => {
      if (isRefreshing || e.touches.length !== 1) return;
      const target = e.target as HTMLElement | null;
      if (
        target?.closest('button, input, textarea, select, canvas, [role="slider"]')
      ) {
        pullEligibleRef.current = false;
        return;
      }
      // Check if window and nearest scrollable parent are at top
      const scrollable = target?.closest('.overflow-y-auto') as HTMLElement | null;
      const atTop = scrollable ? scrollable.scrollTop <= 0 : window.scrollY <= 0;
      if (atTop) {
        pullEligibleRef.current = true;
        touchStartYRef.current = e.touches[0].clientY;
      } else {
        pullEligibleRef.current = false;
      }
    },
    [isRefreshing]
  );

  const handleTouchMoveMain = useCallback((e: React.TouchEvent<HTMLElement>) => {
    if (!pullEligibleRef.current || touchStartYRef.current === null) return;
    const dy = e.touches[0].clientY - touchStartYRef.current;
    if (dy > 0) {
      setPullDistance(Math.min(104, dy * 0.55));
    } else {
      pullEligibleRef.current = false;
      setPullDistance(0);
    }
  }, []);

  const handleTouchEndMain = useCallback(() => {
    if (!pullEligibleRef.current) return;
    pullEligibleRef.current = false;
    touchStartYRef.current = null;
    if (pullDistance >= 64) {
      setPullDistance(52);
      handlePullRefresh();
    } else {
      setPullDistance(0);
    }
  }, [pullDistance, handlePullRefresh]);

  // Back Button Handling (Native Capacitor Android + Mobile/Browser Back Guard)
  const stateRefs = useRef({
    showCreateModal,
    showThemeModal,
    showExitModal,
    activeTab,
  });
  stateRefs.current = { showCreateModal, showThemeModal, showExitModal, activeTab };

  useEffect(() => {
    const handleBackAction = () => {
      const s = stateRefs.current;
      if (s.showCreateModal) {
        setShowCreateModal(false);
        return;
      }
      if (s.showThemeModal) {
        setShowThemeModal(false);
        return;
      }
      if (s.showExitModal) {
        setShowExitModal(false);
        return;
      }
      if (s.activeTab !== 'console') {
        setActiveTab('console');
        return;
      }
      setShowExitModal(true);
    };

    let removeCapListener: (() => void) | null = null;
    if (Capacitor.isNativePlatform()) {
      CapacitorApp.addListener('backButton', () => {
        handleBackAction();
      }).then((handle) => {
        removeCapListener = () => {
          handle.remove();
        };
      });
    }

    // Browser history guard for mobile web / PWA back button
    try {
      window.history.pushState({ suaralokaGuard: true }, '');
    } catch {
      // Abaikan jika history API dibatasi
    }

    const onPopState = () => {
      handleBackAction();
      try {
        window.history.pushState({ suaralokaGuard: true }, '');
      } catch {
        // Abaikan
      }
    };
    window.addEventListener('popstate', onPopState);

    return () => {
      window.removeEventListener('popstate', onPopState);
      removeCapListener?.();
    };
  }, []);

  const confirmExitApp = useCallback(() => {
    setShowExitModal(false);
    audioEngine.dispose();
    wsRef.current?.close();
    if (Capacitor.isNativePlatform()) {
      CapacitorApp.exitApp();
      return;
    }
    setAppExited(true);
  }, [audioEngine]);

  const tabTitleMap: Record<ActiveTab, string> = {
    console: activeChannel ? `${activeChannel.name} · ${activeChannel.frequencyMhz} MHz` : 'Konsol PTT',
    splitter: `Pemisahan Kanal Audio · ${splitConfigs.length} jalur aktif`,
    radio: 'Pemindai & Radio Frekuensi Offline (RF)',
    scheduler: 'Panggilan Terjadwal & Notifikasi Push',
    archive: 'Arsip Indeks Lokal',
    info: 'Info Aplikasi · Panduan & S&K',
  };

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  }> = [
    { id: 'console', label: 'PTT', icon: Radio },
    { id: 'splitter', label: `Audio (${splitConfigs.length})`, icon: Headphones },
    { id: 'radio', label: 'Radio RF', icon: Waves },
    { id: 'scheduler', label: 'Jadwal', icon: CalendarClock },
    { id: 'archive', label: 'Arsip', icon: Database },
    { id: 'info', label: 'Info', icon: Info },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Compact Top Header Bar */}
      <header className="h-12 px-4 sm:px-5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-4 shrink-0">
        <button
          type="button"
          onClick={() => setActiveTab('console')}
          className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
        >
          SuaraLoka
        </button>

        <span className="hidden sm:block text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
          {tabTitleMap[activeTab]}
        </span>

        <div className="shrink-0">
          <button
            type="button"
            onClick={() => setShowThemeModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
          >
            {themeMode === 'auto' ? (
              <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            ) : resolvedDark ? (
              <Moon className="w-3.5 h-3.5 text-amber-400" />
            ) : (
              <Sun className="w-3.5 h-3.5 text-amber-600" />
            )}
            <span>
              {themeMode === 'auto'
                ? resolvedDark
                  ? 'Gelap Otomatis'
                  : 'Terang Otomatis'
                : resolvedDark
                ? 'Mode Gelap'
                : 'Mode Terang'}
            </span>
          </button>
        </div>
      </header>

      {/* Urgent Incoming Call Alert Banner */}
      {ringingCall && (
        <div className="px-4 sm:px-5 py-2.5 bg-amber-500 text-slate-950 flex flex-wrap items-center justify-between gap-3 border-b border-amber-600 shrink-0">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold">
            <PhoneIncoming className="w-4 h-4 shrink-0" />
            <span>
              Panggilan Masuk Terjadwal: {ringingCall.title} · {ringingCall.channelName} (oleh{' '}
              {ringingCall.organizer})
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                handleSelectChannel(ringingCall.channelId);
                setActiveTab('console');
                sendWsJson({ type: 'call:status', callId: ringingCall.id, status: 'completed' });
                setRingingCall(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-slate-950 text-white hover:bg-slate-800 whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Terima & Gabung Kanal</span>
            </button>
            <button
              type="button"
              onClick={() => {
                sendWsJson({ type: 'call:status', callId: ringingCall.id, status: 'dismissed' });
                setRingingCall(null);
              }}
              className="p-1.5 rounded-md hover:bg-amber-600/30"
              aria-label="Tutup panggilan"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Connection status notice only when disconnected */}
      {!wsConnected && (
        <div className="px-4 py-1.5 bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300 text-center shrink-0 flex items-center justify-center gap-2">
          <span>
            {isOffline
              ? 'Perangkat sedang offline — gunakan tab Radio RF untuk komunikasi frekuensi offline.'
              : 'Menghubungkan ke server jaringan lokal UDP (mode Radio RF offline tetap aktif).'}
          </span>
          {activeTab !== 'radio' && (
            <button
              type="button"
              onClick={() => setActiveTab('radio')}
              className="font-semibold underline hover:no-underline whitespace-nowrap"
            >
              Buka Radio RF
            </button>
          )}
        </div>
      )}

      {/* Workspace Body with Pull-to-Refresh and bottom clearance for global copyright bar + fixed Bottom Nav */}
      <main
        ref={mainContainerRef}
        onTouchStart={handleTouchStartMain}
        onTouchMove={handleTouchMoveMain}
        onTouchEnd={handleTouchEndMain}
        className="flex-1 flex flex-col min-h-0 pb-24 relative"
      >
        {/* Pull-to-Refresh Indicator */}
        {(pullDistance > 6 || isRefreshing) && (
          <div
            className="flex items-center justify-center gap-2 overflow-hidden bg-slate-100 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300 transition-[height] duration-150 shrink-0"
            style={{ height: `${isRefreshing ? 44 : Math.round(pullDistance)}px` }}
          >
            <RefreshCw
              className={`w-3.5 h-3.5 text-amber-600 dark:text-amber-400 ${
                isRefreshing ? 'animate-spin' : ''
              }`}
              style={
                !isRefreshing
                  ? { transform: `rotate(${Math.min(180, pullDistance * 2.5)}deg)` }
                  : undefined
              }
            />
            <span>
              {isRefreshing
                ? 'Menyegarkan koneksi & indeks...'
                : pullDistance >= 64
                ? 'Lepas untuk menyegarkan'
                : 'Tarik untuk menyegarkan'}
            </span>
          </div>
        )}
        {activeTab === 'console' && activeChannel && (
          <div className="flex-1 flex flex-col lg:flex-row min-h-0 lg:h-[calc(100vh-8.75rem)] lg:overflow-hidden">
            <ChannelSidebar
              channels={channels}
              activeChannelId={activeChannel.id}
              monitoredChannelIds={splitConfigs.map((c) => c.channelId)}
              unlockedChannelIds={unlockedChannelIds}
              members={members}
              selfMember={selfMember}
              lanUrls={lanUrls}
              onSelectChannel={handleSelectChannel}
              onToggleMonitorChannel={handleToggleMonitorChannel}
              onOpenCreateChannel={() => setShowCreateModal(true)}
              onUpdateSelf={handleUpdateSelf}
            />

            <TransceiverStage
              channel={activeChannel}
              isUnlocked={!activeChannel.isEncrypted || unlockedChannelIds.has(activeChannel.id)}
              keyFingerprint={channelKeysRef.current.get(activeChannel.id)?.fingerprint}
              messages={messages}
              decryptedCache={decryptedCache}
              isTransmitting={isTransmitting}
              txElapsedMs={txElapsedMs}
              micError={micError}
              loopback={loopback}
              rogerBeep={rogerBeep}
              udpTelemetry={udpTelemetry}
              audioEngine={audioEngine}
              onStartTx={startTransmit}
              onStopTx={stopTransmit}
              onToggleLoopback={() => {
                const next = !loopback;
                setLoopback(next);
                audioEngine.setLoopback(next);
              }}
              onToggleRogerBeep={() => {
                const next = !rogerBeep;
                setRogerBeep(next);
                audioEngine.setRogerBeep(next);
              }}
              onUnlockChannel={(pass) => handleUnlockChannel(activeChannel.id, pass)}
              onSendMessage={handleSendMessage}
            />
          </div>
        )}

        {activeTab === 'splitter' && (
          <div className="flex-1 overflow-y-auto pb-4">
            <AudioSplitterPanel
              channels={channels}
              activeChannelId={activeChannel?.id || activeChannelId}
              splitConfigs={splitConfigs}
              audioEngine={audioEngine}
              onUpdateConfig={handleUpdateSplitConfig}
              onRemoveMonitored={handleToggleMonitorChannel}
              onAddMonitored={handleToggleMonitorChannel}
              onSetActiveTxChannel={handleSelectChannel}
              onGoToTransceiver={() => setActiveTab('console')}
            />
          </div>
        )}

        {activeTab === 'radio' && (
          <div className="flex-1 overflow-y-auto pb-4">
            <OfflineRadioView
              callsign={selfMember?.callsign || safeGetStorage('suaraloka_callsign') || 'Unit-Offline'}
              isOffline={isOffline}
              wsConnected={wsConnected}
              channels={channels}
              htGateways={htGateways}
              onArchiveRfPacket={(pkt) => {
                indexArchiveEntry({
                  id: pkt.id,
                  channelId: `rf-${pkt.freqMhz}`,
                  channelName: `RF ${pkt.freqMhz} MHz`,
                  senderCallsign: pkt.senderCallsign,
                  kind: 'text',
                  text: pkt.content,
                  isEncrypted: false,
                  timestamp: pkt.timestamp,
                }).then(() => setArchiveVersion((v) => v + 1));
              }}
              onRegisterGateway={(payload) =>
                sendWsJson({ type: 'gateway:register', ...payload })
              }
              onUnregisterGateway={() => sendWsJson({ type: 'gateway:unregister' })}
              onGatewayStateChange={(htState) =>
                sendWsJson({ type: 'gateway:state', htState })
              }
              onForwardHtPcmToLan={handleForwardHtPcmToLan}
              onBindGatewayAudioSink={(handler) => {
                gatewayAudioHandlerRef.current = handler;
              }}
              onJoinGatewayChannel={(chId) => {
                handleSelectChannel(chId);
                setActiveTab('console');
              }}
            />
          </div>
        )}

        {activeTab === 'scheduler' && (
          <div className="flex-1 overflow-y-auto pb-4">
            <CallSchedulerView
              channels={channels}
              scheduledCalls={scheduledCalls}
              pushPermission={pushPermission}
              onRequestPush={async () => {
                const res = await requestNotificationPermission();
                setPushPermission(res);
              }}
              onScheduleCall={(payload) => sendWsJson({ type: 'call:schedule', ...payload })}
              onTriggerInstantCall={(channelId, title) =>
                sendWsJson({ type: 'call:trigger-now', channelId, title })
              }
              onUpdateCallStatus={(callId, status) =>
                sendWsJson({ type: 'call:status', callId, status })
              }
              onJoinChannel={(chId) => {
                handleSelectChannel(chId);
                setActiveTab('console');
              }}
            />
          </div>
        )}

        {activeTab === 'archive' && (
          <div className="flex-1 overflow-y-auto pb-4">
            <ArchiveSearchView
              channels={channels}
              archiveVersion={archiveVersion}
              onArchiveMutated={() => setArchiveVersion((v) => v + 1)}
              onJumpToChannel={(chId) => {
                handleSelectChannel(chId);
                setActiveTab('console');
              }}
            />
          </div>
        )}

        {activeTab === 'info' && (
          <div className="flex-1 overflow-y-auto pb-4">
            <AppInfoView />
          </div>
        )}
      </main>

      {/* Global Copyright Bar applied across all pages */}
      <footer className="fixed bottom-16 left-0 right-0 z-30 h-7 px-4 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md flex items-center justify-center text-[11px] text-slate-500 dark:text-slate-400">
        Copyright @ 2026 | Aed Studio Creative
      </footer>

      {/* Fixed Bottom Navigation Bar with Aligned Icons */}
      <nav
        aria-label="Navigasi Utama"
        className="fixed bottom-0 left-0 right-0 z-40 h-16 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md"
      >
        <div className="grid grid-cols-6 h-full max-w-4xl mx-auto px-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative flex flex-col items-center justify-center min-h-[44px] px-1 transition-colors cursor-pointer ${
                  active
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`absolute top-0 left-1/2 -translate-x-1/2 h-0.5 w-8 rounded-b transition-opacity ${
                    active ? 'bg-amber-600 dark:bg-amber-400 opacity-100' : 'opacity-0'
                  }`}
                />
                <Icon className="w-5 h-5 shrink-0" strokeWidth={active ? 2.2 : 1.8} />
                <span className="mt-1 text-[11px] font-medium leading-none whitespace-nowrap truncate max-w-full">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      <CreateChannelModal
        open={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        onCreate={handleCreateChannel}
      />

      <ThemeScheduleModal
        open={showThemeModal}
        themeMode={themeMode}
        resolvedDark={resolvedDark}
        darkStartHour={darkStartHour}
        darkEndHour={darkEndHour}
        udpTelemetry={udpTelemetry}
        onClose={() => setShowThemeModal(false)}
        onChangeThemeMode={setThemeMode}
        onChangeScheduleHours={(s, e) => {
          setDarkStartHour(s);
          setDarkEndHour(e);
        }}
      />

      {/* Dialog Konfirmasi Keluar Aplikasi */}
      {showExitModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="exit-dialog-title"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg border border-rose-200 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 flex items-center justify-center shrink-0">
                <LogOut className="w-4 h-4 text-rose-600 dark:text-rose-400" />
              </div>
              <div>
                <h2
                  id="exit-dialog-title"
                  className="text-base font-semibold text-slate-900 dark:text-slate-100"
                >
                  Keluar dari SuaraLoka?
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                  Koneksi suara UDP lokal dan pemantauan kanal aktif akan dihentikan. Apakah Anda yakin ingin keluar dari aplikasi?
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowExitModal(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={confirmExitApp}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-rose-600 text-white hover:bg-rose-700"
              >
                Keluar Aplikasi
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Layar Selesai saat keluar di browser */}
      {appExited && (
        <div className="fixed inset-0 z-50 bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
          <div className="max-w-sm w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-center space-y-3">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Sesi SuaraLoka Dihentikan
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Anda telah keluar dari aplikasi walkie-talkie. Anda dapat menutup tab ini atau membuka kembali aplikasi.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950"
            >
              Buka Kembali
            </button>
            <p className="pt-2 text-[11px] text-slate-500 dark:text-slate-400">
              Copyright @ 2026 | Aed Studio Creative
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
