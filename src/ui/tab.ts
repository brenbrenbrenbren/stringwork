/**
 * Crisp dark-mode interactive SVG guitar tablature.
 * Always displays Guitar Tab (even for fiddle/violin lines), with chord names + Nashville numbers
 * positioned at the exact beat of each change, clean articulations (h, p, /), loop shading,
 * editable note hit targets, and a smooth synchronized playhead.
 */
import { InkLayer, type Measure } from './ink';
import type { Mark } from '../audio/judge';
import { chordName, nashville, pitch } from '../core/theory';
import type { Bar, Key, NoteEvent, Span } from '../core/types';

export interface TabRenderState {
  bars: Bar[];
  /** Use the full score for spacing when hiding the harmony. */
  layoutBars?: Bar[];
  spans: Span[];
  key: Key;
  beats: 3 | 4;
  selectedBar: number | null;
  selectedNote: NoteEvent | null;
  loop: [number, number] | null;
  interactive?: boolean;
  compact?: boolean;
  marks?: Mark[];
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const STRING_NAMES = ['e', 'B', 'G', 'D', 'A', 'E'];

function svgEl(tag: string, attrs: Record<string, string | number>, children: (Node | string)[] = []): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  el.append(...children);
  return el;
}

// Reserve room around each printed fret, then distribute the remaining space
// by duration. The playhead, chord changes and tap targets all use this map.
function fretSpacing(bar: Bar, start: number, beats: number) {
  const radii = new Map([[start, 0], [start + beats, 0]]);
  for (const n of bar.notes) {
    const radius = n.spots.some(p => p.f >= 10) ? 12 : 9;
    radii.set(n.at, Math.max(radii.get(n.at) ?? 0, radius));
  }
  const times = [...radii.keys()].sort((a, b) => a - b);
  const gaps = times.slice(1).map((t, i) => ({
    beats: t - times[i],
    min: radii.get(times[i])! + radii.get(t)!,
  }));
  const minimum = gaps.reduce((sum, gap) => sum + gap.min, 0);
  return {
    minimum: minimum + 28,
    layout(width: number) {
      const inner = width - 28;
      const spare = Math.max(0, inner - minimum);
      const ideal = gaps.map(g => Math.max(0, g.beats * inner / beats - g.min));
      const total = ideal.reduce((a, b) => a + b, 0);
      const positions = [18];
      gaps.forEach((g, i) => {
        const room = total > 0 ? spare * ideal[i] / total : 0;
        positions.push(positions[i] + g.min * Math.min(1, inner / minimum) + room);
      });
      return (time: number) => {
        const right = times.findIndex(t => t >= time);
        if (right < 0) return positions[positions.length - 1];
        if (!right) return positions[0];
        const left = right - 1;
        const progress = (time - times[left]) / gaps[left].beats;
        return positions[left] + progress * (positions[right] - positions[left]);
      };
    },
  };
}

export class TabSheet {
  private svg = svgEl('svg', { class: 'tab-svg', role: 'img', 'aria-label': 'Guitar tablature' }) as SVGSVGElement;
  private playhead = svgEl('line', { class: 'tab-playhead', visibility: 'hidden' });
  private state: TabRenderState | null = null;
  private across = 2;
  private barWidth = 260;
  private positions: Array<(time: number) => number> = [];
  private leftGutter = 24;
  private gap = 18;
  private headH = 54;
  private footH = 34;
  private rowH = 54 + 18 * 5 + 34;
  private activeRow = -1;
  private compactHeight = 0;
  private rowsPerPage = 1;
  private pages = 1;
  private page = 0;
  private ink?: InkLayer;
  private observer: ResizeObserver;
  private resizeFrame = 0;

  constructor(
    private host: HTMLElement,
    private handlers: {
      ink?: {id:string; warn:(s:string)=>void};
      onBar?: (barIndex: number) => void;
      onNote?: (note: NoteEvent, barIndex: number) => void;
      onPage?: (index: number, count: number) => void;
    } = {},
  ) {
    host.append(this.svg);
    if (handlers.ink) this.ink=new InkLayer(this.svg,handlers.ink.id,host.closest('main')!,handlers.ink.warn);
    this.svg.addEventListener('click', (e) => this.handleClick(e));
    // Discover has a fixed viewport. Other views grow with the score.
    this.observer = new ResizeObserver(() => {
      const sameHeight = !this.state?.compact || this.compactHeight === this.host.clientHeight;
      if (this.resizeFrame || (sameHeight && this.host.clientWidth === Number(this.svg.getAttribute('width')))) return;
      this.resizeFrame = requestAnimationFrame(() => {
        this.resizeFrame = 0;
        this.draw();
      });
    });
    this.observer.observe(host);
  }

  destroy(): void {
    this.ink?.finish();
    this.observer.disconnect();
    cancelAnimationFrame(this.resizeFrame);
    this.svg.remove();
  }

  update(next: TabRenderState): void {
    this.state = next;
    this.page = 0;
    this.gap = next.compact ? 16 : next.marks ? 24 : 19;
    this.headH = next.compact ? 54 : 62;
    this.footH = next.compact ? 28 : 34;
    this.rowH = this.headH + this.gap * 5 + this.footH;
    this.draw();
  }

  movePage(delta: number): void {
    if (!this.state?.compact) return;
    this.setPage(Math.max(0, Math.min(this.pages - 1, this.page + delta)));
  }

  private setPage(index: number): void {
    this.page = index;
    const y = index * this.rowsPerPage * this.rowH;
    const h = Math.min(this.rowsPerPage, Math.ceil(this.state!.bars.length / this.across) - index * this.rowsPerPage) * this.rowH + 6;
    this.svg.setAttribute('viewBox', `0 ${y} ${this.host.clientWidth} ${h}`);
    this.svg.setAttribute('height', String(h));
    this.handlers.onPage?.(index, this.pages);
  }

  private beatX(beat: number): number {
    const s = this.state!;
    const bar = Math.max(0, Math.min(s.bars.length - 1, Math.floor(beat / s.beats + 1e-6)));
    const col = bar % this.across;
    const x0 = this.leftGutter + col * this.barWidth;
    return x0 + this.positions[bar](beat);
  }

  private stringY(barIndex: number, stringIdx: number): number {
    const row = Math.floor(barIndex / this.across);
    return row * this.rowH + this.headH + (5 - stringIdx) * this.gap;
  }

  private handleClick(e: MouseEvent): void {
    const s = this.state;
    if (!s || s.interactive === false) return;
    const rect = this.svg.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const row = Math.floor(py / this.rowH);
    const col = Math.max(0, Math.min(this.across - 1, Math.floor((px - this.leftGutter) / this.barWidth)));
    const barIdx = row * this.across + col;
    if (barIdx < 0 || barIdx >= s.bars.length) return;

    let closest: NoteEvent | null = null;
    let bestDist = 26;
    for (const n of s.bars[barIdx].notes) {
      for (const spot of n.spots) {
        const d = Math.hypot(this.beatX(n.at) - px, this.stringY(barIdx, spot.s) - py);
        if (d < bestDist) {
          bestDist = d;
          closest = n;
        }
      }
    }

    if (closest && this.handlers.onNote) this.handlers.onNote(closest, barIdx);
    else if (this.handlers.onBar) this.handlers.onBar(barIdx);
  }

  draw(): void {
    const s = this.state;
    const width = this.host.clientWidth;
    if (!s || width < 40) return;

    const layout = s.layoutBars ?? s.bars;
    const sparseFive = layout.length === 5 && layout.every(bar => bar.notes.length <= 7);
    const spacing = layout.map((bar, i) => fretSpacing(bar, i * s.beats, s.beats));
    const minBarW = Math.max(s.compact ? 162 : sparseFive ? 168 : 195, ...spacing.map(b => b.minimum));
    const avail = width - this.leftGutter - 4;
    const candidates = s.marks && s.bars.length === 4 && avail < 1120 ? [2, 1] : s.bars.length === 5 ? [5, 4, 2, 1] : [4, 2, 1];
    this.across = candidates.find((cols) => cols <= s.bars.length && avail / cols >= minBarW) ?? 1;
    if (s.compact && this.host.clientHeight >= 390 && s.bars.length === 4) this.across = Math.min(2, this.across);
    if (s.bars.length < this.across) this.across = Math.max(1, s.bars.length);
    this.barWidth = avail / this.across;
    this.positions = spacing.map(b => b.layout(this.barWidth));

    const rows = Math.ceil(s.bars.length / this.across);
    if (s.marks) {
      // Fit two complete systems on a music stand, including the stems.
      const available = parseFloat(getComputedStyle(this.host).maxHeight);
      this.gap = Math.min(30, Math.max(19, Math.floor((available - 198) / 10)));
      this.rowH = this.headH + this.gap * 5 + this.footH;
    }
    if (s.compact) {
      this.compactHeight = this.host.clientHeight;
      const height = Math.max(124, this.compactHeight - 6);
      this.rowsPerPage = Math.max(1, Math.min(rows, Math.floor(height / 153)));
      this.pages = Math.ceil(rows / this.rowsPerPage);
      const available = height / this.rowsPerPage;
      this.headH = available < 155 ? 44 : 55;
      this.footH = available < 155 ? 20 : 27;
      this.gap = Math.min(25, Math.floor((available - this.headH - this.footH) / 5));
      this.rowH = this.headH + this.gap * 5 + this.footH;
    }
    const totalH = rows * this.rowH + 6;
    this.svg.setAttribute('viewBox', `0 0 ${width} ${totalH}`);
    this.svg.setAttribute('width', String(width));
    this.svg.setAttribute('height', String(totalH));

    const nodes: SVGElement[] = [];
    const measures: Measure[]=[];
    const allNotes = s.bars.flatMap((b) => b.notes).sort((a, b) => a.at - b.at);

    // String names on left margin of each system row
    for (let r = 0; r < rows; r++) {
      for (let i = 0; i < 6; i++) {
        const y = r * this.rowH + this.headH + i * this.gap;
        nodes.push(svgEl('text', { class: 'tab-string-label', x: 8, y: y + 4 }, [STRING_NAMES[i]]));
      }
    }

    s.bars.forEach((bar, barIdx) => {
      const col = barIdx % this.across;
      const x0 = this.leftGutter + col * this.barWidth;
      const topY = this.stringY(barIdx, 5);
      const botY = topY + this.gap * 5;
      if (this.ink) {
        const notes=layout[barIdx].notes;
        const times=[...new Set(notes.map(n=>n.at))].sort((a,b)=>a-b);
        measures.push({
          left:x0,top:topY-this.headH,width:this.barWidth,height:this.rowH,gap:this.gap,head:this.headH,
          grid:[[barIdx*s.beats-0.25,x0],...times.map((t):[number,number]=>[t,this.beatX(t)]),[(barIdx+1)*s.beats,x0+this.barWidth]],
          notes:notes.flatMap(n=>[...n.spots].sort((a,b)=>pitch(b)-pitch(a)).map((spot,rank)=>({
            at:n.at,rank,x:this.beatX(n.at),y:this.stringY(barIdx,spot.s)
          })))
        });
      }
      const isLooped = !!s.loop && barIdx >= s.loop[0] && barIdx < s.loop[1];
      const isSelected = s.selectedBar === barIdx;

      nodes.push(
        svgEl('rect', {
          class: `tab-bar-bg${isLooped ? ' looped' : ''}${isSelected ? ' selected' : ''}`,
          x: x0 + 2,
          y: topY - this.headH + 8,
          width: this.barWidth - 4,
          height: this.rowH - 12,
          rx: 8,
        }),
      );

      // Six guitar strings
      for (let st = 0; st < 6; st++) {
        const y = topY + st * this.gap;
        nodes.push(svgEl('line', { class: 'tab-string', x1: x0, x2: x0 + this.barWidth, y1: y, y2: y }));
      }

      // Barlines
      nodes.push(svgEl('line', { class: 'tab-barline', x1: x0, x2: x0, y1: topY, y2: botY }));
      if (barIdx === s.bars.length - 1 || col === this.across - 1) {
        nodes.push(
          svgEl('line', {
            class: barIdx === s.bars.length - 1 ? 'tab-barline final' : 'tab-barline',
            x1: x0 + this.barWidth - 1,
            x2: x0 + this.barWidth - 1,
            y1: topY,
            y2: botY,
          }),
        );
      }

      if (bar.kept && s.interactive !== false && s.bars.some(b => !b.kept)) {
        nodes.push(svgEl('text', { class: 'tab-locked', x: x0 + this.barWidth - 10, y: topY - 34, 'text-anchor': 'end' }, ['held']));
      }

      // Chords + Nashville numbers directly above each chord change beat
      const barSpans = s.spans.filter((sp) => sp.at >= barIdx * s.beats - 1e-6 && sp.at < (barIdx + 1) * s.beats - 1e-6);
      for (const sp of barSpans) {
        const cx = this.beatX(sp.at) - 6;
        nodes.push(
          svgEl('text', { class: 'tab-chord', x: cx, y: topY - 26 }, [
            chordName(sp.chord, s.key),
            svgEl('tspan', { class: 'tab-nashville', dx: 6 }, [nashville(sp.chord, s.key)]),
          ]),
        );
      }

      // Notes & articulations
      const sorted = [...bar.notes].sort((a, b) => a.at - b.at);
      for (const note of sorted) {
        const x = this.beatX(note.at);
        const chosen = s.selectedNote === note;

        note.spots.forEach((spot, spotIdx) => {
          const y = this.stringY(barIdx, spot.s);
          const issue = s.marks?.find(m => m.at === note.at && m.midi === pitch(spot));
          const padW = spot.f >= 10 ? 22 : 15;

          if (note.how) {
            const prevNote = allNotes.filter((m) => m.at < note.at - 1e-6 && m.spots.some((q) => q.s === spot.s)).pop();
            const prevSpot = prevNote?.spots.find((q) => q.s === spot.s);
            if (prevNote && prevSpot) {
              const sameRow = Math.floor(Math.floor(prevNote.at / s.beats) / this.across) === Math.floor(barIdx / this.across);
              const fromX = sameRow ? this.beatX(prevNote.at) + (prevSpot.f >= 10 ? 12 : 9) : x - 20;
              if (note.how === 'slide') {
                const up = spot.f > prevSpot.f;
                nodes.push(
                  svgEl('line', {
                    class: 'tab-mark',
                    x1: fromX + 1,
                    y1: y + (up ? 5 : -5),
                    x2: x - padW / 2 - 2,
                    y2: y + (up ? -5 : 5),
                  }),
                );
              } else if (spotIdx === 0) {
                const arcStart = sameRow ? this.beatX(prevNote.at) : fromX;
                const midX = (arcStart + x) / 2;
                nodes.push(
                  svgEl('path', { class: 'tab-mark', d: `M${arcStart} ${y - 9} Q${midX} ${y - 18} ${x} ${y - 9}` }),
                  svgEl('text', { class: 'tab-art', x: midX, y: y - 16, 'text-anchor': 'middle' }, [
                    note.how === 'hammer' ? 'h' : 'p',
                  ]),
                );
              }
            }
          }

          nodes.push(
            svgEl('rect', {
              class: issue ? 'tab-pill issue ' + issue.kind : chosen ? 'tab-pill active' : 'tab-pill',
              x: x - padW / 2 - (chosen ? 3 : 1),
              y: y - (chosen ? 10 : 8),
              width: padW + (chosen ? 6 : 2),
              height: chosen ? 20 : 16,
              rx: 4,
            }),
            svgEl(
              'text',
              {
                class: issue ? 'tab-fret issue' : chosen ? 'tab-fret active' : note.ring ? 'tab-fret ring' : 'tab-fret',
                x,
                y: y + 5.5,
                'text-anchor': 'middle',
              },
              [String(spot.f)],
            ),
          );
          if (issue) {
            nodes.push(svgEl('text', { x, y: botY + 29, 'text-anchor': 'middle',
              class: 'issue-sign ' + issue.kind, 'aria-label': issue.kind },
              [({ missed: '×', early: '‹', late: '›', extra: '+' })[issue.kind]]));
          }
        });
      }

      // Clean rhythmic stems & beams beneath the 6 strings
      const uniqueTimes = [...new Set(sorted.map((n) => n.at))].map((at, idx, arr) => {
        const ownD = Math.min(...sorted.filter((n) => n.at === at).map((n) => n.d));
        const nextAt = arr[idx + 1] ?? (barIdx + 1) * s.beats;
        return { at, d: Math.min(ownD, nextAt - at) };
      });
      uniqueTimes.forEach((t, idx) => {
        if (s.marks?.some(m => m.at === t.at) || t.d >= 3.4) return;
        const x = this.beatX(t.at);
        const yTop = botY + 11;
        const h = 13;
        const beams = t.d < 0.45 ? 2 : t.d < 0.95 ? 1 : 0;
        nodes.push(svgEl('line', { class: 'tab-stem', x1: x, x2: x, y1: t.d >= 1.9 ? yTop + h * 0.45 : yTop, y2: yTop + h }));
        if (Math.abs((t.d % 1) - 0.5) < 0.02 && t.d > 1) {
          nodes.push(svgEl('circle', { class: 'tab-dot', cx: x + 5, cy: yTop + h - 1, r: 1.6 }));
        }
        const next = uniqueTimes[idx + 1];
        const prev = uniqueTimes[idx - 1];
        const beamNext = next && Math.floor(next.at + 1e-6) === Math.floor(t.at + 1e-6) && next.d < 0.95;
        const beamPrev = prev && Math.floor(prev.at + 1e-6) === Math.floor(t.at + 1e-6) && prev.d < 0.95;
        for (let b = 0; b < beams; b++) {
          const yB = yTop + h - b * 4.5;
          if (beamNext && (b === 0 || next.d < 0.45)) {
            nodes.push(svgEl('line', { class: 'tab-beam', x1: x - 0.6, x2: this.beatX(next.at) + 0.6, y1: yB, y2: yB }));
          } else if (!beamPrev || (b > 0 && prev.d >= 0.45)) {
            nodes.push(svgEl('line', { class: 'tab-beam', x1: beamPrev ? x - 6 : x, x2: beamPrev ? x : x + 6, y1: yB, y2: yB }));
          }
        }
      });
    });

    this.svg.replaceChildren(...nodes, this.playhead);
    this.ink?.layout(measures);
    const firstIssue = s.marks?.[0];
    if (firstIssue) {
      const row = Math.floor(firstIssue.at / s.beats / this.across);
      this.host.scrollTop = row * this.rowH;
    }
    if (s.compact) this.setPage(Math.min(this.pages - 1, this.page));
    this.activeRow = -1;
  }

  movePlayhead(beat: number | null): void {
    const s = this.state;
    if (beat === null || !s || this.positions.length !== s.bars.length) {
      this.playhead.setAttribute('visibility', 'hidden');
      this.activeRow = -1;
      return;
    }
    const barIdx = Math.max(0, Math.min(s.bars.length - 1, Math.floor(beat / s.beats)));
    const topY = this.stringY(barIdx, 5);
    const x = this.beatX(beat);
    this.playhead.setAttribute('visibility', 'visible');
    this.playhead.setAttribute('x1', String(x));
    this.playhead.setAttribute('x2', String(x));
    this.playhead.setAttribute('y1', String(topY - 12));
    this.playhead.setAttribute('y2', String(topY + this.gap * 5 + 12));

    const row = Math.floor(barIdx / this.across);
    if (row !== this.activeRow) {
      this.activeRow = row;
      if (s.compact) {
        const page = Math.floor(row / this.rowsPerPage);
        if (page !== this.page) this.setPage(page);
        return;
      }
      const scroller = this.host.closest('.tab-scroll');
      if (scroller && scroller.scrollHeight > scroller.clientHeight + 12) {
        scroller.scrollTo({ top: Math.max(0, row * this.rowH - 24), behavior: 'smooth' });
      }
    }
  }
}
