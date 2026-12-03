// ============================================================
// THE UNIT PICKER (BK 2026-10-03 01:59; 2026-12-03: "pick individual units one by one or all").
// A student turns units on one by one, or all at once. Unit 0, school culture, is always on and
// cannot be turned off (BK's 10/3 rule, kept 2026-12-03: "Keep culture always on"). With no units
// picked, every question is a culture question; the fewer course questions a student has picked,
// the more culture they see (dealer.js).
// The pick lives in the save code as one bit per unit number after the dot (saveCode.js, v4).
// ============================================================
export const UNITS_ALL = 2047

// The unit numbers a pack belongs to: '10.1' → [1]; '10.1–10.2' → [1, 2]; 'year-round' → [].
export function unitsOfPack(p) {
  const m = String(p.unit || '').match(/(\d+)\.(\d+)(?:\s*[–-]\s*\d+\.(\d+))?/)
  if (!m) return []
  const a = +m[2], b = m[3] ? +m[3] : a
  const out = []
  for (let n = a; n <= b && n <= 11; n++) out.push(n)
  return out
}
// The units a course has content for, in order, with their labels ('10.1' …).
export function courseUnits(manifest, courseId) {
  const packs = (manifest.courses[courseId]?.packs || []).filter(p => p.enabled !== false)
  const major = courseId === 'us11r' ? 11 : 10
  const set = new Set(packs.flatMap(unitsOfPack))
  return [...set].sort((a, b) => a - b).map(n => ({ n, label: `${major}.${n}` }))
}
export const unitOn = (units, n) => ((units ?? UNITS_ALL) >> (n - 1) & 1) === 1
export const toggleUnit = (units, n) => (units ?? UNITS_ALL) ^ (1 << (n - 1))
// The manifest the door loads for this pick: a unit pack plays if any of its units is on; a
// year-round pack (task words, the six skills) plays when at least one unit is on. Culture is
// untouched: it is always on.
export function manifestForUnits(manifest, courseId, units) {
  if ((units ?? UNITS_ALL) === UNITS_ALL) return manifest
  const all = courseUnits(manifest, courseId).map(u => u.n)
  const anyOn = all.some(n => unitOn(units, n))
  const course = manifest.courses[courseId]
  const packs = (course.packs || []).map(p => {
    const us = unitsOfPack(p)
    const on = us.length ? us.some(n => unitOn(units, n)) : anyOn
    return on ? p : { ...p, enabled: false }
  })
  return { ...manifest, courses: { ...manifest.courses, [courseId]: { ...course, packs } } }
}
// The picker's words. APPROVED by BK 2026-12-03 12:56 ("Yes to all" on the word list in josh-proof-2026-12-03-basketball-live-play-room-check.pdf).
export const UNIT_WORDS = {
  head: 'Units in play',
  sub: 'Pick the units you want questions from. School culture questions are always on.',
  all: 'All units',
  none: 'No units picked: every question is a school culture question.',
  unit: label => `Unit ${label}`,
}
