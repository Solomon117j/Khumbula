import { defaultSettings, getData, getSyncMeta, pullStudyDataFromRemote, pushStudyDataToRemote, saveSettings, setAllData } from '../scripts/storage.js';
import { clearAuthSession, getAuthSession, saveAuthSession } from '../scripts/authSession.js';
import { fetchBillingSandboxProfilesRemote, fetchBillingSessionRemote, fetchBootstrap, loginRemoteAccount, registerRemoteAccount, testBackendConnection } from '../scripts/backendClient.js';
import { getBackendConfig, isRemoteMode, saveBackendConfig } from '../scripts/backendConfig.js';
import { loadPlans, premiumFeatures } from './plans.js';
import { activatePlan, getCurrentSubscription, revertToFreePlan } from './subscriptionManager.js';

const LAST_BILLING_SESSION_KEY = 'khumbutoLastBillingSessionId';
const state = {
  sandboxProfiles: [],
  sandboxEnvironment: null,
  sandboxCurrency: null,
  planActionPending: false
};

const el = {
  hour: document.getElementById('hour'),
  minute: document.getElementById('minute'),
  batchSize: document.getElementById('batchSize'),
  saveSettings: document.getElementById('saveSettings'),
  openDashboard: document.getElementById('openDashboard'),
  exportData: document.getElementById('exportData'),
  importData: document.getElementById('importData'),
  importFile: document.getElementById('importFile'),
  status: document.getElementById('status'),
  planBadge: document.getElementById('planBadge'),
  planName: document.getElementById('planName'),
  planPrice: document.getElementById('planPrice'),
  planDescription: document.getElementById('planDescription'),
  sandboxPanel: document.getElementById('sandboxPanel'),
  sandboxSummary: document.getElementById('sandboxSummary'),
  sandboxProfile: document.getElementById('sandboxProfile'),
  applySandboxProfile: document.getElementById('applySandboxProfile'),
  sandboxDetail: document.getElementById('sandboxDetail'),
  momoPhone: document.getElementById('momoPhone'),
  pricingCards: document.getElementById('pricingCards'),
  premiumFeatureList: document.getElementById('premiumFeatureList'),
  upgradeMonthly: document.getElementById('upgradeMonthly'),
  upgradeYearly: document.getElementById('upgradeYearly'),
  switchFree: document.getElementById('switchFree'),
  refreshBillingStatus: document.getElementById('refreshBillingStatus'),
  planActionStatus: document.getElementById('planActionStatus'),
  backendMode: document.getElementById('backendMode'),
  backendUserId: document.getElementById('backendUserId'),
  backendApiBaseUrl: document.getElementById('backendApiBaseUrl'),
  saveBackendConfig: document.getElementById('saveBackendConfig'),
  testBackend: document.getElementById('testBackend'),
  pullRemoteData: document.getElementById('pullRemoteData'),
  pushRemoteData: document.getElementById('pushRemoteData'),
  backendSummary: document.getElementById('backendSummary'),
  backendStatus: document.getElementById('backendStatus'),
  authEmail: document.getElementById('authEmail'),
  authPassword: document.getElementById('authPassword'),
  registerAccount: document.getElementById('registerAccount'),
  loginAccount: document.getElementById('loginAccount'),
  logoutAccount: document.getElementById('logoutAccount'),
  authSummary: document.getElementById('authSummary'),
  authStatus: document.getElementById('authStatus')
};

function setStatus(message, tone = 'success') {
  el.status.textContent = message;
  el.status.dataset.tone = tone;
}

function setPlanActionStatus(message, tone = 'success') {
  el.planActionStatus.textContent = message;
  el.planActionStatus.dataset.tone = tone;
}

function setBackendStatus(message, tone = 'success') {
  el.backendStatus.textContent = message;
  el.backendStatus.dataset.tone = tone;
}

function setAuthStatus(message, tone = 'success') {
  el.authStatus.textContent = message;
  el.authStatus.dataset.tone = tone;
}

function getPlanActionButtons() {
  return [
    el.upgradeMonthly,
    el.upgradeYearly,
    el.switchFree,
    el.refreshBillingStatus,
    el.applySandboxProfile
  ].filter(Boolean);
}

function setPlanButtonsBusy(activeButton, activeLabel) {
  getPlanActionButtons().forEach((button) => {
    button.dataset.wasDisabled = button.disabled ? 'true' : 'false';
    button.disabled = true;
    button.classList.add('is-busy');

    if (button === activeButton) {
      button.dataset.originalText = button.textContent;
      button.textContent = activeLabel;
      button.setAttribute('aria-busy', 'true');
    }
  });
}

function clearPlanButtonsBusy(restoreState = true) {
  getPlanActionButtons().forEach((button) => {
    if (button.dataset.originalText) {
      if (restoreState) {
        button.textContent = button.dataset.originalText;
      }
      delete button.dataset.originalText;
    }

    if (restoreState && button.dataset.wasDisabled) {
      button.disabled = button.dataset.wasDisabled === 'true';
    }

    delete button.dataset.wasDisabled;
    button.classList.remove('is-busy');
    button.removeAttribute('aria-busy');
  });
}

function formatPlanPrice(priceLabel) {
  if (!priceLabel.includes('/')) {
    return priceLabel;
  }
  const [amount, period] = priceLabel.split('/');
  return `${amount}<span>/${period}</span>`;
}

async function getLastBillingSessionId() {
  return new Promise((resolve) => {
    chrome.storage.local.get([LAST_BILLING_SESSION_KEY], (items) => resolve(items[LAST_BILLING_SESSION_KEY] || null));
  });
}

async function saveLastBillingSessionId(sessionId) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [LAST_BILLING_SESSION_KEY]: sessionId }, () => resolve(sessionId));
  });
}

async function hydrateFromBootstrap() {
  const bootstrap = await fetchBootstrap();
  if (bootstrap?.studyData?.data) {
    await setAllData(bootstrap.studyData.data);
  }
  return bootstrap;
}

async function load() {
  const [{ settings }, plan, plans, backendConfig, syncMeta, authSession, lastBillingSessionId] = await Promise.all([
    getData(),
    getCurrentSubscription(),
    loadPlans(),
    getBackendConfig(),
    getSyncMeta(),
    getAuthSession(),
    getLastBillingSessionId()
  ]);
  const current = settings || defaultSettings;
  el.hour.value = current.dailyReviewReminderHour;
  el.minute.value = current.dailyReviewReminderMinute;
  el.batchSize.value = current.reviewBatchSize;
  await loadSandboxProfiles(backendConfig);
  renderBackendConfig(backendConfig, syncMeta, authSession);
  renderAuthState(authSession, backendConfig);
  renderPlan(plan, plans, backendConfig, authSession, lastBillingSessionId);
  if (window.location.hash === '#plan-billing') {
    document.getElementById('plan-billing')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

async function loadSandboxProfiles(backendConfig) {
  state.sandboxProfiles = [];
  state.sandboxEnvironment = null;
  state.sandboxCurrency = null;

  if (!isRemoteMode(backendConfig)) {
    renderSandboxPanel();
    return;
  }

  try {
    const payload = await fetchBillingSandboxProfilesRemote();
    state.sandboxProfiles = Array.isArray(payload?.profiles) ? payload.profiles : [];
    state.sandboxEnvironment = payload?.targetEnvironment || null;
    state.sandboxCurrency = payload?.currency || null;
  } catch (error) {
    console.warn('Could not load billing sandbox profiles.', error);
  }

  renderSandboxPanel();
}

function renderSandboxPanel() {
  const isSandbox = state.sandboxEnvironment === 'sandbox';
  el.sandboxPanel.hidden = !isSandbox;

  if (!isSandbox) {
    el.sandboxProfile.innerHTML = '<option value="">Choose a test scenario</option>';
    el.sandboxDetail.textContent = '';
    return;
  }

  el.sandboxSummary.textContent = `Sandbox mode uses MTN test numbers and does not send real approval prompts to your phone. Use one of the test profiles below and keep currency at ${state.sandboxCurrency || 'EUR'}.`;
  el.sandboxProfile.innerHTML = [
    '<option value="">Choose a test scenario</option>',
    ...state.sandboxProfiles.map((profile) => `<option value="${profile.key}">${profile.label} • ${profile.msisdn}</option>`)
  ].join('');
  el.sandboxProfile.innerHTML = el.sandboxProfile.innerHTML.replaceAll('â€¢', ' - ');
  el.sandboxProfile.innerHTML = [
    '<option value="">Choose a test scenario</option>',
    ...state.sandboxProfiles.map((profile) => `<option value="${profile.key}">${profile.label} - ${profile.msisdn}</option>`)
  ].join('');
  updateSandboxDetail();
}

function updateSandboxDetail() {
  const selected = state.sandboxProfiles.find((profile) => profile.key === el.sandboxProfile.value);
  el.sandboxDetail.textContent = selected
    ? `${selected.description} Expected provider status: ${selected.expectedStatus}. Use "Refresh Payment Status" after starting checkout.`
    : 'Pick a sandbox profile to auto-fill a known MTN test number.';
}

function renderBackendConfig(config, syncMeta, authSession) {
  el.backendMode.value = config.mode;
  el.backendUserId.value = authSession?.user?.id || config.userId || '';
  el.backendApiBaseUrl.value = config.apiBaseUrl;

  const remote = isRemoteMode(config);
  const modeLabel = remote ? 'Remote backend mode is active.' : 'Local preview mode is active.';
  const syncNotes = [];
  if (syncMeta.lastPulledAt) {
    syncNotes.push(`Last pull: ${new Date(syncMeta.lastPulledAt).toLocaleString()}`);
  }
  if (syncMeta.lastPushedAt) {
    syncNotes.push(`Last push: ${new Date(syncMeta.lastPushedAt).toLocaleString()}`);
  }
  if (syncMeta.lastError) {
    syncNotes.push(`Last sync issue: ${syncMeta.lastError}`);
  }

  const accountNote = remote
    ? authSession?.user?.id
      ? `Signed in as ${authSession.user.email} (${authSession.user.id}).`
      : 'Sign in below before using protected sync and billing actions.'
    : 'Use this when you want the extension to stay fully offline and local.';

  el.backendSummary.textContent = `${modeLabel} ${remote ? `API ${config.apiBaseUrl}.` : ''} ${accountNote} ${syncNotes.join(' | ')}`.trim();
  el.pullRemoteData.disabled = !remote || !authSession;
  el.pushRemoteData.disabled = !remote || !authSession;
  el.testBackend.disabled = !remote;
}

function renderAuthState(authSession, backendConfig) {
  const remote = isRemoteMode(backendConfig);
  el.logoutAccount.disabled = !authSession;
  el.registerAccount.disabled = !remote;
  el.loginAccount.disabled = !remote;

  el.authSummary.textContent = authSession
    ? `Authenticated as ${authSession.user.email}. Protected API calls and billing actions will use this account in remote mode.`
    : remote
      ? 'No account session is active yet. Register or log in to unlock protected backend sync and billing.'
      : 'Authentication is only needed when you switch the extension into remote backend mode.';
}

function renderPlan(plan, plans, backendConfig, authSession, lastBillingSessionId) {
  const remote = isRemoteMode(backendConfig);
  el.planBadge.textContent = plan.statusLabel;
  el.planName.textContent = plan.statusLabel;
  el.planPrice.textContent = plan.priceLabel;
  el.planDescription.textContent = remote
    ? authSession
      ? plan.tier === 'premium'
        ? 'Premium is active on the authenticated backend account. New Premium upgrades must come through billing checkout and webhook confirmation.'
        : 'This authenticated account is on the free plan. Start a checkout session to request Premium, then wait for the billing webhook to grant access.'
      : 'Remote billing is protected now. Sign in to inspect your entitlement, start checkout, or manage an existing subscription.'
    : plan.tier === 'premium'
      ? 'Premium is active locally. This is still a preview mode for offline demos and design work.'
      : 'Core studying stays free. Upgrade when you want AI, analytics, sync, and export.';

  el.pricingCards.innerHTML = plans.map((item) => `
    <article class="pricing-card ${item.tier === 'premium' ? 'pricing-card-featured' : ''} ${item.id === plan.id ? 'pricing-card-active' : ''}" data-plan-id="${item.id}">
      <p class="pricing-label">${item.statusLabel}</p>
      <h3>${formatPlanPrice(item.priceLabel)}</h3>
      <p>${item.tier === 'premium'
        ? 'AI quizzes, analytics, cross-device sync, export, and smarter study tools.'
        : 'Lectures, reminders, local study tools, and the basic dashboard.'}</p>
    </article>
  `).join('');

  el.premiumFeatureList.innerHTML = premiumFeatures.map((feature) => `
    <article class="premium-feature-card">
      <h4>${feature.title}</h4>
      <p>${feature.description}</p>
    </article>
  `).join('');

  if (remote) {
    el.upgradeMonthly.textContent = plan.id === 'premium-monthly' ? 'Premium Monthly Active' : 'Start Premium Monthly Checkout';
    el.upgradeYearly.textContent = plan.id === 'premium-yearly' ? 'Premium Yearly Active' : 'Start Premium Yearly Checkout';
    el.switchFree.textContent = 'Open Billing Portal';
    el.upgradeMonthly.disabled = !authSession || plan.id === 'premium-monthly';
    el.upgradeYearly.disabled = !authSession || plan.id === 'premium-yearly';
    el.switchFree.disabled = !authSession;
    el.refreshBillingStatus.disabled = !authSession || !lastBillingSessionId;
  } else {
    el.upgradeMonthly.textContent = plan.id === 'premium-monthly' ? 'Current Monthly Plan' : 'Enable Premium Monthly';
    el.upgradeYearly.textContent = plan.id === 'premium-yearly' ? 'Current Yearly Plan' : 'Enable Premium Yearly';
    el.switchFree.textContent = plan.id === 'free' ? 'Current Free Plan' : 'Switch to Free';
    el.upgradeMonthly.disabled = plan.id === 'premium-monthly';
    el.upgradeYearly.disabled = plan.id === 'premium-yearly';
    el.switchFree.disabled = plan.id === 'free';
    el.refreshBillingStatus.disabled = true;
  }

  const pricingCardButtons = el.pricingCards.querySelectorAll('[data-plan-id]');
  pricingCardButtons.forEach((card) => {
    card.addEventListener('click', async () => {
      const planId = card.dataset.planId;
      const cardLabel = planId === 'free'
        ? 'Opening Billing Portal...'
        : planId === 'premium-yearly'
          ? 'Starting Yearly Checkout...'
          : 'Starting Monthly Checkout...';
      await applyPlanChange(planId, null, cardLabel);
    });
  });
}

async function applyPlanChange(planId, activeButton = null, activeLabel = 'Working...') {
  if (state.planActionPending) {
    return;
  }

  state.planActionPending = true;
  setPlanButtonsBusy(activeButton, activeLabel);
  let shouldRestoreTransientState = true;

  try {
    const [backendConfig, authSession] = await Promise.all([getBackendConfig(), getAuthSession()]);
    const remote = isRemoteMode(backendConfig);

    if (remote && !authSession) {
      setPlanActionStatus('Sign in first before starting checkout or opening the billing portal.', 'error');
      return;
    }

    if (remote) {
      if (planId === 'free') {
        const portalSession = await revertToFreePlan();
        await load();
        shouldRestoreTransientState = false;
        setPlanActionStatus(`Billing portal session created. Complete plan changes outside the extension: ${portalSession.checkoutUrl}`, 'success');
        return;
      }

      const mobileNumber = el.momoPhone.value.trim();
      const checkoutSession = await activatePlan(planId, { mobileNumber });
      await saveLastBillingSessionId(checkoutSession.id);
      await load();
      shouldRestoreTransientState = false;
      if (checkoutSession.provider === 'mtn_momo') {
        const instructions = checkoutSession.metadata?.instructions
          || (state.sandboxEnvironment === 'sandbox'
            ? 'Sandbox does not send a real phone prompt. Refresh payment status to observe the test outcome.'
            : 'Approve the payment request on the phone, then refresh payment status.');
        setPlanActionStatus(
          `${planId === 'premium-yearly' ? 'Premium Yearly' : 'Premium Monthly'} MTN MoMo request created for ${checkoutSession.customerMsisdn}. ${instructions}`,
          checkoutSession.status === 'failed' ? 'error' : 'success'
        );
      } else {
        setPlanActionStatus(
          `${planId === 'premium-yearly' ? 'Premium Yearly' : 'Premium Monthly'} checkout session created. Complete payment outside the extension, then wait for the billing webhook to grant access: ${checkoutSession.checkoutUrl}`,
          'success'
        );
      }
      return;
    }

    if (planId === 'free') {
      await revertToFreePlan();
      await load();
      shouldRestoreTransientState = false;
      setPlanActionStatus('Free plan is now active locally.', 'success');
      return;
    }

    await activatePlan(planId);
    await load();
    shouldRestoreTransientState = false;
    setPlanActionStatus(
      planId === 'premium-yearly'
        ? 'Premium Yearly is now active locally at E790/year.'
        : 'Premium Monthly is now active locally at E79/month.',
      'success'
    );
  } catch (error) {
    console.error('Could not change plan', error);
    setPlanActionStatus(error.message || 'Could not change the plan. Please try again.', 'error');
  } finally {
    state.planActionPending = false;
    clearPlanButtonsBusy(shouldRestoreTransientState);
  }
}

el.saveSettings.addEventListener('click', async () => {
  const updated = {
    dailyReviewReminderHour: Number(el.hour.value),
    dailyReviewReminderMinute: Number(el.minute.value),
    reviewBatchSize: Number(el.batchSize.value)
  };
  await saveSettings(updated);
  setStatus('Settings saved.', 'success');
});

el.openDashboard.addEventListener('click', () => {
  window.location.href = chrome.runtime.getURL('dashboard/dashboard.html');
});

el.saveBackendConfig.addEventListener('click', async () => {
  const previousConfig = await getBackendConfig();
  const authSession = await getAuthSession();
  const config = await saveBackendConfig({
    mode: el.backendMode.value,
    userId: authSession?.user?.id || previousConfig.userId || el.backendUserId.value,
    apiBaseUrl: el.backendApiBaseUrl.value
  });

  try {
    if (isRemoteMode(config)) {
      await testBackendConnection();
      if (authSession) {
        await hydrateFromBootstrap();
        setBackendStatus('Remote backend settings saved and bootstrap loaded successfully.', 'success');
      } else {
        setBackendStatus('Remote backend settings saved. Sign in below to unlock protected sync and billing actions.', 'success');
      }
    } else {
      setBackendStatus('Local preview mode saved. Backend sync is disabled.', 'success');
    }
  } catch (error) {
    console.error('Could not verify remote backend', error);
    setBackendStatus('Connection saved, but the backend could not be verified.', 'error');
  }

  await load();
});

el.testBackend.addEventListener('click', async () => {
  try {
    await testBackendConnection();
    setBackendStatus('Backend connection looks healthy.', 'success');
  } catch (error) {
    console.error('Backend test failed', error);
    setBackendStatus('Could not reach the backend health endpoint.', 'error');
  }
});

el.pullRemoteData.addEventListener('click', async () => {
  try {
    await pullStudyDataFromRemote();
    await load();
    setBackendStatus('Study data pulled from the backend into local storage.', 'success');
  } catch (error) {
    console.error('Pull from backend failed', error);
    setBackendStatus(error.message || 'Could not pull study data from the backend.', 'error');
  }
});

el.pushRemoteData.addEventListener('click', async () => {
  try {
    await pushStudyDataToRemote();
    await load();
    setBackendStatus('Local study data pushed to the backend successfully.', 'success');
  } catch (error) {
    console.error('Push to backend failed', error);
    setBackendStatus(error.message || 'Could not push local study data to the backend.', 'error');
  }
});

async function authenticate(mode) {
  const email = el.authEmail.value.trim();
  const password = el.authPassword.value;
  if (!email || !password) {
    setAuthStatus('Email and password are both required.', 'error');
    return;
  }

  const backendConfig = await getBackendConfig();
  if (!isRemoteMode(backendConfig)) {
    setAuthStatus('Switch to Remote backend mode and save the connection before authenticating.', 'error');
    return;
  }

  try {
    const response = mode === 'register'
      ? await registerRemoteAccount(email, password)
      : await loginRemoteAccount(email, password);

    await saveAuthSession(response);
    await saveBackendConfig({ ...backendConfig, userId: response.user.id });
    await hydrateFromBootstrap();
    await load();
    setAuthStatus(`${mode === 'register' ? 'Registration' : 'Login'} successful. Signed in as ${response.user.email}.`, 'success');
    el.authPassword.value = '';
  } catch (error) {
    console.error(`Could not ${mode}`, error);
    setAuthStatus(error.message || `Could not ${mode}.`, 'error');
  }
}

el.registerAccount.addEventListener('click', async () => {
  await authenticate('register');
});

el.loginAccount.addEventListener('click', async () => {
  await authenticate('login');
});

el.logoutAccount.addEventListener('click', async () => {
  const backendConfig = await getBackendConfig();
  await clearAuthSession();
  await saveBackendConfig({ ...backendConfig, userId: '' });
  await load();
  setAuthStatus('Signed out. Remote mode now requires a new login before protected actions can continue.', 'success');
});

el.upgradeMonthly.addEventListener('click', async () => {
  await applyPlanChange('premium-monthly', el.upgradeMonthly, 'Starting Monthly Checkout...');
});

el.upgradeYearly.addEventListener('click', async () => {
  await applyPlanChange('premium-yearly', el.upgradeYearly, 'Starting Yearly Checkout...');
});

el.switchFree.addEventListener('click', async () => {
  await applyPlanChange('free', el.switchFree, 'Opening Billing Portal...');
});

el.refreshBillingStatus.addEventListener('click', async () => {
  if (state.planActionPending) {
    return;
  }

  state.planActionPending = true;
  setPlanButtonsBusy(el.refreshBillingStatus, 'Refreshing Status...');
  let shouldRestoreTransientState = true;

  try {
    const sessionId = await getLastBillingSessionId();
    if (!sessionId) {
      setPlanActionStatus('No recent billing session was found to refresh.', 'error');
      return;
    }

    const session = await fetchBillingSessionRemote(sessionId);
    await load();
    shouldRestoreTransientState = false;
    if (session.status === 'completed') {
      setPlanActionStatus('Payment confirmed. Your Premium entitlement should now be active after refresh.', 'success');
      return;
    }
    if (session.status === 'failed') {
      setPlanActionStatus(`Payment did not complete. Latest provider status: ${session.providerStatus || 'failed'}.`, 'error');
      return;
    }

    setPlanActionStatus(`Payment is still pending. Latest provider status: ${session.providerStatus || 'pending'}.`, 'info');
  } catch (error) {
    console.error('Could not refresh billing status', error);
    setPlanActionStatus(error.message || 'Could not refresh billing status.', 'error');
  } finally {
    state.planActionPending = false;
    clearPlanButtonsBusy(shouldRestoreTransientState);
  }
});

el.sandboxProfile.addEventListener('change', () => {
  updateSandboxDetail();
});

el.applySandboxProfile.addEventListener('click', () => {
  if (state.planActionPending) {
    return;
  }

  state.planActionPending = true;
  setPlanButtonsBusy(el.applySandboxProfile, 'Applying Test Number...');

  const selected = state.sandboxProfiles.find((profile) => profile.key === el.sandboxProfile.value);
  if (!selected) {
    setPlanActionStatus('Choose a sandbox profile first.', 'error');
    state.planActionPending = false;
    clearPlanButtonsBusy(true);
    return;
  }
  el.momoPhone.value = selected.msisdn;
  setPlanActionStatus(`Sandbox number ${selected.msisdn} loaded for the ${selected.label} scenario.`, 'success');
  updateSandboxDetail();
  state.planActionPending = false;
  clearPlanButtonsBusy(true);
});

el.exportData.addEventListener('click', async () => {
  const { data, settings } = await getData();
  const payload = JSON.stringify({ data, settings }, null, 2);
  const blob = new Blob([payload], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'khumbuto-export.json';
  anchor.click();
  URL.revokeObjectURL(url);
});

el.importData.addEventListener('click', () => {
  el.importFile.click();
});

el.importFile.addEventListener('change', async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  const text = await file.text();
  try {
    const { data, settings } = JSON.parse(text);
    await setAllData(data);
    if (settings) {
      await saveSettings({ ...defaultSettings, ...settings });
    }
    await load();
    setStatus('Study data imported successfully.', 'success');
  } catch (error) {
    setStatus('Invalid JSON. Please try again.', 'error');
  }
  el.importFile.value = '';
});

load();
