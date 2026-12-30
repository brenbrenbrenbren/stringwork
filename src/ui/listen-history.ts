import { lineNames, patternInfo } from '../core/patterns';
import { playerFor } from '../core/players';
import type { AppPreferences, Lick } from '../core/types';
import { esc } from './html';

export function logListen(p:AppPreferences,line:Lick,at:number,clean:boolean) {
  const pattern=patternInfo(line.id);
  const player=playerFor(line.id);
  const labels=pattern?[lineNames[pattern.line],pattern.scale.name]:
    line.id.startsWith('blend-')?[...line.teaches.split('  /  '),'Arpeggio']:
    [player?[player.name,line.skills[0]].filter(Boolean).join(' · '):'',line.wish.style,...line.skills.slice(0,2)];
  const tags=[...new Set(labels.filter(Boolean).map(s=>s.replace(/-/g,' ').replace(/^./,c=>c.toUpperCase())))];
  // The timestamp identifies a rep across manual corrections.
  p.listenLog=[...(p.listenLog??[]).filter(r=>r.at!==at && r.at>at-28*86400000),{at,clean,tags}];
}
export function listenStory(p:AppPreferences,now=Date.now()){
  const rows=new Map<string,number[]>();
  for(const rep of p.listenLog??[]){
    const age=(now-rep.at)/86400000;
    if(age>=14 || age<0) continue;
    const i=age<7?0:2;
    for(const tag of rep.tags){
      const counts=rows.get(tag)??[0,0,0,0];
      counts[i]+=Number(rep.clean);
      counts[i+1]++;
      rows.set(tag,counts);
    }
  }
  if(!rows.size) return '<p class="taste-note">Use Listen to compare clean reps by player and technique each week.</p>';
  const ratio=(n:number,d:number)=>d?n+'/'+d:'—';
  const sorted=[...rows].sort((a,b)=>b[1][1]-a[1][1]);
  return '<section class="listen-story"><h3>Clean reps · Listen</h3><p>Full lines and loops, including corrections. A rep can count toward several traits.</p><table class="taste-table"><thead><tr><th>Trait</th><th>Last 7 days</th><th>Prior 7</th></tr></thead><tbody>'+
    sorted.map(([tag,[a,b,c,d]])=>'<tr><th>'+esc(tag)+'</th><td>'+ratio(a,b)+'</td><td>'+ratio(c,d)+'</td></tr>').join('')+'</tbody></table></section>';
}
