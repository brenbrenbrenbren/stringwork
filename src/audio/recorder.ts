/**
 * iPad & Mac microphone recorder for back-to-back self-comparison.
 * Disables voice processing (noise suppression / echo cancellation / AGC) so real acoustic
 * guitar decay and timbre are preserved cleanly.
 */
import { getAudioContext, startPlayback, stopPlayback, type PlayPlan } from './engine';

export interface RecordedTake {
  buffer: AudioBuffer;
  peaks: number[];
  durationSec: number;
  recordedAt: number;
}

let mediaRecorder: MediaRecorder | null = null;
let stream: MediaStream | null = null;
let chunks: Blob[] = [];
let playbackNode: AudioBufferSourceNode | null = null;
let compareTimer = 0;
let lastTake: RecordedTake | null = null;

export function getLastTake(): RecordedTake | null {
  return lastTake;
}

export function clearTake(): void {
  stopTakePlayback();
  lastTake = null;
}

export function isRecording(): boolean {
  return mediaRecorder !== null && mediaRecorder.state === 'recording';
}

function computePeaks(buffer: AudioBuffer, bars = 72): number[] {
  const data = buffer.getChannelData(0);
  const step = Math.max(1, Math.floor(data.length / bars));
  const peaks: number[] = [];
  let max = 0.001;
  for (let i = 0; i < bars; i++) {
    let peak = 0;
    const end = Math.min(data.length, (i + 1) * step);
    for (let j = i * step; j < end; j++) {
      const v = Math.abs(data[j]);
      if (v > peak) peak = v;
    }
    peaks.push(peak);
    if (peak > max) max = peak;
  }
  return peaks.map((p) => p / max);
}

export async function startRecording(): Promise<void> {
  stopTakePlayback();
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone recording requires HTTPS (or localhost) in Safari.');
  }
  stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
  });
  chunks = [];
  const mime = MediaRecorder.isTypeSupported('audio/mp4')
    ? 'audio/mp4'
    : MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : '';
  mediaRecorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
  mediaRecorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };
  mediaRecorder.start();
}

export async function stopRecording(): Promise<RecordedTake | null> {
  if (!mediaRecorder) return null;
  const rec = mediaRecorder;
  mediaRecorder = null;
  const blob = await new Promise<Blob>((resolve) => {
    rec.onstop = () => resolve(new Blob(chunks, { type: rec.mimeType || 'audio/mp4' }));
    rec.stop();
  });
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;

  const ctx = getAudioContext();
  if (ctx.state === 'suspended') await ctx.resume();
  const buffer = await ctx.decodeAudioData(await blob.arrayBuffer());
  lastTake = {
    buffer,
    peaks: computePeaks(buffer),
    durationSec: buffer.duration,
    recordedAt: Date.now(),
  };
  return lastTake;
}

export function stopTakePlayback(): void {
  clearTimeout(compareTimer);
  if (playbackNode) {
    playbackNode.onended = null;
    try {
      playbackNode.stop();
    } catch {
      // ignore
    }
    playbackNode = null;
  }
}

export async function playMyTake(onEnded?: () => void): Promise<void> {
  if (!lastTake) return;
  stopPlayback();
  stopTakePlayback();
  const ctx = getAudioContext();
  if (ctx.state === 'suspended') await ctx.resume();
  const src = new AudioBufferSourceNode(ctx, { buffer: lastTake.buffer });
  src.connect(ctx.destination);
  src.onended = () => {
    playbackNode = null;
    onEnded?.();
  };
  playbackNode = src;
  src.start();
}

/** Play Original phrase once, pause half a second, then play Your recording back to back. */
export async function playBackToBack(plan: PlayPlan, onStage: (stage: 'original' | 'mine' | 'done') => void): Promise<void> {
  if (!lastTake) return;
  stopTakePlayback();
  onStage('original');
  await startPlayback(plan, {
    planAt: () => null,
    onEnd: () => {
      compareTimer = window.setTimeout(() => {
        onStage('mine');
        void playMyTake(() => onStage('done'));
      }, 450);
    },
  });
}
