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
  source: 'RF Audio/Mic' | 'Offline Mesh' | 'Serial USB' | 'Bluetooth BLE' | 'Gateway HT';
  modulation: string;
  callsign?: string;
  lastSeenAt: number;
  activeNow: boolean;
}

export interface OfflineRfMessage {
  id: string;
  freqMhz: string;
  senderCallsign: string;
  kind: 'beacon' | 'text' | 'voice' | 'serial' | 'bluetooth';
  content: string;
  rssiDbm: number;
  timestamp: number;
}

export interface AudioDeviceOption {
  deviceId: string;
  label: string;
  kind: 'audioinput' | 'audiooutput';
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
  setSignals?: (signals: { requestToSend?: boolean; dataTerminalReady?: boolean }) => Promise<void>;
  readable?: ReadableStream<Uint8Array>;
  writable?: WritableStream<Uint8Array>;
}

interface BluetoothCharacteristicLike {
  value?: DataView;
  writeValue: (data: BufferSource) => Promise<void>;
  startNotifications: () => Promise<BluetoothCharacteristicLike>;
  addEventListener: (type: string, listener: (ev: Event) => void) => void;
}

interface BluetoothServiceLike {
  getCharacteristic: (uuid: string) => Promise<BluetoothCharacteristicLike>;
}

interface BluetoothDeviceLike {
  name?: string;
  gatt?: {
    connected: boolean;
    connect: () => Promise<{
      getPrimaryService: (uuid: string) => Promise<BluetoothServiceLike>;
    }>;
    disconnect: () => void;
  };
  addEventListener?: (type: string, listener: () => void) => void;
}

const TARGET_SAMPLE_RATE = 16000;
const FRAME_SAMPLES = 512;

export class OfflineRadioEngine {
  private bc: BroadcastChannel | null = null;
  private ctx: AudioContext | null = null;
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private rxMonitorGain: GainNode | null = null;
  private rxProcessor: ScriptProcessorNode | null = null;

  // HT Cable TX PTT nodes (Method 1)
  private htCablePttStream: MediaStream | null = null;
  private htCablePttSource: MediaStreamAudioSourceNode | null = null;
  private htCablePttGain: GainNode | null = null;
  private htCablePttActive = false;

  // Custom output audio routing (Method 1 & 3)
  private outputDestNode: MediaStreamAudioDestinationNode | null = null;
  private outputAudioEl: HTMLAudioElement | null = null;
  private selectedOutputDeviceId = '';

  // Method 2: USB Serial & Bluetooth BLE
  private serialPort: SerialPortLike | null = null;
  private serialReader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private btDevice: BluetoothDeviceLike | null = null;
  private btTxChar: BluetoothCharacteristicLike | null = null;

  private peerId = `rf-${Math.random().toString(36).slice(2, 8)}`;

  private onPacketCb: ((packet: OfflineRfMessage) => void) | null = null;
  private onCarrierCb: ((freqMhz: string, callsign: string, rssiDbm: number) => void) | null = null;
  private onRxPcmCb: ((pcmInt16: Int16Array, sampleRate: number) => void) | null = null;
  private nextHtTxPlayTime = 0;
  private lastHtWakeAt = 0;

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

  public setRxPcmCallback(cb: ((pcmInt16: Int16Array, sampleRate: number) => void) | null) {
    this.onRxPcmCb = cb;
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

  private async getOutputSinkNode(ctx: AudioContext): Promise<AudioNode> {
    if (!this.selectedOutputDeviceId) {
      return ctx.destination;
    }
    if (!this.outputDestNode) {
      this.outputDestNode = ctx.createMediaStreamDestination();
      const audio = new Audio();
      audio.srcObject = this.outputDestNode.stream;
      audio.autoplay = true;
      const sinkEl = audio as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
      if (typeof sinkEl.setSinkId === 'function') {
        try {
          await sinkEl.setSinkId(this.selectedOutputDeviceId);
        } catch {
          return ctx.destination;
        }
      }
      audio.play().catch(() => {});
      this.outputAudioEl = audio;
    }
    return this.outputDestNode;
  }

  public async setOutputDevice(deviceId: string): Promise<void> {
    this.selectedOutputDeviceId = deviceId;
    if (this.outputAudioEl) {
      const sinkEl = this.outputAudioEl as HTMLAudioElement & {
        setSinkId?: (id: string) => Promise<void>;
      };
      if (typeof sinkEl.setSinkId === 'function' && deviceId) {
        try {
          await sinkEl.setSinkId(deviceId);
        } catch {
          // Fallback ke output bawaan
        }
      }
    }
  }

  public async listAudioDevices(): Promise<AudioDeviceOption[]> {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      return devices
        .filter((d) => d.kind === 'audioinput' || d.kind === 'audiooutput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          kind: d.kind as 'audioinput' | 'audiooutput',
          label:
            d.label ||
            (d.kind === 'audioinput' ? `Mikrofon / Line-In ${idx + 1}` : `Speaker / Audio Out ${idx + 1}`),
        }));
    } catch {
      return [];
    }
  }

  public async startAudioRfMonitor(options?: {
    inputDeviceId?: string;
    passthroughSpeaker?: boolean;
  }): Promise<void> {
    const ctx = await this.ensureAudioContext();
    if (this.micStream) {
      this.stopAudioRfMonitor();
    }

    const audioConstraints: MediaTrackConstraints = {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    };
    if (options?.inputDeviceId) {
      audioConstraints.deviceId = { exact: options.inputDeviceId };
    }

    this.micStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
    this.micSource = ctx.createMediaStreamSource(this.micStream);
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.45;

    this.rxMonitorGain = ctx.createGain();
    this.rxMonitorGain.gain.value = options?.passthroughSpeaker ? 0.85 : 0;

    // ScriptProcessor captures PCM for LAN Gateway RoIP forwarding when active
    this.rxProcessor = ctx.createScriptProcessor(1024, 1, 1);
    const silentSink = ctx.createGain();
    silentSink.gain.value = 0;

    this.micSource.connect(this.analyser);
    this.analyser.connect(this.rxMonitorGain);
    this.rxMonitorGain.connect(ctx.destination);

    this.analyser.connect(this.rxProcessor);
    this.rxProcessor.connect(silentSink);
    silentSink.connect(ctx.destination);

    let resampleBuffer: number[] = [];
    this.rxProcessor.onaudioprocess = (ev) => {
      if (!this.onRxPcmCb) return;
      const input = ev.inputBuffer.getChannelData(0);
      const ratio = ctx.sampleRate / TARGET_SAMPLE_RATE;
      for (let i = 0; i < input.length; i += ratio) {
        const idx = Math.floor(i);
        if (idx < input.length) resampleBuffer.push(input[idx]);
      }
      while (resampleBuffer.length >= FRAME_SAMPLES) {
        const slice = resampleBuffer.slice(0, FRAME_SAMPLES);
        resampleBuffer = resampleBuffer.slice(FRAME_SAMPLES);
        const int16 = new Int16Array(FRAME_SAMPLES);
        for (let j = 0; j < FRAME_SAMPLES; j++) {
          const clamped = Math.max(-1, Math.min(1, slice[j]));
          int16[j] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
        }
        this.onRxPcmCb(int16, TARGET_SAMPLE_RATE);
      }
    };
  }

  public setSpeakerPassthrough(enabled: boolean) {
    if (this.rxMonitorGain && this.ctx) {
      this.rxMonitorGain.gain.setTargetAtTime(enabled ? 0.85 : 0, this.ctx.currentTime, 0.02);
    }
  }

  public stopAudioRfMonitor() {
    if (this.rxProcessor) {
      this.rxProcessor.disconnect();
      this.rxProcessor = null;
    }
    if (this.rxMonitorGain) {
      this.rxMonitorGain.disconnect();
      this.rxMonitorGain = null;
    }
    if (this.micSource) {
      this.micSource.disconnect();
      this.micSource = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    this.analyser = null;
  }

  // Method 1: Push-to-Talk directly into physical HT audio cable (VOX wake tone + mic voice + optional serial PTT)
  public async startHtCablePtt(options: {
    voxPreTone: boolean;
    preToneMs: number;
    micGain?: number;
  }): Promise<void> {
    if (this.htCablePttActive) return;
    const ctx = await this.ensureAudioContext();
    const sink = await this.getOutputSinkNode(ctx);

    await this.setSerialPtt(true);

    if (options.voxPreTone) {
      const osc = ctx.createOscillator();
      const toneGain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1180, ctx.currentTime);
      toneGain.gain.setValueAtTime(0.22, ctx.currentTime);
      osc.connect(toneGain);
      toneGain.connect(sink);
      const dur = Math.max(0.08, Math.min(0.45, options.preToneMs / 1000));
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + dur);
    }

    if (!this.htCablePttStream) {
      this.htCablePttStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
    }

    if (!this.htCablePttSource) {
      this.htCablePttSource = ctx.createMediaStreamSource(this.htCablePttStream);
      this.htCablePttGain = ctx.createGain();
      this.htCablePttGain.gain.value = options.micGain ?? 1.0;
      this.htCablePttSource.connect(this.htCablePttGain);
      this.htCablePttGain.connect(sink);
    } else if (this.htCablePttGain) {
      this.htCablePttGain.gain.setTargetAtTime(options.micGain ?? 1.0, ctx.currentTime, 0.015);
    }

    this.htCablePttActive = true;
  }

  public async stopHtCablePtt(): Promise<void> {
    if (!this.htCablePttActive) return;
    this.htCablePttActive = false;
    if (this.htCablePttGain && this.ctx) {
      this.htCablePttGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.015);
    }
    if (this.htCablePttSource) {
      this.htCablePttSource.disconnect();
      this.htCablePttSource = null;
    }
    if (this.htCablePttGain) {
      this.htCablePttGain.disconnect();
      this.htCablePttGain = null;
    }
    if (this.htCablePttStream) {
      this.htCablePttStream.getTracks().forEach((t) => t.stop());
      this.htCablePttStream = null;
    }
    await this.setSerialPtt(false);
  }

  // Method 3: Play incoming LAN audio out to physical HT cable (with optional VOX wake tone)
  public async playPcmToHtCable(
    pcmBytes: Uint8Array,
    sampleRate = TARGET_SAMPLE_RATE,
    voxWakeTone = true
  ): Promise<void> {
    if (pcmBytes.byteLength < 2) return;
    const ctx = await this.ensureAudioContext();
    const sink = await this.getOutputSinkNode(ctx);

    const nowMs = Date.now();
    if (voxWakeTone && nowMs - this.lastHtWakeAt > 900) {
      this.lastHtWakeAt = nowMs;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1180, ctx.currentTime);
      g.gain.setValueAtTime(0.18, ctx.currentTime);
      osc.connect(g);
      g.connect(sink);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.14);
      this.nextHtTxPlayTime = Math.max(this.nextHtTxPlayTime, ctx.currentTime + 0.15);
    }

    const sampleCount = Math.floor(pcmBytes.byteLength / 2);
    const view = new DataView(pcmBytes.buffer, pcmBytes.byteOffset, sampleCount * 2);
    const buf = ctx.createBuffer(1, sampleCount, sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      ch[i] = view.getInt16(i * 2, true) / 32768;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(sink);

    const now = ctx.currentTime;
    if (this.nextHtTxPlayTime < now) {
      this.nextHtTxPlayTime = now + 0.012;
    }
    src.start(this.nextHtTxPlayTime);
    this.nextHtTxPlayTime += buf.duration;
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

    this.bc?.postMessage({
      type: 'rf:packet',
      senderId: this.peerId,
      packet,
    });

    await this.writeSerialCommand(`TX:${options.freqMhz}|${options.callsign}|${options.text}\n`);
    await this.writeBluetoothText(`TX:${options.freqMhz}|${options.callsign}|${options.text}\n`);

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
      const sink = await this.getOutputSinkNode(ctx);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      gain.gain.value = 0.14;
      osc.connect(gain);
      gain.connect(sink);

      const bitDur = 0.018;
      let t = ctx.currentTime;
      const sampleChars = text.slice(0, 16);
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

  // Method 2A: Web Serial API for external USB Radio / SA818 / DRA818 / Arduino TNC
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

  public async setSerialPtt(active: boolean): Promise<void> {
    if (!this.serialPort) return;
    try {
      if (typeof this.serialPort.setSignals === 'function') {
        await this.serialPort.setSignals({
          requestToSend: active,
          dataTerminalReady: active,
        });
      }
      await this.writeSerialCommand(active ? 'AT+PTT=1\r\n' : 'AT+PTT=0\r\n');
    } catch {
      // Abaikan jika adapter tidak mendukung sinyal RTS/DTR
    }
  }

  public async tuneSerialFrequency(freqMhz: string, protocol: 'sa818' | 'at' = 'at'): Promise<void> {
    const f4 = Number(freqMhz).toFixed(4);
    if (protocol === 'sa818') {
      await this.writeSerialCommand(`AT+DMOSETGROUP=0,${f4},${f4},0000,4,0000\r\n`);
    } else {
      await this.writeSerialCommand(`AT+FREQ=${freqMhz}\r\n`);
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
      await this.setSerialPtt(false);
      await this.serialReader?.cancel();
      this.serialReader = null;
      await this.serialPort?.close();
      this.serialPort = null;
    } catch {
      this.serialPort = null;
    }
  }

  // Method 2B: Web Bluetooth BLE GATT UART (Nordic UART / HM-10 / Mobilinkd BLE)
  public isBluetoothSupported(): boolean {
    return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
  }

  public async connectBluetoothTnc(
    onLine: (line: string) => void,
    onDisconnect?: () => void
  ): Promise<{ ok: boolean; deviceName?: string }> {
    if (!this.isBluetoothSupported()) return { ok: false };

    const NUS_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
    const NUS_RX_CHAR = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';
    const NUS_TX_CHAR = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';
    const HM10_SERVICE = '0000ffe0-0000-1000-8000-00805f9b34fb';
    const HM10_CHAR = '0000ffe1-0000-1000-8000-00805f9b34fb';

    try {
      const nav = navigator as unknown as {
        bluetooth: {
          requestDevice: (opts: {
            acceptAllDevices?: boolean;
            optionalServices?: string[];
          }) => Promise<BluetoothDeviceLike>;
        };
      };

      const device = await nav.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: [NUS_SERVICE, HM10_SERVICE],
      });

      const server = await device.gatt?.connect();
      if (!server) return { ok: false };

      let txChar: BluetoothCharacteristicLike | null = null;
      let rxNotifyChar: BluetoothCharacteristicLike | null = null;

      try {
        const nus = await server.getPrimaryService(NUS_SERVICE);
        txChar = await nus.getCharacteristic(NUS_RX_CHAR);
        rxNotifyChar = await nus.getCharacteristic(NUS_TX_CHAR);
      } catch {
        const hm10 = await server.getPrimaryService(HM10_SERVICE);
        const rw = await hm10.getCharacteristic(HM10_CHAR);
        txChar = rw;
        rxNotifyChar = rw;
      }

      this.btDevice = device;
      this.btTxChar = txChar;

      if (rxNotifyChar) {
        const decoder = new TextDecoder();
        await rxNotifyChar.startNotifications();
        rxNotifyChar.addEventListener('characteristicvaluechanged', (ev: Event) => {
          const target = ev.target as unknown as BluetoothCharacteristicLike;
          if (target.value) {
            const text = decoder.decode(target.value).trim();
            if (text) onLine(text);
          }
        });
      }

      device.addEventListener?.('gattserverdisconnected', () => {
        this.btTxChar = null;
        onDisconnect?.();
      });

      return { ok: true, deviceName: device.name || 'BLE TNC/HT' };
    } catch {
      return { ok: false };
    }
  }

  public async writeBluetoothText(cmd: string): Promise<void> {
    if (!this.btTxChar) return;
    try {
      const bytes = new TextEncoder().encode(cmd);
      await this.btTxChar.writeValue(bytes);
    } catch {
      // Abaikan jika karakteristik tidak mendukung tulis
    }
  }

  public disconnectBluetoothTnc() {
    try {
      this.btDevice?.gatt?.disconnect();
    } catch {
      // Abaikan
    }
    this.btDevice = null;
    this.btTxChar = null;
  }

  public dispose() {
    this.stopHtCablePtt();
    this.stopAudioRfMonitor();
    this.disconnectSerialRadio();
    this.disconnectBluetoothTnc();
    if (this.outputAudioEl) {
      this.outputAudioEl.pause();
      this.outputAudioEl.srcObject = null;
      this.outputAudioEl = null;
    }
    this.bc?.close();
  }
}
