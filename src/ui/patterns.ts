import { lineNames, lineOrder, patternInfo, scales, shape } from '../core/patterns';
import { mod12, noteName, pitch } from '../core/theory';
import type { Lick, Spot } from '../core/types';

export function patternPanel(lick: Lick, saved: boolean, hidden: boolean) {
  const {mode, pos, line, scale, low, dest} = patternInfo(lick.id)!;
  const {key} = lick;
  const shift = line === 2;
  const start = shift ? Math.min(low,dest) : low;
  const board = shape(scale,key.tonic,start);
  if (shift) board.push(...shape(scale,key.tonic,start+4).filter(p=>p.f>start+4));
  const used = lick.bars.flatMap(b=>b.notes.flatMap(n=>n.spots));
  const count = shift ? 9 : 5;
  const width = 360/count;
  const x = (f: number)=>24+(f-start+.5)*width;
  const y = (s: number)=>148-s*23;
  const root = noteName(key.tonic,key);
  // Spell the color by its diatonic letter (A blues has Eb, not D#).
  const letters = 'CDEFGAB';
  const degree = ({3:3,6:5,8:6,9:6,10:7} as Record<number,number>)[scale.color];
  const letter = (letters.indexOf(root[0])+degree-1)%7;
  const accidental = mod12(key.tonic+scale.color-[0,2,4,5,7,9,11][letter]);
  const color = letters[letter]+(accidental>6 ? '♭'.repeat(12-accidental) : '♯'.repeat(accidental));
  const isRoot = (p: Spot)=>mod12(pitch(p))===key.tonic;
  const roots = board.filter(isRoot).map(p=>'string '+(6-p.s)+' fret '+p.f).join(', ');
  return `<section class="patterns" aria-label="Patterns">
    <div class="pattern-copy">
      <div class="pattern-row">
        <label>${root} <select aria-label="Scale" id="pattern-mode">
          ${scales.map((s,i)=>`<option value="${i}" ${i===mode?'selected':''}>${s.name}</option>`).join('')}
        </select></label>
        <button data-act="pattern-save" ${saved?'disabled':''}>${saved?'✓ Saved':'+ Save'}</button>
      </div>
      <div class="pattern-row" role="group" aria-label="Fret position">
        ${[0,4,8].map((f,i)=>`<button data-act="pattern-pos" data-index="${i}" aria-pressed="${pos===i}">Frets ${f}–${f+4}</button>`).join('')}
      </div>
      <div class="pattern-row" role="group" aria-label="Musical line">
        <select id="pattern-line" aria-label="Study">
          ${lineOrder.map(i=>`<option value="${i}" ${line===i?'selected':''}>${i<2?scale.phrases[pos*2+i][0]:lineNames[i]}</option>`).join('')}
        </select>
        <button data-act="pattern-line" data-index="2" aria-pressed="${shift}">Slide → ${dest}–${dest+4}</button>
      </div>
      <p>${line>=3?lick.teaches+' ':''}<strong>${color}</strong> · ${scale.cue}</p>
    </div>
    ${hidden?'':`<figure>
      <svg viewBox="0 0 390 162" role="img" aria-label="${root} ${scale.name}. Roots on ${roots}">
        ${Array.from({length:count},(_,i)=>`<text x="${x(i+start)}" y="10">${i+start}</text>
          <path d="M${24+i*width} 25v123" stroke="${!start && i===1?'var(--ink-soft)':'var(--hairline-strong)'}"/>`).join('')}
        ${[...'EADGBe'].map((s,i)=>`<text x="8" y="${y(i)}">${s}</text><path d="M24 ${y(i)}h360" stroke="var(--ink-muted)" stroke-width="${1.35-i*.15}"/>`).join('')}
        ${shift?`<path stroke="var(--amber)" stroke-width="4" d="M${x(used[3].f)} ${y(used[3].s)}H${x(used[4].f)}"/>`:''}
        ${board.map(p=>{
          const hit=used.some(n=>p.f===n.f && p.s===n.s);
          const r=isRoot(p);
          const label=r?'R':mod12(pitch(p)-key.tonic)===scale.color?color:'';
          const accent=r?'var(--amber)':label?'#ffd5ac':'var(--ink-soft)';
          return `<g transform="translate(${x(p.f)} ${y(p.s)})">
            <circle r="${label?10:hit?7:4.5}" stroke="${accent}" stroke-width="1.5" fill="${hit?label?accent:'var(--ink)':'var(--bg)'}"/>
            ${label?`<text style="fill:${hit?'var(--bg)':accent};font-size:${label.length>1?10:12}px">${label}</text>`:''}</g>`;
        }).join('')}
      </svg>
      <figcaption>R · ${root} root &emsp; ● This line &emsp; ○ Shape</figcaption>
    </figure>`}
  </section>`;
}
