const AUTH_SESSION_KEY = 'khumbutoAuthSession';

function normalizeAuthSession(session = {}) {
  if (!session?.token || !session?.user?.id) {
    return null;
  }

  return {
    token: String(session.token),
    user: {
      id: String(session.user.id),
      email: String(session.user.email || '')
    }
  };
}

async function getAuthSession() {
  return new Promise((resolve) => {
    chrome.storage.local.get([AUTH_SESSION_KEY], (items) => {
      resolve(normalizeAuthSession(items[AUTH_SESSION_KEY]));
    });
  });
}

async function saveAuthSession(session) {
  const normalized = normalizeAuthSession(session);
  return new Promise((resolve) => {
    chrome.storage.local.set({ [AUTH_SESSION_KEY]: normalized }, () => resolve(normalized));
  });
}

async function clearAuthSession() {
  return new Promise((resolve) => {
    chrome.storage.local.remove([AUTH_SESSION_KEY], () => resolve());
  });
}

export { AUTH_SESSION_KEY, clearAuthSession, getAuthSession, saveAuthSession };
