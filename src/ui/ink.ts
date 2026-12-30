// Ink coordinates belong to a measure, not a particular screen or zoom level.
type Point = [number, number];
interface Stroke {
  bar: number;
  tool: number;
  points: Point[];
  anchor?: Point; // note time and pitch rank in the chord
}
export interface Measure {
  left: number;
  top: number;
  width: number;
  height: number;
  gap: number;
  head: number;
  // Pairs of score time and engraved x. Include the two margins.
  grid: Point[];
  notes: { at: number; rank: number; x: number; y: number }[];
}

const colors = ['#92ead7','#ffb395','#d0b6ff','#ffe476'];
const names = ['Mint','Coral','Lilac','Highlighter','Eraser'];
const ns = 'http://www.w3.org/2000/svg';
const sheets = new Map<string,Stroke[]>();
let db: IDBDatabase;
const ready = new Promise<boolean>(resolve=>{
  try {
    const req = indexedDB.open('stringwork-ink',1);
    req.onupgradeneeded = ()=>req.result.createObjectStore('pages',{keyPath:'id'});
    req.onerror = ()=>resolve(false);
    req.onsuccess = ()=>{
      db=req.result;
      const all=db.transaction('pages').objectStore('pages').getAll();
      all.onerror=()=>resolve(false);
      all.onsuccess=()=>{
        for (const row of all.result) sheets.set(row.id,row.strokes);
        resolve(true);
      };
    };
  } catch { resolve(false); }
});

function write(entries: Map<string,Stroke[]>) {
  return new Promise<void>((resolve,reject)=>{
    const tx=db.transaction('pages','readwrite');
    tx.oncomplete=()=>resolve();
    tx.onabort=()=>reject(tx.error);
    const store=tx.objectStore('pages');
    for (const [id,strokes] of entries) {
      if (strokes.length) store.put({id,strokes});
      else store.delete(id);
    }
  });
}

export async function exportInk() {
  await ready;
  return Object.fromEntries(sheets);
}

function pair(p: unknown): p is Point {
  return Array.isArray(p) && p.length===2 && p.every(Number.isFinite);
}

export async function restoreInk(data: unknown) {
  if (data===undefined) return; // Pre-ink backup
  if (!data || typeof data!=='object' || Array.isArray(data)) throw Error('Invalid ink');
  const imported=new Map<string,Stroke[]>();
  for (const [id,strokes] of Object.entries(data)) {
    if (!Array.isArray(strokes) || !strokes.every(s=>s && Number.isInteger(s.tool) && s.tool>=0 && s.tool<4 &&
      Number.isInteger(s.bar) && s.bar>=0 && Array.isArray(s.points) && s.points.length && s.points.every(pair)
      && (!s.anchor || pair(s.anchor)))) throw Error('Invalid stroke');
    imported.set(id,strokes);
  }
  if (!imported.size) return;
  if (!await ready) throw Error('Ink storage unavailable');
  await write(imported);
  for (const [id,page] of imported) sheets.set(id,page);
  history=[];
}

function interpolate(grid: Point[], v: number, axis: 0|1) {
  let i=1;
  while (i<grid.length-1 && grid[i][axis]<v) i++;
  const a=grid[i-1], b=grid[i], other=1-axis;
  return a[other]+(v-a[axis])*(b[other]-a[other])/(b[axis]-a[axis]);
}

function encode(bar: number, m: Measure, points: Point[], tool: number): Stroke {
  const xs=points.map(p=>p[0]), ys=points.map(p=>p[1]);
  const x=(Math.min(...xs)+Math.max(...xs))/2, y=(Math.min(...ys)+Math.max(...ys))/2;
  const distance=(n: Measure['notes'][number])=>Math.hypot(x-n.x,y-n.y);
  const near=m.notes.filter(n=>distance(n)<24).sort((a,b)=>distance(a)-distance(b))[0];
  // Preserve handwriting and small circles as rigid marks near a fret.
  if (near && Math.max(...xs)-Math.min(...xs)<48 && Math.max(...ys)-Math.min(...ys)<48) {
    return {bar,tool,anchor:[near.at,near.rank],points:points.map(([a,b])=>[a-near.x,b-near.y])};
  }
  return {bar,tool,points:points.map(([a,b])=>[interpolate(m.grid,a,1),(b-m.top-m.head)/m.gap])};
}

function decode(s: Stroke,m: Measure): Point[] {
  const anchor=s.anchor;
  if (anchor) {
    const n=m.notes.find(n=>n.at===anchor[0] && n.rank===anchor[1]);
    return n?s.points.map(([x,y])=>[n.x+x,n.y+y]):[];
  }
  return s.points.map(([t,y])=>[interpolate(m.grid,t,0),m.top+m.head+y*m.gap]);
}

function path(points: Point[],tool: number) {
  const p=document.createElementNS(ns,'path');
  p.setAttribute('stroke',colors[tool]);
  p.setAttribute('stroke-width',tool===3?'15':'2.3');
  p.setAttribute('opacity',tool===3?'0.36':'1');
  p.setAttribute('d','M'+points.join(' L')+' l0.01 0');
  return p;
}

let active='', hidden='', finger=false, tool=0;
let history: Stroke[][]=[], previous='';
export function leaveDrawing() {
  active=hidden='';
  finger=false;
}

export const inkButtons='<span class="ink-buttons"><button data-ink="draw">Draw</button><button data-ink="hide" hidden>Hide</button></span>';
export const inkTools='<div class="ink-tools" hidden></div>';

export class InkLayer {
  private layer=document.createElementNS(ns,'g');
  private measures: Measure[]=[];
  private gesture?: {pointer:number; before:Stroke[]; parts:{bar:number; points:Point[]}[]};
  private suppress=false;
  private loaded=false;
  private get page(){ return sheets.get(this.id) ?? []; }
  private get drawing(){ return active===this.id && !!this.tools; }
  private tools: HTMLElement|null;
  private buttons: HTMLElement|null;

  constructor(private svg: SVGSVGElement,private id:string,host:HTMLElement,private warn:(s:string)=>void) {
    this.tools=host.querySelector('.ink-tools');
    this.buttons=host.querySelector('.ink-buttons');
    if (previous!==id) { history=[]; previous=id; active=hidden=''; finger=false; }
    this.layer.setAttribute('class','ink-layer');
    this.buttons?.addEventListener('click',this.action);
    this.tools?.addEventListener('click',this.action);
    void ready.then(ok=>{this.loaded=ok;this.paint();});
    svg.addEventListener('pointerdown',e=>{
      this.suppress=false;
      if (this.gesture) {this.suppress=true;return;}
      if (!this.drawing || !(e.pointerType==='pen'||finger && e.pointerType==='touch')) return;
      this.suppress=true;
      e.preventDefault();
      if (svg.hasPointerCapture(e.pointerId) || e.isTrusted) svg.setPointerCapture(e.pointerId);
      this.gesture={pointer:e.pointerId,before:this.page,parts:[]};
      this.sample(e);
    });
    // WebKit can otherwise pan on a Pencil drag. Leave ordinary touches alone.
    svg.addEventListener('touchstart',e=>{
      if (this.drawing && Array.from(e.changedTouches).some(t=>(t as Touch & {touchType?:string}).touchType==='stylus')) e.preventDefault();
    },{passive:false});
    svg.addEventListener('click',e=>{
      if (this.suppress) { e.stopImmediatePropagation(); e.preventDefault(); this.suppress=false; }
    },true);
    svg.addEventListener('pointermove',e=>{
      if (this.gesture?.pointer!==e.pointerId) return;
      const batch=e.getCoalescedEvents?.();
      for (const point of batch?.length?batch:[e]) this.sample(point);
    });
    svg.addEventListener('pointerup',e=>{
      if (this.gesture?.pointer!==e.pointerId) return;
      this.sample(e);
      this.finish();
    });
    const end=(e:PointerEvent)=>{ if (e.pointerId===this.gesture?.pointer) this.finish(); };
    svg.addEventListener('pointercancel',end);
    svg.addEventListener('lostpointercapture',end);
  }

  layout(measures:Measure[]) {
    this.finish();
    this.measures=measures;
    this.svg.append(this.layer);
    this.paint();
  }

  private sample(e: PointerEvent) {
    const g=this.gesture!;
    const pos=new DOMPoint(e.clientX,e.clientY).matrixTransform(this.svg.getScreenCTM()!.inverse());
    const x=Math.round(pos.x*10)/10,y=Math.round(pos.y*10)/10;
    const bar=this.measures.findIndex(m=>x>=m.left && x<m.left+m.width && y>=m.top && y<m.top+m.height);
    if (bar<0) return;
    if (tool===4) {
      const next=this.page.filter(s=>s.bar!==bar || !decode(s,this.measures[bar]).some(([a,b],i,points)=>{
        const [c,d]=points[i-1] ?? [a,b];
        const dx=c-a, dy=d-b;
        const t=Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/(dx*dx+dy*dy || 1)));
        return Math.hypot(x-a-t*dx,y-b-t*dy)<12;
      }));
      if (next.length!==this.page.length) { sheets.set(this.id,next); this.paint(); }
      return;
    }
    let part=g.parts.at(-1);
    if (!part || part.bar!==bar) { part={bar,points:[]}; g.parts.push(part); }
    const last=part.points.at(-1);
    if (last && Math.hypot(last[0]-x,last[1]-y)<.8) return;
    part.points.push([x,y]);
    if (part.points.length===1) this.layer.append(path(part.points,tool));
    else this.layer.lastElementChild!.setAttribute('d','M'+part.points.join(' L'));
  }

  finish() {
    const g=this.gesture;
    if (!g) return;
    this.gesture=undefined;
    if (g.parts.length) this.save([...g.before,...g.parts.map(p=>encode(p.bar,this.measures[p.bar],p.points,tool))],g.before);
    else if (g.before!==this.page) this.save(this.page,g.before);
  }

  private save(page:Stroke[],before?:Stroke[]) {
    if (before) history=[...history.slice(-29),before];
    sheets.set(this.id,page);
    void write(new Map([[this.id,page]])).catch(()=>this.warn('Drawing not saved. Export a backup before closing.'));
    this.paint();
  }

  private action=(e:MouseEvent)=>{
    const cmd=(e.target as HTMLElement).closest('button')?.dataset.ink;
    if (!cmd) return;
    if (!this.loaded) return this.warn('Drawing storage is unavailable.');
    this.finish();
    if (cmd==='draw') { active=this.drawing?'':this.id; hidden=''; finger=false; }
    else if (cmd==='hide') { hidden=hidden?'':this.id; active=''; finger=false; }
    else if (cmd==='finger') finger=!finger;
    else if (cmd==='undo') return this.save(history.pop()!);
    else if (cmd==='clear') return this.save([],this.page);
    else tool=Number(cmd);
    this.paint();
    if (cmd==='draw' && this.drawing) {
      const score=this.svg.closest('.tab-box')!;
      if (score.getBoundingClientRect().bottom>innerHeight)
        this.buttons?.scrollIntoView({block:'start'});
    }
  };

  private paint() {
    this.layer.replaceChildren();
    if (hidden!==this.id) for (const stroke of this.page) {
      const m=this.measures[stroke.bar];
      if (!m) continue;
      const points=decode(stroke,m);
      if (points.length) this.layer.append(path(points,stroke.tool));
    }
    if (!this.tools || !this.buttons) return;
    const [draw,hide]=this.buttons.querySelectorAll('button');
    draw.setAttribute('aria-pressed',String(this.drawing));
    hide.hidden=!this.page.length && !this.drawing;
    hide.disabled=!this.page.length;
    hide.textContent=hidden?'Show':'Hide';
    hide.setAttribute('aria-label',hidden?'Show drawings':'Hide drawings');
    this.svg.style.touchAction=this.drawing && finger?'none':'';
    this.tools.hidden=!this.drawing;
    if (!this.drawing) return;
    this.tools.innerHTML=names.map((name,i)=>`<button data-ink="${i}" aria-label="${name}" aria-pressed="${tool===i}">${i<3?`<i style="background:${colors[i]}"></i>`:name}</button>`).join('')+
      `<button data-ink="undo" ${history.length?'':'disabled'}>Undo</button>
       <button data-ink="clear" ${this.page.length?'':'disabled'}>Clear</button>
       <button data-ink="finger" aria-pressed="${finger}">${finger?'Finger on':'Finger off'}</button>`;
  }
}
