const openingTabs = new Set();

async function toggleSearchPanel(tab) {
  if (tab?.id == null || openingTabs.has(tab.id)) return;
  openingTabs.add(tab.id);
  try {
    const url = chrome.runtime.getURL('popup.html?tab=' + tab.id);
    const [panel] = await chrome.runtime.getContexts({ documentUrls: [url] });
    if (panel) {
      await chrome.tabs.remove(panel.tabId);
      return;
    }

    const source = await chrome.windows.get(tab.windowId);
    const width = 760;
    const height = 400;
    await chrome.windows.create({
      url,
      type: 'popup',
      focused: true,
      incognito: tab.incognito,
      width,
      height,
      left: Math.round(source.left + (source.width - width) / 2),
      top: Math.round(source.top + (source.height - height) / 2),
    });
  } finally {
    openingTabs.delete(tab.id);
  }
}

async function openFromToolbar(tab) {
  if (tab?.id == null) return;
  const popupPrefix = chrome.runtime.getURL('popup.html?tab=');
  const contexts = await chrome.runtime.getContexts({ tabIds: [tab.id] });
  if (contexts.some(({ documentUrl }) => documentUrl?.startsWith(popupPrefix))) {
    await chrome.tabs.remove(tab.id);
    return;
  }
  const handled = await chrome.tabs.sendMessage(tab.id, { type: 'toggle-glass-panel' }, { frameId: 0 }).catch(() => false);
  if (!handled) await toggleSearchPanel(tab);
}

chrome.action.onClicked.addListener((tab) => {
  void openFromToolbar(tab).catch(console.error);
});
