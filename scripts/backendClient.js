import { getBackendConfig, isRemoteMode } from './backendConfig.js';
import { getAuthSession } from './authSession.js';

function toApiUrl(baseUrl, path) {
  const normalizedPath = String(path || '').replace(/^\/+/, '');
  return `${baseUrl}/${normalizedPath}`;
}

async function requestBackend(path, options = {}, requestConfig = {}) {
  const config = await getBackendConfig();
  if (!isRemoteMode(config)) {
    return null;
  }

  const session = await getAuthSession();
  const requiresAuth = requestConfig.requiresAuth ?? true;
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };

  if (requiresAuth) {
    if (!session?.token) {
      throw new Error('Authentication required');
    }
    headers.Authorization = `Bearer ${session.token}`;
  }

  let response;
  try {
    response = await fetch(toApiUrl(config.apiBaseUrl, path), {
      ...options,
      headers
    });
  } catch (error) {
    throw new Error(`Could not reach the backend at ${config.apiBaseUrl}. Start the API server and try again.`);
  }

  if (!response.ok) {
    if (response.status === 401) {
      throw new Error('Authentication required');
    }
    if (response.status === 403) {
      throw new Error('This action is blocked by the server. Check your login state or billing permissions.');
    }
    const errorText = await response.text();
    throw new Error(errorText || `Backend request failed with status ${response.status}`);
  }

  if (response.status === 204) {
    return null;
  }

  return response.json();
}

async function testBackendConnection() {
  return requestBackend('health', {}, { requiresAuth: false });
}

async function fetchBootstrap() {
  const config = await getBackendConfig();
  if (!isRemoteMode(config)) {
    return null;
  }
  const session = await getAuthSession();
  if (!session?.user?.id) {
    throw new Error('Authentication required');
  }
  return requestBackend(`v1/users/${encodeURIComponent(session.user.id)}/bootstrap`);
}

async function fetchPlansRemote() {
  return requestBackend('v1/plans', {}, { requiresAuth: false });
}

async function fetchBillingSandboxProfilesRemote() {
  return requestBackend('v1/billing/sandbox-profiles', {}, { requiresAuth: false });
}

async function fetchEntitlementRemote() {
  const session = await getAuthSession();
  if (!session?.user?.id) {
    throw new Error('Authentication required');
  }
  return requestBackend(`v1/users/${encodeURIComponent(session.user.id)}/entitlement`);
}

async function updateEntitlementRemote(planId) {
  const session = await getAuthSession();
  if (!session?.user?.id) {
    throw new Error('Authentication required');
  }
  return requestBackend(`v1/users/${encodeURIComponent(session.user.id)}/entitlement`, {
    method: 'POST',
    body: JSON.stringify({ planId })
  });
}

async function fetchStudyDataRemote() {
  const session = await getAuthSession();
  if (!session?.user?.id) {
    throw new Error('Authentication required');
  }
  return requestBackend(`v1/users/${encodeURIComponent(session.user.id)}/study-data`);
}

async function saveStudyDataRemote(data) {
  const session = await getAuthSession();
  if (!session?.user?.id) {
    throw new Error('Authentication required');
  }
  return requestBackend(`v1/users/${encodeURIComponent(session.user.id)}/study-data`, {
    method: 'PUT',
    body: JSON.stringify({ data })
  });
}

async function fetchAnalyticsRemote() {
  const session = await getAuthSession();
  if (!session?.user?.id) {
    throw new Error('Authentication required');
  }
  return requestBackend(`v1/users/${encodeURIComponent(session.user.id)}/analytics`);
}

async function registerRemoteAccount(email, password) {
  return requestBackend('v1/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email, password })
  }, { requiresAuth: false });
}

async function loginRemoteAccount(email, password) {
  return requestBackend('v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password })
  }, { requiresAuth: false });
}

async function fetchCurrentUserRemote() {
  return requestBackend('v1/auth/me');
}

async function createCheckoutSessionRemote(planId, mobileNumber) {
  return requestBackend('v1/billing/checkout-session', {
    method: 'POST',
    body: JSON.stringify({ planId, mobileNumber })
  });
}

async function createBillingPortalSessionRemote() {
  return requestBackend('v1/billing/portal-session', {
    method: 'POST'
  });
}

async function fetchBillingSessionRemote(sessionId) {
  return requestBackend(`v1/billing/sessions/${encodeURIComponent(sessionId)}`);
}

export {
  createBillingPortalSessionRemote,
  createCheckoutSessionRemote,
  fetchBillingSandboxProfilesRemote,
  fetchBillingSessionRemote,
  fetchAnalyticsRemote,
  fetchBootstrap,
  fetchCurrentUserRemote,
  fetchEntitlementRemote,
  fetchPlansRemote,
  fetchStudyDataRemote,
  loginRemoteAccount,
  registerRemoteAccount,
  saveStudyDataRemote,
  testBackendConnection,
  updateEntitlementRemote
};
