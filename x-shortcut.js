window.addEventListener('keydown', (event) => {
  if (!chrome.runtime?.id || !event.isTrusted || event.isComposing || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.code !== 'KeyX' && event.key.toLowerCase() !== 'x') return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (!event.repeat) {
    void chrome.runtime.sendMessage({ type: 'toggle-search-panel' }).catch(() => {});
  }
}, true);

chrome.runtime.onMessage.addListener((message, _sender, respond) => {
  if (message?.type === 'is-x-page') respond(true);
});
