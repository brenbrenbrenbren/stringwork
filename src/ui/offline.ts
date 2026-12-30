// Register only after a deliberate download. The worker lives beside index.html
// so GitHub Pages can scope it to this project, including on a cold offline open.
const root = new URL('./', document.baseURI).href;
const script = new URL('sw.js', root).href;
let saving = false;
let percent = 0;
let panel: HTMLElement;

function draw(status: 'checking' | 'available' | 'saving' | 'ready' | 'error' | 'storage') {
  const description = {
    checking: 'Checking this browser…',
    available: 'Save the app and all four guitar voices here. Your saved licks and progress stay up to date on this device.',
    saving: 'Saving the app and guitar sounds. Keep this page open.',
    ready: 'All four guitars and your saved licks work without Wi-Fi. Reopen Stringwork in this browser.',
    error: 'Download incomplete. Check your connection and free space, then resume.',
    storage: 'Cannot save your licks. Allow website storage or free up space, then retry.',
  }[status];
  const retry = status === 'error' || status === 'storage';
  panel.dataset.status = status;
  panel.innerHTML = `<div class="offline-head"><strong>${status === 'ready' ? '✓ Ready offline' : 'Offline practice'}</strong>
    ${status === 'available' || retry ? `<button data-save-offline class="primary">${retry ? 'Retry' : 'Save offline'}</button>`
    : status === 'saving' ? `<span>${percent}%</span>` : ''}</div>
    ${status === 'saving' ? `<progress value="${percent}" max="100" aria-label="Saving for offline practice"></progress>` : ''}
    <p>${description}</p>${status === 'available' ? '<small>About 30 MB · One download per browser</small>' : ''}`;
}

function active(worker: ServiceWorker) {
  return new Promise<void>((resolve, reject) => {
    const done = () => {
      if (worker.state !== 'activated' && worker.state !== 'redundant') return;
      worker.removeEventListener('statechange', done);
      if (worker.state === 'activated') resolve();
      else reject(new Error('Offline install interrupted'));
    };
    worker.addEventListener('statechange', done);
    done();
  });
}

function check(worker: ServiceWorker, repair = false) {
  return new Promise<boolean>((resolve, reject) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => {
      channel.port1.close();
      reject(new Error('Storage check timed out'));
    }, repair ? 180000 : 6000);
    channel.port1.onmessage = event => {
      clearTimeout(timer);
      channel.port1.close();
      resolve(event.data.complete === true);
    };
    worker.postMessage({ type: repair ? 'stringwork-repair' : 'stringwork-check' }, [channel.port2]);
  });
}

async function registration() {
  const reg = await navigator.serviceWorker.getRegistration(root);
  return reg?.scope === root && reg.active?.scriptURL === script ? reg.active : undefined;
}

async function save(storeLicks: () => boolean) {
  if (saving) return;
  if (!storeLicks()) return draw('storage');
  saving = true;
  percent = 0;
  draw('saving');
  const progress = (event: MessageEvent) => {
    if (event.data?.type !== 'stringwork-progress' || (event.source as ServiceWorker)?.scriptURL !== script) return;
    percent = Math.min(99, Math.floor(100 * event.data.done / event.data.total));
    draw('saving');
  };
  navigator.serviceWorker.addEventListener('message', progress);
  try {
    void navigator.storage?.persist?.().catch(() => {});
    let worker = await registration();
    if (!worker) {
      const reg = await navigator.serviceWorker.register(script, { scope: root, updateViaCache: 'none' });
      worker = reg.installing ?? reg.waiting ?? reg.active ?? undefined;
      if (!worker) throw new Error('Could not register offline player');
    }
    await active(worker);
    draw(await check(worker, true) ? 'ready' : 'error');
  } catch {
    draw('error');
  } finally {
    saving = false;
    navigator.serviceWorker.removeEventListener('message', progress);
  }
}

export async function mountOffline(node: HTMLElement, storeLicks: () => boolean) {
  panel = node;
  if (window.stringworkAudio || !window.isSecureContext || !('serviceWorker' in navigator) || !('caches' in window)) {
    panel.textContent = window.stringworkAudio && location.protocol === 'file:'
      ? 'This file includes the app and all four guitar voices for offline practice.'
      : 'Use the HTTPS site in Safari to save the app for offline practice.';
    return;
  }
  node.onclick = e => {
    if ((e.target as Element).closest('[data-save-offline]')) void save(storeLicks);
  };
  if (saving) return draw('saving');
  draw('checking');
  try {
    const worker = await registration();
    const complete = worker && await check(worker);
    if (panel === node && !saving) draw(!worker ? 'available' : complete ? 'ready' : 'error');
  } catch {
    if (panel === node && !saving) draw('error');
  }
}
