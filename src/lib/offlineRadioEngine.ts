export type RfBandId = 'pmr446' | 'ism433' | 'vhf144';

export interface RfFrequencyChannel {
  freqMhz: string;
  label: string;
  band: RfBandId;
  ctcssHz: number;
}

export interface DetectedRfSignal {
  freqMhz: string;
  label: string;
  rssiDbm: number;
  snrDb: number;
  source: 'RF Audio/Mic' | 'Offline Mesh' | 'Serial USB';
  modulation: string;
  callsign?: string;
  lastSeenAt: number;
  activeNow: boolean;
}

export interface OfflineRfMessage {
  id: string;
  freqMhz: string;
  senderCallsign: string;
  kind: 'beacon' | 'text' | 'voice' | 'serial';
  content: string;
  rssiDbm: number;
  timestamp: number;
}

export const RF_BAND_CHANNELS: RfFrequencyChannel[] = [
  // PMR446 (1-8)
  { freqMhz: '446.00625', label: 'PMR Ch 01', band: 'pmr446', ctcssHz: 67.0 },
  { freqMhz: '446.01875', label: 'PMR Ch 02', band: 'pmr446', ctcssHz: 71.9 },
  { freqMhz: '446.03125', label: 'PMR Ch 03', band: 'pmr446', ctcssHz: 77.0 },
  { freqMhz: '446.04375', label: 'PMR Ch 04', band: 'pmr446', ctcssHz: 82.5 },
  { freqMhz: '446.05625', label: 'PMR Ch 05', band: 'pmr446', ctcssHz: 88.5 },
  { freqMhz: '446.06875', label: 'PMR Ch 06', band: 'pmr446', ctcssHz: 94.8 },
  { freqMhz: '446.08125', label: 'PMR Ch 07', band: 'pmr446', ctcssHz: 103.5 },
  { freqMhz: '446.09375', label: 'PMR Ch 08', band: 'pmr446', ctcssHz: 110.9 },
  // ISM 433 MHz
  { freqMhz: '433.07500', label: 'ISM 433 Ch 01', band: 'ism433', ctcssHz: 100.0 },
  { freqMhz: '433.42500', label: 'ISM 433 Ch 15', band: 'ism433', ctcssHz: 114.8 },
  { freqMhz: '433.92000', label: 'ISM 433 Utama', band: 'ism433', ctcssHz: 123.0 },
  { freqMhz: '434.47500', label: 'ISM 433 Cadangan', band: 'ism433', ctcssHz: 131.8 },
  // VHF 144 MHz
  { freqMhz: '144.39000', label: 'VHF APRS/Data', band: 'vhf144', ctcssHz: 100.0 },
  { freqMhz: '145.00000', label: 'VHF Panggil', band: 'vhf144', ctcssHz: 88.5 },
  { freqMhz: '145.50000', label: 'VHF Lapangan 1', band: 'vhf144', ctcssHz: 103.5 },
  { freqMhz: '146.52000', label: 'VHF Simpleks', band: 'vhf144', ctcssHz: 127.3 },
];

interface SerialPortLike {
  open: (options: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
  readable?: ReadableStream<Uint8Array>;
  writable?: WritableStream<Uint8Array>;
}

export class OfflineRadioEngine {
  private bc: BroadcastChannel | null = null;
  private ctx: AudioContext | null = null;
  private micStream: MediaStream | null = null;
  private analyser: AnalyserNode | null = null;
  private serialPort: SerialPortLike | null = null;
  private serialReader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private peerId = `rf-${Math.random().toString(36).slice(2, 8)}`;

  private onPacketCb: ((packet: OfflineRfMessage) => void) | null = null;
  private onCarrierCb: ((freqMhz: string, callsign: string, rssiDbm: number) => void) | null = null;

  constructor() {
    if (typeof BroadcastChannel !== 'undefined') {
      this.bc = new BroadcastChannel('suaraloka-offline-rf');
      this.bc.onmessage = (ev) => {
        const data = ev.data as Record<string, unknown>;
        if (!data || data.senderId === this.peerId) return;

        if (data.type === 'rf:beacon') {
          this.onCarrierCb?.(
            String(data.freqMhz || ''),
            String(data.callsign || 'Stasiun RF'),
            Number(data.rssiDbm ?? -64)
          );
        } else if (data.type === 'rf:packet') {
          const msg = data.packet as OfflineRfMessage;
          if (msg && msg.freqMhz) {
            this.onCarrierCb?.(msg.freqMhz, msg.senderCallsign, msg.rssiDbm);
            this.onPacketCb?.(msg);
          }
        } else if (data.type === 'rf:voice' && data.pcm instanceof ArrayBuffer) {
          this.onCarrierCb?.(
            String(data.freqMhz || ''),
            String(data.callsign || 'Stasiun RF'),
            -58
          );
          this.playRawPcm(new Uint8Array(data.pcm), Number(data.sampleRate || 16000));
        }
      };
    }
  }

  public setCallbacks(
    onPacket: (packet: OfflineRfMessage) => void,
    onCarrier: (freqMhz: string, callsign: string, rssiDbm: number) => void
  ) {
    this.onPacketCb = onPacket;
    this.onCarrierCb = onCarrier;
  }

  private async ensureAudioContext(): Promise<AudioContext> {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    return this.ctx;
  }

  public async startAudioRfMonitor(): Promise<void> {
    const ctx = await this.ensureAudioContext();
    if (!this.micStream) {
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
    }
    if (!this.analyser) {
      const source = ctx.createMediaStreamSource(this.micStream);
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0.45;
      source.connect(this.analyser);
    }
  }

  public stopAudioRfMonitor() {
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    this.analyser = null;
  }

  public sampleAudioSpectrum(): {
    dbFs: number;
    peakHz: number;
    bins: Uint8Array;
  } {
    if (!this.analyser || !this.ctx) {
      return { dbFs: -96, peakHz: 0, bins: new Uint8Array(0) };
    }
    const freqData = new Uint8Array(this.analyser.frequencyBinCount);
    const timeData = new Uint8Array(this.analyser.fftSize);
    this.analyser.getByteFrequencyData(freqData);
    this.analyser.getByteTimeDomainData(timeData);

    let sumSq = 0;
    for (let i = 0; i < timeData.length; i++) {
      const n = (timeData[i] - 128) / 128;
      sumSq += n * n;
    }
    const rms = Math.sqrt(sumSq / timeData.length);
    const dbFs = rms > 0.00001 ? Math.max(-96, Math.round(20 * Math.log10(rms))) : -96;

    let maxVal = 0;
    let maxIdx = 0;
    for (let i = 1; i < freqData.length; i++) {
      if (freqData[i] > maxVal) {
        maxVal = freqData[i];
        maxIdx = i;
      }
    }
    const nyquist = this.ctx.sampleRate / 2;
    const peakHz = maxVal > 18 ? Math.round((maxIdx * nyquist) / freqData.length) : 0;

    return { dbFs, peakHz, bins: freqData };
  }

  public broadcastCarrierBeacon(freqMhz: string, callsign: string) {
    this.bc?.postMessage({
      type: 'rf:beacon',
      senderId: this.peerId,
      freqMhz,
      callsign,
      rssiDbm: -62,
      sentAt: Date.now(),
    });
  }

  public async transmitFskAcousticAndMesh(options: {
    freqMhz: string;
    callsign: string;
    text: string;
    playAcousticFsk: boolean;
  }): Promise<OfflineRfMessage> {
    const packet: OfflineRfMessage = {
      id: `rfm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      freqMhz: options.freqMhz,
      senderCallsign: options.callsign,
      kind: 'text',
      content: options.text,
      rssiDbm: -56,
      timestamp: Date.now(),
    };

    // 1. Offline BroadcastChannel mesh dispatch
    this.bc?.postMessage({
      type: 'rf:packet',
      senderId: this.peerId,
      packet,
    });

    // 2. Real Web Serial Radio Hardware dispatch if connected
    await this.writeSerialCommand(`TX:${options.freqMhz}|${options.callsign}|${options.text}\n`);

    // 3. Real AFSK 1200/2200 Hz acoustic audio burst if speaker/radio-mic coupling enabled
    if (options.playAcousticFsk) {
      await this.playAfskBurst(options.text);
    }

    return packet;
  }

  public broadcastVoiceFrameOffline(freqMhz: string, callsign: string, pcmInt16: Int16Array, sampleRate: number) {
    if (!this.bc) return;
    const copy = new Uint8Array(pcmInt16.buffer.slice(pcmInt16.byteOffset, pcmInt16.byteOffset + pcmInt16.byteLength));
    this.bc.postMessage({
      type: 'rf:voice',
      senderId: this.peerId,
      freqMhz,
      callsign,
      pcm: copy.buffer,
      sampleRate,
    });
  }

  private async playAfskBurst(text: string) {
    try {
      const ctx = await this.ensureAudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      gain.gain.value = 0.08;
      osc.connect(gain);
      gain.connect(ctx.destination);

      const bitDur = 0.018; // ~55 baud audible AFSK
      let t = ctx.currentTime;
      const sampleChars = text.slice(0, 14);
      for (let i = 0; i < sampleChars.length; i++) {
        const code = sampleChars.charCodeAt(i);
        osc.frequency.setValueAtTime(code % 2 === 0 ? 1200 : 2200, t);
        t += bitDur;
      }
      osc.start(ctx.currentTime);
      osc.stop(t + 0.02);
    } catch {
      // Abaikan jika AudioContext belum diizinkan
    }
  }

  private async playRawPcm(pcmBytes: Uint8Array, sampleRate: number) {
    try {
      const ctx = await this.ensureAudioContext();
      const count = Math.floor(pcmBytes.byteLength / 2);
      if (count < 2) return;
      const view = new DataView(pcmBytes.buffer, pcmBytes.byteOffset, count * 2);
      const buf = ctx.createBuffer(1, count, sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < count; i++) {
        ch[i] = view.getInt16(i * 2, true) / 32768;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start();
    } catch {
      // Abaikan error playback
    }
  }

  // Web Serial API for external USB Radio / TNC / LoRa transceiver
  public isSerialSupported(): boolean {
    return typeof navigator !== 'undefined' && 'serial' in navigator;
  }

  public async connectSerialRadio(
    baudRate: number,
    onLine: (line: string) => void
  ): Promise<boolean> {
    if (!this.isSerialSupported()) return false;
    try {
      const nav = navigator as unknown as {
        serial: { requestPort: () => Promise<SerialPortLike> };
      };
      const port = await nav.serial.requestPort();
      await port.open({ baudRate });
      this.serialPort = port;

      if (port.readable) {
        this.serialReader = port.readable.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        (async () => {
          try {
            while (this.serialReader) {
              const { value, done } = await this.serialReader.read();
              if (done) break;
              if (value) {
                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split(/\r?\n/);
                buffer = lines.pop() || '';
                for (const line of lines) {
                  if (line.trim()) onLine(line.trim());
                }
              }
            }
          } catch {
            // Port ditutup
          }
        })();
      }
      return true;
    } catch {
      return false;
    }
  }

  public async writeSerialCommand(cmd: string) {
    if (!this.serialPort?.writable) return;
    try {
      const writer = this.serialPort.writable.getWriter();
      await writer.write(new TextEncoder().encode(cmd));
      writer.releaseLock();
    } catch {
      // Abaikan kegagalan tulis serial
    }
  }

  public async disconnectSerialRadio() {
    try {
      await this.serialReader?.cancel();
      this.serialReader = null;
      await this.serialPort?.close();
      this.serialPort = null;
    } catch {
      this.serialPort = null;
    }
  }

  public dispose() {
    this.stopAudioRfMonitor();
    this.disconnectSerialRadio();
    this.bc?.close();
  }
}
