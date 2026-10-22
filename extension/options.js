const DEFAULTS = { server: 'http://127.0.0.1:7787', user: 'me', token: '' };
const $ = (id) => document.getElementById(id);

chrome.storage.sync.get(DEFAULTS, (v) => {
  for (const k of Object.keys(DEFAULTS)) $(k).value = v[k];
});
$('save').onclick = async () => {
  const v = Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, $(k).value.trim()]));
  let origin;
  try {
    origin = new URL(v.server).origin;
  } catch {
    return ($('msg').textContent = 'Server URL is not valid');
  }
  // Remote servers need a per-origin grant; localhost is covered by the manifest.
  if (!/^http:\/\/(127\.0\.0\.1|localhost)(:|$)/.test(origin)) {
    const ok = await chrome.permissions.request({ origins: [`${origin}/*`] });
    if (!ok) return ($('msg').textContent = 'Permission to reach the server was refused');
  }
  chrome.storage.sync.set(v, () => ($('msg').textContent = 'Saved'));
};
