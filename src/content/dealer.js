// ============================================================
// THE DEALER — which question a gate asks.
//
// One cumulative pool (FULL-SPEC §3): every gate can draw from anything enabled,
// weighted by BK's lane weights in the manifest. Each lane is a shuffled deck, so a
// student sees the whole lane before anything repeats. The deck lives in memory
// only — it is a convenience, and a fresh page simply reshuffles.
// ============================================================
import { LANES } from '../game/ratings.js'

// Where each gate prefers to look. `only` is strict unless the lanes are empty.
// `size` (BK, 2026-09-27): 'short' is strict: an in-game gate never asks a document question,
// and draws nothing rather than a long one. 'long' is a preference: the moments where the game
// already stops (training, facilities, free agency) ask the document questions first, and fall
// back to short ones only when a lane has no long ones.
// In-game `prefer` hammers what BK named: vocabulary, skill concepts and principles (CLE for
// U.S., Enduring Issues for Global), and the exam's task words.
const HAMMER = { vocab: 2, skills: 2, reading: 2 }
const GATES = {
  coin:     { label: 'Coin toss', size: 'short', prefer: HAMMER },
  xp:       { label: 'Extra point', size: 'short', prefer: { skills: 3, vocab: 2, reading: 2 }, scoring: true },
  timeout:  { label: 'Timeout', size: 'short', prefer: HAMMER },          // volleyball's timeout
  // Football's timeout (BK 2026-10-03 23:43, approved 23:57): a comeback question, adversity or
  // perseverance, from the comeback set. An empty set falls back to the content draw above.
  comeback: { label: 'Timeout', size: 'short', prefer: HAMMER, comeback: true },
  live:     { label: 'Big moment', size: 'short', prefer: { skills: 2, vocab: 2, context: 2 } },
  halftime: { label: 'Halftime', size: 'short', prefer: HAMMER },
  // Volleyball's halftime: the break between sets (2026-10-03). Same draw, its own label.
  setbreak: { label: 'Set break', size: 'short', prefer: HAMMER },
  // Basketball's own stoppages (2026-10-31, engine pass; labels PROPOSED with the BB words).
  tipoff:   { label: 'Tip-off', size: 'short', prefer: HAMMER },
  qbreak:   { label: 'Quarter break', size: 'short', prefer: HAMMER },
  // basketball's flow questions (BK 2026-12-03 13:2x): before your free throws, and at a scoring run
  freethrow: { label: 'Free throws', size: 'short', prefer: HAMMER },
  stoprun:  { label: 'Stop the run', size: 'short', prefer: HAMMER },
  heatup:   { label: 'Heating up', size: 'short', prefer: HAMMER },
  press:    { label: 'Press conference', size: 'short', prefer: { context: 2, reading: 2 } },
  // A flag is a quick look at the officials, not a reading passage: vocabulary and
  // identification shapes only (BK, 2026-09-22: "shorter, vocab matching type or ID type").
  penalty:  { label: 'Flag on the play', size: 'short', only: ['vocab', 'skills', 'reading'] },
  fumble:   { label: 'Ball security', size: 'short', only: ['vocab', 'skills', 'reading'] },   // BK 2026-09-29 11:42
  // Practice Week film study: three quick ones between games, borrowed from the vocabulary lanes.
  practice: { label: 'Film study', size: 'short', only: ['vocab', 'reading', 'skills'] },
  // The bigger rewards ask the bigger questions: a level, a facility, a signing.
  training: { label: 'Training', size: 'long' },
  agency:   { label: 'Free agency', size: 'long' },
  // The Locker Room (BK, 2026-09-27): the first halftime question, once a game, never in the
  // playoffs. It draws from the culture deck only: the Office theme's practice items.
  locker:   { label: 'Locker room', culture: true },
  // The press conference in the regular season (BK, 2026-09-28, Plan A): a culture question
  // from the same deck as the Locker Room, so the two never repeat within a game. The playoffs
  // keep the history question ('press' above).
  podium:   { label: 'Press conference', culture: true },
}

export function makeDealer(pool, course, rules = {}, random = Math.random) {
  const decks = {}
  let last = null

  // size: 'short' | 'long' | null. Items without a size (older pools) count as short.
  const eligible = (lane, scoring, size = null) => (pool.lanes[lane] || []).filter(q =>
    !(scoring && q.answerVerified === false && !rules.unverified_in_scoring_gates) &&
    (!size || (q.size || 'short') === size))

  // ONE deck per lane, shared by every gate — a scoring gate just skips the items it
  // may not ask. (Separate decks per gate type let the same item come up twice a game.)
  function fromDeck(lane, scoring, size = null) {
    const ok = eligible(lane, scoring, size)
    if (!ok.length) return null
    const all = pool.lanes[lane]
    let deck = decks[lane] || []
    if (!deck.some(id => ok.some(q => q.id === id))) {
      deck = all.map(q => q.id)
      for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]] }
      if (deck.length > 1 && deck[deck.length - 1] === last) deck.unshift(deck.pop())
    }
    let at = deck.length - 1
    while (at >= 0 && !ok.some(q => q.id === deck[at])) at--
    const id = deck[at]
    deck.splice(at, 1)
    decks[lane] = deck
    last = id
    return ok.find(q => q.id === id)
  }

  function pickLane(weights, scoring, size = null) {
    const live = LANES.filter(l => (weights[l] || 0) > 0 && eligible(l, scoring, size).length)
    if (!live.length) return null
    const total = live.reduce((n, l) => n + weights[l], 0)
    let r = random() * total
    for (const l of live) { r -= weights[l]; if (r <= 0) return l }
    return live[live.length - 1]
  }

  // One culture question from its own shuffled deck (the Locker Room's, and the picker's fallback).
  function drawCulture() {
    const all = pool.culture || []
    if (!all.length) return null
    let deck = decks._culture || []
    if (!deck.length) {
      deck = all.map(q => q.id)
      for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]] }
    }
    const id = deck.pop(); decks._culture = deck
    return all.find(q => q.id === id)
  }

  return {
    emptyLanes: LANES.filter(l => !(pool.lanes[l] || []).length),
    size: LANES.reduce((n, l) => n + (pool.lanes[l] || []).length, 0),

    // gate: one of GATES. opts.lane forces a lane (free agency). opts.playoff marks
    // every gate as scoring — playoffs are summative.
    // True when the Locker Room has something to ask.
    hasCulture: (pool.culture || []).length > 0,
    // True when Leo's podium set is loaded (BK 2026-09-29 12:35).
    hasPodium: (pool.podium || []).length > 0,

    draw(gate, opts = {}) {
      const g = GATES[gate] || {}
      // The podium draws from its own set by result: after a win, the win questions;
      // after a loss or a tie, the loss questions (opts.after). Its own deck per result,
      // so a kid doesn't see a repeat until the set runs out. Empty set: the culture deck.
      if (gate === 'podium' && (pool.podium || []).length) {
        const after = opts.after === 'win' ? 'win' : 'loss'
        const set = pool.podium.filter(q => q.after === after)
        if (set.length) {
          const key = `_podium_${after}`
          let deck = decks[key] || []
          if (!deck.length) {
            deck = set.map(q => q.id)
            for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]] }
          }
          const id = deck.pop(); decks[key] = deck
          return set.find(q => q.id === id)
        }
      }
      if (g.comeback && (pool.comeback || []).length) {
        const all = pool.comeback
        let deck = decks._comeback || []
        if (!deck.length) {
          deck = all.map(q => q.id)
          for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]] }
        }
        const id = deck.pop(); decks._comeback = deck
        return all.find(q => q.id === id)
      }
      // The unit picker (2026-12-03): the fewer course questions a student picked, the more culture they see.
      // A full pool (30+ questions) is unchanged; an empty one is all culture.
      const size = LANES.reduce((n, l) => n + (pool.lanes[l] || []).length, 0)
      const mixIn = !g.culture && !opts.lane && !opts.playoff && (pool.culture || []).length && size < 30 && random() < (30 - size) / 30
      if (g.culture || mixIn) return drawCulture()
      const scoring = !!(g.scoring || opts.playoff)
      const base = course.weights || {}
      const tryLanes = opts.lane ? [opts.lane] : g.only
      // One pass per acceptable size: short gates try short only; long gates try long, then short.
      const sizes = g.size === 'short' ? ['short'] : g.size === 'long' ? ['long', 'short'] : [null]
      for (const size of sizes) {
        if (tryLanes) {
          const lane = pickLane(Object.fromEntries(tryLanes.map(l => [l, 1])), scoring, size)
          if (lane) return fromDeck(lane, scoring, size)
          if (opts.lane) continue            // a forced lane never borrows another lane
        }
        const weights = Object.fromEntries(LANES.map(l => [l, (base[l] ?? 1) * ((g.prefer || {})[l] || 1)]))
        const lane = pickLane(weights, scoring, size) || pickLane(Object.fromEntries(LANES.map(l => [l, 1])), scoring, size)
        if (lane) return fromDeck(lane, scoring, size)
      }
      // Nothing in the course pool fits (no units picked): a culture question, never an empty gate.
      if (!g.culture && (pool.culture || []).length) return drawCulture()
      return null
    },
  }
}

export const gateLabel = gate => (GATES[gate] || {}).label || gate
