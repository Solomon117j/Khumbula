// Common utility functions used across modules

function generateId(prefix = 'id') {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
}

function parseJSON(s, fallback) {
  try {
    return JSON.parse(s);
  } catch (err) {
    return fallback;
  }
}

function todayStart() {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return now;
}

function daysFromNow(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d;
}

function calculateSM2(card, quality) {
  const MIN_EFACTOR = 1.3;

  let { repetitions, efactor, intervalDays } = card;

  if (quality < 3) {
    repetitions = 0;
    intervalDays = 1;
  } else {
    if (repetitions === 0) {
      intervalDays = 1;
    } else if (repetitions === 1) {
      intervalDays = 6;
    } else {
      intervalDays = Math.ceil(intervalDays * efactor);
    }
    repetitions += 1;
    const newE = efactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02));
    efactor = Math.max(MIN_EFACTOR, newE);
  }

  const dueDate = new Date();
  dueDate.setDate(dueDate.getDate() + intervalDays);

  return {
    ...card,
    repetitions,
    efactor,
    intervalDays,
    dueDate: dueDate.toISOString(),
    lastReview: new Date().toISOString()
  };
}

function getDueCards(cards, now = new Date()) {
  return cards.filter((card) => new Date(card.dueDate) <= now);
}

export { generateId, parseJSON, todayStart, daysFromNow, calculateSM2, getDueCards };
