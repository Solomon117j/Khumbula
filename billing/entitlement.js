import { getFreePlan } from './plans.js';

const ENTITLEMENT_STORAGE_KEY = 'khumbutoEntitlement';

async function getEntitlement() {
  return new Promise((resolve) => {
    chrome.storage.local.get([ENTITLEMENT_STORAGE_KEY], async (items) => {
      if (items[ENTITLEMENT_STORAGE_KEY]) {
        resolve(items[ENTITLEMENT_STORAGE_KEY]);
        return;
      }
      resolve(await getFreePlan());
    });
  });
}

async function saveEntitlement(entitlement) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [ENTITLEMENT_STORAGE_KEY]: entitlement }, () => resolve(entitlement));
  });
}

async function clearEntitlement() {
  const freePlan = await getFreePlan();
  return saveEntitlement(freePlan);
}

export { getEntitlement, saveEntitlement, clearEntitlement };
