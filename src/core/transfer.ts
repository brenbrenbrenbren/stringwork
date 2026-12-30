import { exportLine, importLine } from './import';
import { STARTER_REPERTOIRE } from './repertoire';
import { createProgress, describeLick, updateTasteWeights } from './taste';
import type { AppPreferences, SwipeRecord } from './types';

const format='stringwork-discover-1';
const originals=new Map(STARTER_REPERTOIRE.map(l=>[l.id,l]));
const generated=/^take-[a-z0-9]+-\d+$/;

export function shareChoices(p:AppPreferences) {
  const active=new Set(p.swipes.filter(s=>s.verdict!=='later').slice(-p.tasteCount).map(s=>s.id));
  const choices=p.swipes.map(({id,at,verdict,listenedSec})=>{
    const variation=generated.test(id) && p.customLicks.find(l=>l.id===id);
    return {id,at,verdict,listenedSec,rated:!!p.tasteCount && active.has(id),
      score:variation?exportLine(variation):undefined};
  });
  return JSON.stringify({format,choices});
}

// Never replace the device's settings, progress, recordings, or private drafts.
// Replaying a file is a no-op. A newer pass can change taste without deleting a save.
export function mergeChoices(p:AppPreferences,text:string) {
  const {format:tag,choices}=JSON.parse(text);
  if (tag!==format || !Array.isArray(choices)) throw Error('Invalid Discover file');
  const next=structuredClone(p);
  const latest=new Map(next.swipes.map(s=>[s.id,s]));
  let added=0;
  for (const row of choices) {
    const {id,at,verdict,listenedSec,rated,score}=row;
    if (typeof id!=='string' || !(originals.has(id)||generated.test(id)) ||
        !['pass','like','later','favourite'].includes(verdict) || !Number.isSafeInteger(at) ||
        at<=0 || !Number.isFinite(listenedSec) || listenedSec<0 || typeof rated!=='boolean') throw Error('Invalid swipe');
    const local=latest.get(id);
    if (local && local.at>=at) continue;
    let line=originals.get(id)??next.customLicks.find(l=>l.id===id);
    if (!line && score && generated.test(id)) {
      line=importLine(score,{title:'Variation',key:{tonic:9,minor:false},tempo:80,beats:4,chords:'A'});
      line.id=id;
      next.customLicks.push(line);
    }
    if (!line && verdict!=='pass') throw Error('Missing score');
    const features=line?describeLick(line).features:[];
    const swipe:SwipeRecord={id,at,verdict,listenedSec,features};
    latest.set(id,swipe);
    if (rated && verdict!=='later') {
      next.tasteWeights=updateTasteWeights(next.tasteWeights,features,verdict,listenedSec);
      next.tasteCount++;
    }
    const prior=next.progress[id];
    if (verdict!=='pass') {
      const shelf=verdict==='favourite'||prior?.shelf==='favourite'?'favourite':
        verdict==='like'||prior?.shelf==='repertoire'?'repertoire':'later';
      next.progress[id]=prior?{...prior,shelf}:createProgress(id,shelf);
    } else if (prior?.shelf==='later') prior.shelf='practice';
    added++;
  }
  next.swipes=[...latest.values()].sort((a,b)=>a.at-b.at);
  return {next,added};
}
