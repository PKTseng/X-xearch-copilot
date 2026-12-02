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
    const width = 590;
    const height = 580;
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

chrome.action.onClicked.addListener((tab) => {
  void toggleSearchPanel(tab).catch(console.error);
});

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message?.type === 'toggle-search-panel' && sender.frameId === 0 && sender.url?.startsWith('https://x.com/')) {
    void toggleSearchPanel(sender.tab).catch(console.error);
  }
});
