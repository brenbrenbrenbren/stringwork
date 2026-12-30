import { players, playerFor } from '../core/players';
import { describeLick, traitName } from '../core/taste';
import type { AppPreferences, Lick } from '../core/types';
import { esc } from './html';

function reference(kind:string,[url,title]:[string,string]) {
  const href=url.startsWith('https://')?url:'https://www.youtube.com/watch?v='+url;
  return `<a href="${esc(href)}" rel="noopener noreferrer" target="_blank"><small>${kind}</small><span>${esc(title)} ↗</span></a>`;
}

export function playerDirectory(selected:string,catalog:Lick[]) {
  const p=players.find(p=>p.name===selected);
  const done='<button data-act="close-modal">Done</button>';
  if (!p) return `<div class="sheet-head"><h2>Players</h2>${done}</div>
    <div class="player-list">${players.map(entry=>{
      let fresh=entry.recent;
      try { fresh=fresh && !localStorage.getItem('stringwork.read.'+entry.video); } catch { /* private session */ }
      return `<button data-act="players" data-player="${esc(entry.name)}">
        <small>${esc(entry.instrument)} · ${entry.scores.length} studies</small>
        <strong>${esc(entry.name)} ${fresh?'<em>New</em>':''}</strong>
        <span>${esc(entry.cue)}</span>
      </button>`;
    }).join('')}</div>`;
  try { localStorage.setItem('stringwork.read.'+p.video,'1'); } catch { /* optional */ }
  return `<div class="sheet-head"><button data-act="players">← Players</button>${done}</div>
    <section class="player-entry"><small>${esc(p.instrument)}</small><h3>${esc(p.name)}</h3>
      <p>${esc(p.cue)}</p>
      <h4>Original guitar studies</h4>
      ${p.scores.map(id=>catalog.find(l=>l.id===id)).map(l=>l?`<button data-pick-practice="${esc(l.id)}">
        <div>${esc(l.title)}<small>${esc(l.features.filter(k=>k.startsWith('skill:')).slice(0,2).map(traitName).join(' · '))}</small></div>
        <span>Practice →</span></button>`:'').join('')}
      <h4>Listening &amp; sources</h4>
      ${reference('Watch',[p.video,p.clip])}
      ${p.lesson?reference('Lesson',p.lesson):''}
      ${p.notation?reference('Score',p.notation):''}
    </section>`;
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
