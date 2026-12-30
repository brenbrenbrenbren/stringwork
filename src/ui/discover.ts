import type { SwipeVerdict } from '../core/types';

const paths = {
  undo: 'M9 4 3 10l6 6M4 10h10a6 6 0 0 1 0 12h-3',
  pass: 'M5 5l14 14M19 5 5 19',
  like: 'M12 21 3.7 13C-2.8 6.4 6.3-1 12 5.7 17.7-1 26.8 6.4 20.3 13Z',
  favourite: 'M12 1.7 15.2 8 22 9 17 14l1.2 7-6.2-3.3L5.8 21 7 14 2 9l6.8-1Z',
  later: 'M6 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16l-6-4Z',
  taste: 'M3 6h4m4 0h10M3 17h10m4 0h4M11 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0m6 11a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  prev: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
};
export function icon(name: keyof typeof paths) {
  return `<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}

export function swipeControls(canUndo: boolean) {
  const action = (id: SwipeVerdict | 'undo', text: string, label: string) => {
    const attr = id === 'undo' ? 'data-act="undo-swipe"' + (canUndo ? '' : ' disabled') : `data-swipe="${id}"`;
    return `<button ${attr} aria-label="${label}" title="${label}"><span>${icon(id)}</span>${text}</button>`;
  };
  return `<div class="swipe-bar" role="group" aria-label="Rate this lick">
    ${action('undo', 'Undo', 'Undo last swipe')}
    ${action('pass', 'Skip', 'Skip · swipe left')}
    ${action('favourite', 'Love', 'Love · swipe up for more like this')}
    ${action('like', 'Like', 'Like · swipe right to add to Repertoire')}
    ${action('later', 'Later', 'Save for later without rating')}
  </div>`;
}

type Direction = Exclude<SwipeVerdict, 'later'>;

export function swipeDirection(dx: number, dy: number): Direction | undefined {
  if (-dy > Math.abs(dx) * 1.12) return 'favourite';
  if (Math.abs(dx) > Math.abs(dy) * 1.05) return dx > 0 ? 'like' : 'pass';
  return undefined;
}

/** The score follows the music and has explicit paging, so a vertical flick
 * inside the score can mean Love without also scrolling the page. */
export function wireCardSwipe(card: HTMLElement, vote: (verdict: Direction) => void, tap: () => void,
                              activate: () => void, preview?: (direction: Direction) => string) {
  const badge = card.querySelector<HTMLElement>('.swipe-badge')!;
  const labels: Record<Direction, string> = {like: 'Like', pass: 'Skip', favourite: 'Love'};
  let start: { x: number; y: number; time: number; id: number; moved: boolean } | undefined;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clear = () => {
    start = undefined;
    card.classList.remove('dragging');
    delete card.dataset.intent;
    badge.style.opacity = '0';
    card.style.transform = '';
  };
  card.addEventListener('pointerdown', e => {
    if (!e.isPrimary) { clear(); return; }
    if (e.button !== 0 || (e.target as Element).closest('button,a,input')) return;
    start = {x:e.clientX, y:e.clientY, time:e.timeStamp, id:e.pointerId, moved:false};
    card.setPointerCapture(e.pointerId);
  });
  card.addEventListener('pointermove', e => {
    if (!start || e.pointerId !== start.id) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!start.moved && Math.hypot(dx, dy) < 8) return;
    start.moved = true;
    const dir = swipeDirection(dx, dy);
    card.classList.add('dragging');
    if (dir && card.dataset.intent !== dir) {
      card.dataset.intent = dir;
      badge.textContent = labels[dir];
      const hint=preview?.(dir);
      if (hint) {
        const next=document.createElement('small');
        next.textContent=hint;
        badge.append(next);
      }
    }
    const distance = dir === 'favourite' ? -dy : Math.abs(dx);
    badge.style.opacity = dir ? String(Math.min(1, distance / 68)) : '0';
    if (!reduced) card.style.transform = `translate3d(${dx * .8}px,${dy * (dy < 0 ? .76 : .15)}px,0) rotate(${dx * .022}deg)`;
  });
  card.addEventListener('pointercancel', clear);
  card.addEventListener('lostpointercapture', clear);
  card.addEventListener('pointerup', e => {
    if (!start || e.pointerId !== start.id) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    const dir = swipeDirection(dx, dy);
    const distance = dir === 'favourite' ? -dy : Math.abs(dx);
    const speed = distance / Math.max(1, e.timeStamp - start.time);
    const threshold = Math.min(92, Math.max(58, card.clientWidth * .19));
    const accepted = dir && (distance >= threshold || (distance > 40 && speed > .55));
    const isTap = !start.moved && Math.hypot(dx, dy) < 8;
    if (dir && accepted) {
      // Keep the audio unlock in the actual gesture, before the exit motion.
      activate();
      const commit = () => {
        if (!card.isConnected) return;
        vote(dir);
        const next = document.getElementById('swipe-card');
        if (next && !reduced) next.animate([
          {opacity:.55, transform:'scale(.977)'}, {opacity:1, transform:'none'},
        ], {duration:140, easing:'ease-out'});
      };
      if (reduced) { commit(); return; }
      const out = dir === 'favourite' ? 'translateY(-105%)' : dir === 'like'
        ? 'translateX(105%) rotate(10deg)' : 'translateX(-105%) rotate(-10deg)';
      card.inert = true;
      start = undefined;
      card.animate([{ transform:card.style.transform || 'none' }, {transform:out, opacity:0}],
        {duration:135, easing:'ease-in', fill:'forwards'}).onfinish = commit;
    } else {
      clear();
      if (isTap) tap();
    }
  });
}
