import { getData, addLecture, addCard, updateCard } from '../scripts/storage.js';
import { premiumFeatures } from '../billing/plans.js';
import { getCurrentSubscription } from '../billing/subscriptionManager.js';
import { getDueCards, calculateSM2 } from '../scripts/utils.js';

const state = {
  currentReview: null,
  activeComposerLectureId: null,
  premiumNoticeFeature: null
};

const el = {
  welcomeBanner: document.getElementById('welcomeBanner'),
  lectureTitle: document.getElementById('lectureTitle'),
  lectureDesc: document.getElementById('lectureDesc'),
  addLecture: document.getElementById('addLecture'),
  openSettings: document.getElementById('openSettings'),
  lectureList: document.getElementById('lectureList'),
  premiumPlanBadge: document.getElementById('premiumPlanBadge'),
  premiumNotice: document.getElementById('premiumNotice'),
  premiumNoticeEyebrow: document.getElementById('premiumNoticeEyebrow'),
  premiumNoticeTitle: document.getElementById('premiumNoticeTitle'),
  premiumNoticeCopy: document.getElementById('premiumNoticeCopy'),
  premiumNoticeAction: document.getElementById('premiumNoticeAction'),
  premiumNoticeDismiss: document.getElementById('premiumNoticeDismiss'),
  premiumTools: document.getElementById('premiumTools'),
  reviewQueue: document.getElementById('reviewQueue'),
  reviewQueueMeta: document.getElementById('reviewQueueMeta'),
  reviewPanel: document.getElementById('reviewPanel'),
  reviewMeta: document.getElementById('reviewMeta'),
  cardQuestion: document.getElementById('cardQuestion'),
  answerBlock: document.getElementById('answerBlock'),
  cardAnswer: document.getElementById('cardAnswer'),
  showAnswer: document.getElementById('showAnswer'),
  qualityButtons: document.getElementById('qualityButtons'),
  totalLectures: document.getElementById('totalLectures'),
  totalCards: document.getElementById('totalCards'),
  dueNow: document.getElementById('dueNow')
};

const sampleLectures = [
  {
    title: 'Sample Biology',
    description: 'Basics of cells and genetics',
    cards: [
      {
        question: 'What is the basic unit of life?',
        answer: 'The cell'
      },
      {
        question: 'What does DNA stand for?',
        answer: 'Deoxyribonucleic Acid'
      }
    ]
  }
];

function escapeHtml(value = '') {
  return value.replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[char]));
}

function formatDueLabel(dateString) {
  const dueDate = new Date(dateString);
  const now = new Date();
  const diffMs = dueDate.getTime() - now.getTime();
  const diffHours = Math.round(diffMs / (1000 * 60 * 60));

  if (Math.abs(diffHours) < 1) {
    return 'Due now';
  }

  if (diffHours < 0) {
    return `${Math.abs(diffHours)}h overdue`;
  }

  return `In ${diffHours}h`;
}

async function refresh() {
  const [{ data }, plan] = await Promise.all([getData(), getCurrentSubscription()]);
  renderStats(data);
  renderLectures(data);
  renderPremiumTools(plan);
  renderReviewQueue(data);
}

function renderStats(data) {
  const due = getDueCards(data.cards);
  el.totalLectures.textContent = String(data.lectures.length);
  el.totalCards.textContent = String(data.cards.length);
  el.dueNow.textContent = String(due.length);
}

function goToBilling() {
  window.location.href = chrome.runtime.getURL('billing/billing.html#plan-billing');
}

function renderPremiumNotice(plan) {
  if (!state.premiumNoticeFeature) {
    el.premiumNotice.hidden = true;
    return;
  }

  const available = Boolean(plan.features?.[state.premiumNoticeFeature.key]);
  el.premiumNotice.hidden = false;
  el.premiumNoticeEyebrow.textContent = available ? 'Included in your plan' : 'Premium upgrade';
  el.premiumNoticeTitle.textContent = state.premiumNoticeFeature.title;
  el.premiumNoticeCopy.textContent = available
    ? `${state.premiumNoticeFeature.title} is unlocked in your plan. The billing and entitlement system is live, and this feature card is ready to be connected to its full workflow next.`
    : `${state.premiumNoticeFeature.title} is part of Premium. Upgrade in Billing to unlock AI, analytics, sync, export, and the rest of the paid toolset.`;
  el.premiumNoticeAction.textContent = available ? 'Open Billing' : 'Upgrade in Billing';
}

function showPremiumNotice(feature, plan) {
  state.premiumNoticeFeature = feature;
  renderPremiumNotice(plan);
  el.premiumNotice.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function renderPremiumTools(plan) {
  el.premiumPlanBadge.textContent = plan.tier === 'premium' ? plan.statusLabel : 'Free plan';
  renderPremiumNotice(plan);
  el.premiumTools.innerHTML = premiumFeatures.map((feature) => {
    const available = Boolean(plan.features?.[feature.key]);

    return `
      <article class="premium-tool-card">
        <div class="premium-tool-head">
          <div>
            <h3>${escapeHtml(feature.title)}</h3>
            <p>${escapeHtml(feature.description)}</p>
          </div>
          <span class="feature-state ${available ? 'feature-state-live' : 'feature-state-locked'}">
            ${available ? 'Included' : 'Premium'}
          </span>
        </div>
        <div class="premium-tool-footer">
          <span class="pill">${available ? 'Ready to connect to live logic' : 'Upgrade to unlock'}</span>
          <button class="${available ? 'secondary-action' : 'primary-action'} premium-tool-action" data-feature="${feature.key}">
            ${available ? 'Available' : 'Upgrade'}
          </button>
        </div>
      </article>
    `;
  }).join('');

  const buttons = el.premiumTools.querySelectorAll('.premium-tool-action');
  buttons.forEach((button) => {
    button.addEventListener('click', () => {
      const featureKey = button.dataset.feature;
      const available = Boolean(plan.features?.[featureKey]);
      const feature = premiumFeatures.find((item) => item.key === featureKey);
      if (!feature) {
        return;
      }
      if (available) {
        showPremiumNotice(feature, plan);
        return;
      }
      goToBilling();
    });
  });
}

function renderLectures(data) {
  if (data.lectures.length === 0) {
    el.lectureList.innerHTML = `
      <div class="empty-state">
        <strong>No lectures yet</strong>
        <p>Create your first lecture to start building a review stack that feels intentional instead of scattered.</p>
      </div>
    `;
    return;
  }

  el.lectureList.innerHTML = data.lectures.map((lecture) => {
    const lectureCards = data.cards.filter((card) => card.lectureId === lecture.id);
    const due = lectureCards.filter((card) => new Date(card.dueDate) <= new Date()).length;
    const isComposerOpen = state.activeComposerLectureId === lecture.id;

    return `
      <article class="lecture-card">
        <div class="lecture-head">
          <div>
            <h3>${escapeHtml(lecture.title)}</h3>
            <p class="lecture-description">${escapeHtml(lecture.description || 'No description yet.')}</p>
          </div>
          <div class="badge-row">
            <span class="badge badge-soft">${lectureCards.length} card${lectureCards.length === 1 ? '' : 's'}</span>
            <span class="badge">${due} due</span>
          </div>
        </div>

        <div class="lecture-footer">
          <span class="pill">${lectureCards.length === 0 ? 'Start with a first flashcard' : 'Keep layering key facts'}</span>
          <button class="secondary-action toggleComposerBtn" data-lecture="${lecture.id}">
            ${isComposerOpen ? 'Close composer' : 'Add flashcard'}
          </button>
        </div>

        ${isComposerOpen ? `
          <div class="composer-card">
            <h4>New flashcard</h4>
            <label class="field">
              <span>Question</span>
              <input class="cardQuestionInput" placeholder="What should you remember from this lecture?" />
            </label>
            <label class="field">
              <span>Answer</span>
              <textarea class="cardAnswerInput" placeholder="Write the answer in a way future-you can recall quickly"></textarea>
            </label>
            <div class="composer-actions">
              <button class="primary-action saveCardBtn" data-lecture="${lecture.id}">Save Card</button>
              <button class="ghost-action cancelComposerBtn" data-lecture="${lecture.id}">Cancel</button>
            </div>
            <p class="composer-status" data-lecture="${lecture.id}"></p>
          </div>
        ` : ''}
      </article>
    `;
  }).join('');

  bindLectureHandlers();
}

function bindLectureHandlers() {
  const toggleButtons = el.lectureList.querySelectorAll('.toggleComposerBtn');
  toggleButtons.forEach((button) => {
    button.addEventListener('click', async (event) => {
      const lectureId = event.currentTarget.dataset.lecture;
      state.activeComposerLectureId = state.activeComposerLectureId === lectureId ? null : lectureId;
      await refresh();
    });
  });

  const cancelButtons = el.lectureList.querySelectorAll('.cancelComposerBtn');
  cancelButtons.forEach((button) => {
    button.addEventListener('click', async () => {
      state.activeComposerLectureId = null;
      await refresh();
    });
  });

  const saveButtons = el.lectureList.querySelectorAll('.saveCardBtn');
  saveButtons.forEach((button) => {
    button.addEventListener('click', async (event) => {
      const lectureId = event.currentTarget.dataset.lecture;
      const composer = event.currentTarget.closest('.composer-card');
      const questionInput = composer.querySelector('.cardQuestionInput');
      const answerInput = composer.querySelector('.cardAnswerInput');
      const status = composer.querySelector('.composer-status');
      const question = questionInput.value.trim();
      const answer = answerInput.value.trim();

      if (!question || !answer) {
        status.textContent = 'Question and answer are both required.';
        status.dataset.tone = 'error';
        return;
      }

      await addCard(lectureId, question, answer);
      state.activeComposerLectureId = null;
      await refresh();
    });
  });
}

function renderReviewQueue(data) {
  const due = getDueCards(data.cards);
  const lectureMap = new Map(data.lectures.map((lecture) => [lecture.id, lecture.title]));

  if (due.length === 0) {
    el.reviewQueueMeta.textContent = 'No pressure';
    el.reviewQueue.innerHTML = `
      <div class="empty-state">
        <strong>Queue is clear</strong>
        <p>Nothing is due at the moment. Add new flashcards or come back when the next interval opens up.</p>
      </div>
    `;
    return;
  }

  el.reviewQueueMeta.textContent = `${due.length} ready`;
  el.reviewQueue.innerHTML = due.map((card) => `
    <article class="queue-card">
      <div class="queue-head">
        <div>
          <h3>${escapeHtml(card.question)}</h3>
          <p class="queue-copy">${escapeHtml(lectureMap.get(card.lectureId) || 'Independent card')}</p>
        </div>
        <div class="queue-tags">
          <span class="badge badge-soft">${formatDueLabel(card.dueDate)}</span>
        </div>
      </div>
      <div class="queue-footer">
        <span class="pill">Next repetition adapts to your score</span>
        <button class="primary-action queue-review-button reviewCardBtn ${state.currentReview?.id === card.id ? 'is-active' : ''}" data-id="${card.id}">
          <span class="queue-review-copy">
            <span class="queue-review-title">${state.currentReview?.id === card.id ? 'Reviewing' : 'Review'}</span>
            <span class="queue-review-subtitle">${state.currentReview?.id === card.id ? 'Scroll to card' : 'Open card'}</span>
          </span>
          <span class="queue-review-badge">${state.currentReview?.id === card.id ? 'Live' : 'Now'}</span>
        </button>
      </div>
    </article>
  `).join('');

  const reviewButtons = el.reviewQueue.querySelectorAll('.reviewCardBtn');
  reviewButtons.forEach((button) => {
    button.addEventListener('click', () => {
      const card = due.find((item) => item.id === button.dataset.id);
      const lectureTitle = lectureMap.get(card?.lectureId) || 'Quick review';
      openReview(card, lectureTitle);
    });
  });
}

function syncActiveReviewState() {
  const reviewButtons = el.reviewQueue.querySelectorAll('.reviewCardBtn');
  const queueCards = el.reviewQueue.querySelectorAll('.queue-card');

  queueCards.forEach((cardEl) => {
    const button = cardEl.querySelector('.reviewCardBtn');
    const isActive = button?.dataset.id === state.currentReview?.id;
    cardEl.classList.toggle('queue-card-active', Boolean(isActive));
  });

  reviewButtons.forEach((button) => {
    const isActive = button.dataset.id === state.currentReview?.id;
    const title = button.querySelector('.queue-review-title');
    const subtitle = button.querySelector('.queue-review-subtitle');
    const badge = button.querySelector('.queue-review-badge');

    button.classList.toggle('is-active', Boolean(isActive));
    if (title) title.textContent = isActive ? 'Reviewing' : 'Review';
    if (subtitle) subtitle.textContent = isActive ? 'Scroll to card' : 'Open card';
    if (badge) badge.textContent = isActive ? 'Live' : 'Now';
  });
}

function openReview(card, lectureTitle) {
  if (!card) return;
  state.currentReview = card;
  syncActiveReviewState();
  el.reviewPanel.hidden = false;
  el.reviewMeta.textContent = lectureTitle;
  el.cardQuestion.textContent = card.question;
  el.cardAnswer.textContent = card.answer;
  el.answerBlock.hidden = true;
  el.qualityButtons.hidden = true;
  el.showAnswer.hidden = false;
  el.reviewPanel.classList.remove('review-panel-live');
  requestAnimationFrame(() => {
    el.reviewPanel.classList.add('review-panel-live');
    el.reviewPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

el.showAnswer.addEventListener('click', () => {
  el.answerBlock.hidden = false;
  el.qualityButtons.hidden = false;
  el.showAnswer.hidden = true;
});

el.qualityButtons.addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-quality]');
  if (!button) return;
  const quality = Number(button.dataset.quality);
  if (!state.currentReview) return;

  const updatedCard = calculateSM2(state.currentReview, quality);
  await updateCard(updatedCard);
  state.currentReview = null;
  syncActiveReviewState();
  el.reviewPanel.hidden = true;
  el.reviewPanel.classList.remove('review-panel-live');
  await refresh();
});

el.addLecture.addEventListener('click', async () => {
  const title = el.lectureTitle.value.trim();
  const description = el.lectureDesc.value.trim();
  if (!title) {
    alert('Lecture title required');
    return;
  }
  await addLecture(title, description);
  el.lectureTitle.value = '';
  el.lectureDesc.value = '';
  await refresh();
});

el.openSettings.addEventListener('click', () => {
  goToBilling();
});

el.premiumNoticeAction.addEventListener('click', () => {
  goToBilling();
});

el.premiumNoticeDismiss.addEventListener('click', () => {
  state.premiumNoticeFeature = null;
  el.premiumNotice.hidden = true;
});

async function showWelcomeBannerOnce() {
  chrome.storage.local.get(['khumbutoBannerSeen'], async (items) => {
    if (!items.khumbutoBannerSeen) {
      el.welcomeBanner.innerHTML = `
        <div>
          <strong>Welcome to Khumbuto</strong>
          <p>Sample content is ready, so you can explore the full review flow before adding your own material.</p>
        </div>
        <button id="startReviewButton" class="primary-action">Start Quick Review</button>
      `;
      el.welcomeBanner.hidden = false;

      document.getElementById('startReviewButton').addEventListener('click', async () => {
        const { data } = await getData();
        const due = getDueCards(data.cards);
        if (due.length > 0) {
          const lecture = data.lectures.find((item) => item.id === due[0].lectureId);
          openReview(due[0], lecture?.title || 'Quick review');
        } else {
          alert('No cards are due yet. Add or wait for a card to become due.');
        }
      });

      setTimeout(() => {
        el.welcomeBanner.hidden = true;
      }, 9000);
      chrome.storage.local.set({ khumbutoBannerSeen: true });
    }
  });
}

(async () => {
  const { data } = await getData();
  if (data.lectures.length === 0) {
    for (const sample of sampleLectures) {
      const lecture = await addLecture(sample.title, sample.description);
      for (const card of sample.cards) {
        await addCard(lecture.id, card.question, card.answer);
      }
    }
  }
  await refresh();
  await showWelcomeBannerOnce();
})();
