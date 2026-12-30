export function parsePlannerMemoryVerseYear(value) {
  const text = String(value ?? '').trim();
  if (!/^\d{4}$/.test(text)) return null;
  const year = Number(text);
  return year >= 1900 && year <= 2100 ? year : null;
}

export function validatePlannerMemoryVerse(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, error: 'Enter a valid memory verse.' };
  }

  const reference = typeof value.reference === 'string' ? value.reference.trim() : '';
  const text = typeof value.text === 'string' ? value.text.trim() : '';
  if (!reference) return { ok: false, error: 'Enter the Bible reference.' };
  if (reference.length > 160) return { ok: false, error: 'The Bible reference must be 160 characters or fewer.' };
  if (!text) return { ok: false, error: 'Enter the verse text.' };
  if (text.length > 3000) return { ok: false, error: 'The verse text must be 3,000 characters or fewer.' };

  return { ok: true, verse: { reference, text } };
}

export function plannerMemoryVerseKey(year) {
  return `planner-memory-verses/${year}.json`;
}
