import { generateId } from './utils.js';
import { getBackendConfig, isRemoteMode } from './backendConfig.js';
import { fetchStudyDataRemote, saveStudyDataRemote } from './backendClient.js';

const STORAGE_KEY = 'khumbutoData';
const SETTINGS_KEY = 'khumbutoSettings';
const SYNC_META_KEY = 'khumbutoSyncMeta';

const defaultSettings = {
  dailyReviewReminderHour: 9,
  dailyReviewReminderMinute: 0,
  reviewBatchSize: 20
};

function getInitialData() {
  return {
    lectures: [],
    cards: []
  };
}

function getInitialSyncMeta() {
  return {
    lastPulledAt: null,
    lastPushedAt: null,
    lastError: null
  };
}

async function readLocalState() {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEY, SETTINGS_KEY, SYNC_META_KEY], (items) => {
      resolve({
        data: items[STORAGE_KEY] || getInitialData(),
        settings: items[SETTINGS_KEY] || defaultSettings,
        syncMeta: items[SYNC_META_KEY] || getInitialSyncMeta()
      });
    });
  });
}

async function saveSyncMeta(syncMeta) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [SYNC_META_KEY]: syncMeta }, () => resolve(syncMeta));
  });
}

async function getData() {
  const localState = await readLocalState();
  const backendConfig = await getBackendConfig();

  if (!isRemoteMode(backendConfig)) {
    return localState;
  }

  try {
    const remotePayload = await fetchStudyDataRemote();
    const remoteData = remotePayload?.data;
    const localHasData = localState.data.lectures.length > 0 || localState.data.cards.length > 0;
    const remoteHasData = Boolean(remoteData) && ((remoteData.lectures?.length || 0) > 0 || (remoteData.cards?.length || 0) > 0);

    if (remoteHasData) {
      await saveDataLocally(remoteData);
      const syncMeta = {
        ...localState.syncMeta,
        lastPulledAt: new Date().toISOString(),
        lastError: null
      };
      await saveSyncMeta(syncMeta);
      return {
        data: remoteData,
        settings: localState.settings,
        syncMeta
      };
    }

    if (!remoteHasData && localHasData) {
      await pushStudyDataToRemote(localState.data);
    }
  } catch (error) {
    console.warn('Remote study-data sync failed. Using local study data instead.', error);
    await saveSyncMeta({
      ...localState.syncMeta,
      lastError: error.message
    });
  }

  return localState;
}

async function saveDataLocally(data) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [STORAGE_KEY]: data }, () => resolve());
  });
}

async function saveData(data) {
  await saveDataLocally(data);
  const backendConfig = await getBackendConfig();
  if (!isRemoteMode(backendConfig)) {
    return;
  }

  try {
    await pushStudyDataToRemote(data);
  } catch (error) {
    console.warn('Could not push study data to the backend.', error);
    const { syncMeta } = await readLocalState();
    await saveSyncMeta({
      ...syncMeta,
      lastError: error.message
    });
  }
}

async function saveSettings(settings) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [SETTINGS_KEY]: settings }, () => resolve());
  });
}

async function addLecture(title, description) {
  const { data } = await getData();
  const lecture = {
    id: generateId('lecture'),
    title,
    description,
    createdAt: new Date().toISOString()
  };
  data.lectures.push(lecture);
  await saveData(data);
  return lecture;
}

async function addCard(lectureId, question, answer) {
  const { data } = await getData();
  const card = {
    id: generateId('card'),
    lectureId,
    question,
    answer,
    createdAt: new Date().toISOString(),
    intervalDays: 1,
    repetitions: 0,
    efactor: 2.5,
    dueDate: new Date().toISOString(),
    lastReview: null
  };
  data.cards.push(card);
  await saveData(data);
  return card;
}

async function updateCard(cardUpdate) {
  const { data } = await getData();
  const idx = data.cards.findIndex((c) => c.id === cardUpdate.id);
  if (idx === -1) throw new Error('Card not found');
  data.cards[idx] = { ...data.cards[idx], ...cardUpdate };
  await saveData(data);
  return data.cards[idx];
}

async function setAllData(raw) {
  const data = raw || getInitialData();
  await saveData(data);
  return data;
}

async function pullStudyDataFromRemote() {
  const remotePayload = await fetchStudyDataRemote();
  const remoteData = remotePayload?.data || getInitialData();
  await saveDataLocally(remoteData);
  const { syncMeta } = await readLocalState();
  const nextSyncMeta = {
    ...syncMeta,
    lastPulledAt: new Date().toISOString(),
    lastError: null
  };
  await saveSyncMeta(nextSyncMeta);
  return {
    data: remoteData,
    updatedAt: remotePayload?.updatedAt || null,
    syncMeta: nextSyncMeta
  };
}

async function pushStudyDataToRemote(dataOverride) {
  const payload = dataOverride || (await readLocalState()).data;
  const remotePayload = await saveStudyDataRemote(payload);
  const { syncMeta } = await readLocalState();
  const nextSyncMeta = {
    ...syncMeta,
    lastPushedAt: new Date().toISOString(),
    lastError: null
  };
  await saveSyncMeta(nextSyncMeta);
  return {
    data: remotePayload?.data || payload,
    updatedAt: remotePayload?.updatedAt || null,
    syncMeta: nextSyncMeta
  };
}

async function getSyncMeta() {
  const { syncMeta } = await readLocalState();
  return syncMeta;
}

export {
  addCard,
  addLecture,
  defaultSettings,
  getData,
  getInitialData,
  getInitialData as initData,
  getSyncMeta,
  pullStudyDataFromRemote,
  pushStudyDataToRemote,
  saveData,
  saveSettings,
  setAllData,
  updateCard
};
