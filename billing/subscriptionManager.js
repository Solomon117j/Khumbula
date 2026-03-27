import { getEntitlement, saveEntitlement, clearEntitlement } from './entitlement.js';
import { getFreePlan, getPlanById } from './plans.js';
import { simulateLocalPayment } from './localPayment.js';
import { createBillingPortalSessionRemote, createCheckoutSessionRemote, fetchEntitlementRemote } from '../scripts/backendClient.js';
import { getBackendConfig, isRemoteMode } from '../scripts/backendConfig.js';

async function getCurrentSubscription() {
  const backendConfig = await getBackendConfig();
  if (isRemoteMode(backendConfig)) {
    try {
      const remoteEntitlement = await fetchEntitlementRemote();
      if (remoteEntitlement) {
        await saveEntitlement(remoteEntitlement);
        return remoteEntitlement;
      }
    } catch (error) {
      console.warn('Could not load the remote entitlement. Falling back to the free plan for security.', error);
      return getFreePlan();
    }
    return getFreePlan();
  }

  return getEntitlement();
}

async function activatePlan(planId, options = {}) {
  const backendConfig = await getBackendConfig();
  const plan = await getPlanById(planId);
  if (plan.tier === 'free') {
    return revertToFreePlan();
  }

  if (isRemoteMode(backendConfig)) {
    return createCheckoutSessionRemote(planId, options.mobileNumber);
  }

  await simulateLocalPayment(plan);
  return saveEntitlement(plan);
}

async function revertToFreePlan() {
  const backendConfig = await getBackendConfig();
  if (isRemoteMode(backendConfig)) {
    return createBillingPortalSessionRemote();
  }

  return clearEntitlement();
}

async function canUseFeature(featureKey) {
  const plan = await getCurrentSubscription();
  return Boolean(plan.features?.[featureKey]);
}

export { getCurrentSubscription, activatePlan, revertToFreePlan, canUseFeature };
