const notificationIconUrl = chrome.runtime.getURL('icons/icon128.png');

function notify(text) {
  chrome.notifications.create('', {
    type: 'basic',
    iconUrl: notificationIconUrl,
    title: 'Khumbuto',
    message: text,
    priority: 1
  }).catch((error) => {
    console.error('Notification failed', error);
  });
}

chrome.notifications.onClicked.addListener((id) => {
  if (id.startsWith('khumbuto')) {
    chrome.tabs.create({ url: 'dashboard/dashboard.html' });
  }
});

export { notify };
