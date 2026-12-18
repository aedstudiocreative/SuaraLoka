import 'dotenv/config';
import express from 'express';
import http from 'http';
import dgram from 'dgram';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import fs from 'fs';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import type {
  Channel,
  ChannelMember,
  DispatchMessage,
  HtGatewayNode,
  MemberStatus,
  ScheduledCall,
  UdpTelemetry,
} from './src/types/comms.ts';

const PORT = Number(process.env.PORT || 3000);
const UDP_PORT = Number(process.env.UDP_PORT || 41234);
const UDP_MULTICAST_GROUP = '239.255.42.99';
const INSTANCE_ID = crypto.randomBytes(6).toString('hex');
const DATA_FILE = path.resolve(process.cwd(), '.suaraloka-state.json');

interface PersistedState {
  channels: Channel[];
  scheduledCalls: ScheduledCall[];
  messages: DispatchMessage[];
}

function computeGroupKeyFingerprint(passphrase: string, salt: string): string {
  const rawKey = crypto.pbkdf2Sync(passphrase, salt, 100000, 32, 'sha256');
  const hex = crypto.createHash('sha256').update(rawKey).digest('hex').slice(0, 12).toUpperCase();
  return `${hex.slice(0, 4)}·${hex.slice(4, 8)}·${hex.slice(8, 12)}`;
}

const DEFAULT_CHANNELS: Channel[] = [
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
  {
    id: 'ch-lapangan',
    name: 'Tim Lapangan',
    frequencyMhz: '446.03125',
    description: 'Koordinasi operasional lapangan dan respons cepat',
    isEncrypted: false,
    createdBy: 'Sistem',
    createdAt: Date.now(),
    udpPortOffset: 1,
  },
  {
    id: 'ch-keamanan',
    name: 'Grup Keamanan E2EE',
    frequencyMhz: '446.06875',
    description: 'Kanal suara & teks terenkripsi AES-256-GCM (frasa sandi uji: loka2026)',
    isEncrypted: true,
    keySalt: 'suaraloka-salt-keamanan-v1',
    keyFingerprint: computeGroupKeyFingerprint('loka2026', 'suaraloka-salt-keamanan-v1'),
    createdBy: 'Sistem',
    createdAt: Date.now(),
    udpPortOffset: 2,
  },
  {
    id: 'ch-logistik',
    name: 'Logistik & Gudang',
    frequencyMhz: '446.09375',
    description: 'Pemisahan audio jalur distribusi dan stok barang',
    isEncrypted: false,
    createdBy: 'Sistem',
    createdAt: Date.now(),
    udpPortOffset: 3,
  },
];

function loadInitialState(): PersistedState {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      return {
        channels: Array.isArray(parsed.channels) && parsed.channels.length > 0 ? parsed.channels : DEFAULT_CHANNELS,
        scheduledCalls: Array.isArray(parsed.scheduledCalls) ? parsed.scheduledCalls : [],
        messages: Array.isArray(parsed.messages) ? parsed.messages.slice(-300) : [],
      };
    }
  } catch (err) {
    console.warn('Gagal memuat state tersimpan, menggunakan konfigurasi awal:', err);
  }
  return {
    channels: DEFAULT_CHANNELS,
    scheduledCalls: [],
    messages: [],
  };
}

let state: PersistedState = loadInitialState();

function persistState() {
  try {
    const payload: PersistedState = {
      channels: state.channels,
      scheduledCalls: state.scheduledCalls.slice(-100),
      messages: state.messages.slice(-300),
    };
    fs.writeFileSync(DATA_FILE, JSON.stringify(payload, null, 2), 'utf-8');
  } catch {
    // Abaikan jika filesystem read-only
  }
}

function getLocalLanIps(): string[] {
  const interfaces = os.networkInterfaces();
  const ips: string[] = [];
  for (const iface of Object.values(interfaces)) {
    if (!iface) continue;
    for (const info of iface) {
      if (info.family === 'IPv4' && !info.internal) {
        ips.push(info.address);
      }
    }
  }
  return ips.length > 0 ? ips : ['127.0.0.1'];
}

// Track live WebSocket connections
interface ClientSession {
  ws: WebSocket;
  member: ChannelMember;
}

const clients = new Map<string, ClientSession>();
const htGateways = new Map<string, HtGatewayNode>();
const seenUdpPackets = new Map<string, number>();

function getAllGateways(): HtGatewayNode[] {
  return Array.from(htGateways.values());
}

const udpTelemetry: UdpTelemetry = {
  boundPort: UDP_PORT,
  multicastGroup: UDP_MULTICAST_GROUP,
  localLanIps: getLocalLanIps(),
  packetsSent: 0,
  packetsReceived: 0,
  bytesTransferred: 0,
  lastUdpRttMs: null,
  transportMode: 'UDP4 Multicast/Loopback + WebSocket Binary',
};

// Real Node.js UDP4 socket for ultra-low-latency local network audio & PTT relay
const udpSocket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
let udpMulticastActive = false;

udpSocket.on('error', (err) => {
  console.warn('[UDP4] Peringatan soket UDP:', err.message);
});

udpSocket.on('listening', () => {
  const addr = udpSocket.address();
  udpTelemetry.boundPort = addr.port;
  try {
    udpSocket.setBroadcast(true);
    udpSocket.setMulticastTTL(1);
    udpSocket.setMulticastLoopback(true);
    udpSocket.addMembership(UDP_MULTICAST_GROUP);
    udpMulticastActive = true;
    udpTelemetry.transportMode = 'UDP4 Multicast LAN + WebSocket Binary';
  } catch {
    udpMulticastActive = false;
    udpTelemetry.transportMode = 'UDP4 Loopback Lokal + WebSocket Binary';
  }
  console.log(`[UDP4] Soket UDP aktif di port ${addr.port} (${udpTelemetry.transportMode})`);
});

// Handle real incoming UDP datagrams (both from loopback and remote LAN instances)
udpSocket.on('message', (msg) => {
  try {
    if (msg.length < 6) return;
    // Frame format: [4 bytes magic 'SLUK'] [2 bytes headerLen uint16BE] [headerJson] [audioPayload]
    if (msg.subarray(0, 4).toString('ascii') !== 'SLUK') return;
    const headerLen = msg.readUInt16BE(4);
    if (headerLen <= 0 || 6 + headerLen > msg.length) return;
    const headerStr = msg.subarray(6, 6 + headerLen).toString('utf-8');
    const header = JSON.parse(headerStr) as {
      instanceId: string;
      packetId: string;
      channelId: string;
      senderId: string;
      senderCallsign: string;
      seq: number;
      sentAt: number;
      sampleRate: number;
      encrypted: boolean;
      iv?: string;
    };

    // Deduplicate multicast/loopback echoes
    if (seenUdpPackets.has(header.packetId)) return;
    seenUdpPackets.set(header.packetId, Date.now());
    if (seenUdpPackets.size > 1500) {
      const cutoff = Date.now() - 10000;
      for (const [k, ts] of seenUdpPackets.entries()) {
        if (ts < cutoff) seenUdpPackets.delete(k);
      }
    }

    udpTelemetry.packetsReceived += 1;
    udpTelemetry.bytesTransferred += msg.length;
    if (typeof header.sentAt === 'number') {
      const rtt = Math.max(0.2, Number((Date.now() - header.sentAt).toFixed(1)));
      if (rtt < 5000) {
        udpTelemetry.lastUdpRttMs = rtt;
      }
    }

    // Relay binary audio frame over WebSocket to all clients monitoring this channel
    const audioSlice = msg.subarray(6 + headerLen);
    const outMeta = JSON.stringify({
      channelId: header.channelId,
      senderId: header.senderId,
      senderCallsign: header.senderCallsign,
      seq: header.seq,
      sentAt: header.sentAt,
      sampleRate: header.sampleRate,
      encrypted: header.encrypted,
      iv: header.iv,
      udpLatencyMs: udpTelemetry.lastUdpRttMs,
    });
    const outMetaBuf = Buffer.from(outMeta, 'utf-8');
    const wsFrame = Buffer.allocUnsafe(3 + outMetaBuf.length + audioSlice.length);
    wsFrame.writeUInt8(0x01, 0); // 0x01 = binary audio frame
    wsFrame.writeUInt16BE(outMetaBuf.length, 1);
    outMetaBuf.copy(wsFrame, 3);
    audioSlice.copy(wsFrame, 3 + outMetaBuf.length);

    for (const session of clients.values()) {
      if (session.ws.readyState !== WebSocket.OPEN) continue;
      // Do not echo sender's own voice back to themselves unless loop test requested
      if (session.member.id === header.senderId) continue;
      if (
        session.member.activeChannelId === header.channelId ||
        session.member.monitoredChannelIds.includes(header.channelId)
      ) {
        session.ws.send(wsFrame, { binary: true });
      }
    }
  } catch {
    // Abaikan paket UDP yang rusak
  }
});

try {
  udpSocket.bind(UDP_PORT, '0.0.0.0');
} catch (err) {
  console.warn('[UDP4] Gagal mengikat port tetap, menggunakan port acak:', err);
  udpSocket.bind(0, '0.0.0.0');
}

function dispatchOverUdp(
  meta: {
    channelId: string;
    senderId: string;
    senderCallsign: string;
    seq: number;
    sentAt: number;
    sampleRate: number;
    encrypted: boolean;
    iv?: string;
  },
  audioPayload: Buffer
) {
  const packetId = `${INSTANCE_ID}-${meta.senderId}-${meta.seq}-${Date.now()}`;
  const headerBuf = Buffer.from(
    JSON.stringify({
      instanceId: INSTANCE_ID,
      packetId,
      ...meta,
    }),
    'utf-8'
  );
  const packet = Buffer.allocUnsafe(6 + headerBuf.length + audioPayload.length);
  packet.write('SLUK', 0, 'ascii');
  packet.writeUInt16BE(headerBuf.length, 4);
  headerBuf.copy(packet, 6);
  audioPayload.copy(packet, 6 + headerBuf.length);

  udpTelemetry.packetsSent += 1;
  udpTelemetry.bytesTransferred += packet.length;

  const targetHost = udpMulticastActive ? UDP_MULTICAST_GROUP : '127.0.0.1';
  udpSocket.send(packet, udpTelemetry.boundPort, targetHost, (err) => {
    if (err && targetHost !== '127.0.0.1') {
      // Fallback to localhost UDP loopback if multicast interface rejects
      udpSocket.send(packet, udpTelemetry.boundPort, '127.0.0.1');
    }
  });
}

function broadcastJson(payload: unknown, filter?: (session: ClientSession) => boolean) {
  const serialized = JSON.stringify(payload);
  for (const session of clients.values()) {
    if (session.ws.readyState !== WebSocket.OPEN) continue;
    if (filter && !filter(session)) continue;
    session.ws.send(serialized);
  }
}

function getAllMembers(): ChannelMember[] {
  return Array.from(clients.values()).map((c) => c.member);
}

function sanitizeText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', udpPort: udpTelemetry.boundPort, clients: clients.size });
  });

  app.get('/api/network-info', (_req, res) => {
    udpTelemetry.localLanIps = getLocalLanIps();
    res.json({
      port: PORT,
      udp: udpTelemetry,
      lanUrls: udpTelemetry.localLanIps.map((ip) => `http://${ip}:${PORT}`),
      connectedPeers: clients.size,
      htGateways: getAllGateways(),
    });
  });

  app.get('/suaraloka-cloudflare-deploy.zip', (_req, res) => {
    const zipPath = path.resolve(process.cwd(), 'suaraloka-cloudflare-deploy.zip');
    if (!fs.existsSync(zipPath)) {
      res.status(404).json({ error: 'Paket zip belum tersedia' });
      return;
    }
    res.download(zipPath, 'suaraloka-cloudflare-deploy.zip');
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws, req) => {
    const memberId = `peer-${crypto.randomBytes(4).toString('hex')}`;
    const remoteIp = req.socket.remoteAddress?.replace('::ffff:', '') || '127.0.0.1';

    const initialMember: ChannelMember = {
      id: memberId,
      callsign: `Unit-${memberId.slice(-4).toUpperCase()}`,
      status: 'online',
      activeChannelId: state.channels[0]?.id || 'ch-umum',
      monitoredChannelIds: [state.channels[0]?.id || 'ch-umum'],
      joinedAt: Date.now(),
      lastSeenAt: Date.now(),
      lanIp: remoteIp,
    };

    const session: ClientSession = { ws, member: initialMember };
    clients.set(memberId, session);

    // Send initial authoritative state
    ws.send(
      JSON.stringify({
        type: 'init',
        selfId: memberId,
        channels: state.channels,
        members: getAllMembers(),
        messages: state.messages.slice(-120),
        scheduledCalls: state.scheduledCalls,
        htGateways: getAllGateways(),
        udpTelemetry,
      })
    );

    // Notify everyone else about the new online member
    broadcastJson(
      {
        type: 'presence:update',
        members: getAllMembers(),
      },
      (s) => s.member.id !== memberId
    );

    ws.on('message', (raw, isBinary) => {
      session.member.lastSeenAt = Date.now();

      // Binary voice packet over WebSocket -> route through real UDP4 socket
      if (isBinary) {
        const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw as ArrayBuffer);
        if (buf.length < 4 || buf.length > 65535) return;
        const msgType = buf.readUInt8(0);
        if (msgType !== 0x01) return;
        const metaLen = buf.readUInt16BE(1);
        if (metaLen <= 0 || 3 + metaLen >= buf.length) return;
        try {
          const metaStr = buf.subarray(3, 3 + metaLen).toString('utf-8');
          const meta = JSON.parse(metaStr) as {
            channelId: string;
            seq: number;
            sentAt: number;
            sampleRate: number;
            encrypted: boolean;
            iv?: string;
          };
          const audioPayload = buf.subarray(3 + metaLen);
          if (!meta.channelId || audioPayload.length === 0) return;

          dispatchOverUdp(
            {
              channelId: sanitizeText(meta.channelId, 64),
              senderId: session.member.id,
              senderCallsign: session.member.callsign,
              seq: Number(meta.seq) || 0,
              sentAt: Number(meta.sentAt) || Date.now(),
              sampleRate: Number(meta.sampleRate) || 16000,
              encrypted: Boolean(meta.encrypted),
              iv: typeof meta.iv === 'string' ? meta.iv.slice(0, 64) : undefined,
            },
            audioPayload
          );
        } catch {
          // Abaikan frame audio tidak valid
        }
        return;
      }

      // JSON control & messaging events
      try {
        const event = JSON.parse(raw.toString('utf-8')) as Record<string, unknown>;
        const type = event.type;

        if (type === 'member:update') {
          const callsign = sanitizeText(event.callsign, 28);
          if (callsign) session.member.callsign = callsign;
          const status = event.status as MemberStatus;
          if (['online', 'transmitting', 'busy', 'offline'].includes(status)) {
            session.member.status = status;
          }
          const activeChannelId = sanitizeText(event.activeChannelId, 64);
          if (activeChannelId && state.channels.some((c) => c.id === activeChannelId)) {
            session.member.activeChannelId = activeChannelId;
          }
          if (Array.isArray(event.monitoredChannelIds)) {
            session.member.monitoredChannelIds = event.monitoredChannelIds
              .filter((id): id is string => typeof id === 'string')
              .slice(0, 12);
          }
          broadcastJson({ type: 'presence:update', members: getAllMembers() });
          return;
        }

        if (type === 'channel:create') {
          const name = sanitizeText(event.name, 40);
          const description = sanitizeText(event.description, 140);
          const isEncrypted = Boolean(event.isEncrypted);
          const keySalt = sanitizeText(event.keySalt, 64);
          const keyFingerprint = sanitizeText(event.keyFingerprint, 32);
          if (!name) return;

          const freqIndex = state.channels.length;
          const freq = (446.00625 + freqIndex * 0.0125).toFixed(5);
          const newChannel: Channel = {
            id: `ch-${crypto.randomBytes(4).toString('hex')}`,
            name,
            frequencyMhz: freq,
            description: description || (isEncrypted ? 'Grup obrolan terenkripsi AES-256-GCM' : 'Kanal suara lokal UDP'),
            isEncrypted,
            keySalt: isEncrypted ? keySalt || crypto.randomBytes(12).toString('hex') : undefined,
            keyFingerprint: isEncrypted ? keyFingerprint : undefined,
            createdBy: session.member.callsign,
            createdAt: Date.now(),
            udpPortOffset: freqIndex,
          };
          state.channels.push(newChannel);
          persistState();
          broadcastJson({ type: 'channel:created', channel: newChannel });
          return;
        }

        if (type === 'message:send') {
          const channelId = sanitizeText(event.channelId, 64);
          const kind = event.kind as DispatchMessage['kind'];
          const content = sanitizeText(event.content, 2000);
          if (!channelId || !['text', 'voice-log', 'system', 'call-alert'].includes(kind)) return;

          const encryptedPayload =
            event.encryptedPayload &&
            typeof event.encryptedPayload === 'object' &&
            typeof (event.encryptedPayload as Record<string, unknown>).iv === 'string' &&
            typeof (event.encryptedPayload as Record<string, unknown>).ciphertext === 'string'
              ? {
                  iv: String((event.encryptedPayload as Record<string, unknown>).iv).slice(0, 64),
                  ciphertext: String((event.encryptedPayload as Record<string, unknown>).ciphertext).slice(0, 8192),
                }
              : undefined;

          const msg: DispatchMessage = {
            id: `msg-${crypto.randomBytes(5).toString('hex')}`,
            channelId,
            senderId: session.member.id,
            senderCallsign: session.member.callsign,
            kind,
            content,
            encryptedPayload,
            durationMs: typeof event.durationMs === 'number' ? Math.min(event.durationMs, 3600000) : undefined,
            udpSeq: typeof event.udpSeq === 'number' ? event.udpSeq : udpTelemetry.packetsSent,
            timestamp: Date.now(),
          };
          state.messages.push(msg);
          if (state.messages.length > 300) state.messages = state.messages.slice(-300);
          persistState();
          broadcastJson({ type: 'message:new', message: msg });
          return;
        }

        if (type === 'call:schedule') {
          const channelId = sanitizeText(event.channelId, 64);
          const title = sanitizeText(event.title, 80);
          const scheduledAt = Number(event.scheduledAt);
          const remindBeforeSec = Math.max(0, Math.min(3600, Number(event.remindBeforeSec) || 15));
          const ch = state.channels.find((c) => c.id === channelId);
          if (!ch || !title || !Number.isFinite(scheduledAt)) return;

          const call: ScheduledCall = {
            id: `call-${crypto.randomBytes(4).toString('hex')}`,
            channelId: ch.id,
            channelName: ch.name,
            title,
            organizer: session.member.callsign,
            scheduledAt,
            remindBeforeSec,
            status: 'scheduled',
            notifiedReminder: false,
            createdAt: Date.now(),
          };
          state.scheduledCalls.push(call);
          persistState();
          broadcastJson({ type: 'call:updated', scheduledCalls: state.scheduledCalls });
          return;
        }

        if (type === 'call:trigger-now') {
          const channelId = sanitizeText(event.channelId, 64);
          const title = sanitizeText(event.title, 80) || 'Panggilan Masuk Mendesak';
          const ch = state.channels.find((c) => c.id === channelId) || state.channels[0];
          const instantCall: ScheduledCall = {
            id: `call-${crypto.randomBytes(4).toString('hex')}`,
            channelId: ch.id,
            channelName: ch.name,
            title,
            organizer: session.member.callsign,
            scheduledAt: Date.now(),
            remindBeforeSec: 0,
            status: 'ringing',
            notifiedReminder: true,
            createdAt: Date.now(),
          };
          state.scheduledCalls.push(instantCall);
          persistState();
          broadcastJson({ type: 'call:ringing', call: instantCall, scheduledCalls: state.scheduledCalls });
          return;
        }

        if (type === 'call:status') {
          const callId = sanitizeText(event.callId, 64);
          const nextStatus = event.status as ScheduledCall['status'];
          if (!['scheduled', 'ringing', 'completed', 'dismissed'].includes(nextStatus)) return;
          const target = state.scheduledCalls.find((c) => c.id === callId);
          if (target) {
            target.status = nextStatus;
            persistState();
            broadcastJson({ type: 'call:updated', scheduledCalls: state.scheduledCalls });
          }
          return;
        }

        if (type === 'gateway:register') {
          const channelId = sanitizeText(event.channelId, 64);
          const ch = state.channels.find((c) => c.id === channelId);
          if (!ch) return;

          const gatewayName = sanitizeText(event.gatewayName, 48) || `Gateway ${session.member.callsign}`;
          const rawFreq = Number(event.frequencyMhz);
          const frequencyMhz =
            Number.isFinite(rawFreq) && rawFreq >= 100 && rawFreq <= 999
              ? rawFreq.toFixed(5)
              : ch.frequencyMhz;
          const bridgeMode = ['audio-vox', 'usb-serial', 'hybrid'].includes(String(event.bridgeMode))
            ? (event.bridgeMode as HtGatewayNode['bridgeMode'])
            : 'audio-vox';

          const gateway: HtGatewayNode = {
            id: `gw-${session.member.id}`,
            hostMemberId: session.member.id,
            hostCallsign: session.member.callsign,
            gatewayName,
            channelId: ch.id,
            channelName: ch.name,
            frequencyMhz,
            bridgeMode,
            htState: 'idle',
            connectedAt: Date.now(),
            lastHeartbeatAt: Date.now(),
          };
          htGateways.set(session.member.id, gateway);
          broadcastJson({ type: 'gateway:update', htGateways: getAllGateways() });
          return;
        }

        if (type === 'gateway:state') {
          const existing = htGateways.get(session.member.id);
          if (!existing) return;
          const nextState = String(event.htState);
          if (['idle', 'rx-from-ht', 'tx-to-ht'].includes(nextState)) {
            existing.htState = nextState as HtGatewayNode['htState'];
          }
          existing.lastHeartbeatAt = Date.now();
          broadcastJson({ type: 'gateway:update', htGateways: getAllGateways() });
          return;
        }

        if (type === 'gateway:unregister') {
          if (htGateways.delete(session.member.id)) {
            broadcastJson({ type: 'gateway:update', htGateways: getAllGateways() });
          }
          return;
        }

        if (type === 'telemetry:ping') {
          ws.send(JSON.stringify({ type: 'telemetry:update', udpTelemetry, clientTs: event.clientTs }));
        }
      } catch {
        // Abaikan pesan JSON tidak valid
      }
    });

    ws.on('close', () => {
      clients.delete(memberId);
      if (htGateways.delete(memberId)) {
        broadcastJson({ type: 'gateway:update', htGateways: getAllGateways() });
      }
      broadcastJson({
        type: 'presence:update',
        members: getAllMembers(),
      });
    });
  });

  // Authoritative server scheduler loop for scheduled incoming calls + live UDP telemetry heartbeat
  setInterval(() => {
    const now = Date.now();
    let changed = false;

    for (const call of state.scheduledCalls) {
      if (call.status === 'scheduled') {
        const remindAt = call.scheduledAt - call.remindBeforeSec * 1000;
        if (!call.notifiedReminder && call.remindBeforeSec > 0 && now >= remindAt && now < call.scheduledAt) {
          call.notifiedReminder = true;
          changed = true;
          broadcastJson({ type: 'call:reminder', call, scheduledCalls: state.scheduledCalls });
        }
        if (now >= call.scheduledAt) {
          call.status = 'ringing';
          changed = true;
          broadcastJson({ type: 'call:ringing', call, scheduledCalls: state.scheduledCalls });
        }
      }
    }

    if (changed) {
      persistState();
    }

    if (clients.size > 0) {
      broadcastJson({ type: 'telemetry:update', udpTelemetry });
    }
  }, 1000);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[SuaraLoka] Server HTTP + WebSocket aktif di http://0.0.0.0:${PORT}`);
    console.log(`[SuaraLoka] Alamat LAN lokal: ${udpTelemetry.localLanIps.map((ip) => `http://${ip}:${PORT}`).join(', ')}`);
  });
}

startServer();
