// Skills Review Bowl — rule and pipeline checks.  `npm test`
// No test framework: plain Node, no new dependency. Reads the REAL staged content.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { buildCulture, buildPool } from '../src/content/pool.js'
import { makeDealer } from '../src/content/dealer.js'
import { DEFENSE, applyAnswer, applyAnswerAll, physics, ratings, values } from '../src/game/ratings.js'
import { applyPenalty, applyPlay, callTimeout, extraPoint, isPenaltySpot, newGame, twoPoint } from '../src/game/matchRules.js'
import {
  afterGame, applySeasonReview, bracket, finishPractice, MAX_LEVEL, newCareer, opponentStrength,
  PLAYOFF_BITE, PRACTICE_FACILITY_MAX, RESULT, schedule, standings, startNextSeason, trainPlayer, upgradeFacility,
  WEEK_RAMP,
} from '../src/game/season.js'
import { simDrive } from '../src/game/drive.js'
import { isBigMoment, threatOf } from '../src/game/threat.js'
import { CLASH, CVD_CLASH, GRASS_MIN, colorDistance, cvdDistance, kits, player, roster, TEAMS } from '../src/game/teams.js'
import { SHARED_VB, VB, explainVolley, sportOf } from '../src/game/sport.js'
import { PLAYS, PLAY_WORDS, ROUTES_OF, guessChance, readChance } from '../src/game/plays.js'
import { decodeSaveCode, encodeSaveCode } from '../src/save/saveCode.js'
const N_TEAMS = TEAMS.length

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pub = p => JSON.parse(fs.readFileSync(path.join(ROOT, 'public', p), 'utf8'))

let failed = 0, passed = 0
function ok(cond, msg) { if (cond) passed++; else { failed++; console.log(`FAIL  ${msg}`) } }
const canon = v => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.keys(x).sort().map(key => [key, x[key]])) : x)
function eq(a, b, msg) { ok(canon(a) === canon(b), `${msg}\n      got ${canon(a)}\n     want ${canon(b)}`) }

// ── content pipeline, on the real files ──────────────────────────────────────
const manifest = pub('bowl.manifest.json')
const crops = pub('content/_crops.json').crops
// The pipeline tests read every item the desks sent, so they build with the hold-back rule off.
// What the rule itself holds back is tested on its own, further down.
const everything = { ...manifest, rules: { ...manifest.rules, require_hints_and_reason: false } }
const packsOf = course => Object.fromEntries(manifest.courses[course].packs.map(p => [p.file, pub(p.file)]))
const pools = {}
for (const course of Object.keys(manifest.courses)) {
  const packs = packsOf(course)
  const pool = buildPool(everything, course, packs, crops)
  pools[course] = pool
  const counts = Object.fromEntries(Object.entries(pool.lanes).map(([k, v]) => [k, v.length]))
  console.log(`pool  ${course}  ${JSON.stringify(counts)}  held ${pool.held.length}`)
  for (const lane of Object.values(pool.lanes)) for (const q of lane) {
    ok(q.options.filter(o => o.key === q.correct).length === 1, `${q.id}: exactly one correct key`)
    ok(new Set(q.options.map(o => o.text)).size === q.options.length, `${q.id}: no duplicate options`)
    ok(q.hints.length <= 2, `${q.id}: at most two hints`)
  }
}
const us = pools.us11r, gl = pools.global10r
eq(gl.lanes.sources.length, 40, 'Global: all 40 of Will\'s Part I items are in the pool (10.1 15, 10.2 10, 10.4 15 added 2026-11-30)')
eq(us.lanes.sources.length, 23, 'US: all 21 unit 1 Part I items (Lancaster pair on BK\'s override) + 2 for 11.3A (0124-07, the maps.com map, pulled 12/28 on BK\'s yes)')
ok(!fs.existsSync(new URL('../public/content/stimulus/unit03-0124-mc07.webp', import.meta.url)), 'the maps.com map is off the site')
eq(us.held.map(h => h.id), ['ctx-03', '0625-09'], 'US: ctx-03 left out (BK 13:08) and Jackson left out (BK 12:53); nothing else held')
eq(us.lanes.context.length, 10, 'US: 2 context statements for 11.1 (ctx-03 held) + 8 for 11.3A (Danny 12/3 12:57)')
eq(us.lanes.vocab.length, 51, 'US: 8 content vocab for 11.1 + 16 for 11.3A + 27 for 11.3B (overview terms, no hints; BK 2026-12-09 "B")')
eq(us.lanes.reading.length, 9, 'US: 9 task words')
eq(us.lanes.skills.length, 54, 'US: 6 skill lines + 4 principles + 19 foundation pairs + 21 short CLE and civic items + 4 11.3A situation pairs')
// v3 §6: Global had no vocabulary or skills content of its own until Will's scenario set was wired.
eq(gl.lanes.vocab.length, 69, 'Global: 8 region pairs + 7 Enlightenment terms + 54 unit terms (10.3, 10.4; Danny 12/3)')
eq(gl.lanes.skills.length, 51, 'Global: 4 skill moves + 20 short Enduring Issue items + 27 for 10.3 and 10.4 (sq-purpose-audience held)')
ok(gl.lanes.vocab.filter(q => q.id.startsWith('sq-')).every(q => q.hints.length === 2), 'Global: the scenario terms carry their hints')
ok(gl.lanes.skills.every(q => q.options.length === 4), 'Global: skill moves render as four-option questions')
eq(us.lanes.sources.filter(q => q.answerVerified === false).map(q => q.id).sort(),
   ['cppu1-mc08', 'cppu1-mc09', 'cppu1-mc14', 'cppu1-mc15', 'cppu1-mc16', 'cppu1-mc17'], 'US: answer_verified:false carried on exactly the six')
eq(gl.lanes.sources.filter(q => q.licence === 'teach-only').length, 11, 'Global: licence carried (11 teach-only)')
ok(gl.lanes.sources.every(q => q.hints.length === 2), 'Global: every Part I item has its two hints')
ok(us.lanes.sources.every(q => q.stimulus.images.length > 0), 'US: every Part I item shows its source crop')

// ── the dealer ───────────────────────────────────────────────────────────────
// ── BK's 10:13 launch: everything short of the rule is filled (Sam and Will, 09-27) ──
for (const course of Object.keys(manifest.courses)) {
  const on = buildPool(manifest, course, packsOf(course), crops)
  eq(on.held.filter(h => !(manifest.rules.hold_ids || []).some(x => x.id === h.id) && !/^stimulus not cleared/.test(h.reason)).length, 0, `${course}: with the rule on, nothing is held back but the by-id holds and uncleared crops`)
  ok(on.lanes.sources.every(q => q.size === 'long'), `${course}: every Part I document question is still long`)
}
ok(buildPool(manifest, 'us11r', packsOf('us11r'), crops).lanes.skills.some(q => q.id === 'cp-07' && q.size === 'short' && q.stimulus?.citation), 'cp-07: a one-line quote keeps its source line and stays short')

// ── the hold-back rule (BK, 2026-09-27, "A") ──────────────────────────────────
for (const course of Object.keys(manifest.courses)) {
  const held = buildPool({ ...manifest, rules: { ...manifest.rules, require_hints_and_reason: true } }, course, packsOf(course), crops)
  // The one exception (BK 2026-12-09 10:38, "B"): vocab from a pack the manifest marks `hintless` plays with no hints, never with one.
  const hintlessOk = q => q.lane === 'vocab' && q.format === 'vocab' && q.hints.length === 0 &&
    manifest.courses[course].packs.some(p => p.file === q.file && p.hintless === true)
  for (const q of Object.values(held.lanes).flat()) ok((q.hints.length === 2 || hintlessOk(q)) && !!q.rationale, `${q.id}: with the rule on, every question that plays has two hints and a reason (or is hint-less vocab by BK's ruling)`)
  ok(held.held.filter(h => /needs/.test(h.reason)).length > 0 || Object.values(pools[course].lanes).flat().every(q => (q.hints.length === 2 || hintlessOk(q)) && q.rationale), `${course}: anything short of the rule is named in the report`)
  console.log(`rule  ${course}  plays ${Object.values(held.lanes).flat().length}  held ${held.held.length}`)
}

// ── hint-less vocabulary (BK 2026-12-09 10:38, "B": overview terms word for word, no hints) ──
{
  const synth = { terms: [{ term: 'alpha', def: 'the first one' }, { term: 'beta', def: 'the second one' },
                          { term: 'gamma', def: 'the third one' }, { term: 'delta', def: 'the fourth one' }] }
  const mk = extra => ({ ...manifest, rules: { ...manifest.rules, require_hints_and_reason: true, hold_ids: [] },
    courses: { t: { packs: [{ file: 'x.json', lane: 'vocab', unit: '11.9', enabled: true, ...extra }] } } })
  eq(buildPool(mk({}), 't', { 'x.json': synth }, {}).lanes.vocab.length, 0, 'hint-less vocab is held unless its pack is marked hintless')
  const on = buildPool(mk({ hintless: true }), 't', { 'x.json': synth }, {})
  eq(on.lanes.vocab.length, 4, 'a pack marked hintless plays its terms with no hints')
  ok(on.lanes.vocab.every(q => q.hints.length === 0 && q.rationale && q.format === 'vocab'), 'hint-less vocab still carries its reason line')
  eq(on.lanes.vocab.map(q => q.stimulus.text).sort(), synth.terms.map(t => t.def).sort(), 'an overview term plays its definition word for word')
  eq(buildPool(mk({ hintless: true, lane: 'context' }), 't', { 'x.json': synth }, {}).lanes.context.length, 0, 'hintless is honoured in the vocab lane only')
  const oneHint = { terms: synth.terms.map((t, i) => i === 0 ? { ...t, hints: ['only one'] } : t) }
  eq(buildPool(mk({ hintless: true }), 't', { 'x.json': oneHint }, {}).lanes.vocab.length, 3, 'a term with one hint is still held, hintless or not')
  const words = ['src/App.jsx', 'src/game/Match.jsx', 'src/game/sport.js'].map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n')
  ok(!/every question this regular season|two hints per question|two hints on every question/.test(words), 'no screen promises two hints on every question (BK 2026-12-09)')
  eq((words.match(/two hints on most questions|Two hints are available on most questions/g) || []).length, 6, 'the six lines say most questions (BK 2026-12-09)')
}

// ── the Locker Room (BK, 2026-09-27) ──────────────────────────────────────────
{
  const packs = { ...packsOf('us11r') }
  for (const p of manifest.culture.packs) packs[p.file] = pub(p.file)
  const withC = buildPool(manifest, 'us11r', packs, crops)
  eq(withC.culture.length, 41, 'the Locker Room reads both Office themes and the Unit 0 Be a Hawk bank: 5 + 12 + 24 practice items')
  ok(withC.culture.every(q => q.hints.length === 2 && q.rationale && q.size === 'short' && q.culture), 'every Locker Room question is short, with two hints and a reason')
  ok(Object.values(withC.lanes).flat().every(q => !q.culture), 'no Locker Room question ever enters a content lane')
  const d = makeDealer(withC, manifest.courses.us11r, manifest.rules)
  ok(d.hasCulture, 'the dealer knows the Locker Room has questions')
  const seenC = new Set(); for (let i = 0; i < 5; i++) seenC.add(d.draw('locker').id)
  eq(seenC.size, 5, 'the Locker Room deals all five before repeating')
  for (let i = 0; i < 100; i++) ok(!d.draw('halftime').culture && !d.draw('xp').culture, 'content gates never draw a Locker Room question')
}

// ── the podium set (Leo's LOCKED set, BK 2026-09-29 12:35) ─────────────────────
{
  const packs = { ...packsOf('us11r') }
  for (const p of manifest.culture.packs) packs[p.file] = pub(p.file)
  packs[manifest.culture.podium.file] = pub(manifest.culture.podium.file)
  const pool = buildPool(manifest, 'us11r', packs, crops)
  eq(pool.podium.length, 16, 'the podium set loads all 16 questions')
  eq(pool.podium.filter(q => q.after === 'win').length, 8, '8 of them are asked after a win')
  eq(pool.podium.filter(q => q.after === 'loss').length, 8, '8 after a loss or a tie')
  ok(pool.podium.every(q => q.culture && q.hints.length === 2 && q.rationale && q.whyNot), 'every podium question is a culture question with two hints, a reason and why-not lines')
  const raw = pub(manifest.culture.podium.file).items
  ok(pool.podium.every(q => { const it = raw.find(r => q.id.endsWith('#' + r.n)); return it && q.options.map(o => o.key).join('') === it.choices.map(c => c.key).join('') }), 'podium choices keep the order Leo wrote them in')
  const d = makeDealer(pool, manifest.courses.us11r, manifest.rules)
  ok(d.hasPodium, 'the dealer knows the podium set is loaded')
  const wins = new Set(); for (let i = 0; i < 8; i++) { const q = d.draw('podium', { after: 'win' }); ok(q.after === 'win', 'after a win, a win question'); wins.add(q.id) }
  eq(wins.size, 8, 'all eight win questions before a repeat')
  for (let i = 0; i < 20; i++) ok(d.draw('podium', { after: 'loss' }).after === 'loss', 'after a loss, a loss question')
  for (let i = 0; i < 20; i++) ok(d.draw('podium', {}).after === 'loss', 'a tie (no result given) draws from the loss set')
  ok(!Object.values(pool.lanes).flat().some(q => q.after), 'no podium question enters a content lane')
  for (let i = 0; i < 50; i++) ok(!pool.podium.includes(d.draw('locker')), 'the Locker Room never draws a podium question')
}

// ── football's timeout: the comeback set (BK 2026-10-03 23:43, approved 23:57) ───────────
for (const course of ['us11r', 'global10r']) {
  const packs = { ...packsOf(course) }
  for (const p of manifest.culture.packs) packs[p.file] = pub(p.file)
  for (const p of manifest.culture.comeback.packs || []) packs[p.file] = pub(p.file)
  const pool = buildPool(manifest, course, packs, crops)
  const packItems = (manifest.culture.comeback.packs || []).reduce((n, p) => n + pub(p.file)[p.section || 'practice'].items.length, 0)
  eq(pool.comeback.length, manifest.culture.comeback.ids.length + packItems, `${course}: every comeback id and every item in Leo's set loads (${pool.comeback.length})`)
  ok(pool.comeback.every(q => q.culture && q.hints.length >= 2 && q.rationale), `${course}: comeback questions are culture questions with two hints and a reason`)
  const d = makeDealer(pool, manifest.courses[course], manifest.rules)
  const seen = new Set()
  for (let i = 0; i < pool.comeback.length; i++) { const q = d.draw('comeback'); ok(pool.comeback.includes(q), `${course}: the football timeout draws only comeback questions`); seen.add(q.id) }
  eq(seen.size, pool.comeback.length, `${course}: every comeback question comes up before a repeat`)
  const dv = makeDealer(pool, manifest.courses[course], manifest.rules)
  for (let i = 0; i < 40; i++) ok(!dv.draw('timeout').culture, `${course}: volleyball's timeout is unchanged (content questions)`)
  const empty = makeDealer({ ...pool, comeback: [] }, manifest.courses[course], manifest.rules)
  for (let i = 0; i < 20; i++) { const q = empty.draw('comeback'); ok(q && !q.culture && q.size === 'short', `${course}: no comeback set falls back to a short content question`) }
}

const dealer = makeDealer(us, manifest.courses.us11r, manifest.rules)
// BK, 2026-09-27: in-game questions stay short; documents go where the game already stops.
ok(us.lanes.sources.every(q => q.size === 'long'), 'US: every Part I item (a document) is sized long')
ok(gl.lanes.sources.every(q => q.size === 'long'), 'Global: every Part I item (a document) is sized long')
for (const gate of ['coin', 'xp', 'timeout', 'live', 'halftime', 'press', 'penalty', 'practice']) {
  const d = makeDealer(us, manifest.courses.us11r, manifest.rules)
  const dg = makeDealer(gl, manifest.courses.global10r, manifest.rules)
  for (let i = 0; i < 150; i++) {
    const q = d.draw(gate), qg = dg.draw(gate)
    ok(!q || q.size === 'short', `US: the ${gate} gate never asks a long question`)
    ok(!qg || qg.size === 'short', `Global: the ${gate} gate never asks a long question`)
  }
}
for (let i = 0; i < 200; i++) {
  const q = dealer.draw('xp')
  ok(q && q.lane !== 'sources', 'xp gate never draws a Part I document')
  ok(q && q.answerVerified !== false, 'xp gate never draws an unverified key')
}
for (let i = 0; i < 200; i++) ok(dealer.draw('halftime', { playoff: true }).answerVerified !== false, 'playoff gates never draw an unverified key')
for (const lane of ['sources']) {
  const d = makeDealer(us, manifest.courses.us11r, manifest.rules)
  for (let i = 0; i < 30; i++) ok(d.draw('training', { lane }).size === 'long', 'training asks the long questions first')
}
ok(makeDealer(us, manifest.courses.us11r, manifest.rules).draw('agency', { lane: 'sources' }).size === 'long', 'free agency asks the long questions first')
ok(makeDealer(us, manifest.courses.us11r, manifest.rules).draw('training', { lane: 'reading' }).size === 'short', 'a lane with no long questions falls back to short ones for training')
const nSources = us.lanes.sources.length
const fresh = makeDealer(us, manifest.courses.us11r, manifest.rules)
const seen = new Set(); for (let i = 0; i < nSources; i++) seen.add(fresh.draw('agency', { lane: 'sources' }).id)
eq(seen.size, nSources, `a lane deals every item before it repeats (${nSources} Part I items)`)
const mixed = makeDealer(us, manifest.courses.us11r, manifest.rules)
const mixSeen = new Set(); for (let i = 0; i < nSources; i++) mixSeen.add(mixed.draw(i % 2 ? 'training' : 'agency', { lane: 'sources' }).id)
eq(mixSeen.size, nSources, 'training and free agency share one deck: no repeats across gate types')
eq(makeDealer(gl, manifest.courses.global10r, manifest.rules).emptyLanes, ['reading'], 'Global: only task words are still empty (context arrived with 10.3 and 10.4)')
ok(makeDealer(us, manifest.courses.us11r, manifest.rules).draw('practice'), 'the film-study gate can draw')
ok(makeDealer(us, manifest.courses.us11r, manifest.rules).draw('training', { lane: 'reading' }).lane === 'reading', 'training draws from the player\'s own lane')

// ── the stat layer ───────────────────────────────────────────────────────────
let form = { sources: 4, context: 4, vocab: 4, reading: 4, skills: 4, defense: 4 }
const r0 = values(ratings({ form, levels: {}, facilities: {} }))
for (let i = 0; i < 6; i++) form = applyAnswer(form, 'sources', true, 0, manifest.rules)
const r1 = values(ratings({ form, levels: {}, facilities: {} }))
ok(r1.throwing > r0.throwing, 'correct Part I answers raise Throwing')
ok(physics(r1, 5).throwJitter < physics(r0, 5).throwJitter, '…and tighten the throw on the field')
eq(applyAnswer(form, 'sources', true, 2, { hint_form_discount: 0 }).sources, applyAnswer(form, 'sources', true, 0, {}).sources, 'hints cost nothing by default')
const all = applyAnswerAll({ sources: 4, context: 4 }, 'sources', true, 0, {}, ['context'])
eq(all.context, 6, 'an empty lane\'s stat is built by every answer')

// ── v3 §4: Defense is its own trainable stat ────────────────────────────────
const baseCareer = newCareer('us11r', 0, 3)
eq(values(ratings(baseCareer)).defense >= 1, true, 'defense has a rating from the start')
let dForm = { ...baseCareer.form }
for (let i = 0; i < 4; i++) dForm = applyAnswer(dForm, DEFENSE, true, 0, manifest.rules)
ok(values(ratings({ ...baseCareer, form: dForm })).defense > values(ratings(baseCareer)).defense,
   'film-study answers raise Defense')
eq(applyAnswer(baseCareer.form, DEFENSE, true, 0, manifest.rules).defense - baseCareer.form.defense, 3,
   'a right film answer swings Defense harder than an in-game answer (manifest defense_gain)')
eq(applyAnswer(baseCareer.form, DEFENSE, true, 0, manifest.rules).sources, baseCareer.form.sources,
   'film study builds Defense only — it does not also inflate the lane it borrowed from')
// Levels feed Defense too: the same eleven kids play both ways.
ok(values(ratings({ ...baseCareer, levels: { throwing: 4, hands: 4, speed: 4, blocking: 4, toughness: 4 } })).defense >
   values(ratings({ ...baseCareer, levels: { throwing: 1, hands: 1, speed: 1, blocking: 1, toughness: 1 } })).defense,
   'a higher-level squad defends better')

// ── v3 §4: one threat signal, and Defense paid in proportion to it ──────────
ok(isBigMoment({ down: 3, toGo: 9, ballOn: 30 }) && isBigMoment({ down: 1, toGo: 10, ballOn: 85 }), 'big moments: 3rd-and-long and the red zone')
ok(!isBigMoment({ down: 1, toGo: 10, ballOn: 30 }), '1st-and-10 at your own 30 is not a big moment')
ok(threatOf(90) > threatOf(65) && threatOf(65) > threatOf(30), 'threat rises the closer they get')
const redZone = d => { let pts = 0; for (let i = 0; i < 3000; i++) pts += simDrive({ opp: 5, defense: d, start: 78 }).points; return pts / 3000 }
const midfield = d => { let pts = 0; for (let i = 0; i < 3000; i++) pts += simDrive({ opp: 5, defense: d, start: 20 }).points; return pts / 3000 }
const rzSwing = redZone(2) - redZone(9)
const mfSwing = midfield(2) - midfield(9)
ok(rzSwing > mfSwing, `Defense matters more on a deep drive than a shallow one (red zone ${rzSwing.toFixed(2)} vs midfield ${mfSwing.toFixed(2)})`)
ok(rzSwing > 0.5, 'a trained defense is worth real points when they are close')

// ── v3 §5: Practice Week and player levels ──────────────────────────────────
eq(newCareer('us11r', 0, 1).phase, 'practice', 'a season opens in Practice Week')
let pc = newCareer('us11r', 2, 5)
eq(finishPractice(pc).phase, 'regular', 'finishing practice puts the game on')
eq(finishPractice(pc).practiceDone, true, 'the week is marked done so a reload cannot farm it')
const trained = trainPlayer({ ...pc, cash: 10 }, 'hands')
eq(trained.levels.hands, pc.levels.hands + 1, 'training levels the player')
// v4 §1: a right answer is the whole price in the weekly loop.
eq(trained.cash, 10, 'training a player costs no cash')
eq(upgradeFacility({ ...pc, cash: 0 }, 'hands').facilities.hands, (pc.facilities.hands || 0) + 1,
   'a tier-1 facility opens with no cash either')
eq(upgradeFacility({ ...pc, facilities: { ...pc.facilities, hands: PRACTICE_FACILITY_MAX } }, 'hands').facilities.hands,
   PRACTICE_FACILITY_MAX, 'Practice Week cannot buy past tier 1 — tier 2 stays an off-season job')

// ── v4 §2: the difficulty curve ────────────────────────────────────────────
ok(WEEK_RAMP(0) < WEEK_RAMP(3) && WEEK_RAMP(3) < WEEK_RAMP(7), 'opponents ramp up across the season')
ok(WEEK_RAMP(0) <= -2, 'week 1 is the softest week of the year')
const wk = (week, phase = 'regular') => {
  let tot = 0, n = 0
  for (let seed = 0; seed < 40; seed++) {
    const c = { ...newCareer('us11r', seed % 10, seed), week, phase }
    for (let opp = 0; opp < 10; opp++) { if (opp === c.team) continue; tot += opponentStrength(c, opp); n++ }
  }
  return tot / n
}
ok(wk(0) < wk(3) && wk(3) < wk(7), `the schedule a student meets gets harder: ${wk(0).toFixed(1)} → ${wk(3).toFixed(1)} → ${wk(7).toFixed(1)}`)
// BK, 2026-09-22: "playoffs bite."
const semi = (week, round) => {
  let tot = 0, n = 0
  for (let seed = 0; seed < 40; seed++) {
    const c = { ...newCareer('us11r', seed % 10, seed), week, phase: 'playoffs', playoffRound: round }
    for (let opp = 0; opp < 10; opp++) { if (opp === c.team) continue; tot += opponentStrength(c, opp); n++ }
  }
  return tot / n
}
ok(semi(7, 1) > wk(7), `the semifinal is harder than week 8: ${semi(7, 1).toFixed(1)} vs ${wk(7).toFixed(1)}`)
ok(semi(7, 2) > semi(7, 1), `the championship is harder than the semifinal: ${semi(7, 2).toFixed(1)} vs ${semi(7, 1).toFixed(1)}`)
ok(PLAYOFF_BITE[2] > PLAYOFF_BITE[1] && PLAYOFF_BITE[1] > WEEK_RAMP(7), 'the bite is ordered: week 8 < semifinal < final')
const freshStats = values(ratings(newCareer('us11r', 1, 4)))
ok(Math.min(...Object.values(freshStats)) >= 3, `a fresh team starts competent, not broken (min ${Math.min(...Object.values(freshStats))})`)
ok(Object.values(newCareer('us11r', 1, 4).levels).every(l => l >= 2), 'no level-1 starters on a fresh squad')
let maxed = { ...pc, cash: 30, levels: { ...pc.levels, hands: MAX_LEVEL } }
eq(trainPlayer(maxed, 'hands'), maxed, 'a fully developed player cannot be levelled again')
ok(values(ratings(trained)).hands > values(ratings(pc)).hands, 'a levelled player raises his stat')
// A player's identity must survive being trained, or the student is training a stranger.
const before = player(7, 2, 'WR', 3, 1), after = player(7, 2, 'WR', 3, 4)
eq([before.name, before.number], [after.name, after.number], 'levelling a player does not rename him')
eq(roster(7, 2, 3, { hands: 3 }).hands.level, 3, 'the roster shows each player at his level')

// ── the non-negotiable: a wrong extra point never costs the touchdown ────────
let g = { ...newGame(8), ballOn: 95, toGo: 5 }
const td = applyPlay(g, { type: 'td', yardLine: 100, seconds: 3 })
eq(td.g.you, 6, 'touchdown banks six before any question')
eq(extraPoint(td.g, false).you, 6, 'wrong extra-point answer: still six')
eq(extraPoint(td.g, true).you, 7, 'right extra-point answer: seven')
// v5: the two-point try — all or nothing, and the six are never at risk
eq(twoPoint(td.g, true).you, 8, 'two-point try converted: eight')
eq(twoPoint(td.g, false).you, 6, 'two-point try missed: still six, the touchdown stands')
g = newGame(8)
const inc = applyPlay({ ...g, down: 4 }, { type: 'incomplete', yardLine: 25, seconds: 2 })
eq(inc.outcome.kind, 'downs', '4th-down incompletion turns it over')
const tk = applyPlay(g, { type: 'tackle', yardLine: 37, seconds: 3 }, () => 0.5)
ok(tk.g.down === 1 && tk.g.ballOn === 37, '12-yard gain is a first down')
ok(callTimeout(tk.g).halfLeft === tk.g.halfLeft + tk.g.lastRunoff, 'timeout refunds the runoff')

// ── v5: penalty moments (BK: "its real football, its consequences") ─────────
const bigGain = { type: 'tackle', yardLine: 49, gained: 24, seconds: 4 }
ok(isPenaltySpot(bigGain, { kind: 'continue' }, manifest.rules), 'a big gain can draw a flag')
ok(!isPenaltySpot({ type: 'tackle', gained: 4 }, { kind: 'continue' }, manifest.rules), 'a short gain cannot')
ok(!isPenaltySpot({ type: 'td', gained: 60 }, { kind: 'td' }, manifest.rules),
   'a TOUCHDOWN is never called back — the six bank and stay banked')
ok(!isPenaltySpot({ type: 'int', gained: 0 }, { kind: 'turnover' }, manifest.rules), 'a turnover cannot draw a flag')
ok(!isPenaltySpot({ type: 'sack', gained: -7 }, { kind: 'continue' }, manifest.rules), 'a loss cannot draw a flag')
{
  const before = { ...newGame(8), ballOn: 30, down: 2, toGo: 7 }
  const after = applyPlay(before, bigGain, () => 0.5).g
  ok(after.ballOn > before.ballOn && after.down === 1, 'the gain is a first down until the flag lands')
  const flagged = applyPenalty(before, after, manifest.rules)
  eq(flagged.ballOn, 20, 'the flag walks it back 10 from the previous spot')
  eq(flagged.down, 2, 'the down is replayed, not lost')
  eq(flagged.toGo, 17, 'and the distance grows by the penalty')
  eq(flagged.lastRunoff, 0, 'a flag stops the clock')
  eq(flagged.you, before.you, 'a flag never touches the score')
  const deep = { ...newGame(8), ballOn: 8, down: 1, toGo: 8 }
  const walked = applyPenalty(deep, { ...deep, ballOn: 44 }, manifest.rules)
  eq(walked.ballOn, 4, 'half the distance when the goal line is close')
  ok(walked.ballOn >= 1, 'a penalty can never walk the ball through your own goal line')
}

// ── season, league, career ───────────────────────────────────────────────────
const sch = schedule(7, 1)
ok(sch.length === 8 && sch.every(r => r.length === N_TEAMS / 2), `8 rounds of ${N_TEAMS / 2} games`)
ok(sch.every(r => new Set(r.flat()).size === N_TEAMS), 'every team plays once a round')
let c = newCareer('us11r', 3, 7)
for (let w = 0; w < 8; w++) {
  eq(c.phase, 'practice', `week ${w + 1} opens with a practice week`)
  eq(standings(c).reduce((n, r) => n + r.w + r.l + r.t, 0), w * N_TEAMS, 'standings count only the weeks actually played')
  c = finishPractice(c)
  c = afterGame(c, { result: RESULT.W, press: true }).career
}
eq(c.phase, 'playoffs', '8-0 makes the playoffs — and no practice week before a playoff game')
const st = standings(c)
eq(st.reduce((n, r) => n + r.w + r.l + r.t, 0), N_TEAMS * 8, `standings add up (${N_TEAMS} teams × 8 games)`)
ok(bracket(c).mine.includes(3), 'an 8-0 team is in the bracket')
c = afterGame(c, { result: RESULT.W }).career
c = afterGame(c, { result: RESULT.W }).career
ok(c.champ && c.titles === 1 && c.phase === 'seasonEnd', 'two playoff wins: champion')
c = applySeasonReview(c)
eq(c.phase, 'offseason', 'a champion is not fired')
c = startNextSeason(c)
ok(c.season === 2 && c.week === 0 && c.results.every(r => r === 0), 'next season resets the record, keeps the coach')
eq(c.phase, 'practice', 'a new season opens in Practice Week too')
let bad = newCareer('global10r', 1, 9)
bad.security = 8
for (let w = 0; w < 8; w++) bad = afterGame(finishPractice(bad), { result: RESULT.L }).career
eq(applySeasonReview(bad).phase, 'jobs', '0-8 with low security: fired')

// ── kits: two sides a student can tell apart (BK, 2026-09-22) ───────────────
const GRASS = ['#3B8A38', '#357F33']
let worstPair = { d: Infinity, label: '' }
for (const home of TEAMS) for (const away of TEAMS) {
  if (home === away) continue
  const k = kits(home, away)
  const d = colorDistance(k.offense.jersey, k.defense.jersey)
  if (d < worstPair.d) worstPair = { d, label: `${home.abbr} v ${away.abbr}` }
  ok(d > CLASH, `${home.abbr} v ${away.abbr}: jerseys must read as different teams (${d.toFixed(0)})`)
  for (const [side, kit] of [['home', k.offense], ['away', k.defense]])
    for (const g of GRASS)
      ok(colorDistance(kit.jersey, g) > GRASS_MIN, `${home.abbr} v ${away.abbr} ${side}: jersey must not vanish into the grass`)
}
ok(worstPair.d > CLASH, `closest of the 90 matchups is ${worstPair.d.toFixed(0)} (${worstPair.label})`)
const bng = TEAMS.find(t => t.id === 'binghamton')
eq([bng.kit.helmet, bng.kit.pants], ['#1D3FA8', '#1D3FA8'], 'Binghamton wears blue helmets and blue pants')
ok(colorDistance(bng.kit.jersey, bng.kit.helmet) > CLASH, '…which offsets the red jersey')
ok(!TEAMS.some(t => /best buy/i.test(t.colorNames)), 'Horseheads blue is just blue')
ok(TEAMS.every(t => t.kit && t.alt && t.kit.jersey && t.alt.jersey), 'every team has a home kit and a change strip')

// ── save code: the whole career, exactly ─────────────────────────────────────
for (let i = 0; i < 300; i++) {
  const x = newCareer(i % 2 ? 'us11r' : 'global10r', i % 10, i % 64)
  x.season = 1 + (i % 16); x.week = i % 9; x.phase = ['regular', 'practice', 'playoffs', 'seasonEnd', 'jobs', 'offseason'][i % 6]
  x.results = [0, 1, 2, 3, 1, 1, 2, 0].map((v, k) => (v + i + k) % 4)
  x.playoffRound = i % 3; x.champ = i % 7 === 0; x.cash = i % 32; x.security = (i * 3) % 32; x.titles = i % 4
  x.form = { sources: i % 16, context: (i + 3) % 16, vocab: (i + 5) % 16, reading: (i + 7) % 16, skills: (i + 11) % 16, defense: (i + 13) % 16 }
  x.facilities = { throwing: i % 3, hands: (i + 1) % 3, speed: (i + 2) % 3, blocking: i % 3, toughness: (i + 1) % 3, defense: (i + 2) % 3 }
  x.levels = { throwing: 1 + i % 4, hands: 1 + (i + 1) % 4, speed: 1 + (i + 2) % 4, blocking: 1 + (i + 3) % 4, toughness: 1 + i % 4 }
  x.practiceDone = i % 3 === 0
  const code = encodeSaveCode(x)
  ok(/^([0-9A-Z]{4}-){6}[0-9A-Z]{3}$/.test(code), `code shape ${code}`)   // version 4: one sport started, 27 characters (2026-12-03)
  eq(decodeSaveCode(code.toLowerCase().replace(/1/g, 'l')), x, `round trip #${i}`)
}
const good = encodeSaveCode(newCareer('us11r', 2, 5))
const typo = good.slice(0, 3) + (good[3] === 'A' ? 'B' : 'A') + good.slice(4)
let threw = null; try { decodeSaveCode(typo) } catch (e) { threw = e.message }
ok(/typo/.test(threw || ''), 'a one-character typo is caught')

// ── simulated drives stay sane ───────────────────────────────────────────────
let pts = 0; for (let i = 0; i < 2000; i++) pts += simDrive({ opp: 5, defense: 5 }).points
ok(pts / 2000 > 1.5 && pts / 2000 < 3.5, `an even matchup averages 1.5–3.5 points a drive (${(pts / 2000).toFixed(2)})`)
let strong = 0, weak = 0
for (let i = 0; i < 2000; i++) { strong += simDrive({ opp: 5, defense: 9 }).points; weak += simDrive({ opp: 5, defense: 2 }).points }
ok(strong < weak, 'a better Defense rating allows fewer points')



// ── the twelve (BK, 2026-09-28) ─────────────────────────────────────────────
eq(N_TEAMS, 12, 'twelve teams')
eq(TEAMS.filter(t => t.era === 'modern').length, 6, 'six modern')
eq(TEAMS.filter(t => t.era === 'legacy').length, 6, 'six legacy')
// A save code stores the team's place in the list, so the first ten never move.
eq(TEAMS.slice(0, 10).map(t => t.id), ['corning', 'elmira', 'horseheads', 'binghamton', 'ithaca', 'cwest', 'ceast', 'southside', 'efa', 'notredame'], 'the first ten keep their places')
eq(new Set(TEAMS.map(t => t.abbr)).size, N_TEAMS, 'every scoreboard code is different')
eq(TEAMS.map(t => t.abbr).join(' '), 'CPP ELM HHD BNG ITH WHS EHS SHS EFA ND TAE THS', 'the scoreboard codes BK set')
for (const i of [10, 11]) {
  const x = newCareer('us11r', i, 5)
  eq(decodeSaveCode(encodeSaveCode(x)).team, i, `a ${TEAMS[i].name} save code comes back as ${TEAMS[i].name}`)
}
for (let seed = 0; seed < 64; seed++) for (let s = 1; s <= 16; s++) {
  const sc = schedule(seed, s)
  const opp = new Map()
  for (const r of sc) for (const [a, b] of r) { if (a === b) throw new Error('a team scheduled against itself'); (opp.get(a) || opp.set(a, new Set()).get(a)).add(b); (opp.get(b) || opp.set(b, new Set()).get(b)).add(a) }
  if (![...opp.values()].every(v => v.size === 8)) throw new Error(`seed ${seed} season ${s}: a repeat opponent`)
}
ok(true, '64 leagues × 16 seasons: eight different opponents, nobody plays himself')
let clashes = 0, cvdClashes = 0, lastResort = []
for (const a of TEAMS) for (const b of TEAMS) if (a !== b) {
  const k = kits(a, b)
  if (colorDistance(k.offense.jersey, k.defense.jersey) <= CLASH) clashes++
  if (cvdDistance(k.offense.jersey, k.defense.jersey) <= CVD_CLASH) cvdClashes++
  if (k.defense.jersey === '#2B2F36' || k.offense.jersey === '#2B2F36') lastResort.push(`${a.abbr}-${b.abbr}`)
}
eq(clashes, 0, 'all 132 matchups: the two sides wear different-looking jerseys')
eq(cvdClashes, 0, 'all 132 matchups: still different to a red-green colour-blind eye')
// Corning West v Southside used to need the grey strip; BK's two greens (2026-09-28) fixed it.
eq(lastResort, [], 'no matchup falls back to the plain grey strip')
const cws = TEAMS.find(t => t.id === 'cwest'), shs = TEAMS.find(t => t.id === 'southside')
eq(kits(cws, shs).offense.jersey, cws.kit.jersey, 'Corning West wear their own green at home v Southside')
eq(kits(shs, cws).offense.jersey, shs.kit.jersey, 'Southside wear their own hunter green at home v Corning West')
const heights = TEAMS.findIndex(t => t.id === 'heights'), bing = TEAMS.findIndex(t => t.id === 'binghamton')
eq(kits(TEAMS[heights], TEAMS[bing]).offense.jersey, '#F2F2F2', 'Elmira Heights wear white against Binghamton (home)')
eq(kits(TEAMS[bing], TEAMS[heights]).defense.jersey, '#F2F2F2', 'Elmira Heights wear white against Binghamton (away)')

// ── the Locker Room pool (BK's Office themes 1 and 2, 2026-09-28) ─────────────
{
  const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/bowl.manifest.json'), 'utf8'))
  const packs = {}
  for (const p of man.culture.packs) packs[p.file] = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', p.file), 'utf8'))
  const culture = buildCulture(man, packs)
  eq(culture.length, 41, 'Locker Room pool: theme 1 (5) + theme 2 (12) + Unit 0 Be a Hawk (24), none held back')
  ok(culture.every(q => q.hints.length === 2 && q.rationale), 'every Locker Room question has two hints and a reason')
}

// ── the podium (BK, 2026-09-28, Plan A) ───────────────────────────────────────
{
  const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/bowl.manifest.json'), 'utf8'))
  const packs = {}
  for (const p of man.culture.packs) packs[p.file] = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', p.file), 'utf8'))
  const culture = buildCulture(man, packs)
  const d = makeDealer({ lanes: {}, culture }, { weights: {} }, {})
  const seen = []
  for (let game = 0; game < 8; game++) { const a = d.draw('locker'), b = d.draw('podium'); ok(a && b && a.culture && b.culture && a.id !== b.id, `game ${game + 1}: halftime and podium ask two different culture questions`); seen.push(a.id, b.id) }
  eq(new Set(seen.slice(0, 16)).size, 16, 'the first 16 culture questions of a season are all different')
}

// ── the why-not line (BK 2026-09-28) ─────────────────────────────────────────
{
  const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/bowl.manifest.json'), 'utf8'))
  const packs = {}
  for (const p of man.culture.packs) packs[p.file] = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', p.file), 'utf8'))
  const culture = buildCulture(man, packs)
  ok(culture.every(q => q.whyNot && q.options.filter(o => o.key !== q.correct).every(o => typeof q.whyNot[o.key] === 'string' && q.whyNot[o.key].length)),
     'every culture question carries a why-not line for each wrong choice')
}

// ── volleyball: the sport pick (2026-10-03) ──────────────────────────────────
// A code written by the build that shipped 2026-09-29 (66cffef's encoder, generated from it, not by hand).
// It must still load, exactly, as a football career: the sport bit was a spare, and spares were 0.
const OLD = 'AC88-SR01-JJBV-DP29-2V8T-CD1'
const old = decodeSaveCode(OLD)
eq([old.sport, old.team, old.season, old.week, old.cash, old.security, old.seed, old.titles, old.form.skills, old.levels.speed],
   ['football', 3, 2, 4, 12, 20, 41, 1, 13, 4], 'a pre-volleyball code loads as the same football career')
eq(old.injury, null, 'a version-2 code loads with nobody hurt')
const reold = encodeSaveCode(old)
ok(reold.replace(/-/g, '').length === 27, 'its next code is a version-4 code (27 characters, one sport)')
eq(decodeSaveCode(reold), old, 'and that code loads the very same career')
for (let i = 0; i < 64; i++) {
  const x = newCareer(i % 2 ? 'us11r' : 'global10r', i % N_TEAMS, i, 'volleyball')
  const y = decodeSaveCode(encodeSaveCode(x))
  ok(y.sport === 'volleyball' && sportOf(y) === 'volleyball', `volleyball career #${i} comes back as volleyball`)
}
ok(encodeSaveCode(newCareer('us11r', 0, 5, 'volleyball')) !== encodeSaveCode(newCareer('us11r', 0, 5, 'football')), 'the two sports write different codes')

// ── one code for both sports (BK 2026-10-04 00:22 / 00:26) ─────────────────────
{
  const S = await import('../src/save/saveCode.js')
  const fb = { ...newCareer('us11r', 4, 21, 'football'), season: 2, phase: 'regular', week: 5, results: [1, 1, 2, 1, 1, 0, 0, 0], injury: { stat: 'hands', out: 1 } }
  const file1 = S.fileFromCareer(fb)
  const vb = { ...newCareer('us11r', 7, 21, 'volleyball'), form: { ...fb.form, vocab: 12 }, week: 3, results: [1, 2, 1, 0, 0, 0, 0, 0], phase: 'practice' }
  const file2 = S.fileFromCareer(vb, file1)
  const code = S.encodeSaveFile(file2)
  ok(code.replace(/-/g, '').length === 41 && S.CODE_LENGTH === 55, 'one code: 41 characters for two sports, 55 at most')
  const back = S.decodeSaveFile(code)
  eq(back.seasons.football.week, 5, 'the football season comes back')
  eq(back.seasons.volleyball.week, 3, 'and the volleyball season, from the same code')
  eq(back.seasons.football.team, 4, 'football keeps its own team')
  eq(back.seasons.volleyball.team, 7, 'volleyball keeps its own team')
  eq(back.lastSport, 'volleyball', 'the code remembers which sport was played last')
  eq(S.careerFromFile(back, 'football').form.vocab, 12, 'knowledge carries across: a volleyball answer built the football form too')
  eq(S.careerFromFile(back, 'football').injury, { stat: 'hands', out: 1 }, 'the football injury rides along')
  eq(S.careerFromFile(back, 'volleyball').injury, null, 'volleyball has no injuries')
  eq(S.careerFromFile(back, 'football'), { ...fb, form: { ...fb.form, vocab: 12 } }, 'the football career comes back whole')
  const solo = S.decodeSaveFile(S.encodeSaveCode(fb))
  eq(solo.seasons.volleyball, null, 'a code with one sport has the other not started')
  const fromOld = S.decodeSaveFile('AC88-SR01-JJBV-DP29-2V8T-CD1')
  ok(fromOld.seasons.football && fromOld.seasons.volleyball === null, 'a version-2 code becomes a file with that one season')
  let bad = null; try { S.decodeSaveFile(code.slice(0, -1) + (code.endsWith('0') ? '1' : '0')) } catch (e) { bad = e.message }
  ok(bad && /typo/.test(bad), 'a typo in the long code is caught')
}

// ── injuries and rehab (2026-10-04; BK 23:10/23:16, build ordered 23:57) ─────────
{
  const I = await import('../src/game/injury.js')
  // the save code carries every injury state exactly
  for (const stat of I.INJURY_STATS) for (const out of [1, 2]) {
    const x = { ...newCareer('us11r', 3, 9), injury: { stat, out } }
    eq(decodeSaveCode(encodeSaveCode(x)).injury, { stat, out }, `the code carries ${stat} out ${out}`)
  }
  eq(decodeSaveCode(encodeSaveCode(newCareer('global10r', 1, 2))).injury, null, 'a healthy team stays healthy in the code')
  // rare, carrier-only, one at a time
  let seq = [0.01, 0.99], k = 0; const rnd = () => seq[k++ % seq.length]
  eq(I.rollInjury({ carrier: 'RB', rules: {}, random: rnd }), { stat: 'speed', out: 2 }, 'a hard hit on the back can hurt him (Speed)')
  eq(I.rollInjury({ carrier: 'OL', rules: {}, random: () => 0 }), null, 'the line never gets hurt here')
  eq(I.rollInjury({ carrier: 'WR', already: true, rules: {}, random: () => 0 }), null, 'one player out at a time')
  eq(I.rollInjury({ carrier: 'QB', rules: {}, random: () => 0.5 }), null, 'most hard hits hurt nobody')
  let hurt = 0; for (let i = 0; i < 20000; i++) if (I.rollInjury({ carrier: 'TE', rules: {} })) hurt++
  ok(hurt > 2400 && hurt < 3600, `about 15% of hard hits hurt the carrier (${hurt / 200}%)`)
  // the backup plays low, never better than the starter
  eq(I.playingLevels({ speed: 4, hands: 3 }, { stat: 'speed', out: 1 }, {}).speed, 1, 'the backup steps in at level 1')
  eq(I.playingLevels({ speed: 4, hands: 3 }, { stat: 'speed', out: 1 }, {}).hands, 3, 'everyone else plays as before')
  eq(I.playingLevels({ speed: 4 }, null, {}).speed, 4, 'no injury, no change')
  // the calendar: the injury game doesn't count; each game with the backup takes one off
  eq(I.injuryAfterGame(null, { stat: 'hands', out: 2 }), { stat: 'hands', out: 2 }, 'a new injury starts counting next week')
  eq(I.injuryAfterGame({ stat: 'hands', out: 2 }, null), { stat: 'hands', out: 1 }, 'a game with the backup takes one off')
  eq(I.injuryAfterGame({ stat: 'hands', out: 1 }, null), null, 'then he is back')
  // rehab (BK 07:43): each finished level takes a game off; two finished levels bring him back
  eq(I.afterRehab({ stat: 'speed', out: 2 }), { stat: 'speed', out: 1 }, 'one level finished: back a game early')
  eq(I.afterRehab(I.afterRehab({ stat: 'speed', out: 2 })), null, 'two levels finished: back for the next game')
  eq(I.afterRehab({ stat: 'speed', out: 1 }), null, 'one game left: one level brings him back')
  // the career carries it through afterGame
  const c0 = { ...newCareer('us11r', 2, 7), phase: 'regular', week: 1 }
  const a1 = afterGame(c0, { result: RESULT.W, press: false, injury: { stat: 'throwing', out: 1 } }).career
  eq(a1.injury, { stat: 'throwing', out: 1 }, 'a game that hurts the quarterback ends with him out next week')
  const a2 = afterGame({ ...a1, phase: 'regular' }, { result: RESULT.L, press: false }).career
  eq(a2.injury, null, 'one game with the backup and he is back')
  // the organizers: every drop judged as it lands, with the desk's line for that moment
  const sortT = { kind: 'sort', level: 'CRAWL', prompt: 'p', slots: ['CONTEXT', 'EVIDENCE'], pieces: [{ id: 'a', text: 'a', goes: 'CONTEXT' }, { id: 'b', text: 'b', goes: 'EVIDENCE' }],
    hints: ['h', 'h'], reasoning: 'r', right: { CONTEXT: 'nice' }, distractors: { CONTEXT: 'ctx-miss', EVIDENCE: 'ev-miss' } }
  ok(I.taskIsUsable(sortT), 'a sort task with one piece per slot is usable')
  eq(I.judgeDrop(sortT, sortT.pieces[0], 'CONTEXT'), { ok: true, line: 'nice' }, 'a right drop shows the right line')
  eq(I.judgeDrop(sortT, sortT.pieces[1], 'CONTEXT'), { ok: false, line: 'ctx-miss' }, 'a wrong drop shows the line for that slot')
  ok(I.taskFinished(sortT, { CONTEXT: 'a', EVIDENCE: 'b' }) && !I.taskFinished(sortT, { CONTEXT: 'a' }), 'finished when every slot holds its own piece')
  const ordT = { ...sortT, kind: 'order', slots: ['1', '2', '3'], pieces: [{ id: 'x', text: 'x', goes: '1' }, { id: 'y', text: 'y', goes: '2' }, { id: 'z', text: 'z', goes: '3' }], distractors: { early: 'E', late: 'L' }, right: undefined }
  eq(I.judgeDrop(ordT, ordT.pieces[2], '1').line, 'E', 'order: too early')
  eq(I.judgeDrop(ordT, ordT.pieces[0], '3').line, 'L', 'order: too late')
  const jogT = { ...sortT, kind: 'find-and-place', paragraph: ['s', '[ SPOT 1 ]', '[ SPOT 2 ]'], slots: ['SPOT 1 · A', 'SPOT 2 · B'],
    pieces: [{ id: 'j1', text: '1', goes: 'SPOT 1 · A' }, { id: 'j2', text: '2', goes: 'SPOT 2 · B' }, { id: 'j3', text: '3', goes: null }], distractors: { j3: 'nope', swap: 'swapped' }, right: undefined }
  ok(I.taskIsUsable(jogT), 'find-and-place with a piece that fits nowhere is usable')
  eq(I.judgeDrop(jogT, jogT.pieces[2], 'SPOT 1 · A').line, 'nope', 'a piece that fits nowhere shows its own line')
  eq(I.judgeDrop(jogT, jogT.pieces[1], 'SPOT 1 · A').line, 'swapped', 'a right piece in the other spot shows the swap line')
  eq(I.judgeDrop({ ...jogT, swap: 'top-swap', distractors: { j3: 'nope' } }, jogT.pieces[1], 'SPOT 1 · A').line, 'top-swap', 'the swap line can sit on the task (Sam) or in distractors (Will)')
  ok(!I.taskIsUsable({ ...sortT, hints: ['one'] }), 'a task without two hints is held back')
  ok(!I.taskIsUsable({ ...sortT, pieces: [...sortT.pieces, { id: 'q', text: 'q', goes: null }] }), 'only find-and-place may have a piece that fits nowhere')
  // every rehab pack the manifest names: three usable levels in every set, and every task can be finished
  for (const meta of manifest.injuries?.rehab?.packs || []) {
    const sets = I.rehabSets(pub(meta.file))
    ok(sets.length >= 1 && sets.every(st => st.tasks.map(t => t.level).join() === 'CRAWL,WALK,JOG'), `${meta.file}: every set has CRAWL, WALK and JOG`)
    for (const st of sets) for (const t of st.tasks) {
      const placed = Object.fromEntries(t.pieces.filter(p => p.goes).map(p => [p.goes, p.id]))
      ok(I.taskFinished(t, placed), `${meta.file} ${t.id}: the right pieces finish it`)
      for (const p of t.pieces) for (const sl of t.slots) if (p.goes !== sl) ok(I.judgeDrop(t, p, sl).line, `${meta.file} ${t.id}: ${p.id} in ${sl} gets a desk line`)
    }
  }

}
eq(newCareer('us11r', 0, 5).sport, 'football', 'a career with no sport named is football')
for (let seed = 0; seed < 64; seed++) for (let t = 0; t < N_TEAMS; t++) {
  const ro = roster(seed, t, 1 + (seed % 5), {}, 'volleyball')
  const nums = Object.values(ro).map(p => p.number)
  if (new Set(nums).size !== 5 || nums.some(n => n < 1 || n > 9)) throw new Error(`volleyball numbers ${nums} (seed ${seed}, team ${t})`)
  if (new Set(Object.values(ro).map(p => p.name.split(' ')[0])).size !== 5) throw new Error('two starters share a first name')
}
eq(Object.values(roster(5, 0, 1, {}, 'volleyball')).map(p => p.position), ['S', 'L', 'OH', 'MB', 'DS'], 'volleyball positions: S, L, OH, MB, DS (BK 15:34)')
// Football's roster is untouched by the sport pick: same names, same numbers.
eq(roster(5, 0, 1, {}), roster(5, 0, 1, {}, 'football'), 'football roster unchanged')
eq(VB.theirServe, 'Their serve. Your passer has it.', 'the receive prompt BK approved 15:24')
eq(Object.keys(VB.coach), ['serve', 'pass', 'set', 'attack', 'block', 'dig', 'wrap'], 'seven coach cards')
eq(SHARED_VB.tagline, "You won't win the game unless you win the content.", 'the tagline BK approved 15:31')
for (const s of ['throwing', 'hands', 'speed', 'blocking', 'toughness', 'defense']) ok(explainVolley(s, 5).length > 10, `a volleyball line for ${s}`)

// ── Play Call (BK 2026-10-03 16:06) ─────────────────────────────────────────
eq(PLAYS.map(p => [p.name, p.line]), [
  ['Sweep', 'Run outside. Your blockers lead the way to the sideline.'],
  ['Dive', 'Run up the middle. Short, tough yards.'],
  ['Slants', 'Quick passes. Receivers 1 and 2 cut inside fast.'],
  ['Deep Shot', 'Go long. Your receivers run deep, so the line has to hold.'],
], 'the four plays, in the words BK approved')
eq([PLAY_WORDS.head, PLAY_WORDS.readIt, PLAY_WORDS.change], ['Play Call', 'They read it!', 'Change play'], 'Play Call words (BK 16:06, 16:13)')
const lv = n => ({ throwing: n, hands: n, speed: n, blocking: n, toughness: n })
eq([1, 2, 3, 4].map(n => +guessChance(lv(n)).toFixed(2)), [0.4, 0.32, 0.24, 0.16], 'the better trained, the less they read you')
for (const p of PLAYS) ok(!!ROUTES_OF[p.id], `${p.id} has its routes`)
// The repeat rule (BK 18:07): spamming one play gets it read more; mixing it up doesn't.
eq(+readChance(lv(3), [], 'deep').toFixed(2), 0.24, 'a first call reads at the training rate')
eq(+readChance(lv(3), ['deep', 'deep', 'deep'], 'deep').toFixed(2), 0.6, 'three Deep Shots in a row: the fourth is read 6 times in 10')
eq(+readChance(lv(3), ['dive', 'sweep', 'slants'], 'deep').toFixed(2), 0.24, 'a mixed-up call stays at the training rate')
eq(+readChance(lv(1), ['deep', 'deep', 'deep'], 'deep').toFixed(2), 0.7, 'capped at 0.70')

// ── the Pixel Standard (BK 2026-10-04 17:24, "Approved. Signed."; CONVENTIONS §6) ─────────────
{
  const PX = await import('../src/game/pixel.js')
  const M7 = await import('../src/game/mode7.js')
  const CP = await import('../src/game/campus.js')
  // four tones per colour, all different, and the deep shade is the darkest
  for (const h of ['#151515', '#C5B358', '#D9261C', '#F2F2F2', '#1B3A6B']) {
    const r4 = PX.ramp4(h), tones = [r4.hi, r4.base, r4.sh, r4.deep]
    ok(new Set(tones).size === 4, `ramp4(${h}) gives four different tones`)
    ok(PX.lum(r4.deep) <= Math.min(...tones.map(PX.lum)) + 1e-9, `ramp4(${h}): the deep shade is the darkest`)
  }
  // shake: at most 4 px, for at most 0.3 s
  eq(PX.capShake(9), PX.SHAKE_MAX, 'shake is capped at 4 px')
  ok(PX.SHAKE_MAX / PX.SHAKE_DECAY <= 0.3, 'a full shake is over in 0.3 s or less')
  // particles: never more than 150 alive, and they die
  const parts = new PX.Particles(150)
  for (let i = 0; i < 10; i++) parts.burst({ x: 0, y: 0, n: 40, rand: PX.rng(i + 1) })
  eq(parts.count, 150, 'particles stop at 150')
  for (let i = 0; i < 300; i++) parts.step(1 / 60)
  eq(parts.count, 0, 'every particle dies within five seconds')
  // lite: 2 s of slow frames switches it on; a short stall does not; a hidden tab does not
  const L = PX.LITE
  L.on = false; L.over = 0
  for (let i = 0; i < 40; i++) L.tick(30)
  ok(!L.on, 'lite: 1.2 s of 30 ms frames is not enough')
  for (let i = 0; i < 2000 / 30; i++) L.tick(30)
  ok(L.on, 'lite: past 2 s of frames over 25 ms switches the extras off')
  L.on = false; L.over = 0
  L.tick(5000)
  ok(!L.on && L.over === 0, 'lite: a hidden tab coming back is not a slow Chromebook')
  for (let i = 0; i < 400; i++) { L.tick(i % 4 ? 12 : 30) }
  ok(!L.on, 'lite: frames mostly under the line never switch it on')
  L.on = false; L.over = 0
  // Mode 7: a point straight ahead lands on the centre column, below the horizon; behind is null
  const scene = { PY: CP.PY, OX: CP.OX, OY: CP.OY }
  const cam = { x: 0, y: 26.66, a: 0, h: 5, hz: 72, f: 230 }
  const ahead = M7.project(scene, cam, 480, 30, 26.66, 0)
  ok(ahead && Math.abs(ahead.x - 240) < 0.01 && ahead.y > 72, 'Mode 7: straight ahead is the centre column, below the horizon')
  const far = M7.project(scene, cam, 480, 90, 26.66, 0)
  ok(far.y < ahead.y && far.y > 72, 'Mode 7: farther away sits nearer the horizon')
  ok(M7.project(scene, cam, 480, -20, 26.66, 0) === null, 'Mode 7: a point behind the camera is not drawn')
  const left = M7.project(scene, cam, 480, 30, 36, 0)
  ok(left.x < 240, 'Mode 7: looking down +x, more y is to the left (the far sideline)')
  // the flyover starts over the parking lot, high, and ends on the field at your end, low
  const c0 = CP.flyoverCam(0), c1 = CP.flyoverCam(1)
  ok(c0.x < -42 && c0.h > 20, 'flyover: starts high over the parking lot')
  ok(c1.x > 0 && c1.x < 25 && c1.h < 7, 'flyover: ends on the field, behind your 25, low')
  // the scoreboard words are BK's (17:13), and the student section never wears plain white
  ok(CP.cheerColor({ colors: ['#8C1D2C', '#FFFFFF'] }) === '#8C1D2C', 'a white second colour gives the student section the first')
  ok(CP.cheerColor({ colors: ['#111111', '#C5B358'] }) === '#C5B358', 'Corning\'s student section wears Vegas gold')
  const src = fs.readFileSync(path.join(ROOT, 'src/game/campus.js'), 'utf8')
  for (const w of ['HOME', 'GUEST', 'QTR', 'DOWN', 'TO GO']) ok(src.includes(`'${w}'`), `scoreboard word ${w} (BK 17:13)`)
  const cut = fs.readFileSync(path.join(ROOT, 'src/game/cutin.js'), 'utf8')
  ok(!/txtG\(g, '[A-Z]/.test(cut.slice(cut.indexOf('FRIDAY NIGHT CUT SCENES'))), 'the new cut scenes print no new words (the banner shows the school name only)')
}

// ── basketball, engine pass (2026-10-31) ─────────────────────────────────────
// BK 18:25–18:38 scope; the rules are pure, so whole games are played here with the same
// functions the court rolls its dice with.
{
  const HR = await import('../src/game/hoopsRules.js')
  const { courtPaint, contrast, baselineFit } = await import('../src/game/hoops.js')
  const { BB, BB_STAT, SPORTS: PICK } = await import('../src/game/sport.js')
  const { rng: prng } = await import('../src/game/pixel.js')
  const flat = v => HR.bbStats(Object.fromEntries(Object.keys(HR.BB_KEY).map(k => [k, v])))
  eq(Object.keys(HR.bbStats({})), ['Passing', 'Handling', 'Shooting', 'Rebounding', 'FreeThrows', 'Defense'], 'basketball: six stats on the six football keys')
  eq(HR.bbStats({ throwing: 14, speed: -3 }).Passing, 10, 'basketball: a stat never goes past 10')
  // the entry pass opens more calls with more Passing
  const entry = pass => { const r = prng(3); let n = 0; for (let i = 0; i < 4000; i++) n += HR.entryQuality(pass, 5, r()); return n / 4000 }
  ok(entry(8) > entry(5) && entry(5) > entry(2), 'basketball: better Passing, a better entry on average')
  eq([3, 2, 1].map(q => HR.openPlays(q).length), [3, 2, 1], 'basketball: entry 3 opens every call, 2 fronts the post, 1 is drive only')
  // the windows widen with the stat, with Steady timing and with a read
  for (const play of HR.PLAYS) {
    const lo = HR.shotWindow(play, flat(3)), hi = HR.shotWindow(play, flat(8))
    ok(hi.ok > lo.ok && hi.perfect > lo.perfect, `basketball: ${play} window widens with its stat`)
    ok(HR.shotWindow(play, flat(5), { steady: true }).ok > HR.shotWindow(play, flat(5)).ok, `basketball: Steady timing widens the ${play} window`)
  }
  ok(HR.ftGreen(9) > HR.ftGreen(3), 'basketball: Free throws widens the sweet spot')
  ok(HR.ftChance(0, 0.1) > HR.ftChance(0.15, 0.1) && HR.ftChance(0.15, 0.1) > HR.ftChance(0.4, 0.1), 'basketball: the middle of the meter beats the edge')
  // every make chance stays in bounds, and timing, a read and a contest all count
  let inBounds = true
  for (const play of HR.PLAYS) for (const grade of ['perfect', 'good', 'off']) for (const g of [true, false]) for (const c of ['perfect', 'good', 'off', 'early', 'none']) for (const v of [1, 5, 10]) {
    const p = HR.makeChance({ play, grade, off: flat(v), def: flat(11 - v), guessed: g, contest: c }); if (!(p >= 0.05 && p <= 0.92)) inBounds = false
  }
  ok(inBounds, 'basketball: every make chance stays between 5% and 92%')
  const mk = o => HR.makeChance({ play: 'shooter', grade: 'good', off: flat(5), def: flat(5), ...o })
  ok(mk({ grade: 'perfect' }) > mk({}) && mk({}) > mk({ grade: 'off' }), 'basketball: a perfect release beats a good one beats an off one')
  ok(mk({ guessed: true }) < mk({}), 'basketball: a defense that read the play lowers the chance')
  ok(mk({ contest: 'perfect' }) < mk({ contest: 'none' }), 'basketball: a good contest lowers the chance')
  ok(HR.foulChance({ play: 'drive', contest: 'early' }) > HR.foulChance({ play: 'drive' }), 'basketball: a contest that goes early is a reach, more fouls')
  ok(HR.offRebChance({ offReb: 5, defReb: 5, box: 'perfect', studentOnOffense: true }) > HR.offRebChance({ offReb: 5, defReb: 5 }), 'basketball: your box-out helps your second chances')
  ok(HR.offRebChance({ offReb: 5, defReb: 5, box: 'perfect', studentOnOffense: false }) < HR.offRebChance({ offReb: 5, defReb: 5 }), 'basketball: your box-out on defense takes theirs away')
  eq([HR.ftCount('shooter', false), HR.ftCount('drive', false), HR.ftCount('post', true)], [3, 2, 1], 'basketball: three for a fouled three, two for a two, one for an and-one')
  // the game: quarters, the arrow, the half, overtime, the clock
  const g = HR.newHoopsGame(1)
  eq([g.offense, HR.clockText(g), HR.periodName(g), g.clock], [1, '3:00', 'Q1', 180], 'basketball: the tip winner has the ball, 3:00 on the board (live play, BK 2026-12-03)')
  delete g.clock   // the possession model below is the league sim's; it keeps its own clock
  for (let i = 0; i < 4; i++) HR.endPossession(g, g.offense, 0)
  eq(HR.clockText(g), '1:30', 'basketball (sim): half the trips, half the clock')
  for (let i = 0; i < 3; i++) HR.endPossession(g, g.offense, 0)
  eq(HR.endPossession(g, g.offense, 0), 'period', 'basketball: eight trips end the quarter')
  HR.nextPeriod(g); eq(g.offense, 0, 'basketball: the other team starts the second quarter (the arrow)')
  g.timeouts = 0
  for (let i = 0; i < 7; i++) HR.endPossession(g, g.offense, 0)
  eq(HR.endPossession(g, g.offense, 0), 'half', 'basketball: the second quarter ends at halftime')
  HR.nextPeriod(g); eq([g.offense, g.timeouts], [1, 2], 'basketball: the tip winner starts the third, and the timeouts come back')
  for (let i = 0; i < 8; i++) HR.endPossession(g, g.offense, 0)
  HR.nextPeriod(g); eq(g.offense, 0, 'basketball: the other team starts the fourth')
  for (let i = 0; i < 7; i++) { ok(!HR.isBigMoment(g) || i === 7, 'basketball: no big moment before the last trip'); HR.endPossession(g, g.offense, 0) }
  ok(HR.isBigMoment(g), 'basketball: the last trip of a tie game is a big moment')
  eq(HR.endPossession(g, g.offense, 0), 'period', 'basketball: a tie after four goes to overtime')
  HR.nextPeriod(g); eq([HR.periodName(g), HR.periodLength(g), HR.clockText(g)], ['OT', 4, '1:30'], 'basketball (sim): overtime is four trips and 1:30')
  for (let i = 0; i < 3; i++) HR.endPossession(g, g.offense, 0)
  eq(HR.endPossession(g, 0, 2), 'final', 'basketball: a basket on the last trip of overtime ends it')
  // whole games, all computer: fair at even strength, the content shows up in the result, never a tie
  const play = (a, b, n) => { const r = prng(11); let w = 0, pts = 0, ties = 0, maxP = 0
    for (let i = 0; i < n; i++) { const x = HR.simGame(r, flat(a), flat(b), i % 2); if (x.score[0] > x.score[1]) w++; if (x.score[0] === x.score[1]) ties++; pts += x.score[0] + x.score[1]; maxP = Math.max(maxP, x.period) }
    return { win: w / n, avg: pts / n, ties, maxP } }
  const even = play(5, 5, 3000)
  ok(even.win > 0.45 && even.win < 0.55, `basketball: even teams split (${even.win.toFixed(3)})`)
  eq(even.ties, 0, 'basketball: no game ends tied')
  ok(even.avg > 25 && even.avg < 60, `basketball: about ${even.avg.toFixed(1)} points a game, both teams`)
  ok(even.maxP <= 10, 'basketball: overtime always ends')
  ok(play(7, 5, 2000).win > 0.65, 'basketball: a team built on more right answers wins more')
  ok(play(3, 5, 2000).win < 0.35, 'basketball: a team behind on content loses more')
  // the roster: five positions, legal numbers, the boys' and girls' name lists
  const LEGALN = new Set([0, 1, 2, 3, 4, 5, 10, 11, 12, 13, 14, 15, 20, 21, 22, 23, 24, 25, 30, 31, 32, 33, 34, 35, 40, 41, 42, 43, 44, 45, 50, 51, 52, 53, 54, 55])
  for (let seed = 0; seed < 64; seed++) for (let t = 0; t < N_TEAMS; t++) {
    const ro = roster(seed, t, 1 + (seed % 5), {}, 'basketball', seed % 2 === 0)
    const nums = Object.values(ro).map(p => p.number)
    if (new Set(nums).size !== 5 || nums.some(n => !LEGALN.has(n))) throw new Error(`basketball numbers ${nums} (seed ${seed}, team ${t})`)
  }
  ok(true, 'basketball: five different legal numbers on every roster, 64 seeds × 12 teams')
  eq(Object.values(roster(5, 0, 1, {}, 'basketball')).map(p => p.position), ['PG', 'SG', 'SF', 'PF', 'C'], 'basketball positions: PG, SG, SF, PF, C')
  const boys = roster(5, 0, 1, {}, 'basketball', false), girlsR = roster(5, 0, 1, {}, 'basketball', true)
  ok(boys.throwing.name !== girlsR.throwing.name, 'basketball: the girls\' season has its own names')
  eq(roster(5, 0, 1, { speed: 4 }, 'basketball').speed.name, roster(5, 0, 1, {}, 'basketball').speed.name, 'basketball: training a player never changes who he is')
  eq(roster(5, 3, 2, {}, 'football').throwing.name, roster(5, 3, 2, {}, 'football', true).throwing.name, 'football names ignore the girls flag')
  // the home court: every school's baseline name reads at 4.5:1 or better
  // the name runs along the baseline (BK 19:05); a name that can't fit is cut, never squeezed
  for (const t of TEAMS) ok(baselineFit(t.name.toUpperCase()) >= 1, `${t.name}: the name fits along the baseline`)
  eq(baselineFit('X'.repeat(40)), 0, 'a name too long for the baseline is cut')
  for (const t of TEAMS) { const cp = courtPaint(t); ok(contrast(cp.ink, cp.paint) >= 4.5, `${t.name}: baseline lettering reads (${contrast(cp.ink, cp.paint).toFixed(1)}:1)`) }
  // the words: present, and approved by BK 2026-12-03 12:56
  for (const [k, w] of Object.entries(BB)) ok(w !== '' && w != null, `basketball word ${k} is there`)
  for (const k of ['move', 'pass', 'shoot', 'defend', 'steal', 'rebound', 'ft', 'wrap']) ok(BB.coach[k]?.[1]?.length > 10, `basketball coach card ${k}`)
  eq(Object.keys(BB_STAT), ['throwing', 'hands', 'speed', 'blocking', 'toughness', 'defense'], 'basketball stat names on every key')
  const sportSrc = fs.readFileSync(path.join(ROOT, 'src/game/sport.js'), 'utf8')
  ok(sportSrc.includes('EVERY LINE BELOW IS APPROVED'), 'basketball words are marked APPROVED (BK 12/3 12:56)')
  // on the sport pick now that save code version 4 carries it (2026-12-03); its words are still PROPOSED
  eq(PICK, ['football', 'volleyball', 'basketball'], 'basketball is on the sport pick, after football and volleyball')
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src/main.jsx'), 'utf8')
  ok(/import\.meta\.env\.DEV && location\.hash\.startsWith\('#hoops'\)/.test(mainSrc), 'the hoops lab loads only in the dev build')
  // the dealer has the two new stoppages, on both doors
  for (const course of Object.keys(manifest.courses)) {
    const dl = makeDealer(pools[course], manifest.courses[course], manifest.rules)
    ok(!!dl.draw('tipoff') && !!dl.draw('qbreak'), `${course}: the dealer deals a tip-off and a quarter-break question`)
  }
}

// ── save code v4 (2026-12-03): three sports, girls' basketball, the unit picker ──
{
  const S = await import('../src/save/saveCode.js')
  const bb = { ...newCareer('global10r', 5, 9, 'basketball', true), units: 0b00000001011 }
  const back = decodeSaveCode(encodeSaveCode(bb))
  eq(back, bb, 'a girls\' basketball career with three units picked comes back exactly')
  ok(back.girls === true && back.units === 0b1011, 'girls and units survive the code')
  const none = { ...newCareer('us11r', 1, 3, 'football'), units: 0 }
  eq(decodeSaveCode(encodeSaveCode(none)).units, 0, 'no units picked (culture only) survives the code')
  // all three sports on one file
  let f = S.fileFromCareer(newCareer('us11r', 2, 7, 'football'))
  f = S.fileFromCareer({ ...newCareer('us11r', 3, 7, 'volleyball'), form: f.form }, f)
  f = S.fileFromCareer({ ...newCareer('us11r', 4, 7, 'basketball', false), form: f.form }, f)
  const c3 = S.encodeSaveFile(f)
  ok(c3.replace(/-/g, '').length === 55, 'three sports: 55 characters')
  const f3 = S.decodeSaveFile(c3)
  ok(f3.seasons.football.team === 2 && f3.seasons.volleyball.team === 3 && f3.seasons.basketball.team === 4, 'all three seasons come back')
  ok(f3.lastSport === 'basketball', 'the last sport played comes back')
  const fb2 = S.fileFromCareer({ ...newCareer('global10r', 0, 1, 'basketball', true) })
  const f2 = S.fileFromCareer({ ...newCareer('global10r', 6, 1, 'football') }, fb2)
  ok(S.encodeSaveFile(f2).replace(/-/g, '').length === 41, 'football + basketball: 41 characters')
  ok(S.decodeSaveFile(S.encodeSaveFile(f2)).seasons.basketball.girls === true, 'girls stays with basketball when football is added')
  // a version-3 code still loads, all units on, no basketball
  const v3 = S.decodeSaveFile('AC88-SR01-JJBV-DP29-2V8T-CD1')
  ok(v3.units === S.UNITS_ALL && v3.seasons.basketball === null, 'a version-2 code loads with every unit on and no basketball')
  let bad = null; try { S.decodeSaveFile(c3.slice(0, -1) + (c3.endsWith('0') ? '1' : '0')) } catch (e) { bad = e.message }
  ok(bad && /typo/.test(bad), 'a typo in a v4 code says typo')
  bad = null; try { S.decodeSaveFile('ABCD-EFGH') } catch (e) { bad = e.message }
  ok(bad === S.CODE_SHAPE_ERROR, 'a code of the wrong length gets the plain message')
}

// ── the unit picker (2026-12-03): units one by one or all, culture always on ──
{
  const U = await import('../src/content/units.js')
  eq(U.unitsOfPack({ unit: '10.1–10.2' }), [1, 2], 'a range pack belongs to both units')
  eq(U.unitsOfPack({ unit: 'year-round' }), [], 'a year-round pack belongs to no unit')
  eq(U.courseUnits(manifest, 'global10r').map(u => u.label), ['10.1', '10.2', '10.3', '10.4'], 'Global offers the units it has content for')
  eq(U.courseUnits(manifest, 'us11r').map(u => u.label), ['11.1', '11.2', '11.3'], 'US offers the units it has content for (11.3A shows as 11.3)')
  ok(U.manifestForUnits(manifest, 'us11r', U.UNITS_ALL) === manifest, 'all units: the manifest is untouched')
  const culturePacks = Object.fromEntries([...(manifest.culture.packs || []), ...(manifest.culture.podium ? [manifest.culture.podium] : [])]
    .filter(p => p.file).map(p => [p.file, pub(p.file)]))
  for (const course of Object.keys(manifest.courses)) {
    const enabledFiles = m => m.courses[course].packs.filter(p => p.enabled !== false).map(p => p.file)
    const packsAll = { ...packsOf(course), ...culturePacks }
    const only = (m) => Object.fromEntries(Object.entries(packsAll).filter(([f]) => !m.courses[course].packs.some(p => p.file === f) || enabledFiles(m).includes(f)))
    const mNone = U.manifestForUnits(manifest, course, 0)
    eq(enabledFiles(mNone), [], `${course}: no units picked, no course pack plays (year-round ones too)`)
    const poolNone = buildPool(mNone, course, only(mNone), crops)
    ok(poolNone.culture.length > 0, `${course}: culture is still in the pool with no units picked`)
    const d = makeDealer(poolNone, mNone.courses[course], mNone.rules)
    let culture = 0, total = 0
    for (const gate of ['coin', 'halftime', 'extra', 'timeout', 'training', 'facility']) { const q = d.draw(gate); total++; if (q && q.culture) culture++ }
    eq(culture, total, `${course}: with no units picked, every gate asks a culture question (${culture}/${total})`)
    const first = U.courseUnits(manifest, course).slice(-1)[0].n   // the newest unit: fewest packs
    const mOne = U.manifestForUnits(manifest, course, 1 << (first - 1))
    ok(enabledFiles(mOne).length > 0 && enabledFiles(mOne).length < manifest.courses[course].packs.length, `${course}: one unit picked plays only its packs and the year-round ones`)
    ok(mOne.courses[course].packs.filter(p => p.enabled !== false).every(p => U.unitsOfPack(p).length === 0 || U.unitsOfPack(p).includes(first)), `${course}: every pack in play belongs to the picked unit or is year-round`)
  }
  ok(U.toggleUnit(U.UNITS_ALL, 2) === U.UNITS_ALL - 2 && U.unitOn(U.toggleUnit(U.UNITS_ALL, 2), 1) && !U.unitOn(U.toggleUnit(U.UNITS_ALL, 2), 2), 'a toggle turns one unit off and leaves the rest')
}

// ── no document question without its document (BK 2026-12-03 12:02) ──
{
  const NAMES = /\b(documents?\s*\d|this document|the document|passage|excerpt|this source|the source|the speaker|the author|cartoon|the map|the chart|the graph|the table|photograph|the image|the poster|according to|shown above|the speech|the letter|the article|the account|the report|announcement)\b/i
  for (const course of Object.keys(manifest.courses)) {
    const pool = buildPool(manifest, course, packsOf(course), crops)
    const shown = q => !!(q.stimulus && ((q.stimulus.text && String(q.stimulus.text).trim()) || (q.stimulus.images || []).length))
    const bad = Object.values(pool.lanes).flat().filter(q => NAMES.test(q.prompt) && !shown(q) && !/Civic Literacy Essay|enduring issues? for the same document|show it in the documents|^A document says|uses a document well/i.test(q.prompt))   // the document's words are in the question itself (Danny 12/3)
    eq(bad.map(q => q.id), [], `${course}: no question points at a document it doesn't show`)
    eq(pool.held.filter(h => ['ctx-103-09', 'ctx-104-12'].includes(h.id)).length, 0, `${course}: Will stripped Danny's two excluded items from the files (13:11); none left to hold`)
    ok(['ctx-03', 'sq-purpose-audience', 'ctx-103-09', 'ctx-104-12'].every(id => !Object.values(pool.lanes).flat().some(q => q.id === id)), `${course}: the two held items stay out`)
    const D = makeDealer(pool, manifest.courses[course], manifest.rules)
    let long = 0
    for (let i = 0; i < 400; i++) for (const g of ['coin', 'xp', 'timeout', 'halftime', 'tipoff', 'qbreak', 'setbreak', 'live', 'press', 'penalty', 'fumble', 'practice']) { const q = D.draw(g); if (q && q.size === 'long') long++ }
    eq(long, 0, `${course}: no in-game question ever carries a full document (4,800 draws)`)
  }
}

// ── basketball live play (BK 2026-12-03): real-time quarters, the big moment, the period's end ──
{
  const HR = await import('../src/game/hoopsRules.js')
  const g = HR.newHoopsGame(0)
  eq([g.clock, HR.periodSeconds(g), g.fouls], [180, 180, [0, 0]], 'live: a quarter is 3:00 of real time, no team fouls yet')
  g.clock = 7.4; eq(HR.clockText(g), ':7.4', 'live: under ten seconds the clock shows tenths')
  g.period = 4; g.clock = 20; g.score = [40, 38]; ok(HR.liveBigMoment(g), 'live: last 24 seconds of the fourth, a one-score game, is a big moment')
  g.score = [40, 30]; ok(!HR.liveBigMoment(g), 'live: a blowout is not')
  eq(HR.periodOver(g), 'final', 'live: the fourth ends a game that is not tied')
  const t = HR.newHoopsGame(0); t.period = 4; t.score = [10, 10]; eq(HR.periodOver(t), 'period', 'live: a tie after four goes to overtime')
  HR.nextPeriod(t); eq([HR.periodName(t), t.clock], ['OT', 90], 'live: overtime is 1:30')
  const h = HR.newHoopsGame(1); h.period = 2; eq(HR.periodOver(h), 'half', 'live: the second quarter ends at the half')
  h.fouls = [5, 3]; HR.nextPeriod(h); eq([h.period, h.fouls, h.clock], [3, [0, 0], 180], 'live: the third quarter clears team fouls and resets the clock')
  const src = fs.readFileSync(path.join(ROOT, 'src/game/hoops.js'), 'utf8')
  for (const k of ["c === 'a'", "c === 's'", "c === 'd'", "k === ' '", 'ArrowLeft']) ok(src.includes(k), `live: the keyboard listens for ${k}`)
  ok(!/callPlay|guardPlay|contestTap/.test(src), 'live: the old play-calling code is gone')
}

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)

