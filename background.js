"use strict";

const DEFAULTS = {
  enabled:    true,
  pageTheme:  "auto",
  centered:   true,
  hiddenSide: false,
  hotReload:  false,
  math:       true,
  mermaid:    true,
};

async function getSettings() {
  return new Promise((resolve) => {
    chrome.storage.local.get(DEFAULTS, (data) => resolve(data));
  });
}

async function sendToActiveTab(msg) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id) chrome.tabs.sendMessage(tab.id, msg).catch(() => {});
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === "getSettings") {
    getSettings().then(sendResponse);
    return true;
  }

  if (msg.action === "setSetting") {
    const { key, value } = msg;
    chrome.storage.local.set({ [key]: value });
    sendToActiveTab({ action: "settingChanged", key, value });
    sendResponse({ ok: true });
    return true;
  }

  // Inject libs via chrome.scripting — browser-native, CSP-exempt, isolated world.
  if (msg.action === "injectLibs") {
    const tabId = sender.tab?.id;
    if (!tabId) { sendResponse({ error: "no tabId" }); return; }

    chrome.scripting.executeScript({
      target: { tabId },
      files: [
        "lib/marked.min.js",
        "lib/highlight.min.js",
        "lib/katex.min.js",
        "lib/mermaid.min.js",
      ],
      world: "ISOLATED",
    })
    .then(() => {
      chrome.tabs.sendMessage(tabId, { action: "libsReady" }).catch(() => {});
      sendResponse({ ok: true });
    })
    .catch((err) => sendResponse({ error: err.message }));

    return true;
  }

  if (msg.action === "fetch") {
    // Service workers cannot fetch file:// URLs
    if (!msg.url || msg.url.startsWith("file://")) {
      sendResponse({ error: "file:// not supported" });
      return;
    }
    fetch(msg.url)
      .then((r) => r.text())
      .then((text) => sendResponse({ text }))
      .catch((err) => sendResponse({ error: err.message }));
    return true;
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;

  const data = await getSettings();

  const actions = {
    "toggle-sidebar":   () => { const v = !data.hiddenSide; chrome.storage.local.set({ hiddenSide: v }); return { key: "hiddenSide", value: v }; },
    "toggle-theme":     () => { const themes = ["light","dark","auto"]; const v = themes[(themes.indexOf(data.pageTheme)+1)%themes.length]; chrome.storage.local.set({ pageTheme: v }); return { key: "pageTheme", value: v }; },
    "toggle-hotreload": () => { const v = !data.hotReload;  chrome.storage.local.set({ hotReload: v });  return { key: "hotReload",  value: v }; },
    "toggle-centered":  () => { const v = !data.centered;   chrome.storage.local.set({ centered: v });   return { key: "centered",   value: v }; },
  };

  const handler = actions[command];
  if (!handler) return;
  const { key, value } = handler();
  chrome.tabs.sendMessage(tab.id, { action: "settingChanged", key, value }).catch(() => {});
});
