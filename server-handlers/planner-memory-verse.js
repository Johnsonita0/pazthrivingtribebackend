import { authenticateAdmin } from './lib/admin-auth.js';
import {
  parsePlannerMemoryVerseYear,
  plannerMemoryVerseKey,
  validatePlannerMemoryVerse,
} from './lib/planner-memory-verse.js';
import { downloadR2Object, isR2Configured, listR2ObjectKeys, uploadR2Object } from './lib/r2-storage.js';

const PREFIX = 'planner-memory-verses/';
const DEFAULT_VERSES = {
  2027: {
    reference: 'Proverbs 16:3',
    text: 'Commit thy works unto the LORD, and thy thoughts shall be established.',
  },
};

function jsonResponse(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function parseBody(body) {
  if (typeof body !== 'string') return body;
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

function isMissingR2Object(error) {
  return ['NoSuchKey', 'NotFound', '404'].includes(error?.name)
    || ['NoSuchKey', 'NotFound', '404'].includes(error?.Code)
    || error?.$metadata?.httpStatusCode === 404;
}

async function readVerse(year) {
  try {
    const stored = JSON.parse((await downloadR2Object(plannerMemoryVerseKey(year))).toString('utf8'));
    const validated = validatePlannerMemoryVerse(stored);
    if (!validated.ok) throw new Error('The saved annual memory verse is invalid.');
    return {
      year,
      ...validated.verse,
      updatedAt: typeof stored.updatedAt === 'string' ? stored.updatedAt : null,
    };
  } catch (error) {
    if (isMissingR2Object(error)) {
      const fallback = DEFAULT_VERSES[year];
      return fallback ? { year, ...fallback, updatedAt: null } : null;
    }
    throw error;
  }
}

async function listVerses() {
  const keys = await listR2ObjectKeys(PREFIX);
  const years = [...new Set(keys
    .map((key) => key.match(/^planner-memory-verses\/(\d{4})\.json$/)?.[1])
    .map(parsePlannerMemoryVerseYear)
    .filter(Boolean)
    .concat(Object.keys(DEFAULT_VERSES).map(parsePlannerMemoryVerseYear).filter(Boolean)))];
  const entries = await Promise.all(years.map(async (year) => [year, await readVerse(year)]));
  return Object.fromEntries(entries.filter(([, verse]) => verse).map(([year, verse]) => [year, verse]));
}

export default async function handler(req, res) {
  const requestedYear = req.query?.year;

  if (req.method === 'GET' && requestedYear !== undefined) {
    const year = parsePlannerMemoryVerseYear(requestedYear);
    if (!year) return jsonResponse(res, 400, { error: 'Choose a year between 1900 and 2100.' });
    if (!isR2Configured()) return jsonResponse(res, 503, { error: 'Annual planner settings are not configured.' });
    try {
      return jsonResponse(res, 200, { year, verse: await readVerse(year) });
    } catch (error) {
      console.error(`Could not load the planner memory verse for ${year}:`, error);
      return jsonResponse(res, 503, { error: 'The annual memory verse could not be loaded.' });
    }
  }

  if (req.method === 'GET') {
    const auth = await authenticateAdmin(req);
    if (!auth.ok) return jsonResponse(res, auth.status, { error: auth.error });
    if (!isR2Configured()) return jsonResponse(res, 503, { error: 'Annual planner settings are not configured.' });
    try {
      return jsonResponse(res, 200, { verses: await listVerses() });
    } catch (error) {
      console.error('Could not load annual planner memory verses:', error);
      return jsonResponse(res, 503, { error: 'Annual memory verses could not be loaded.' });
    }
  }

  if (req.method === 'PUT') {
    const auth = await authenticateAdmin(req);
    if (!auth.ok) return jsonResponse(res, auth.status, { error: auth.error });

    const body = parseBody(req.body);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return jsonResponse(res, 400, { error: 'Enter a valid memory verse.' });
    }
    const year = parsePlannerMemoryVerseYear(body.year);
    if (!year) return jsonResponse(res, 400, { error: 'Choose a year between 1900 and 2100.' });
    const validated = validatePlannerMemoryVerse(body);
    if (!validated.ok) return jsonResponse(res, 400, { error: validated.error });
    if (!isR2Configured()) return jsonResponse(res, 503, { error: 'Annual planner settings are not configured.' });

    const verse = { year, ...validated.verse, updatedAt: new Date().toISOString() };
    try {
      await uploadR2Object(
        plannerMemoryVerseKey(year),
        Buffer.from(JSON.stringify(verse), 'utf8'),
        'application/json; charset=utf-8',
      );
      return jsonResponse(res, 200, { verse });
    } catch (error) {
      console.error(`Could not save the planner memory verse for ${year}:`, error);
      return jsonResponse(res, 503, { error: 'The annual memory verse could not be saved.' });
    }
  }

  return jsonResponse(res, 405, { error: 'Method not allowed.' });
}
