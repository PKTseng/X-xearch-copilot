const extensionOrigin = chrome.runtime.getURL('').slice(0, -1);
const panelStyles = new CSSStyleSheet();
panelStyles.replaceSync(`
  :host { all: initial; }
  dialog {
    position: fixed;
    inset: 0;
    box-sizing: border-box;
    width: min(760px, calc(100vw - 32px));
    max-width: none;
    max-height: none;
    margin: auto;
    padding: 0;
    overflow: hidden;
    border: 1px solid rgb(255 255 255 / 50%);
    border-radius: clamp(18px, 4vw, 28px);
    background: linear-gradient(150deg, rgb(234 239 245 / 68%), rgb(208 220 233 / 54%));
    color-scheme: light;
    backdrop-filter: blur(20px) saturate(1.06);
    box-shadow: 0 28px 76px rgb(17 29 48 / 33%), 0 6px 20px rgb(17 29 48 / 16%),
      inset 0 1px 0 rgb(255 255 255 / 58%);
  }
  dialog::backdrop { background: rgb(24 39 58 / 16%); }
  iframe {
    display: block;
    width: 100%;
    height: min(var(--content-height, 360px), calc(100dvh - 34px));
    border: 0;
    background: transparent;
  }
  @media (prefers-reduced-motion: no-preference) {
    dialog[open] {
      animation: glass-enter 240ms cubic-bezier(.2, .7, .2, 1) both;
    }
    dialog[open]::backdrop { animation: backdrop-enter 200ms ease-out both; }
    iframe { transition: height 220ms cubic-bezier(.2, .7, .2, 1); }
  }
  @keyframes glass-enter {
    from { opacity: 0; transform: translateY(8px) scale(.97); }
    to { opacity: 1; transform: none; }
  }
  @keyframes backdrop-enter { from { opacity: 0; } to { opacity: 1; } }
`);

let panel;

function closePanel() {
  if (!panel) return;
  panel.dialog.close();
  panel.host.remove();
  panel = undefined;
}

function togglePanel() {
  if (panel?.host.isConnected) {
    closePanel();
    return;
  }

  const host = document.createElement('div');
  host.dataset.xSearchCopilot = '';
  const shadow = host.attachShadow({ mode: 'closed' });
  shadow.adoptedStyleSheets = [panelStyles];

  const dialog = document.createElement('dialog');
  dialog.setAttribute('aria-label', 'X Search Copilot');
  const frame = document.createElement('iframe');
  frame.title = 'X Search Copilot';
  frame.src = chrome.runtime.getURL('popup.html?' + new URLSearchParams({ origin: location.origin }));
  dialog.append(frame);
  shadow.append(dialog);
  document.documentElement.append(host);
  panel = { host, dialog, frame };

  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    closePanel();
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) closePanel();
  });
  dialog.showModal();
}

// Alt+X comes from the manifest's _execute_action command (background.js sends toggle-glass-panel),
// so the page has no keydown handler of its own that could toggle the panel a second time.
window.addEventListener('message', (event) => {
  if (!event.isTrusted || event.origin !== extensionOrigin || event.source !== panel?.frame.contentWindow) return;
  if (event.data === 'x-search-copilot-close') return closePanel();
  const { type, height } = event.data ?? {};
  if (type === 'x-search-copilot-size' && Number.isSafeInteger(height) && height > 0) {
    panel.dialog.style.setProperty('--content-height', Math.min(height, 4096) + 'px');
  }
});

chrome.runtime.onMessage.addListener((message, _sender, respond) => {
  if (message?.type === 'toggle-glass-panel') {
    togglePanel();
    respond(true);
  }
  if (message?.type === 'is-x-page') respond(location.origin === 'https://x.com');
});
