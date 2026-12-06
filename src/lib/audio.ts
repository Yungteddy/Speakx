const TARGET_SAMPLE_RATE = 16000;

export function downsampleTo16kInt16(input: Float32Array, inputSampleRate: number): Int16Array {
  if (inputSampleRate === TARGET_SAMPLE_RATE) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const clamped = Math.max(-1, Math.min(1, input[i]));
      out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    }
    return out;
  }

  const ratio = inputSampleRate / TARGET_SAMPLE_RATE;
  const outputLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(outputLength);

  for (let i = 0; i < outputLength; i++) {
    const srcIdx = i * ratio;
    const idx0 = Math.floor(srcIdx);
    const idx1 = Math.min(input.length - 1, idx0 + 1);
    const frac = srcIdx - idx0;
    const sample = input[idx0] * (1 - frac) + input[idx1] * frac;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  return out;
}

export function computeRmsLevel(pcm: Int16Array): number {
  if (pcm.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < pcm.length; i++) {
    const norm = pcm[i] / 32768;
    sum += norm * norm;
  }
  return Math.min(1, Math.sqrt(sum / pcm.length) * 3.2);
}

export function buildWavBlobFromChunks(chunks: Int16Array[]): Blob {
  let totalSamples = 0;
  for (const c of chunks) totalSamples += c.length;

  const dataByteLength = totalSamples * 2;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, TARGET_SAMPLE_RATE, true);
  view.setUint32(28, TARGET_SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i++) {
      view.setInt16(offset, chunk[i], true);
      offset += 2;
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

export class SpeakXAudioEngine {
  private ctx: AudioContext | null = null;
  private nextPlayTime = 0;
  private micStream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private analyserNode: AnalyserNode | null = null;
  private muteGain: GainNode | null = null;
  private frameBuffer: Int16Array[] = [];
  private bufferedSamples = 0;

  ensureContext(): AudioContext {
    if (!this.ctx || this.ctx.state === 'closed') {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  playToneCue(kind: 'tx-start' | 'roger-beep' | 'rx-squelch' | 'sensor-chirp'): void {
    try {
      const ctx = this.ensureContext();
      const now = ctx.currentTime;

      if (kind === 'tx-start') {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(920, now);
        osc.frequency.exponentialRampToValueAtTime(1240, now + 0.055);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.075);
      } else if (kind === 'roger-beep') {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(1320, now);
        osc.frequency.setValueAtTime(1040, now + 0.055);
        gain.gain.setValueAtTime(0.09, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.125);
      } else if (kind === 'rx-squelch') {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(740, now);
        gain.gain.setValueAtTime(0.06, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.055);
      } else if (kind === 'sensor-chirp') {
        // Dual-tone acoustic proximity handshake cue
        const freqs = [1880, 2240, 2680];
        freqs.forEach((f, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          const start = now + idx * 0.08;
          osc.type = 'sine';
          osc.frequency.setValueAtTime(f, start);
          gain.gain.setValueAtTime(0.09, start);
          gain.gain.exponentialRampToValueAtTime(0.001, start + 0.07);
          osc.connect(gain).connect(ctx.destination);
          osc.start(start);
          osc.stop(start + 0.075);
        });
      }
    } catch {
      // Audio playback blocked before user gesture
    }
  }

  scheduleIncomingPcm(pcm: Int16Array): void {
    const ctx = this.ensureContext();
    const audioBuffer = ctx.createBuffer(1, pcm.length, TARGET_SAMPLE_RATE);
    const channelData = audioBuffer.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) {
      channelData[i] = pcm[i] / 32768;
    }

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    if (this.nextPlayTime < now + 0.02) {
      this.nextPlayTime = now + 0.04;
    }
    source.start(this.nextPlayTime);
    this.nextPlayTime += audioBuffer.duration;
  }

  resetPlaybackQueue(): void {
    this.nextPlayTime = 0;
  }

  async startMicCapture(
    onPcmChunk: (pcm: Int16Array, rms: number) => void,
    onSpectrum?: (bars: number[]) => void
  ): Promise<void> {
    const ctx = this.ensureContext();
    this.micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    this.sourceNode = ctx.createMediaStreamSource(this.micStream);
    this.analyserNode = ctx.createAnalyser();
    this.analyserNode.fftSize = 64;

    this.processorNode = ctx.createScriptProcessor(2048, 1, 1);
    this.muteGain = ctx.createGain();
    this.muteGain.gain.value = 0;

    this.frameBuffer = [];
    this.bufferedSamples = 0;
    const freqData = new Uint8Array(this.analyserNode.frequencyBinCount);

    this.processorNode.onaudioprocess = (event) => {
      const input = event.inputBuffer.getChannelData(0);
      const pcm16 = downsampleTo16kInt16(input, ctx.sampleRate);
      this.frameBuffer.push(pcm16);
      this.bufferedSamples += pcm16.length;

      if (onSpectrum && this.analyserNode) {
        this.analyserNode.getByteFrequencyData(freqData);
        const bars = Array.from(freqData.slice(0, 20)).map((v) => Math.max(0.08, v / 255));
        onSpectrum(bars);
      }

      // Emit ~200ms frames (3200 samples @ 16kHz)
      if (this.bufferedSamples >= 3200) {
        const merged = new Int16Array(this.bufferedSamples);
        let pos = 0;
        for (const piece of this.frameBuffer) {
          merged.set(piece, pos);
          pos += piece.length;
        }
        this.frameBuffer = [];
        this.bufferedSamples = 0;
        onPcmChunk(merged, computeRmsLevel(merged));
      }
    };

    this.sourceNode.connect(this.analyserNode);
    this.analyserNode.connect(this.processorNode);
    this.processorNode.connect(this.muteGain);
    this.muteGain.connect(ctx.destination);
  }

  stopMicCapture(onRemainingChunk?: (pcm: Int16Array, rms: number) => void): void {
    if (this.bufferedSamples > 0 && onRemainingChunk) {
      const merged = new Int16Array(this.bufferedSamples);
      let pos = 0;
      for (const piece of this.frameBuffer) {
        merged.set(piece, pos);
        pos += piece.length;
      }
      onRemainingChunk(merged, computeRmsLevel(merged));
    }
    this.frameBuffer = [];
    this.bufferedSamples = 0;

    try {
      this.processorNode?.disconnect();
      this.analyserNode?.disconnect();
      this.sourceNode?.disconnect();
      this.muteGain?.disconnect();
    } catch {
      // Ignore disconnect cleanup errors
    }

    if (this.micStream) {
      for (const track of this.micStream.getTracks()) {
        track.stop();
      }
      this.micStream = null;
    }

    this.processorNode = null;
    this.analyserNode = null;
    this.sourceNode = null;
    this.muteGain = null;
  }
}
