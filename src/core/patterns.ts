import { chordTones, mod12, OPEN, pitch } from './theory';
import type { Chord, Lick, NoteEvent, Spot } from './types';

interface Scale {
  name: string;
  steps: number[];
  color: number;
  cue: string;
  // Two phrases per position. Semitones from a movable root, including register.
  phrases: [string, number[]][];
}

export const scales: Scale[] = [
  { name: 'Minor pentatonic', steps: [0,3,5,7,10], color: 3,
    cue: 'Let the minor third sing, then leave space before answering on the root.',
    phrases: [
      ['After the rain', [7,10,7,3,0,-2,3,0]], ['Loose thread', [0,3,7,5,3,-2,-5,0]],
      ['Low water', [3,0,-5,0,3,5,10,7]], ['Porch light', [10,7,3,5,7,10,15,12]],
      ['Night ferry', [12,7,10,12,7,5,3,0]], ['Long shadow', [7,3,0,5,3,10,7,12]],
    ] },
  { name: 'Major pentatonic', steps: [0,2,4,7,9], color: 9,
    cue: 'Hold the sixth over the minor chord. Hear how it softens the return home.',
    phrases: [
      ['Early light', [4,2,0,-3,0,2,-3,0]], ['Little bell', [0,7,4,9,4,2,4,0]],
      ['Skylark', [7,9,12,9,4,7,2,4]], ['Sunday train', [4,7,2,0,-3,-5,2,0]],
      ['Wheatfield', [12,9,7,4,9,14,9,12]], ['Blue glass', [7,4,9,12,9,7,2,0]],
    ] },
  { name: 'Blues', steps: [0,3,5,6,7,10], color: 6,
    cue: 'Brush past the flat fifth. Hear the tension disappear a fret away.',
    phrases: [
      ['Bent light', [3,7,6,5,0,-2,3,0]], ['Side door', [0,3,6,5,7,10,5,3]],
      ['Half step home', [7,6,5,0,3,10,7,12]], ['Smoke ring', [10,3,0,5,6,5,3,0]],
      ['Slow tide', [12,10,6,5,3,10,15,12]], ['Gravel road', [3,0,7,5,6,10,5,7]],
    ] },
  { name: 'Natural minor', steps: [0,2,3,5,7,8,10], color: 8,
    cue: 'Lean on the flat sixth over the minor IV, then hear it fall to the fifth.',
    phrases: [
      ['Winter sun', [0,3,7,8,7,2,3,0]], ['Still air', [7,3,5,8,7,10,5,3]],
      ['Deep bend', [3,2,-2,-4,-5,2,-2,0]], ['Grey wing', [10,12,7,8,7,5,2,3]],
      ['Hollow oak', [12,10,5,8,7,14,10,12]], ['Falling dusk', [7,12,10,8,7,2,5,0]],
    ] },
  { name: 'Dorian', steps: [0,2,3,5,7,9,10], color: 9,
    cue: 'Listen for the bright sixth over the major IV against the minor third at home.',
    phrases: [
      ['Clear water', [3,0,5,9,7,2,3,0]], ['Window seat', [7,10,3,9,5,10,7,3]],
      ['Green river', [0,3,2,-3,-5,-2,2,0]], ['Open sky', [10,7,12,9,5,2,0,3]],
      ['Trestle', [12,15,10,9,12,5,7,12]], ['High meadow', [3,7,10,9,7,14,10,12]],
    ] },
  { name: 'Mixolydian', steps: [0,2,4,5,7,9,10], color: 10,
    cue: 'Pair the flat seventh with the major third for a loose, unresolved dominant sound.',
    phrases: [
      ['Roadside', [4,7,0,-2,2,5,2,0]], ['Woodsmoke', [0,4,7,10,7,9,5,4]],
      ['Long way round', [7,4,9,10,2,5,4,0]], ['Back porch', [10,7,4,2,-2,0,5,4]],
      ['Windward', [12,7,9,10,14,9,7,12]], ['Red kite', [4,12,9,10,7,5,2,0]],
    ] },
];

export function shape(scale: Scale, tonic: number, low: number) {
  const spots: Spot[] = [];
  OPEN.forEach((midi,s) => {
    for (let f = low; f <= low + 4; f++)
      if (scale.steps.includes(mod12(midi + f - tonic))) spots.push({s,f});
  });
  return spots;
}

function closest<T>(items: T[], cost: (item: T) => number) {
  return items.reduce((a,b) => cost(a) <= cost(b) ? a : b);
}

function inPosition(board: Spot[], steps: number[], tonic: number) {
  const roots = board.map(pitch).filter(n => mod12(n) === tonic &&
    steps.every(i => board.some(p => pitch(p) === n+i)));
  const root = closest(roots, n => Math.abs(n + 4 - (58 + board[0].f)));
  return steps.map(i => board.find(p => pitch(p) === root+i)!);
}

// Choose a fretted, same-string crossing first. Voice the question below
// the shift and the answer above it (the reverse on the return journey).
function crossing(scale: Scale, tonic: number, low: number, dest: number) {
  const a = shape(scale, tonic, low), b = shape(scale, tonic, dest);
  const up = dest > low;
  const pairs = a.flatMap(from => b.filter(to => from.s === to.s && from.f && to.f &&
    (up ? from.f < dest && to.f > dest : from.f > low && to.f < low))
    .map(to => ({from,to})));
  const {from,to} = closest(pairs, p => 3*Math.abs(p.from.f-p.to.f) + Math.abs(2.7-p.from.s));
  const near = (board: Spot[], degree: number, anchor: Spot, offset: number) =>
    closest(board.filter(p => mod12(pitch(p)-tonic) === degree),
      p => Math.abs(pitch(p)-pitch(anchor)-offset));
  const third = scale.steps.includes(3) ? 3 : 4;
  const iv = scale.name === 'Major pentatonic' ? 9 : scale.name === 'Mixolydian' ? 10 : 5;
  const answer = scale.name === 'Major pentatonic' ? 7 : 5;
  const dir = up ? 1 : -1;
  const start = near(a, third, from, -5*dir);
  const middle = near(a, iv, from, -3*dir);
  const finish = near(b, 0, to, 4*dir);
  return [start, near(a, 0, start, 2*dir), middle, from, to,
    near(b, answer, to, 2*dir), near(b, scale.color, finish, -2*dir), finish];
}

const rhythms = [
  [0,1,1.5,2,3.5,4,5.5,6], [.5,1.25,1.5,2,3,4,4.75,6],
  [0,.75,1.5,2,3,4,5,6], [0,.5,1,2,3.5,4,5.5,6],
  [.5,1,1.5,2,2.75,4,5,6], [0,1.5,1.75,2,3,4,5.5,6],
];
export function patternId(mode: number, pos: number, line: number) {
  return 'pattern-' + mode + '-' + pos + '-' + line;
}
export function patternInfo(id: string) {
  const parts = /^pattern-([0-5])-([0-2])-([0-9])$/.exec(id);
  if (!parts) return;
  const [,mode,pos,line] = parts.map(Number);
  return {mode, pos, line, scale: scales[mode], low: pos*4, dest: pos === 2 ? 4 : (pos+1)*4};
}

// Keep 0–2 stable for saved scores, takes and handwritten notes.
export const lineOrder = [3,4,5,6,7,8,0,1,2,9];
export const lineNames = ['First song','Second song','Position slide','Triads · lower strings',
  'Triads · higher strings','Sevenths · lower strings','Sevenths · higher strings',
  'Climbing sequence','Falling turn','Scale warm-up'];

type Study = {spots:Spot[]; times:number[]; changes:Chord[]; cue:string};

function brokenChords(board:Spot[], tonic:number, mode:number, pos:number, line:number):Study {
  const seventh=line>=5, high=line%2===0;
  const chord=(delta:number,quality=''):Chord=>({root:mod12(tonic+delta),quality,bass:null});
  const major=mode===1 || mode===5;
  // Pentatonics contain only one complete seventh. Move its voices
  // through inversions rather than borrowing an out-of-shape fourth tone.
  const home=seventh ? (mode===1?chord(9,'m7'):chord(0,mode===5?'7':'m7')) : chord(0,major?'':'m');
  const neighbor=seventh
    ? [home,home,chord(0,'m7b5'),chord(5,'m7'),chord(5,'7'),chord(7,'m7')][mode]
    : [chord(3),chord(9,'m'),chord(3),chord(5,'m'),chord(5),chord(10)][mode];
  const changes=seventh?[home,neighbor]:[home,neighbor,neighbor,home];
  const target=40+pos*4+(high?20:9);
  const inversion=(pos+Number(high))%(seventh?4:3);
  const spots:Spot[]=[];
  const inversions:string[]=[];
  changes.forEach((chord,i)=>{
    const tones=chordTones(chord);
    const desired=(inversion+[0,1,2,1][i])%tones.length;
    const pool=board.filter(p=>tones.includes(mod12(pitch(p))));
    const windows=pool.flatMap((p,j)=>{
      const group=pool.slice(j,j+tones.length);
      if (new Set(group.map(s=>pitch(s))).size!==tones.length) return [];
      return [{group,bass:tones.indexOf(mod12(pitch(p))),center:(pitch(p)+pitch(group.at(-1)!))/2}];
    });
    const order=seventh
      ? (high ? [[3,2,0,1,2],[1,3,2,1,0]] : [[0,1,3,2,1],[2,3,1,0,1]])[i]
      : (high ? [[2,1,0],[1,0,2],[2,0,1],[2,1,0]] : [[0,1,2],[2,1,0],[0,2,1],[1,2,0]])[i];
    const last=spots.at(-1);
    const best=closest(windows,w=>Math.abs(w.center-target)+(w.bass===desired?0:6)
      +(last ? Math.abs(pitch(last)-pitch(w.group[order[0]]))*.65 : 0));
    spots.push(...order.map(index=>best.group[index]));
    inversions.push(['root','1st','2nd','3rd'][best.bass]);
  });
  const strings=spots.map(p=>6-p.s);
  const times=seventh ? (high?[0,.5,1.5,2,3.5,4,5,5.5,6,6.5]:[0,1,1.5,2,3,4,4.5,5.5,6,7])
    : (high?[.5,1,1.5,2,2.5,3,4,5,5.5,6,6.5,7]:[0,.5,1,2,3,3.5,4,4.5,5.5,6,6.5,7]);
  return {spots,times,changes,cue:'Strings '+Math.max(...strings)+'–'+Math.min(...strings)+' · Inversions '+inversions.join(' → ')};
}

// Each three-note cell has a destination on the next change. The answer
// turns back across the opening skip instead of retracing the same path.
function contour(scale:Scale, mode:number, board:Spot[], tonic:number, line:number, changes:Chord[]):Study {
  if (line===9) {
    const steps=[...scale.steps,12,...scale.steps.slice(1).reverse(),0];
    const offsets=[0,.5,1,1.5,2.5,3,3.5].slice(0,scale.steps.length);
    return {spots:inPosition(board,steps,tonic),times:[...offsets,...offsets.map(t=>t+4),7.75],
      changes:[changes[0],changes[0]],cue:'One octave up and back. Keep the volume even.'};
  }
  const rising=line===7;
  const climb=[
    [0,5,3, 5,10,7, 10,7,15, 12,10,12],
    [0,4,2, 9,7,4, 7,12,9, 12,9,12],
    [0,5,3, 5,6,7, 10,7,15, 12,10,12],
    [0,3,2, 5,8,7, 10,14,12, 15,14,12],
    [0,3,2, 5,9,7, 10,14,12, 15,14,12],
    [0,4,2, 5,10,9, 12,9,14, 12,10,12],
  ];
  const fall=[
    [12,7,10, 5,7,3, 5,0,3, 0,-2,0],
    [12,7,9, 4,7,2, 7,4,2, 0,-3,0],
    [12,7,10, 5,6,5, 10,7,3, 0,-2,0],
    [12,10,14, 8,7,3, 5,2,3, 0,-2,0],
    [12,10,14, 9,7,3, 5,2,3, 0,-2,0],
    [12,9,10, 5,9,7, 5,2,4, 0,-2,0],
  ];
  const times=rising?[0,.75,1,2,2.75,3,4,4.5,5,6,6.5,7]:[.5,1,1.5,2,2.5,3.5,4,5,5.5,6,6.75,7];
  return {spots:inPosition(board,(rising?climb:fall)[mode],tonic),times,changes,
    cue:rising?'Carry the first skip upward. Ease off as each figure turns.':'Let the high note ring. Play the last turn quietly.'};
}

export function patternFor(id: string, tonic: number): Lick | undefined {
  const info = patternInfo(id);
  if (!info) return;
  const {mode, scale, low, dest, pos, line} = info;
  const minor = scale.steps.includes(3);
  const home = minor ? 'm7' : mode === 5 ? '7' : '';
  const chord = (delta: number, quality = '') => ({root: mod12(tonic+delta), quality, bass:null});
  const changes = minor ? [chord(5, mode === 4 ? '7' : 'm7'), chord(10)]
    : mode === 1 ? [chord(9,'m7'), chord(7)] : [chord(10), chord(5)];
  const idx = pos*2+line;
  const shift = line === 2;
  const board=shape(scale,tonic,low);
  const chords=[chord(0,home),...changes,chord(0,home)];
  const arp=line>=3 && line<=6;
  const study=arp ? brokenChords(board,tonic,mode,pos,line)
    : line>=7 ? contour(scale,mode,board,tonic,line,chords) : undefined;
  const title = study ? scale.name+' · '+lineNames[line]+' · '+low+'–'+(low+4)
    : shift ? scale.name + ' · ' + low + ' → ' + dest : scale.phrases[idx][0];
  const spots = study?.spots ?? (shift ? crossing(scale,tonic,low,dest)
    : inPosition(board, scale.phrases[idx][1], tonic));
  const times = study?.times ?? (shift ? [0,1.5,2,3,3.5,4,5.5,6] : rhythms[idx]);
  const harmony=study?.changes ?? chords;
  const half=harmony.length/2;
  const notes = spots.map((spot,i): NoteEvent => {
    const at = times[i], prev = spots[i-1];
    const slur = prev?.s === spot.s && prev.f !== spot.f && at-times[i-1] <= .5 && Math.abs(prev.f-spot.f)<=3;
    return {at,d: Math.min((times[i+1] ?? (study?8:7.75))-at, i===spots.length-1 ? 1.75 : 1.25), spots:[spot],
      how: shift && i===4 ? 'slide' : slur ? spot.f > prev.f ? 'hammer' : 'pull' : undefined,
      vel: [0.8,.59,.64,.83,.62,.76,.57,.72][i%8], offsetMs: [0,9,4,0,-5,6,10,4][i%8]};
  });
  return {id,title,subtitle: scale.name + ' · frets ' + low + '–' + (low+4),
    touchstone: 'Patterns', teaches: study?.cue ?? (shift ? 'Keep one finger down through the slide.' : scale.cue),
    length:'short',defaultVoice:'steel', key:{tonic,minor}, beats:4, tempo:[76,84,72,84,80,76,78,86,82,72][line],
    chords:[harmony.slice(0,half),harmony.slice(half)],
    bars:[0,1].map(seed => ({seed,notes:notes.filter(n=>Math.floor(n.at/4)===seed)})),
    wish:{style:arp?'arpeggio':'melody',busy:2,where:'middle',acoustic:true,room:true},
    skills:[scale.name,arp?'Arpeggio':shift?'Slide':'Phrasing'],features:['melody']};
}
export const PATTERNS = scales.flatMap((_,m)=>[0,1,2].flatMap(pos=>
  lineOrder.map(line=>patternFor(patternId(m,pos,line),9)!)));
