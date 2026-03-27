import { fetchPlansRemote } from '../scripts/backendClient.js';

const premiumFeatures = [
  {
    key: 'aiQuiz',
    title: 'AI Quiz Generation',
    description: 'Turn your lecture notes into instant practice questions.'
  },
  {
    key: 'smartRecommendations',
    title: 'Smart Study Support',
    description: 'Get more adaptive guidance on what to review next.'
  },
  {
    key: 'analytics',
    title: 'Performance Analytics',
    description: 'See weak topics, streaks, and review trends over time.'
  },
  {
    key: 'sync',
    title: 'Cross-device Sync',
    description: 'Keep your phone and laptop in step with one study account.'
  },
  {
    key: 'pdfExport',
    title: 'PDF Export',
    description: 'Export clean lecture notes and revision packs for offline use.'
  }
];

const fallbackPlans = [
  {
    id: 'free',
    tier: 'free',
    billingCycle: null,
    statusLabel: 'Free',
    priceLabel: 'E0',
    amountValue: '0',
    currencyCode: 'SZL',
    features: {
      aiQuiz: false,
      smartRecommendations: false,
      analytics: false,
      sync: false,
      pdfExport: false
    }
  },
  {
    id: 'premium-monthly',
    tier: 'premium',
    billingCycle: 'monthly',
    statusLabel: 'Premium Monthly',
    priceLabel: 'E79/month',
    amountValue: '79',
    currencyCode: 'SZL',
    features: {
      aiQuiz: true,
      smartRecommendations: true,
      analytics: true,
      sync: true,
      pdfExport: true
    }
  },
  {
    id: 'premium-yearly',
    tier: 'premium',
    billingCycle: 'yearly',
    statusLabel: 'Premium Yearly',
    priceLabel: 'E790/year',
    amountValue: '790',
    currencyCode: 'SZL',
    features: {
      aiQuiz: true,
      smartRecommendations: true,
      analytics: true,
      sync: true,
      pdfExport: true
    }
  }
];

async function loadPlans() {
  try {
    const remotePayload = await fetchPlansRemote();
    if (Array.isArray(remotePayload?.plans) && remotePayload.plans.length > 0) {
      return remotePayload.plans;
    }
  } catch (error) {
    console.warn('Could not load plans from the backend. Using packaged plans instead.', error);
  }

  try {
    const response = await fetch(chrome.runtime.getURL('data/samplePlans.json'));
    if (!response.ok) {
      return fallbackPlans;
    }
    const payload = await response.json();
    return Array.isArray(payload.plans) ? payload.plans : fallbackPlans;
  } catch (error) {
    console.warn('Could not load sample plans, using fallback plans instead.', error);
    return fallbackPlans;
  }
}

async function getPlanById(planId) {
  const plans = await loadPlans();
  return plans.find((plan) => plan.id === planId) || plans[0];
}

async function getFreePlan() {
  return getPlanById('free');
}

export { premiumFeatures, fallbackPlans, loadPlans, getPlanById, getFreePlan };
