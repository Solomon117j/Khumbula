const notificationIconUrl = chrome.runtime.getURL('icons/icon128.png');

async function createNotification(id, options) {
  try {
    await chrome.notifications.create(id, {
      ...options,
      iconUrl: notificationIconUrl
    });
  } catch (error) {
    console.error(`Notification "${id}" failed`, error);
  }
}

const scheduleNextAlarm = async () => {
  const { data, settings } = await new Promise((resolve) => {
    chrome.storage.local.get(['khumbutoData', 'khumbutoSettings'], (items) => {
      resolve({
        data: items.khumbutoData || { lectures: [], cards: [] },
        settings: items.khumbutoSettings || { dailyReviewReminderHour: 9, dailyReviewReminderMinute: 0, reviewBatchSize: 20 }
      });
    });
  });

  const now = new Date();
  const dueCards = (data.cards || []).filter((card) => new Date(card.dueDate) <= new Date());

  chrome.alarms.clearAll(() => {
    chrome.alarms.create('khumbutoReviewReminder', {
      delayInMinutes: 15,
      periodInMinutes: 60
    });

    if (dueCards.length > 0) {
      chrome.alarms.create('khumbutoDueNotification', {
        when: now.getTime() + 5000,
        periodInMinutes: Math.max(30, settings.reviewBatchSize || 30)
      });
    }
  });
};

async function loadSampleDataIfEmpty() {
  const storage = await new Promise((resolve) => {
    chrome.storage.local.get(['khumbutoData'], (items) => resolve(items));
  });

  const current = storage.khumbutoData || { lectures: [], cards: [] };
  if (current.lectures.length > 0 || current.cards.length > 0) {
    return false;
  }

  try {
    const response = await fetch(chrome.runtime.getURL('data/sampleLectures.json'));
    if (!response.ok) return false;
    const sample = await response.json();

    const data = { lectures: [], cards: [] };
    sample.forEach((lecture) => {
      const id = lecture.id || `lecture-${Date.now()}-${Math.random().toString(16).slice(2)}`;
      data.lectures.push({ id, title: lecture.title, description: lecture.description || '' });
      if (Array.isArray(lecture.cards)) {
        lecture.cards.forEach((c) => {
          data.cards.push({
            id: `card-${Date.now()}-${Math.random().toString(16).slice(2)}`,
            lectureId: id,
            question: c.question,
            answer: c.answer,
            createdAt: new Date().toISOString(),
            intervalDays: 1,
            repetitions: 0,
            efactor: 2.5,
            dueDate: new Date().toISOString(),
            lastReview: null
          });
        });
      }
    });

    await new Promise((resolve) => {
      chrome.storage.local.set({ khumbutoData: data }, () => resolve());
    });
    return true;
  } catch (err) {
    console.warn('Could not import sample data', err);
    return false;
  }
}

chrome.runtime.onInstalled.addListener(async (details) => {
  console.log('Khumbuto extension installed or updated', details);
  const hadData = await loadSampleDataIfEmpty();

  if (hadData) {
    await createNotification('khumbutoWelcome', {
      type: 'basic',
      title: 'Khumbuto Ready',
      message: 'Sample lectures imported. Open the dashboard to start reviewing.',
      priority: 2
    });
  }

  scheduleNextAlarm();
});

chrome.runtime.onStartup.addListener(() => {
  scheduleNextAlarm();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && (changes.khumbutoData || changes.khumbutoSettings)) {
    scheduleNextAlarm();
  }
});

chrome.notifications.onButtonClicked.addListener((id) => {
  if (id === 'khumbutoDue') {
    chrome.tabs.create({ url: 'dashboard/dashboard.html' });
  }
});
