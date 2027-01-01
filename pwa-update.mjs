export function startPwaUpdates({ refreshData }) {
  const banner = document.getElementById('pwaUpdate');
  const button = document.getElementById('pwaUpdateButton');
  const manualButton = document.getElementById('dataRefreshButton');
  const manualStatus = document.getElementById('dataRefreshStatus');
  const serviceWorker = navigator.serviceWorker;
  let registration;
  let activeController = serviceWorker?.controller;
  let requested = false;
  let reloaded = false;
  let refresh;
  let checking;
  let lastCheck = 0;
  let alreadyActive = false;

  function showUpdate(alreadyActivated = false) {
    alreadyActive = alreadyActivated;
    banner.hidden = false;
  }

  function reloadOnce() {
    if (reloaded) return;
    reloaded = true;
    location.reload();
  }

  function inspectWaiting() {
    if (serviceWorker?.controller && registration?.waiting) showUpdate();
  }

  function monitorInstalling() {
    const worker = registration.installing;
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed') inspectWaiting();
    });
  }

  function checkWorker({ force = false } = {}) {
    inspectWaiting();
    if (!registration) return Promise.resolve();
    if (checking) return checking;
    if (!force && Date.now() - lastCheck < 1500) return Promise.resolve();
    lastCheck = Date.now();
    checking = registration.update().finally(() => {
      checking = undefined;
      inspectWaiting();
    });
    return checking;
  }

  function refreshOnForeground() {
    if (document.visibilityState === 'hidden') return;
    if (!refresh && !manualButton.disabled) {
      refresh = Promise.resolve().then(refreshData).catch(() => {}).finally(() => { refresh = undefined; });
    }
    void checkWorker().catch(() => {});
  }

  document.addEventListener('visibilitychange', refreshOnForeground);
  window.addEventListener('pageshow', (event) => { if (event.persisted) refreshOnForeground(); });
  window.addEventListener('online', refreshOnForeground);

  manualButton.addEventListener('click', async () => {
    manualButton.disabled = true;
    manualStatus.textContent = '更新中…';
    try {
      await refresh;
      const [data, worker] = await Promise.allSettled([
        refreshData({ manual: true }),
        registered.then(() => checkWorker({ force: true })),
      ]);
      if (data.status === 'rejected') {
        manualStatus.textContent = '資料更新失敗，請重試';
        return;
      }
      const { changed, timestamp, deferred } = data.value;
      const displayTime = new Date(timestamp).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false });
      const status = deferred ? '資料已下載，操作結束後更新'
        : changed ? '資料已更新 ' + displayTime : '資料已是最新 ' + displayTime;
      manualStatus.textContent = status + (worker.status === 'rejected' ? '。程式檢查失敗，可重試' : '');
    } finally {
      manualButton.disabled = false;
    }
  });

  const registered = serviceWorker?.register('./sw.js', { updateViaCache: 'none' }).then((workerRegistration) => {
    registration = workerRegistration;
    registration.addEventListener('updatefound', monitorInstalling);
    monitorInstalling();
    void checkWorker({ force: true }).catch(() => {});
  }) ?? Promise.resolve();
  void registered.catch(() => {});

  if (!serviceWorker) return;
  serviceWorker.addEventListener('controllerchange', () => {
    const next = serviceWorker.controller;
    if (!next || next === activeController) return;
    const hadController = Boolean(activeController);
    activeController = next;
    if (requested) reloadOnce();
    else if (hadController) showUpdate(true);
  });

  button.addEventListener('click', () => {
    if (requested || reloaded) return;
    if (alreadyActive) { reloadOnce(); return; }
    const waiting = registration?.waiting;
    if (!waiting) { inspectWaiting(); return; }
    requested = true;
    button.disabled = true;
    waiting.postMessage('SKIP_WAITING');
    setTimeout(() => {
      if (reloaded) return;
      requested = false;
      button.disabled = false;
      inspectWaiting();
    }, 8000);
  });

}
