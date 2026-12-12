(() => {
  const { hostname, pathname } = window.location;
  if (hostname !== 'chess.genaisolutions.net' ||
      [navigator.doNotTrack, navigator.msDoNotTrack, window.doNotTrack].some(value => ['1', 'yes', 1].includes(value))) return;
  try {
    if (localStorage.getItem('umami.disabled')) return;
  } catch {
    return;
  }

  const tracker = document.createElement('script');
  tracker.src = 'https://cloud.umami.is/script.js';
  tracker.referrerPolicy = 'no-referrer';
  tracker.dataset.websiteId = '8a8b495c-1aec-42b3-8951-c530b9193e79';
  tracker.dataset.hostUrl = 'https://gateway.umami.is';
  tracker.dataset.domains = hostname;
  tracker.dataset.autoTrack = 'false';
  tracker.dataset.doNotTrack = 'true';
  tracker.addEventListener('load', () => {
    const reportingPath = pathname === '/' ? '/chess' : `/chess${pathname}`;
    const payload = { website: tracker.dataset.websiteId, hostname, url: reportingPath };
    if (document.referrer) {
      const source = new URL(document.referrer);
      if (['http:', 'https:'].includes(source.protocol) && source.hostname !== hostname) {
        payload.referrer = `${source.protocol}//${source.hostname}/`;
      }
    }
    window.umami?.track(payload)?.catch(() => {});
  }, { once: true });
  document.head.append(tracker);
})();
