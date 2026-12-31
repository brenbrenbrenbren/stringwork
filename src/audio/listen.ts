import { calibrate, profile, saveCheck } from './calibration';
import { clickMetronome, getAudioContext, resumeAudio, stopPlayback } from './engine';
import { GuitarMeter, type Frame } from './guitar-meter';
import { judgeRep, type Phrase, type Verdict } from './judge';

// Bundled with both the portable player and the offline web app. Capture
// small blocks on the audio clock. The mic never feeds the output channel.
// Filter before decimation, then keep only an overlapping window on the UI
// thread. Only pitch, level and timing measurements live until the verdict.
const processor = `
class GuitarInput extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate >= 80000 ? 8 : sampleRate >= 40000 ? 4 : 2;
    this.block = new Float32Array(1024 / this.step);
    this.used = 0;
    this.live = true;
    this.port.onmessage = () => { this.live = false; };
  }
  process(inputs) {
    if (!this.live) return false;
    const data = inputs[0][0];
    if (!data) return true;
    for (let i = 0; i < data.length; i += this.step) {
      if (!this.used) this.time = (currentFrame + i) / sampleRate;
      let sum = 0;
      for (let k = i; k < i + this.step; k++) sum += data[k];
      this.block[this.used++] = sum / this.step;
      if (this.used === this.block.length) {
        this.port.postMessage({ time: this.time, samples: this.block, rate: sampleRate / this.step });
        this.used = 0;
      }
    }
    return true;
  }
}
registerProcessor('guitar-input', GuitarInput);
`;

let moduleReady: Promise<void> | undefined;
async function prepareMic(c: AudioContext) {
  const url = URL.createObjectURL(new Blob([processor], { type: 'text/javascript' }));
  try {
    await c.audioWorklet.addModule(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

interface Handlers {
  pause?:()=>number;
  check?: (message:string) => void;
  phrase: () => Phrase;
  tick: (beat: number | null, count: number, bar: number) => void;
  result: (verdict: Verdict) => void;
  problem: (message: string) => void;
}

export class Listener {
  private stopped = false;
  private stream?: MediaStream;
  private mic?: MediaStreamAudioSourceNode;
  private node?: AudioWorkletNode;
  private timer = 0;
  private next = 0;
  private session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  private previous?: string;

  constructor(private events: Handlers) {}

  private problem(message: string) {
    if (this.stopped) return;
    this.stop();
    this.events.problem(message);
  }

  async start() {
    if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext || !window.AudioWorkletNode) {
      this.problem('Open the HTTPS app in Safari or Chrome to use the mic.');
      return;
    }
    try {
      const ctx = getAudioContext();
      if (this.session) {
        this.previous = this.session.type;
        try { this.session.type = 'play-and-record'; } catch { /* Optional routing hint. */ }
      }
      // Unlock audio and request the mic inside the same deliberate tap.
      void resumeAudio(ctx).catch(() => {});
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      if (this.stopped) {
        stream.getTracks().forEach(t => t.stop());
        return;
      }
      this.stream = stream;
      const track = stream.getAudioTracks()[0];
      track.onended = () => this.problem('Mic disconnected. Check the input and try again.');
      track.onmute = () => this.problem('Mic muted. Check the input and try again.');
      await resumeAudio(ctx);
      if (this.stopped) return;
      moduleReady ??= prepareMic(ctx).catch(error => { moduleReady = undefined; throw error; });
      await moduleReady;
      if (this.stopped) return;
      const node = this.node = new AudioWorkletNode(ctx, 'guitar-input', { channelCount: 1, channelCountMode: 'explicit' });
      node.onprocessorerror = () => this.problem('Mic interrupted. Try again.');
      this.mic = ctx.createMediaStreamSource(stream);
      this.mic.connect(new BiquadFilterNode(ctx, { type: 'highpass', frequency: 60 }))
        .connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 3250 }))
        .connect(node).connect(ctx.destination);
      this.listen(ctx, node);
    } catch (error) {
      const denied = error instanceof DOMException && error.name === 'NotAllowedError';
      this.problem(denied ? 'Allow microphone access for Stringwork, then try again.'
        : 'Couldn’t start the mic. Check your input and try again.');
    }
  }

  private listen(ctx: AudioContext, node: AudioWorkletNode) {
    const plan = this.events.check ? {notes:[],tempo:60/.65,beats:4,loop:[0,5] as [number,number]} : this.events.phrase();
    const beat = 60 / plan.tempo;
    const first = ctx.currentTime + .22;
    const start = first + plan.beats * beat;
    const end = start + (plan.loop[1] - plan.loop[0]) * beat;
    const frames: Frame[] = [];
    let meter: GuitarMeter | undefined;
    let lastInput = performance.now();
    let click = first;
    let ordinal = 0;
    node.port.onmessage = ({ data }) => {
      if (this.stopped) return;
      meter ??= new GuitarMeter(data.rate);
      frames.push(...meter.push(data.samples, data.time));
      lastInput = performance.now();
    };

    const tick = () => {
      if (ctx.state !== 'running' || performance.now() - lastInput > 1100 || document.hidden) {
        this.problem('Listening paused. Check the mic and try again.');
        return;
      }
      const now = ctx.currentTime;
      while (click < (this.events.check ? start : end) - .001 && click <= now + .3) {
        if (now - click > .035) {
          this.problem('The click was interrupted. Try again.');
          return;
        }
        clickMetronome(click, ordinal++ % plan.beats === 0, true);
        click += beat;
      }
      const pos = (now - (ctx.outputLatency || 0) - start) / beat;
      const here = plan.loop[0] + pos;
      const playing = pos >= 0 && here < plan.loop[1];
      const count = Math.floor(pos) + plan.beats;
      this.events.tick(playing ? here : null, count < 0 || here >= plan.loop[1] ? 0 : count % plan.beats + 1,
        playing ? Math.floor(here / plan.beats) + 1 : 0);
      if (now < end + .36) return;
      clearInterval(this.timer);
      node.port.onmessage = null;
      const latency = (this.stream?.getAudioTracks()[0]?.getSettings() as { latency?: number })?.latency;
      const delay = Math.min(.28, (ctx.outputLatency || 0) + (latency ?? .04));
      if (this.events.check) {
        const measured=calibrate(frames,start);
        this.stop();
        this.events.check(typeof measured==='string'?measured:saveCheck(measured));
        return;
      }
      const saved=profile();
      const result = judgeRep(plan, frames, start, saved?.delay ?? delay, saved?.level);
      if (result.grade === 'unclear') this.stop();
      this.events.result(result);
      if (!this.stopped) {
        this.next = window.setTimeout(() => this.listen(ctx, node), this.events.pause?.() ?? 850);
      }
    };
    this.timer = window.setInterval(tick, 22);
    tick();
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    clearInterval(this.timer);
    clearTimeout(this.next);
    stopPlayback();
    this.mic?.disconnect();
    if (this.node) {
      this.node.port.onmessage = null;
      this.node.port.postMessage('stop');
      this.node.disconnect();
      this.node.port.close();
    }
    this.stream?.getTracks().forEach(t => t.stop());
    if (this.session && this.previous) {
      try { this.session.type = this.previous; } catch { /* Optional routing hint. */ }
    }
  }
}
