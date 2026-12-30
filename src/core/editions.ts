import type { LineStyle } from './types';

// Original phrases only. Beat offsets are absolute, and each pair is
// [string, fret], where string 0 is low E. Optional second pair = harmony.
export type Attack = [number,number,number,number?,number?];
interface Study {
  id:string; title:string; tempo:number; style:LineStyle; skills:string[];
  cue:string; attacks:Attack[]; chords?:string;
}
export interface Profile {
  name:string; instrument:string; cue:string; video:string; clip:string;
  lesson:[string,string]; notation:[string,string]; studies:Study[];
}

// Prepend the next edition. Keep published IDs stable for local progress.
export const editions:Profile[][]=[[
  {name:'Brittany Haas',instrument:'Old-time fiddle',video:'PwC1yVgyIMs',clip:'Live with Natalie Haas',
    lesson:['VkStY4NZh-A','Duck River workshop'],notation:['https://www.oldtimefiddletunes.net/tunes/BlackJackGrove.pdf','Black Jack Grove · PDF'],
    cue:'A low string keeps humming while the melody leans into unexpected offbeats. Listen for the little lift just before a long note.',
    studies:[
      {id:'haas-mill',chords:'A Bm7 | E A',title:'Mill Crossing',tempo:92,style:'fiddle',skills:['fiddle','double-stops','syncopation'],cue:'Catch the high A just ahead of the beat and let the lower string answer.',
        attacks:[[0,3,6,4,5],[.75,4,7],[1.5,5,5],[2,3,7,5,5],[3,4,7],[3.5,5,7],[4,4,5,5,4],[5.5,3,4],[6,3,6,4,5],[7,2,7]]},
      {id:'haas-burr',title:'Burr Oak',tempo:86,style:'fiddle',skills:['fiddle','open'],cue:'Brush the drone lightly. Give the single notes the weight of a down-bow.',
        attacks:[[0,3,2,5,0],[1,4,2],[1.5,4,0],[2,2,0,3,2],[2.75,4,3],[3,4,2],[4,3,1,5,0],[5,4,0],[5.75,4,3],[6,4,2,5,0],[7,3,2]]}]},
  {name:'Julian Lage',instrument:'Jazz guitar',video:'oFMJDyq2EBM',clip:'Live in Los Angeles',
    lesson:['z0IqfmTFWaU','Acoustic tone with Julian'],notation:['5DHUWeO3zSo','Emily · transcription & tab'],
    cue:'Wide jumps sound conversational because he varies the attack. One quiet passing note can point straight to the next chord.',
    studies:[
      {id:'lage-air',chords:'F#m7 Dmaj7 | E7 A',title:'Air Between',tempo:78,style:'arpeggio',skills:['arpeggio','approach'],cue:'Skip up to the fifth, then approach the D from one fret below.',
        attacks:[[0,2,7],[.5,4,5],[1.5,3,6],[2,3,7],[2.5,4,7],[3,5,5],[3.75,5,6],[4,5,7],[5,4,5],[5.5,3,4],[6,3,6],[7,2,7]]},
      {id:'lage-paper',chords:'Amaj7 Bm7 | E7 Amaj7',title:'Paper Kite',tempo:84,style:'skip',skills:['skip','approach'],cue:'Let the high reply float, then walk the last two frets into C♯.',
        attacks:[[.5,3,6],[1,5,5],[1.5,4,5],[2,2,4],[3,4,3],[3.5,5,5],[4,5,4],[4.75,4,5],[5,4,3],[5.5,4,0],[5.75,4,1],[6,4,2],[7,3,2]]}]},
  {name:'Molly Tuttle',instrument:'Flatpicking',video:'TiWP_1wD-yk',clip:'Live at Grimey’s',
    lesson:['mQHTIiUi2Zs','Bluegrass phrasing in A'],notation:['0mKo_DRIaeE','Fiddle tune · slow tutorial & tab'],
    cue:'The pick keeps a steady pulse through a roll, but the tune pops out on different strings. Notice how cleanly the accents move.',
    studies:[
      {id:'tuttle-weave',title:'Willow Weave',tempo:96,style:'arpeggio',skills:['crosspicking','arpeggio'],cue:'Accent the middle string of each roll, then bring out the high reply.',
        attacks:[[0,3,2],[.5,4,2],[1,5,0],[1.5,3,2],[2,4,3],[2.5,5,2],[3,3,2],[3.5,4,3],[4,5,0],[4.5,3,1],[5,4,0],[5.5,5,4],[6,5,5],[7,4,5]]},
      {id:'tuttle-rise',chords:'A D | E7 A',title:'Orchard Road',tempo:101,style:'fiddle',skills:['run','skip'],cue:'Climb by skips and let the short turn fall back across the strings.',
        attacks:[[0,1,0],[.5,2,2],[1,3,2],[1.5,4,2],[2,4,3],[2.5,3,2],[3,5,2],[3.5,4,3],[4,5,4],[4.5,5,0],[5,4,3],[5.5,4,0],[6,4,2],[6.75,3,4],[7,3,2]]}]},
  {name:'Darol Anger',instrument:'New acoustic fiddle',video:'sfDYTxrqYmw',clip:'Fiddle and cello with Rushad Eggleston',
    lesson:['RMvnaTeiV6o','Three-note diatonic arpeggios'],notation:['https://darolanger.com/product/786423-darol-anger-sheet-music-individual-lead-sheets-of-anger-originals','Original lead sheets · paid'],
    cue:'Three-note shapes tumble across the beat. A clipped chord can do the job of a snare drum between longer, singing notes.',
    studies:[
      {id:'anger-orbit',chords:'F#m7 Bm7 | E7 A',title:'Small Orbits',tempo:90,style:'arpeggio',skills:['fiddle','arpeggio','syncopation'],cue:'Group the eighths in threes. Keep the foot tapping in four.',
        attacks:[[0,3,6],[.5,4,5],[1,5,5],[1.5,3,7],[2,4,7],[2.5,5,5],[3,5,7],[3.5,4,7],[4,3,4],[4.5,5,4],[5,4,5],[5.5,3,4],[6,3,6],[6.5,4,5],[7,5,5]]},
      {id:'anger-chop',chords:'A D | E7 A',title:'Short Straw',tempo:88,style:'fiddle',skills:['fiddle','syncopation','double-stops'],cue:'Release the paired notes immediately. Let the high single notes sing.',
        attacks:[[0,5,5],[1.5,3,6,4,5],[2,5,2],[3.5,3,2,4,3],[4,5,4],[5,4,5],[5.5,3,4,4,5],[6,5,5],[7,4,5]]}]},
  {name:'Bill Frisell',instrument:'Ambient guitar',video:'fHU24jeFKeU',clip:'New York Guitar Festival',
    lesson:['BU81owSwlHs','Solo guitar textures'],notation:['ScOJqyR7cIw','Days of Wine and Roses · transcription'],
    cue:'An open string blurs the edge of a chord change. Two widely spaced notes and a long silence can suggest the whole harmony.',
    studies:[
      {id:'frisell-light',chords:'F#m7 Dadd9 | E7 Amaj7',title:'Distant Light',tempo:62,style:'open',skills:['open','voice-leading'],cue:'Keep the open E ringing across the first change, then let the room go quiet.',
        attacks:[[0,3,6,5,0],[1.5,4,0],[2,3,7,5,0],[3,4,7],[4,3,4,5,0],[5.5,4,3],[6,4,2,5,0]]},
      {id:'frisell-tide',chords:'A D | E F#m7',title:'Tide Pool',tempo:66,style:'skip',skills:['skip','open'],cue:'Play the low notes softly and let the upper voice hang in the air.',
        attacks:[[0,1,0],[.75,5,0],[2,2,0],[2.5,5,2],[4,2,2],[5,4,0],[6,3,2,5,0],[7.5,4,2]]}]},
  {name:'Bruce Molsky',instrument:'Old-time fiddle',video:'TNgBLRb0SiM',clip:'Live at Old Songs',
    lesson:['2Kd0DIZ_IOU','Old-time fiddling tips'],notation:['https://www.oldtimefiddletunes.net/tunes/WaysOfWorldMolsky.pdf','Ways of the World · PDF'],
    cue:'The low drone gives the tune a grainy edge. The bow rocks across two strings while the high line moves almost like a voice.',
    studies:[
      {id:'molsky-ridge',title:'Low Ridge',tempo:82,style:'fiddle',skills:['fiddle','open'],cue:'Leave the open A underneath the first answer. Lift it for the E chord.',
        attacks:[[0,1,0,3,2],[.75,3,4],[1,4,2],[2,1,0,4,3],[3,3,2],[3.5,2,4],[4,2,2,4,0],[5.5,3,1],[6,1,0,3,2],[7,2,2]]},
      {id:'molsky-wheel',chords:'A D | E7 A',title:'Water Wheel',tempo:93,style:'fiddle',skills:['fiddle','crosspicking'],cue:'Rock back to the same string between accents. Change direction at the top.',
        attacks:[[0,2,2],[.5,3,2],[1,4,2],[1.5,3,2],[2,4,3],[2.5,3,2],[3,5,2],[3.5,4,3],[4,4,0],[5,3,1],[5.5,4,0],[6,3,2],[7,2,2]]}]},
  {name:'Tony Rice',instrument:'Bluegrass guitar',video:'OTqKKoZ2B2w',clip:'Live guitar solo',
    lesson:['_5vXPRxfqXY','Bluegrass lead lesson'],notation:['HEp7igEJxkc','Shenandoah · tab tutorial'],
    cue:'A low, punchy pickup opens into a bright chord outline. A passing fret adds blues tension just before the landing.',
    studies:[
      {id:'rice-grit',title:'Fine Gravel',tempo:98,style:'approach',skills:['approach','run'],cue:'Pick the bass firmly. Feather the chromatic approach into the next chord.',
        attacks:[[0,1,0],[.5,1,4],[1,2,2],[1.5,2,3],[2,2,4],[2.5,3,2],[3,4,3],[3.75,3,2],[4,3,1],[5,2,2],[5.5,1,4],[6,1,0],[7,2,2]]},
      {id:'rice-rail',chords:'F#m7 D | E A',title:'Night Rail',tempo:102,style:'arpeggio',skills:['arpeggio','skip'],cue:'Outline each chord from a different starting tone. Relax the last pickup.',
        attacks:[[0,2,7],[.5,3,6],[1,4,5],[1.5,5,5],[2,4,7],[3,3,7],[3.5,2,7],[4,2,6],[4.5,3,4],[5,4,5],[5.5,5,4],[6,5,5],[7,3,6]]}]},
  {name:'Chet Atkins',instrument:'Country fingerstyle',video:'BK7T4LHjln4',clip:'Yakety Axe live',
    lesson:['WHm4oVGcQzw','Country picking lesson'],notation:['_d6r9LmTzsk','Sweet Georgia Brown · tab'],
    cue:'The thumb sounds like a small rhythm section. Treble notes slip between the bass beats and occasionally land right on them.',
    studies:[
      {id:'atkins-step',title:'Back Steps',tempo:84,style:'open',skills:['fingerstyle','alternating-bass'],cue:'Alternate thumb strings on the beat. Drop the melody between them.',
        attacks:[[0,1,0,4,2],[1,2,2],[1.5,5,0],[2,2,0,5,2],[3,3,2],[3.5,4,3],[4,0,0,4,0],[5,2,2],[5.5,3,1],[6,1,0,4,2],[7,2,2]]},
      {id:'atkins-swing',chords:'A D | E7 A',title:'Pocket Change',tempo:88,style:'thirds',skills:['fingerstyle','thirds'],cue:'Pinch the thirds together, leaving a gap before each bass answer.',
        attacks:[[0,3,6,4,5],[1,2,7],[1.75,3,6],[2,3,7,4,7],[3,2,0],[4,4,5,5,4],[5,0,0],[5.5,4,0],[6,4,2,5,0],[7,1,0]]}]},
  {name:'Tommy Emmanuel',instrument:'Percussive fingerstyle',video:'7QgpsBEhJHY',clip:'The Birchmere concert',
    lesson:['Xm2ODiNUhac','Thumbpicking masterclass'],notation:['DTynGXlEhDo','Dixie McGuire · tab'],
    cue:'A short bass attack makes room for a much rounder melody. Keeping those two lengths distinct creates the groove.',
    studies:[
      {id:'emmanuel-brass',title:'Brass Buttons',tempo:90,style:'skip',skills:['fingerstyle','alternating-bass'],cue:'Mute each thumb note and allow the top line to ring across it.',
        attacks:[[0,1,0],[.5,4,2],[1,2,2],[1.5,5,0],[2,2,0],[2.5,5,2],[3,3,2],[3.75,5,5],[4,0,0],[4.5,5,4],[5,2,2],[5.5,4,0],[6,1,0,4,2],[7,5,0]]},
      {id:'emmanuel-post',chords:'A Bm7 | E7 A',title:'Postal Road',tempo:87,style:'arpeggio',skills:['fingerstyle','arpeggio'],cue:'Separate bass and treble at first. Bring them together on the last chord.',
        attacks:[[0,1,0],[.5,3,2],[1,4,2],[1.5,5,0],[2,2,0],[2.75,4,3],[3,5,2],[4,0,0],[4.5,5,4],[5,4,5],[5.5,3,4],[6,2,7,5,5]]}]},
  {name:'Martin Taylor',instrument:'Solo jazz guitar',video:'S44iJHlan-o',clip:'Cotton Club Japan',
    lesson:['hUkqzGzeDMk','I Got Rhythm lesson'],notation:['YG5zmfcLf4M','Georgia on My Mind · transcription'],
    cue:'The bass walks in one direction while a small chord answers above it. Listen for the thirds and sevenths that make two notes sound complete.',
    studies:[
      {id:'taylor-window',title:'Corner Window',tempo:73,style:'arpeggio',skills:['arpeggio','voice-leading'],chords:'Amaj7 Dmaj7 | E7 Amaj7',cue:'Aim for each seventh, then fold the shape inward toward the third.',
        attacks:[[0,2,7],[.5,3,6],[1,4,5],[1.5,5,4],[2,5,5],[2.5,4,7],[3,3,6],[4,3,7,5,4],[5,4,5],[5.5,3,4],[6,3,6,4,5],[7,5,4]]},
      {id:'taylor-stroll',title:'Window Shopping',tempo:77,style:'thirds',skills:['fingerstyle','voice-leading'],chords:'Amaj7 Bm7 | E7 Amaj7',cue:'Walk A to B under the answer. Hear the D resolve down to C♯.',
        attacks:[[0,1,0],[.75,4,2,5,4],[1.5,1,1],[2,1,2],[3,3,2,4,3],[4,0,0],[4.75,3,1,4,3],[5.5,4,0],[6,1,0,4,2],[7,5,0]]}]},
]];
