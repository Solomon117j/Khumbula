import { getData } from '../scripts/storage.js';
import { getDueCards } from '../scripts/utils.js';

function escapeHtml(value = '') {
  return value.replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[char]));
}

document.addEventListener('DOMContentLoaded', async () => {
  const summary = document.getElementById('summary');
  const dueList = document.getElementById('dueList');
  const dueCount = document.getElementById('dueCount');
  const queueMeta = document.getElementById('queueMeta');
  const openDashboard = document.getElementById('openDashboard');
  const optionsPage = document.getElementById('optionsPage');

  const { data } = await getData();
  const due = getDueCards(data.cards);
  const lectureMap = new Map(data.lectures.map((lecture) => [lecture.id, lecture.title]));
  dueCount.textContent = String(due.length);

  if (due.length === 0) {
    summary.textContent = 'Everything is clear right now. Take a breather or add a new lecture while your recall is fresh.';
    queueMeta.textContent = 'All caught up';
    dueList.innerHTML = `
      <div class="empty-state">
        <strong>No cards due</strong>
        <p>Your next review session can start from the dashboard whenever you are ready.</p>
      </div>
    `;
  } else {
    summary.innerHTML = `You have <strong>${due.length}</strong> card${due.length === 1 ? '' : 's'} ready for practice right now.`;
    queueMeta.textContent = `Showing ${Math.min(due.length, 4)} of ${due.length}`;
  }

  if (due.length > 0) {
    due.slice(0, 4).forEach((card) => {
      const cardEl = document.createElement('article');
      cardEl.className = 'due-card';
      const lectureTitle = escapeHtml(lectureMap.get(card.lectureId) || 'Quick review');
      cardEl.innerHTML = `
        <div class="due-card-header">
          <span class="due-card-tag">${lectureTitle}</span>
        </div>
        <h3>${escapeHtml(card.question)}</h3>
        <p class="answer-snippet">${escapeHtml(card.answer)}</p>
      `;
      dueList.appendChild(cardEl);
    });
  }

  openDashboard.addEventListener('click', () => {
    chrome.tabs.create({ url: 'dashboard/dashboard.html' });
  });

  optionsPage.addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });
});
