/**
 * iPad & Mac microphone recorder for back-to-back self-comparison.
 * Disables voice processing (noise suppression / echo cancellation / AGC) so real acoustic
 * guitar decay and timbre are preserved cleanly.
 */
import { getAudioContext, startPlayback, stopPlayback, type PlayPlan } from './engine';
import { readTake, saveTake, type Take, type TakeContext } from './takes';

type Capture = 'idle' | 'requesting' | 'recording' | 'saving';
let state: Capture = 'idle';
let mediaRecorder: MediaRecorder | undefined;
let requestId = 0;

export function recordingState() { return state; }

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

// The take belongs to the lick and key at Record, even if the microphone
// comes back from a permission prompt, an interruption or a page transition.
export async function record(context: TakeContext, onState: () => void): Promise<Take | undefined> {
  if (state !== 'idle') return;
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    throw new Error('Open Stringwork over HTTPS in a browser with microphone access.');
  }
  const request = ++requestId;
  state = 'requesting';
  onState();
  let stream: MediaStream | undefined;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    if (request !== requestId) return;
    const mimeType = ['audio/mp4', 'audio/webm;codecs=opus'].find(t => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const recordedAt = Date.now();
    const chunks: Blob[] = [];
    const blob = await new Promise<Blob>((resolve, reject) => {
      rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      rec.onerror = () => reject(new Error('Recording was interrupted.'));
      rec.onstop = () => resolve(new Blob(chunks, { type: chunks[0]?.type || rec.mimeType }));
      rec.start();
      mediaRecorder = rec;
      state = 'recording';
      onState();
    });
    stream.getTracks().forEach(t => t.stop());
    stream = undefined;
    if (!blob.size) throw new Error('No audio captured. Try a longer take.');
    state = 'saving';
    onState();
    const audio = await blob.arrayBuffer();
    // Keep the encoded original even if this browser cannot draw its waveform.
    let decoded: AudioBuffer | undefined;
    try {
      decoded = await getAudioContext().decodeAudioData(audio.slice(0));
    } catch { /* The original can still be saved to Files. */ }
    return await saveTake({
      ...context, recordedAt, id: crypto.randomUUID(), mime: blob.type,
      durationSec: decoded?.duration ?? (Date.now() - recordedAt) / 1000,
      peaks: decoded ? computePeaks(decoded) : [],
    }, audio);
  } finally {
    stream?.getTracks().forEach(t => t.stop());
    if (request === requestId) {
      state = 'idle';
      mediaRecorder = undefined;
      onState();
    }
  }
}

export function stopRecording() {
  if (state === 'requesting') {
    requestId++;
    state = 'idle';
  }
  if (mediaRecorder?.state === 'recording') {
    state = 'saving';
    mediaRecorder.stop();
    mediaRecorder.stream.getTracks().forEach(t => t.stop());
  }
}

let generation = 0;
let current: AudioBufferSourceNode | undefined;
let timer = 0;

export function stopTakePlayback() {
  generation++;
  clearTimeout(timer);
  if (current) {
    current.onended = null;
    current.stop();
    current = undefined;
  }
}

/** Start the context in the tap handler, before the first IndexedDB read.
 * Decode only the chosen one or two takes. Stopping cancels pending reads,
 * the original, the short pause, and either half of the comparison. */
export async function playTakes(takes: Take[], onStage: (id: string | null) => void, original?: PlayPlan) {
  stopPlayback();
  stopTakePlayback();
  const token = generation;
  const ctx = getAudioContext();
  onStage(original ? 'original' : takes[0].id);
  if (ctx.state !== 'running') await ctx.resume();
  const buffers = await Promise.all(takes.map(async take => ctx.decodeAudioData(await readTake(take.id))));
  if (generation !== token) return;

  function play(index: number) {
    if (generation !== token) return;
    onStage(takes[index].id);
    const src = ctx.createBufferSource();
    current = src;
    src.buffer = buffers[index];
    src.connect(ctx.destination);
    src.onended = () => {
      if (generation !== token) return;
      current = undefined;
      if (index + 1 < buffers.length) timer = window.setTimeout(() => play(index + 1), 450);
      else onStage(null);
    };
    src.start();
  }

  if (!original) return play(0);
  await startPlayback(original, {
    planAt: () => null,
    onEnd: () => { timer = window.setTimeout(() => play(0), 450); },
  });
}
