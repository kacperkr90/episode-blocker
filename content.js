// Runs on supported sites. When the page shows a video, asks the background worker to
// spend one episode from the shared quota; if none is left, replaces the page with the lock page.
// Only the tab being viewed is checked; tabs in the background wait until they are switched to.
(() => {
  if (globalThis.episodeLimiterRunning) return;        // already added to this page
  globalThis.episodeLimiterRunning = true;

  let lastHref = location.href;
  let chain = Promise.resolve();
  let leaving = false;

  // False once the extension was reloaded/updated/disabled: this copy of the script is then
  // cut off from it and can neither count nor lock.
  const alive = () => { try { return !!chrome.runtime.id; } catch (e) { return false; } };
  // A video in a picture-in-picture window is still being watched when its tab is hidden.
  const viewed = () => document.visibilityState === 'visible' || !!document.pictureInPictureElement;

  function goLocked() {
    leaving = true;
    document.querySelectorAll('video').forEach((v) => v.pause());
    // replace() drops the video page from history, so "Back" goes to the page before it.
    location.replace(chrome.runtime.getURL('locked.html') + '?return=' + encodeURIComponent(location.href));
  }

  async function check() {
    if (leaving || !alive() || !viewed()) return;      // hidden tab: checked when switched to
    const id = videoKey(new URL(location.href));
    if (!id) return;                                   // browsing page: nothing to do

    let res = null;
    try {
      res = await chrome.runtime.sendMessage({ type: 'claim', id });
    } catch (e) {
      if (!alive()) return;
      console.error('[EpisodeLimiter]', e);
    }
    if (res && res.allow) return;
    goLocked();                                        // no permission (or no answer) = locked
  }

  function schedule() {
    chain = chain.then(check).catch((e) => console.error('[EpisodeLimiter]', e));
  }

  const timer = setInterval(() => {
    if (!alive()) { clearInterval(timer); return; }    // the new version adds its own copy of this script
    // SPA navigation (Netflix, Disney+, YouTube) doesn't reload the page: poll the URL.
    if (!leaving && location.href !== lastHref) { lastHref = location.href; schedule(); }
  }, 300);

  // Switched to this tab: count or lock it now.
  document.addEventListener('visibilitychange', schedule);

  // Parent changed something (lock now, pause, quota): re-check, if this tab is being viewed.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[STATE_KEY]) schedule();
  });

  schedule();
})();
