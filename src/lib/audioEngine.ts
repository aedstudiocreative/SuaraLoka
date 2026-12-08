import type { SplitChannelConfig } from '../types/comms';

export const TARGET_SAMPLE_RATE = 16000;
const FRAME_SAMPLES = 512; // 32ms frame @ 16kHz untuk latensi sangat rendah

interface ChannelAudioNodes {
  gain: GainNode;
  panner: StereoPannerNode;
  analyser: AnalyserNode;
  nextPlayTime: number;
  lastActivityAt: number;
}

export class WalkieAudioEngine {
  private ctx: AudioContext | null = null;
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private txAnalyser: AnalyserNode | null = null;
  private channelNodes = new Map<string, ChannelAudioNodes>();
  private splitConfigs = new Map<string, SplitChannelConfig>();
  private isTransmitting = false;
  private loopbackEnabled = false;
  private rogerBeepEnabled = true;
  private onPcmFrameCallback: ((pcmInt16: Int16Array, sampleRate: number) => void) | null = null;

  public async ensureContext(): Promise<AudioContext> {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    return this.ctx;
  }

  public setRogerBeep(enabled: boolean) {
    this.rogerBeepEnabled = enabled;
  }

  public setLoopback(enabled: boolean) {
    this.loopbackEnabled = enabled;
  }

  public updateSplitConfigs(configs: SplitChannelConfig[]) {
    this.splitConfigs.clear();
    const anySolo = configs.some((c) => c.solo);

    for (const cfg of configs) {
      this.splitConfigs.set(cfg.channelId, cfg);
      const nodes = this.channelNodes.get(cfg.channelId);
      if (nodes && this.ctx) {
        const effectivelyMuted = cfg.muted || (anySolo && !cfg.solo);
        const targetGain = effectivelyMuted ? 0 : Math.max(0, Math.min(1.2, cfg.volume));
        nodes.gain.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.015);
        nodes.panner.pan.setTargetAtTime(cfg.pan, this.ctx.currentTime, 0.015);
      }
    }
  }

  private getOrCreateChannelNodes(channelId: string): ChannelAudioNodes | null {
    if (!this.ctx) return null;
    let existing = this.channelNodes.get(channelId);
    if (existing) return existing;

    const gain = this.ctx.createGain();
    const panner = this.ctx.createStereoPanner();
    const analyser = this.ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.65;

    gain.connect(panner);
    panner.connect(analyser);
    analyser.connect(this.ctx.destination);

    const anySolo = Array.from(this.splitConfigs.values()).some((c) => c.solo);
    const cfg = this.splitConfigs.get(channelId);
    if (cfg) {
      const effectivelyMuted = cfg.muted || (anySolo && !cfg.solo);
      gain.gain.value = effectivelyMuted ? 0 : cfg.volume;
      panner.pan.value = cfg.pan;
    } else {
      gain.gain.value = anySolo ? 0 : 0.85;
      panner.pan.value = 0;
    }

    existing = {
      gain,
      panner,
      analyser,
      nextPlayTime: this.ctx.currentTime,
      lastActivityAt: 0,
    };
    this.channelNodes.set(channelId, existing);
    return existing;
  }

  public async startTransmit(onFrame: (pcmInt16: Int16Array, sampleRate: number) => void): Promise<void> {
    const ctx = await this.ensureContext();
    this.onPcmFrameCallback = onFrame;

    if (!this.micStream) {
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
    }

    if (!this.micSource) {
      this.micSource = ctx.createMediaStreamSource(this.micStream);
      this.txAnalyser = ctx.createAnalyser();
      this.txAnalyser.fftSize = 256;
      this.txAnalyser.smoothingTimeConstant = 0.55;

      // 1024 samples pada native rate (~21ms @ 48kHz) di-downsample ke 16kHz
      this.processor = ctx.createScriptProcessor(1024, 1, 1);

      const silentSink = ctx.createGain();
      silentSink.gain.value = 0;

      this.micSource.connect(this.txAnalyser);
      this.txAnalyser.connect(this.processor);
      this.processor.connect(silentSink);
      silentSink.connect(ctx.destination);

      let resampleBuffer: number[] = [];

      this.processor.onaudioprocess = (ev) => {
        if (!this.isTransmitting || !this.onPcmFrameCallback) return;
        const input = ev.inputBuffer.getChannelData(0);
        const inputRate = ctx.sampleRate;
        const ratio = inputRate / TARGET_SAMPLE_RATE;

        for (let i = 0; i < input.length; i += ratio) {
          const idx = Math.floor(i);
          if (idx < input.length) {
            resampleBuffer.push(input[idx]);
          }
        }

        while (resampleBuffer.length >= FRAME_SAMPLES) {
          const slice = resampleBuffer.slice(0, FRAME_SAMPLES);
          resampleBuffer = resampleBuffer.slice(FRAME_SAMPLES);
          const int16 = new Int16Array(FRAME_SAMPLES);
          for (let j = 0; j < FRAME_SAMPLES; j++) {
            const clamped = Math.max(-1, Math.min(1, slice[j]));
            int16[j] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
          }
          this.onPcmFrameCallback(int16, TARGET_SAMPLE_RATE);
        }
      };
    }

    this.isTransmitting = true;
    if (this.rogerBeepEnabled) {
      this.playToneBurst(1040, 0.045, 0.08);
    }
  }

  public stopTransmit() {
    if (this.isTransmitting && this.rogerBeepEnabled) {
      this.playToneBurst(880, 0.055, 0.08);
      setTimeout(() => this.playToneBurst(1320, 0.065, 0.07), 65);
    }
    this.isTransmitting = false;
    this.onPcmFrameCallback = null;
  }

  public async playIncomingPcm(channelId: string, pcmBytes: Uint8Array, sampleRate = TARGET_SAMPLE_RATE) {
    if (pcmBytes.byteLength < 2) return;
    const ctx = await this.ensureContext();
    const nodes = this.getOrCreateChannelNodes(channelId);
    if (!nodes) return;

    const sampleCount = Math.floor(pcmBytes.byteLength / 2);
    const view = new DataView(pcmBytes.buffer, pcmBytes.byteOffset, sampleCount * 2);
    const audioBuf = ctx.createBuffer(1, sampleCount, sampleRate);
    const floatData = audioBuf.getChannelData(0);

    for (let i = 0; i < sampleCount; i++) {
      floatData[i] = view.getInt16(i * 2, true) / 32768;
    }

    const source = ctx.createBufferSource();
    source.buffer = audioBuf;
    source.connect(nodes.gain);

    const now = ctx.currentTime;
    if (nodes.nextPlayTime < now) {
      nodes.nextPlayTime = now + 0.012; // micro jitter guard 12ms
    }
    source.start(nodes.nextPlayTime);
    nodes.nextPlayTime += audioBuf.duration;
    nodes.lastActivityAt = Date.now();
  }

  public isLoopbackOn(): boolean {
    return this.loopbackEnabled;
  }

  public getTxSpectrum(): Uint8Array {
    if (!this.txAnalyser || !this.isTransmitting) return new Uint8Array(0);
    const arr = new Uint8Array(this.txAnalyser.frequencyBinCount);
    this.txAnalyser.getByteFrequencyData(arr);
    return arr;
  }

  public getChannelLevel(channelId: string): number {
    const nodes = this.channelNodes.get(channelId);
    if (!nodes || Date.now() - nodes.lastActivityAt > 400) return 0;
    const data = new Uint8Array(nodes.analyser.frequencyBinCount);
    nodes.analyser.getByteTimeDomainData(data);
    let sumSq = 0;
    for (let i = 0; i < data.length; i++) {
      const normalized = (data[i] - 128) / 128;
      sumSq += normalized * normalized;
    }
    return Math.min(1, Math.sqrt(sumSq / data.length) * 3.5);
  }

  public getChannelSpectrum(channelId: string): Uint8Array {
    const nodes = this.channelNodes.get(channelId);
    if (!nodes || Date.now() - nodes.lastActivityAt > 400) return new Uint8Array(0);
    const data = new Uint8Array(nodes.analyser.frequencyBinCount);
    nodes.analyser.getByteFrequencyData(data);
    return data;
  }

  public playToneBurst(freqHz: number, durationSec: number, gainVal = 0.1) {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freqHz, this.ctx.currentTime);
    gain.gain.setValueAtTime(gainVal, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + durationSec);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();
    osc.stop(this.ctx.currentTime + durationSec);
  }

  public async playCallRingtone() {
    await this.ensureContext();
    this.playToneBurst(784, 0.16, 0.12);
    setTimeout(() => this.playToneBurst(988, 0.16, 0.12), 190);
    setTimeout(() => this.playToneBurst(1175, 0.28, 0.12), 380);
  }

  public dispose() {
    this.stopTransmit();
    if (this.processor) {
      this.processor.disconnect();
      this.processor = null;
    }
    if (this.micSource) {
      this.micSource.disconnect();
      this.micSource = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    if (this.ctx) {
      this.ctx.close();
      this.ctx = null;
    }
    this.channelNodes.clear();
  }
}
