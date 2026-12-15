// Cutoff service worker: opens (or focuses) the planner tab.
const PLANNER = chrome.runtime.getURL("planner/index.html");

async function openPlanner() {
  const tabs = await chrome.tabs.query({ url: PLANNER + "*" });
  if (tabs.length) {
    await chrome.tabs.update(tabs[0].id, { active: true });
    await chrome.windows.update(tabs[0].windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url: PLANNER });
  }
}

chrome.action.onClicked.addListener(openPlanner);
chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === "open-planner") openPlanner();
});
chrome.runtime.onInstalled.addListener((d) => {
  if (d.reason === "install") openPlanner();
});
