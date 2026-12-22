// web-lmstudio design prototype — Chrome MV3 service worker.
// It only configures the side panel entry points. No inference runs here yet.

async function enableSidePanelOnActionClick() {
  try {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  } catch (error) {
    console.error('web-lmstudio: could not configure side panel behavior', error);
  }
}

chrome.runtime.onInstalled.addListener(() => {
  void enableSidePanelOnActionClick();
});

chrome.runtime.onStartup.addListener(() => {
  void enableSidePanelOnActionClick();
});

void enableSidePanelOnActionClick();

chrome.commands.onCommand.addListener(async (command) => {
  if (command === 'open-studio') {
    await chrome.tabs.create({ url: chrome.runtime.getURL('app/index.html') });
  }
});
