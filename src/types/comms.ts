export type MemberStatus = 'online' | 'transmitting' | 'busy' | 'offline';

export interface ChannelMember {
  id: string;
  callsign: string;
  status: MemberStatus;
  activeChannelId: string;
  monitoredChannelIds: string[];
  joinedAt: number;
  lastSeenAt: number;
  lanIp?: string;
}

export interface Channel {
  id: string;
  name: string;
  frequencyMhz: string;
  description: string;
  isEncrypted: boolean;
  keySalt?: string;
  keyFingerprint?: string;
  createdBy: string;
  createdAt: number;
  udpPortOffset: number;
}

export interface EncryptedPayload {
  iv: string;
  ciphertext: string;
}

export interface DispatchMessage {
  id: string;
  channelId: string;
  senderId: string;
  senderCallsign: string;
  kind: 'text' | 'voice-log' | 'system' | 'call-alert';
  content: string;
  encryptedPayload?: EncryptedPayload;
  durationMs?: number;
  udpSeq?: number;
  timestamp: number;
}

export interface ScheduledCall {
  id: string;
  channelId: string;
  channelName: string;
  title: string;
  organizer: string;
  scheduledAt: number;
  remindBeforeSec: number;
  status: 'scheduled' | 'ringing' | 'completed' | 'dismissed';
  notifiedReminder?: boolean;
  createdAt: number;
}

export interface UdpTelemetry {
  boundPort: number;
  multicastGroup: string;
  localLanIps: string[];
  packetsSent: number;
  packetsReceived: number;
  bytesTransferred: number;
  lastUdpRttMs: number | null;
  transportMode: string;
}

export type AudioPanMode = -1 | 0 | 1;

export interface SplitChannelConfig {
  channelId: string;
  volume: number; // 0 to 1
  pan: AudioPanMode; // -1 (Kiri), 0 (Tengah), 1 (Kanan)
  muted: boolean;
  solo: boolean;
}

export type ThemeMode = 'auto' | 'light' | 'dark';

export interface LocalArchiveEntry {
  id: string;
  channelId: string;
  channelName: string;
  senderCallsign: string;
  kind: 'text' | 'voice-log' | 'system' | 'call-alert';
  text: string;
  isEncrypted: boolean;
  durationMs?: number;
  udpSeq?: number;
  timestamp: number;
}

export type HtConnectionMethod = 'audio-vox' | 'usb-bluetooth' | 'lan-gateway';

export interface HtGatewayNode {
  id: string;
  hostMemberId: string;
  hostCallsign: string;
  gatewayName: string;
  channelId: string;
  channelName: string;
  frequencyMhz: string;
  bridgeMode: 'audio-vox' | 'usb-serial' | 'hybrid';
  htState: 'idle' | 'rx-from-ht' | 'tx-to-ht';
  connectedAt: number;
  lastHeartbeatAt: number;
}

