// Watches for clicks on X's Bookmark button and reports the tweet.
// X swaps data-testid "bookmark" -> "removeBookmark" once bookmarked, so we
// only report clicks on the un-bookmarked state.
document.addEventListener(
  'click',
  (e) => {
    const btn = e.target.closest('[data-testid="bookmark"]');
    if (!btn) return;
    const article = btn.closest('article');
    // The tweet's own permalink wraps its timestamp. Quoted tweets sit inside a
    // div[role="link"], so skip timestamps nested in one.
    const link = [...(article?.querySelectorAll('a[href*="/status/"] time') ?? [])]
      .map((t) => t.closest('a'))
      .find((a) => !a.closest('[role="link"]'));
    let id = link?.href.match(/\/status\/(\d+)/)?.[1];
    // On a single-tweet page the focal tweet has no timestamp link to itself.
    if (!id) id = location.pathname.match(/\/status\/(\d+)/)?.[1];
    if (!id) return;
    chrome.runtime.sendMessage({ type: 'bookmark', tweetId: id, url: link?.href ?? location.href });
  },
  true,
);
