"use strict";

const TOGGLE_MAP = {
  centered:   "toggle-centered",
  hiddenSide: "toggle-sidebar",
  math:       "toggle-math",
  mermaid:    "toggle-mermaid",
  hotReload:  "toggle-hotreload",
};

chrome.runtime.sendMessage({ action: "getSettings" }, (settings) => {
  if (!settings) return;

  // Enable / disable toggle
  const enableEl = document.getElementById("toggle-enabled");
  enableEl.checked = !!settings.enabled;
  setBodyDisabled(!settings.enabled);
  enableEl.addEventListener("change", () => {
    setSetting("enabled", enableEl.checked);
    setBodyDisabled(!enableEl.checked);
  });

  // Theme buttons
  document.querySelectorAll(".theme-btn").forEach((btn) => {
    if (btn.dataset.theme === settings.pageTheme) btn.classList.add("active");
    btn.addEventListener("click", () => {
      document.querySelectorAll(".theme-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      setSetting("pageTheme", btn.dataset.theme);
    });
  });

  // All other toggles
  for (const [key, id] of Object.entries(TOGGLE_MAP)) {
    const el = document.getElementById(id);
    if (!el) continue;
    el.checked = !!settings[key];
    el.addEventListener("change", () => setSetting(key, el.checked));
  }
});

function setBodyDisabled(disabled) {
  document.body.classList.toggle("disabled", disabled);
}

function setSetting(key, value) {
  chrome.runtime.sendMessage({ action: "setSetting", key, value });
}
