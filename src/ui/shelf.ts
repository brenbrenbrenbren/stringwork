import { afterDays, certifiedKeys, goalKeys, midnight, type Review, type reviewShelf } from '../core/reviews';
import { keyName, MASTERY_SHIFTS, transposeKey } from '../core/theory';
import type { Lick } from '../core/types';
import { esc } from './html';

const play = '<svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path d="M5 3.8Q5 2 6.6 3l10 6q1.5 1 0 2l-10 6Q5 18 5 16.2Z"/></svg>';
const calendar = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

function lastPractice(time: number, today: number): string {
  if (!time) return 'Never practiced';
  if (midnight(time) === today) return 'Practiced today';
  if (midnight(time) === afterDays(today, -1)) return 'Practiced yesterday';
  const year = new Date(time).getFullYear();
  return 'Last practiced ' + shortDate.format(time) + (year !== new Date(today).getFullYear() ? ', ' + year : '');
}

function dueLabel(row: Review, today: number): string {
  const date = midnight(row.progress.dueAt);
  if (row.due) return date < today && row.lastPracticed ? 'Overdue' : 'Due today';
  return date === afterDays(today, 1) ? 'Due tomorrow' : 'Due ' + shortDate.format(date);
}

function queueRow({ lick, lastPracticed, progress }: Review, index: number): string {
  return `<button class="due-entry" data-act="play-review" data-lick="${esc(lick.id)}" aria-label="Play ${esc(lick.title)}">
    <span class="queue-number">${String(index + 1).padStart(2, '0')}</span>
    <span class="queue-title">${esc(lick.title)}</span>
    <span class="queue-detail">${lastPracticed ? certifiedKeys(progress) + '/3 keys' : 'New'}</span>
    <span class="queue-play">${play}</span>
  </button>`;
}

function shelfItem(row: Review, today: number, liked: boolean): string {
  const { lick, progress, lastPracticed } = row;
  const id = esc(lick.id);
  const title = esc(lick.title);
  const keys = goalKeys(progress).map((k, i) => {
    const key = keyName(transposeKey(lick.key, MASTERY_SHIFTS[i]));
    const mark = k?.cleanAtTarget ? '✓' : k?.streak ? k.streak + '/3' : k?.lastPracticed ? k.tempoPct + '%' : '—';
    const hint = k?.cleanAtTarget ? 'learned' : k?.streak ? k.streak + ' of 3 clean' : k?.lastPracticed ? k.tempoPct + '% speed' : 'unplayed';
    return `<button class="shelf-key${k?.cleanAtTarget ? ' learned' : ''}" data-act="practice-key"
      data-lick="${id}" data-shift="${MASTERY_SHIFTS[i]}" aria-label="Practice ${title} in ${key}, ${hint}">
      ${key}<span>${mark}</span></button>`;
  }).join('');
  const star = progress.shelf === 'favourite' ? '<span class="shelf-star" aria-label="Loved">★</span> ' : '';
  return `<article class="shelf-item" data-id="${id}">
    <div class="shelf-info">
      <div><h3>${star}${title}</h3>
        <p><span class="${row.due ? 'is-due' : ''}">${dueLabel(row, today)}</span> · ${lastPractice(lastPracticed, today)}</p>
      </div>
      ${liked?`<button class="from-like" data-act="session" data-lick="${id}" aria-label="Start daily session with ${title}">Session</button>`:''}
      <button class="shelf-play" data-act="play-lick" data-lick="${id}" aria-label="Play ${title}">${play}</button>
    </div>
    <div class="shelf-actions">
      ${keys}
      <button class="open-practice" data-open-lick="${id}" aria-label="Practice ${title}">Practice</button>
    </div>
  </article>`;
}

export function shelfView({ saved, due, now }: ReturnType<typeof reviewShelf>, likes:Lick[]=[]): string {
  const today = midnight(now);
  const preview = 3;
  const schedule = due.length
    ? `<p>Three plays each. Tap Clean or Miss to log practice.</p>
       <div class="due-list">
         ${due.slice(0, preview).map(queueRow).join('')}
         ${due.length > preview ? `<details><summary><span>Show ${due.length - preview} more</span><span>Show less</span></summary>
           ${due.slice(preview).map((r, i) => queueRow(r, i + preview)).join('')}</details>` : ''}
       </div>`
    : saved.length ? '<p class="caught-up">All caught up for today.</p>'
      : '<p>Like a lick in Discover to add it to your daily practice.</p><button data-filter="for-you">Find a lick</button>';
  const liked=new Set(likes.map(l=>l.id));
  return `<div class="session-start">
    <div><small>From Discover</small>
      <h2>Daily session</h2>
      <p>${likes.length?`${Math.min(3,likes.length)} ${likes.length===1?'like':'likes'} + a variation · Three passes each`:'Like a line or bring over your phone’s picks.'}</p>
    </div>
    ${likes.length?'<button class="primary" data-act="session">▶ Start</button>':''}
    <button data-act="sync-choices">Sync picks</button>
  </div><section class="daily" aria-labelledby="daily-title">
    <div class="daily-head">
      <div><div class="daily-date">${calendar.format(now)}</div>
        <h1 id="daily-title">Due today <span class="shelf-count">${due.length}</span></h1>
      </div>
      ${due.length ? `<button class="primary" data-act="play-due">${play} Play all</button>` : ''}
    </div>
    ${schedule}
  </section>
  ${saved.length ? `<section class="library" aria-labelledby="shelf-title">
    <h2 id="shelf-title">Repertoire <span class="shelf-count">${saved.length}</span></h2>
    <p>Tap a key to practice. Earn ✓ with three clean reps at 95% speed or faster.</p>
    <div class="shelf-grid">${saved.map(r => shelfItem(r, today, liked.has(r.lick.id))).join('')}</div>
  </section>` : ''}`;
}
