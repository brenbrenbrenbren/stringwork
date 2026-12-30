// Listening references only. Each score is an original study, never clip audio.
// Add one primary influence per score so a vote has an unambiguous destination.
import { editions, type Profile } from './editions';
type Player = Omit<Profile,'studies'|'lesson'|'notation'> & Partial<Pick<Profile,'lesson'|'notation'>> & {scores:string[]; recent?:boolean};
export const players: Player[] = [
  ...editions.flatMap((batch,i)=>batch.map(p=>({...p,recent:i===0,scores:p.studies.map(s=>s.id)}))),
  { name:'Bryan Sutton', instrument:'Flatpick', video:'Urfh6ZpjCh0', clip:'Crosspicking lesson',
    cue:'Let the melody stand above the quieter notes between string crossings.',
    scores:['switchback','late-turn','mixolydian-porch-waltz','string-skip-arpeggio-flow','chromatic-speed-connector'] },
  { name:'Blake Mills', instrument:'Guitar', video:'c5QquYVdfd8', clip:'Fretboard Journal Live',
    cue:'Keep a familiar note ringing while another voice changes the color underneath.',
    scores:['side-light','singing-sixths-open-voice-leading','lydian-meadow-pedal','slow-four-chord-story-solo'] },
  { name:'Stuart Duncan', instrument:'Fiddle', video:'RLUyg173n_M', clip:'Fiddle Medley',
    cue:'Play a short pickup into a longer bow-like phrase. Let two strings speak together.',
    scores:['fence-line','high-lonesome-fiddle-line','appalachian-double-stop-fiddle'] },
  { name:'Mark Knopfler', instrument:'Fingerstyle', video:'8efycgo1LbA', clip:'Sailing to Philadelphia lesson',
    cue:'Separate the thumb and finger accents. Leave a breath between the call and its reply.',
    scores:['second-letter','cascading-thirds-skips','quiet-minor-lift'] },
  { name:'Greg Leisz', instrument:'Pedal steel', video:'Bk4mtNFJL50', clip:'Studio City Sound session',
    cue:'Hold one voice steady. Move the other into the next chord with a slide or hammer-on.',
    scores:['still-point','oblique-steel-no-bends'] },
];
export const playerFor=(id:string)=>players.find(p=>p.scores.includes(id));
