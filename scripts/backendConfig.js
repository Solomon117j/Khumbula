const BACKEND_CONFIG_KEY = 'khumbutoBackendConfig';

const defaultBackendConfig = {
  mode: 'local',
  apiBaseUrl: 'http://127.0.0.1:8000',
  userId: ''
};

function normalizeBackendConfig(config = {}) {
  return {
    mode: config.mode === 'remote' ? 'remote' : 'local',
    apiBaseUrl: String(config.apiBaseUrl || defaultBackendConfig.apiBaseUrl).trim().replace(/\/+$/, ''),
    userId: String(config.userId || defaultBackendConfig.userId).trim() || defaultBackendConfig.userId
  };
}

async function getBackendConfig() {
  return new Promise((resolve) => {
    chrome.storage.local.get([BACKEND_CONFIG_KEY], (items) => {
      resolve(normalizeBackendConfig(items[BACKEND_CONFIG_KEY]));
    });
  });
}

async function saveBackendConfig(config) {
  const normalized = normalizeBackendConfig(config);
  return new Promise((resolve) => {
    chrome.storage.local.set({ [BACKEND_CONFIG_KEY]: normalized }, () => resolve(normalized));
  });
}

function isRemoteMode(config) {
  return config?.mode === 'remote' && Boolean(config.apiBaseUrl);
}

export { BACKEND_CONFIG_KEY, defaultBackendConfig, getBackendConfig, saveBackendConfig, isRemoteMode };
