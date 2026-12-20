// First-party, cookieless pageview and click tracking for the Loom website.
(() => {
  if (navigator.webdriver) return;
  if (navigator.doNotTrack === '1' || window.doNotTrack === '1' || navigator.globalPrivacyControl) return;

  let session = '';
  try {
    session = sessionStorage.getItem('loom-session') || '';
    if (!session) {
      session = crypto.randomUUID();
      sessionStorage.setItem('loom-session', session);
    }
  } catch {}

  const endpoint = '/api/event';
  let sent = 0;

  function send(kind, target) {
    if (sent > 60) return;
    sent += 1;
    const payload = JSON.stringify({
      kind,
      target,
      path: location.pathname + location.search,
      referrer: document.referrer,
      session,
    });
    if (navigator.sendBeacon) {
      navigator.sendBeacon(endpoint, new Blob([payload], { type: 'application/json' }));
    } else {
      fetch(endpoint, { method: 'POST', body: payload, keepalive: true });
    }
  }

  send('view');

  addEventListener(
    'click',
    (event) => {
      const element = event.target.closest('a, button, summary, [role="button"]');
      if (!element) return;
      const label =
        (element.getAttribute('aria-label') || element.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 80) ||
        element.id ||
        element.tagName.toLowerCase();
      send('click', label);
    },
    { passive: true },
  );
})();
