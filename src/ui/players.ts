import { players, playerFor } from '../core/players';
import { describeLick, traitName } from '../core/taste';
import type { AppPreferences, Lick } from '../core/types';
import { esc } from './html';

export function playerDirectory(selected:string,catalog:Lick[]) {
  const order=[...players].sort((a,b)=>Number(b.name===selected)-Number(a.name===selected));
  return `<div class="sheet-head"><h2>Player notebook</h2><button data-act="close-modal">Done</button></div>
    <p class="taste-note">Watch the reference, then try an original study on guitar. Each study explores a technique in a new phrase.</p>
    ${order.map(p=>`<section class="player-entry"><small>${p.instrument}</small><h3>${p.name}</h3>
      <p>${p.cue}</p>
      <a href="https://www.youtube.com/watch?v=${p.video}" rel="noopener noreferrer" target="_blank">▶ &nbsp;${p.clip} ↗</a>
      ${p.scores.map(id=>catalog.find(l=>l.id===id)).map(l=>l?`<button data-pick-practice="${l.id}">${esc(l.title)} <span>Practice →</span></button>`:'').join('')}
    </section>`).join('')}`;
}

export function styleStory(prefs:AppPreferences,catalog:Lick[]) {
  const rated=prefs.swipes.filter(s=>s.verdict!=='later').slice(-prefs.tasteCount);
  const summary=(items:{features:string[];weight:number}[])=>{
    const counts=new Map<string,number>();
    for (const {features,weight} of items) for (const f of features) {
      if (/^(player|skill|style):/.test(f)) counts.set(f,(counts.get(f)??0)+weight);
    }
    const ranked=[...counts].filter(([,n])=>n>0).sort((a,b)=>b[1]-a[1]).map(([k])=>k);
    const player=ranked.find(f=>f.startsWith('player:'));
    const traits=ranked.filter(f=>!f.startsWith('player:')).map(traitName);
    return esc([player?traitName(player):'',...[...new Set(traits)].slice(0,2)].filter(Boolean).join(' · ')||'Still exploring');
  };
  const votes=rated.map(s=>({features:s.features.concat(playerFor(s.id) && !s.features.some(f=>f.startsWith('player:'))?
    ['player:'+playerFor(s.id)!.name]:[]),weight:s.verdict==='pass'?-1:s.verdict==='favourite'?2:1}));
  const reps=catalog.filter(l=>prefs.progress[l.id]?.totalReps).map(l=>({
    features:describeLick(l).features,weight:prefs.progress[l.id].totalReps
  }));
  return `<div class="style-story">
    ${prefs.tasteCount && votes.length>10?`<small>Earlier picks</small><p>${summary(votes.slice(0,-10))}</p>`:''}
    ${prefs.tasteCount?`<small>Last ${Math.min(10,votes.length)} ratings</small><p>${summary(votes.slice(-10))}</p>`:''}
    ${reps.length?`<small>In your hands · ${reps.reduce((a,b)=>a+b.weight,0)} logged reps</small><p>${summary(reps)}</p>`:''}
    <button data-act="players">Browse the player notebook →</button>
  </div>`;
}
