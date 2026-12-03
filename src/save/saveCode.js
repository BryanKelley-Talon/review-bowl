/* Skills Review Bowl (Flashpoint History), 2026.
 *
 * The save code: a short record of a student's seasons that a student copies and pastes back. Adapted from
 * Nation Builder's saveCode.js (builds/nation-builder/src/nb/saveCode.js) — same alphabet, same checksum, same
 * forgiving decoder, same student-safe error messages. The code IS the save — every field is stored exactly, and
 * entering the code restores the seasons as they were.
 *
 * Crockford base32: no I, L, O or U, and decoding reads I/L as 1 and O as 0, so misread letters still work.
 *
 * VERSION 3 (2026-10-04) · ONE CODE FOR BOTH SPORTS. BK 00:22 "what if we had one save code ... it shows your
 * progress in that season underneath the game box"; 00:26 "one code with knowledge carried across, whatever is
 * most efficient." 37 data characters + 2 check = 39, shown in groups of four.
 *   shared (45 bits): version 3 · course 1 · seed 6 · form 6×4 (the student's knowledge: it carries across both
 *     sports) · injury 4 (football; injury.js) · reserved 6 (held at 0 for Leo's class/unit picker: No class 1 +
 *     units up to N 4 + 1 spare) · last sport played 1
 *   per sport, football then volleyball (70 bits each): started 1 · team 4 · season 4 · phase 3 · week 4 ·
 *     results 16 (8 games × 2) · playoff round 2 · champion 1 · cash 5 · job security 5 · facilities 6×2 ·
 *     player levels 5×2 · titles 2 · practice-done 1
 * A sport with `started` 0 has no season yet; its other bits are 0.
 *
 * VERSION 4 (2026-12-03) · THREE SPORTS AND THE UNIT PICKER. Basketball joins (BK 2026-10-31; "go on 1, 2, 4" 2026-12-03),
 * with a boys'/girls' bit, and the units a student picked (BK 2026-10-03 01:59; culture always on, 2026-12-03). A code
 * now carries only the sports that have started, so most codes get SHORTER: 27 characters for one sport, 41 for two,
 * 55 for all three.
 *   shared (54 bits): version 3 · course 1 · seed 6 · form 6×4 · injury 4 · units 11 (one bit per unit, x.1–x.11; all on
 *     by default; Unit 0 culture is never stored, it is always on) · last sport 2 · started 3 (football, volleyball,
 *     basketball)
 *   then, for each started sport in that order (69 bits; basketball 70): team 4 · season 4 · phase 3 · week 4 · results 16 ·
 *     playoff round 2 · champion 1 · cash 5 · job security 5 · facilities 6×2 · player levels 5×2 · titles 2 ·
 *     practice-done 1 · (basketball only) girls 1
 * VERSION 3 (39 characters, 2026-10-04 to 2026-12-03) still loads, all units on.
 *
 * VERSION 2 (23 characters, shipped 2026-09-29 to 2026-10-03) still loads: it holds one career, which becomes that
 * sport's season in a version-3 file. The next code the game writes is a version-3 code.
 *
 * Nothing in it identifies a student: no name, no school, no answers — only the teams' state.
 */

import { TEAMS } from '../game/teams.js';
import { injuryFromBits, injuryToBits } from '../game/injury.js';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const VERSION = 4;

export const COURSES = ['global10r', 'us11r'];
export const PHASES = ['regular', 'practice', 'playoffs', 'seasonEnd', 'jobs', 'offseason'];
export const SPORTS = ['football', 'volleyball', 'basketball'];
const SPORTS_V3 = ['football', 'volleyball'];
// Units: one bit per unit number after the dot (10.1 → bit 0 … 10.11 → bit 10). All on is the default.
export const UNIT_BITS = 11;
export const UNITS_ALL = (1 << UNIT_BITS) - 1;
const LANES = ['sources', 'context', 'vocab', 'reading', 'skills', 'defense'];
const STATS = ['throwing', 'hands', 'speed', 'blocking', 'toughness'];
const FACILITIES = [...STATS, 'defense'];

// Version 2: one career per code (kept to read old codes).
const FIELDS_V2 = [
  ['version', 3], ['course', 1], ['team', 4], ['season', 4], ['phase', 3], ['week', 4], ['results', 16],
  ['playoffRound', 2], ['champ', 1], ['cash', 5], ['security', 5],
  ...LANES.map(l => [`form_${l}`, 4]),
  ...FACILITIES.map(s => [`fac_${s}`, 2]),
  ...STATS.map(s => [`lvl_${s}`, 2]),
  ['titles', 2], ['seed', 6], ['practiceDone', 1], ['sport', 1], ['spare', 1],
];

// Version 3: one file, both sports.
const SPORT_FIELDS = [
  ['started', 1], ['team', 4], ['season', 4], ['phase', 3], ['week', 4], ['results', 16],
  ['playoffRound', 2], ['champ', 1], ['cash', 5], ['security', 5],
  ...FACILITIES.map(s => [`fac_${s}`, 2]),
  ...STATS.map(s => [`lvl_${s}`, 2]),
  ['titles', 2], ['practiceDone', 1],
];
const FIELDS_V3 = [
  ['version', 3], ['course', 1], ['seed', 6],
  ...LANES.map(l => [`form_${l}`, 4]),
  ['injury', 4], ['reserved', 6], ['lastSport', 1],
  ...SPORTS_V3.flatMap(sp => SPORT_FIELDS.map(([n, w]) => [`${sp}_${n}`, w])),
];
// Version 4: the shared block, then one block per started sport.
const SHARED_V4 = [
  ['version', 3], ['course', 1], ['seed', 6],
  ...LANES.map(l => [`form_${l}`, 4]),
  ['injury', 4], ['units', UNIT_BITS], ['lastSport', 2], ...SPORTS.map(sp => [`${sp}_started`, 1]),
];
const blockV4 = sp => [...SPORT_FIELDS.filter(([n]) => n !== 'started'), ...(sp === 'basketball' ? [['girls', 1]] : [])]
  .map(([n, w]) => [`${sp}_${n}`, w]);
const fieldsV4 = started => [...SHARED_V4, ...SPORTS.filter(sp => started[sp]).flatMap(blockV4)];
const bitsOf = fields => fields.reduce((n, [, w]) => n + w, 0);
const charsFor = started => Math.ceil(bitsOf(fieldsV4(started)) / 5);
// Every length a v4 code can have (one, two or three sports).
export const V4_LENGTHS = [...new Set([
  { football: 1 }, { volleyball: 1 }, { basketball: 1 },
  { football: 1, volleyball: 1 }, { football: 1, basketball: 1 }, { volleyball: 1, basketball: 1 },
  { football: 1, volleyball: 1, basketball: 1 },
].map(st => charsFor(st) + 2))].sort((a, b) => a - b);

const DATA_CHARS_V3 = 37;
const DATA_CHARS_V2 = 21;
const CHECK_CHARS = 2;
// The length of a full three-sport code (the longest a student will see).
export const CODE_LENGTH = charsFor({ football: 1, volleyball: 1, basketball: 1 }) + CHECK_CHARS;

// Which career fields belong to one sport (the rest are shared by the file).
export const SPORT_KEYS = ['team', 'season', 'phase', 'week', 'results', 'playoffRound', 'champ', 'cash', 'security',
  'facilities', 'levels', 'titles', 'practiceDone', 'girls'];


function checksum(dataChars) {
  // Position-weighted sum mod a prime just under 32², so any single wrong character or swapped neighbours change it.
  let sum = 0;
  for (let i = 0; i < dataChars.length; i++)
    sum += (i + 1) * (ALPHABET.indexOf(dataChars[i]) + 1);
  const check = sum % 1021;
  return ALPHABET[check >> 5] + ALPHABET[check & 31];
}

// APPROVED by BK 2026-12-03 12:56 ("Yes to all" on the word list in josh-proof-2026-12-03-basketball-live-play-room-check.pdf): codes no longer have one length, so the message no longer names one.
export const CODE_SHAPE_ERROR = 'That doesn’t look like a Review Bowl code. Check it against the code in your Google Doc.';

const clampInt = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));

function pack(fields, values, nChars) {
  let bits = 0n;
  for (const [name, width] of fields) {
    const v = values[name] ?? 0;
    if (!Number.isInteger(v) || v < 0 || v >= 2 ** width)
      throw new Error(`Save code field ${name} out of range: ${v}`);
    bits = (bits << BigInt(width)) | BigInt(v);
  }
  const total = fields.reduce((n, [, w]) => n + w, 0);
  bits <<= BigInt(nChars * 5 - total);                 // pad the last character
  let data = '';
  for (let i = nChars - 1; i >= 0; i--)
    data += ALPHABET[Number((bits >> BigInt(i * 5)) & 31n)];
  return (data + checksum(data)).match(/.{1,4}/g).join('-');
}

function unpack(fields, data) {
  let bits = 0n;
  for (const c of data) bits = (bits << 5n) | BigInt(ALPHABET.indexOf(c));
  const total = fields.reduce((n, [, w]) => n + w, 0);
  bits >>= BigInt(data.length * 5 - total);
  const values = {};
  for (let i = fields.length - 1; i >= 0; i--) {
    const [name, width] = fields[i];
    values[name] = Number(bits & ((1n << BigInt(width)) - 1n));
    bits >>= BigInt(width);
  }
  return values;
}

const resultsToBits = results => {
  let b = 0;
  for (let i = 0; i < 8; i++) b = (b << 2) | clampInt((results || [])[i] || 0, 0, 3);
  return b;
};
const resultsFromBits = b => { const r = []; for (let i = 7; i >= 0; i--) r.push((b >> (i * 2)) & 3); return r; };

// ── the file: { course, seed, form, injury, lastSport, seasons: { football, volleyball } } ──
// A season is the per-sport part of a career (SPORT_KEYS), or null when that sport hasn't started.

export function fileFromCareer(career, file = null) {
  const sport = SPORTS.includes(career.sport) ? career.sport : 'football';
  const season = Object.fromEntries(SPORT_KEYS.map(k => [k, career[k]]));
  season.girls = sport === 'basketball' ? !!career.girls : false;
  return {
    course: career.course,
    seed: career.seed,
    form: { ...career.form },
    units: Number.isInteger(career.units) ? career.units : (file?.units ?? UNITS_ALL),
    injury: sport === 'football' ? (career.injury || null) : (file?.injury || null),
    lastSport: sport,
    seasons: { football: null, volleyball: null, basketball: null, ...(file?.seasons || {}), [sport]: season },
  };
}

// The career for one sport: its season, plus what the file shares (knowledge travels).
export function careerFromFile(file, sport = file.lastSport) {
  const season = file.seasons?.[sport];
  if (!season) return null;
  return {
    ...season, course: file.course, seed: file.seed, form: { ...file.form }, sport,
    units: file.units ?? UNITS_ALL, girls: sport === 'basketball' ? !!season.girls : false,
    injury: sport === 'football' ? (file.injury || null) : null,
  };
}

export function encodeSaveFile(file) {
  const started = Object.fromEntries(SPORTS.map(sp => [sp, file.seasons?.[sp] ? 1 : 0]));
  const values = {
    version: VERSION,
    course: COURSES.indexOf(file.course),
    seed: clampInt(file.seed, 0, 63),
    injury: injuryToBits(file.injury),
    units: clampInt(file.units ?? UNITS_ALL, 0, UNITS_ALL),
    lastSport: Math.max(0, SPORTS.indexOf(file.lastSport)),
  };
  for (const l of LANES) values[`form_${l}`] = clampInt(file.form?.[l], 0, 15);
  for (const sp of SPORTS) {
    values[`${sp}_started`] = started[sp];
    const s = file.seasons?.[sp];
    if (!s) continue;
    values[`${sp}_team`] = s.team;
    values[`${sp}_season`] = clampInt(s.season, 1, 16) - 1;
    values[`${sp}_phase`] = PHASES.indexOf(s.phase);
    values[`${sp}_week`] = clampInt(s.week, 0, 8);
    values[`${sp}_results`] = resultsToBits(s.results);
    values[`${sp}_playoffRound`] = clampInt(s.playoffRound, 0, 2);
    values[`${sp}_champ`] = s.champ ? 1 : 0;
    values[`${sp}_cash`] = clampInt(s.cash, 0, 31);
    values[`${sp}_security`] = clampInt(s.security, 0, 31);
    values[`${sp}_titles`] = clampInt(s.titles, 0, 3);
    values[`${sp}_practiceDone`] = s.practiceDone ? 1 : 0;
    if (sp === 'basketball') values[`${sp}_girls`] = s.girls ? 1 : 0;
    for (const f of FACILITIES) values[`${sp}_fac_${f}`] = clampInt(s.facilities?.[f], 0, 2);
    for (const st of STATS) values[`${sp}_lvl_${st}`] = clampInt((s.levels?.[st] ?? 2) - 1, 0, 3);
  }
  return pack(fieldsV4(started), values, charsFor(started));
}

// One career (the sport it belongs to) → a code that also keeps the other sport from `file`.
export function encodeSaveCode(career, file = null) {
  return encodeSaveFile(fileFromCareer(career, file));
}

export function normalizeSaveCode(input) {
  return String(input).toUpperCase().replace(/[\s-]/g, '').replace(/[IL]/g, '1').replace(/O/g, '0');
}

// Returns the file, or throws an Error whose message is safe to show a student.
export function decodeSaveFile(input) {
  const code = normalizeSaveCode(input);

  // A 22-character code is a v1 code from before Practice Week: say so plainly rather
  // than telling a student their own handwriting is wrong.
  if (code.length === 22)
    throw new Error('That code is from an earlier version of Review Bowl, before practice weeks. Start a new career.');
  const v2 = code.length === DATA_CHARS_V2 + CHECK_CHARS;
  const v3 = code.length === DATA_CHARS_V3 + CHECK_CHARS;
  const v4 = V4_LENGTHS.includes(code.length);
  if ((!v2 && !v3 && !v4) || [...code].some(c => !ALPHABET.includes(c)))
    throw new Error(CODE_SHAPE_ERROR);
  const nData = code.length - CHECK_CHARS;
  const data = code.slice(0, nData);
  if (checksum(data) !== code.slice(nData))
    throw new Error('That code has a typo somewhere. Check each character against your worksheet.');

  const badTeam = () => new Error('That code doesn’t match any team in this league. Check it against your worksheet.');

  if (v2) {
    const v = unpack(FIELDS_V2, data);
    if (v.version !== 2) throw new Error('That code is from a different version of Review Bowl.');
    if (v.team >= TEAMS.length || v.phase >= PHASES.length) throw badTeam();
    const career = {
      course: COURSES[v.course], team: v.team, season: v.season + 1, phase: PHASES[v.phase], week: v.week,
      results: resultsFromBits(v.results), playoffRound: v.playoffRound, champ: !!v.champ, cash: v.cash,
      security: v.security,
      form: Object.fromEntries(LANES.map(l => [l, v[`form_${l}`]])),
      facilities: Object.fromEntries(FACILITIES.map(s => [s, v[`fac_${s}`]])),
      levels: Object.fromEntries(STATS.map(s => [s, v[`lvl_${s}`] + 1])),
      titles: v.titles, seed: v.seed, practiceDone: !!v.practiceDone,
      sport: v.sport ? 'volleyball' : 'football', injury: null,
    };
    return fileFromCareer(career);
  }

  if (v4) return decodeV4(data, badTeam);
  const v = unpack(FIELDS_V3, data);
  if (v.version !== 3) throw new Error('That code is from a different version of Review Bowl.');
  const seasons = {};
  for (const sp of SPORTS_V3) {
    if (!v[`${sp}_started`]) { seasons[sp] = null; continue; }
    if (v[`${sp}_team`] >= TEAMS.length || v[`${sp}_phase`] >= PHASES.length) throw badTeam();
    seasons[sp] = {
      team: v[`${sp}_team`], season: v[`${sp}_season`] + 1, phase: PHASES[v[`${sp}_phase`]], week: v[`${sp}_week`],
      results: resultsFromBits(v[`${sp}_results`]), playoffRound: v[`${sp}_playoffRound`], champ: !!v[`${sp}_champ`],
      cash: v[`${sp}_cash`], security: v[`${sp}_security`],
      facilities: Object.fromEntries(FACILITIES.map(f => [f, v[`${sp}_fac_${f}`]])),
      levels: Object.fromEntries(STATS.map(s => [s, v[`${sp}_lvl_${s}`] + 1])),
      titles: v[`${sp}_titles`], practiceDone: !!v[`${sp}_practiceDone`], girls: false,
    };
  }
  if (!seasons.football && !seasons.volleyball) throw badTeam();
  seasons.basketball = null;
  const lastSport = v.lastSport ? 'volleyball' : 'football';
  return {
    course: COURSES[v.course], seed: v.seed,
    form: Object.fromEntries(LANES.map(l => [l, v[`form_${l}`]])),
    units: UNITS_ALL,
    injury: injuryFromBits(v.injury),
    lastSport: seasons[lastSport] ? lastSport : (seasons.football ? 'football' : 'volleyball'),
    seasons,
  };
}

function decodeV4(data, badTeam) {
  // Read the shared block first: it says which sports follow.
  const head = unpack(SHARED_V4, data.slice(0, Math.ceil(bitsOf(SHARED_V4) / 5)).padEnd(Math.ceil(bitsOf(SHARED_V4) / 5), '0'));
  if (head.version !== VERSION) throw new Error('That code is from a different version of Review Bowl.');
  const started = Object.fromEntries(SPORTS.map(sp => [sp, head[`${sp}_started`]]));
  if (charsFor(started) !== data.length) throw new Error('That code has a typo somewhere. Check each character against your worksheet.');
  const v = unpack(fieldsV4(started), data);
  const seasons = {};
  for (const sp of SPORTS) {
    if (!started[sp]) { seasons[sp] = null; continue; }
    if (v[`${sp}_team`] >= TEAMS.length || v[`${sp}_phase`] >= PHASES.length) throw badTeam();
    seasons[sp] = {
      team: v[`${sp}_team`], season: v[`${sp}_season`] + 1, phase: PHASES[v[`${sp}_phase`]], week: v[`${sp}_week`],
      results: resultsFromBits(v[`${sp}_results`]), playoffRound: v[`${sp}_playoffRound`], champ: !!v[`${sp}_champ`],
      cash: v[`${sp}_cash`], security: v[`${sp}_security`],
      facilities: Object.fromEntries(FACILITIES.map(f => [f, v[`${sp}_fac_${f}`]])),
      levels: Object.fromEntries(STATS.map(s => [s, v[`${sp}_lvl_${s}`] + 1])),
      titles: v[`${sp}_titles`], practiceDone: !!v[`${sp}_practiceDone`], girls: sp === 'basketball' ? !!v[`${sp}_girls`] : false,
    };
  }
  if (!SPORTS.some(sp => seasons[sp])) throw badTeam();
  const last = SPORTS[v.lastSport] || 'football';
  return {
    course: COURSES[v.course], seed: v.seed,
    form: Object.fromEntries(LANES.map(l => [l, v[`form_${l}`]])),
    units: v.units,
    injury: injuryFromBits(v.injury),
    lastSport: seasons[last] ? last : SPORTS.find(sp => seasons[sp]),
    seasons,
  };
}

// The career of the sport played last (what older callers and the tests expect).
export function decodeSaveCode(input) {
  const file = decodeSaveFile(input);
  return careerFromFile(file, file.lastSport);
}
