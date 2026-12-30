import type { AppPreferences, Lick, NoteEvent, Spot } from './types';
import { playerFor } from './players';
import { pitch, readChords } from './theory';

// Each gesture changes the score, not just the description.
const voices = {
  space:'sparse phrasing', roll:'flatpicked rolls', pair:'double stops',
  bow:'offbeat pickups', thumb:'thumb and melody', sustain:'ringing voices',
  skip:'wide skips', steel:'a moving inner voice',
};
type Gesture=keyof typeof voices;
const gestures: Record<string,Gesture> = {
  'Blake Mills':'space','Bryan Sutton':'roll','Molly Tuttle':'roll','Tony Rice':'skip',
  'Mark Knopfler':'thumb','Tommy Emmanuel':'thumb','Chet Atkins':'thumb',
  'Darol Anger':'bow','Stuart Duncan':'pair','Brittany Haas':'bow','Bruce Molsky':'pair',
  'Julian Lage':'skip','Bill Frisell':'sustain','Greg Leisz':'steel','Martin Taylor':'pair',
};
function influence(line:Lick) {
  const player=playerFor(line.id)?.name;
  const gesture:Gesture=(player && gestures[player]) || (
    line.bars.some(b=>b.notes.some(n=>n.spots.length>1))?'pair':'skip');
  return {name:player??line.title,gesture};
}

// Five chord voices in ascending order, fretted for an acoustic in A.
// The outer pair of bars asks a question and resolves it. The middle
// bars answer across D and E7, handing the rhythm to the second player.
const shapes=[
  [[1,0],[2,2],[3,2],[4,2],[5,0]],
  [[2,0],[2,4],[3,2],[4,3],[5,2]],
  [[0,0],[2,2],[3,1],[4,3],[5,0]],
  [[1,0],[2,2],[3,2],[4,2],[5,5]],
];
function phrase(g:Gesture,bar:number,flip:boolean):NoteEvent[] {
  const shape=shapes[bar];
  const spot=(index:number):Spot=>({s:shape[index][0],f:shape[index][1]});
  const rise=(bar===0 || bar===2)!==flip;
  let indices=rise?[1,3,2,4,3]:[4,2,3,1,2];
  let times=[0,.75,1.5,2,3];
  switch(g) {
    case 'space': indices=rise?[1,3,4]:[4,2,1]; times=[0,1.5,2]; break;
    case 'roll': indices=rise?[2,3,4,2,4,3,2]:[4,3,2,4,2,3,2]; times=[0,.5,1,1.5,2,2.5,3]; break;
    case 'bow': times=[.5,1.25,1.5,2,3.5]; break;
    case 'thumb': indices=rise?[0,2,1,3,0,4]:[0,4,1,3,0,2]; times=[0,.5,1,1.5,2,2.75]; break;
    case 'pair': indices=rise?[2,3,4,3]:[4,3,2,3]; times=[0,1,2,3.5]; break;
    case 'sustain': indices=rise?[1,4,2,3]:[3,2,4,1]; times=[0,.75,2,2.75]; break;
    case 'steel': indices=[2,3,2]; times=[0,1.5,2]; break;
    case 'skip': indices=rise?[1,4,2,3,4]:[4,1,3,2,1]; break;
  }
  return indices.map((index,i)=>{
    const at=times[i], spots=[spot(index)];
    if (g==='pair' && at%2===0) spots.unshift(spot(index-1));
    if (g==='steel') spots.push(spot(4));
    const bass=g==='thumb' && index<2;
    return {at:bar*4+at,d:bass ? .32 : (times[i+1]??3.95)-at,spots,
      vel:bass ? .54 : at%2===0 ? .8 : .62,offsetMs:at%2===0?0:6,
      ring:g==='sustain'||g==='steel'||(g==='thumb'&&!bass)};
  });
}

export function likedLines(prefs:AppPreferences,catalog:Lick[]) {
  const byId=new Map(catalog.map(l=>[l.id,l]));
  return prefs.swipes.filter(s=>s.verdict==='like'||s.verdict==='favourite')
    .flatMap(s=>byId.get(s.id)??[]).reverse();
}

export function dailySession(seed:Lick,liked:Lick[],date=new Date()):Lick[] {
  const day=Math.floor(Date.UTC(date.getFullYear(),date.getMonth(),date.getDate())/86400000);
  const rest=liked.filter(l=>l.id!==seed.id);
  const offset=day%Math.max(1,rest.length);
  const pool=rest.slice(offset).concat(rest.slice(0,offset));
  const named=pool.filter(l=>playerFor(l.id));
  const first=playerFor(seed.id)?seed:named[0]??seed;
  const a=influence(first);
  const partner=named.find(l=>influence(l).name!==a.name && influence(l).gesture!==a.gesture)
    ?? named.find(l=>influence(l).name!==a.name) ?? pool.find(l=>l!==first);
  const b=partner?influence(partner):{...a};
  if (a.gesture===b.gesture) {
    // With only one influence, give its phrase a contrasting answer.
    const second:Record<Gesture,Gesture>={roll:'skip',pair:'bow',space:'sustain',bow:'pair',
      thumb:'skip',steel:'sustain',sustain:'space',skip:'roll'};
    b.gesture=second[a.gesture];
    if (!partner || a.name===b.name) b.name='Your answer';
  }
  const key={tonic:9,minor:false};
  // Borrow the direction of the chosen line’s first interval, then
  // invert it on alternating days. Keep all pitches inside the new harmony.
  const opening=seed.bars.flatMap(bar=>bar.notes).slice(0,2);
  const descending=opening.length>1 && pitch(opening[1].spots[0])<pitch(opening[0].spots[0]);
  const flip=descending!==(day%2===1);
  const gesturesByBar=day%3===0?[a.gesture,b.gesture,b.gesture,a.gesture]:[a.gesture,b.gesture,a.gesture,b.gesture];
  const variation:Lick={
    id:['blend',day,seed.id,first.id,partner?.id??'solo'].join('-'),title:'Today’s variation',
    subtitle:'Four bars in your style',touchstone:'Daily session',
    teaches:a.name+' · '+voices[a.gesture]+'  /  '+b.name+' · '+voices[b.gesture],
    length:'short',tempo:84,beats:4,defaultVoice:'steel',key,
    chords:readChords('A | D | E7 | A',key).bars,
    bars:gesturesByBar.map((g,i)=>({seed:day+i,notes:phrase(g,i,flip)})),
    skills:[voices[a.gesture],voices[b.gesture]],features:['skill:arpeggio'],
    wish:{style:'arpeggio',busy:2,where:'middle',acoustic:true,room:true},
  };
  const picks=new Set([seed,first,...(partner?[partner]:[]),...pool]);
  return [...Array.from(picks).slice(0,3),variation];
}
