// Posts bookmark events to the server. Runs in the extension context so the
// x.com page's CSP and private-network rules don't block the request.
const DEFAULTS = { server: 'http://127.0.0.1:7787', user: 'me', token: '' };

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type !== 'bookmark') return;
  chrome.storage.sync.get(DEFAULTS, async ({ server, user, token }) => {
    try {
      const res = await fetch(`${server.replace(/\/$/, '')}/api/bookmark`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(token ? { 'x-snapper-token': token } : {}) },
        body: JSON.stringify({ tweetId: msg.tweetId, url: msg.url, user }),
      });
      if (!res.ok) console.warn('Bookmark Snapper: server said', res.status, await res.text());
    } catch (err) {
      console.warn('Bookmark Snapper: server unreachable', err);
    }
  });
});

// Clicking the toolbar icon opens your gallery.
chrome.action.onClicked.addListener(() => {
  chrome.storage.sync.get(DEFAULTS, ({ server }) => chrome.tabs.create({ url: server }));
});
