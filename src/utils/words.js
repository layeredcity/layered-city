// Words tier: the locked editorial structure (see words-contentful-spec.md).
// Contentful stores a validated `slot` per word; category, label, and order are
// all derived here in the app — code enforces the order, Contentful the vocab.

export const WORD_SLOTS = [
  // The basics
  'yes', 'no', 'please', 'thanks',
  // Coming & going
  'greeting-casual', 'greeting-morning', 'greeting-afternoon', 'greeting-evening', 'leaving',
  // Language
  'speak-english',
  // Apology & passage
  'sorry', 'excuse-attention', 'excuse-passing',
  // Numbers
  'number-one', 'number-two', 'number-three', 'number-four', 'number-five',
  // At the table
  'menu', 'enjoy-meal', 'cheers', 'delicious', 'check', 'money-surprise',
  // Out and about
  'where-is', 'ticket', 'bathroom', 'door-men', 'door-women', 'atm',
  // Shopping
  'how-much', 'card', 'cash', 'bag',
  // Deep cuts
  'deep-cut',
]

export const SLOT_CATEGORY = {
  'greeting-morning': 'coming-going', 'greeting-afternoon': 'coming-going',
  'greeting-evening': 'coming-going', 'greeting-casual': 'coming-going', 'leaving': 'coming-going',
  'please': 'basics', 'thanks': 'basics', 'yes': 'basics', 'no': 'basics',
  'speak-english': 'language',
  'sorry': 'apology-passage', 'excuse-attention': 'apology-passage', 'excuse-passing': 'apology-passage',
  'number-one': 'numbers', 'number-two': 'numbers', 'number-three': 'numbers', 'number-four': 'numbers', 'number-five': 'numbers',
  'menu': 'table', 'enjoy-meal': 'table',
  'cheers': 'table', 'delicious': 'table', 'check': 'table', 'money-surprise': 'table',
  'where-is': 'out-about', 'ticket': 'out-about', 'bathroom': 'out-about',
  'door-men': 'out-about', 'door-women': 'out-about', 'atm': 'out-about',
  'how-much': 'shopping', 'card': 'shopping', 'cash': 'shopping', 'bag': 'shopping',
  'deep-cut': 'deep-cuts',
}

// A fixed line shown on every city's word for these slots, above the city's own
// context: why the word is there, or that it's one you'll hear rather than say.
export const SLOT_NOTE = {
  'delicious': 'Say it to warmly compliment your waiter, the owner, or the chef.',
  'enjoy-meal': 'You’ll hear this from the waiter. It isn’t one you need to say.',
  'bag': 'You’ll hear this from the cashier at the checkout.',
}

// \n forces the heading's line break (rendered with white-space: pre-line).
export const CATEGORY_LABEL = {
  'coming-going':    'Coming\n& going',
  'basics':          'The\nbasics',
  'language':        'Language',
  'apology-passage': 'Apologies',
  'numbers':         'Numbers',
  'table':           'At the\ntable',
  'out-about':       'Out and about',
  'shopping':        'Shopping',
  'deep-cuts':       'Deep cuts',
}

// Category display order, derived from WORD_SLOTS (first appearance wins).
const CATEGORY_ORDER = []
for (const slot of WORD_SLOTS) {
  const c = SLOT_CATEGORY[slot]
  if (c && !CATEGORY_ORDER.includes(c)) CATEGORY_ORDER.push(c)
}
const slotIndex = Object.fromEntries(WORD_SLOTS.map((s, i) => [s, i]))

// Group a flat list of word entries into ordered categories, each sorted by the
// canonical slot order (deep cuts by deepCutOrder).
export function groupWords(words) {
  const byCat = {}
  for (const w of words) {
    const cat = SLOT_CATEGORY[w.slot]
    if (!cat) continue
    ;(byCat[cat] ||= []).push(w)
  }
  return CATEGORY_ORDER
    .filter(cat => byCat[cat]?.length)
    .map(cat => ({
      key: cat,
      label: CATEGORY_LABEL[cat],
      words: byCat[cat].sort((a, b) =>
        cat === 'deep-cuts'
          ? (a.deepCutOrder || 0) - (b.deepCutOrder || 0)
          : (slotIndex[a.slot] ?? 999) - (slotIndex[b.slot] ?? 999)
      ),
    }))
}

// The language each city's words are in (for the section blurb). Keyed by city
// name; lookup is diacritic-insensitive so "Kraków"/"Krakow" both resolve.
export const CITY_LANGUAGE = {
  Lisbon: 'Portuguese',
  Madrid: 'Spanish', Seville: 'Spanish', Barcelona: 'Catalan',
  Paris: 'French', Marseille: 'French', Brussels: 'French',
  Rome: 'Italian', Florence: 'Italian', Naples: 'Italian', Venice: 'Italian',
  Berlin: 'German', Vienna: 'German', Zurich: 'German', Munich: 'German',
  Amsterdam: 'Dutch',
  Copenhagen: 'Danish', Stockholm: 'Swedish', Oslo: 'Norwegian',
  Helsinki: 'Finnish', Reykjavík: 'Icelandic',
  Athens: 'Greek', Belgrade: 'Serbian', Prague: 'Czech',
  Kraków: 'Polish', Bucharest: 'Romanian',
  Budapest: 'Hungarian', Istanbul: 'Turkish',
  London: 'English', Dublin: 'English', Edinburgh: 'English', Manchester: 'English',
}
const _normName = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const _langByNorm = Object.fromEntries(Object.entries(CITY_LANGUAGE).map(([k, v]) => [_normName(k), v]))
export const cityLanguage = name => _langByNorm[_normName(name)] || null

// Per-section watercolor illustrations, served from public/words/. A category
// with no illustration here just shows its title (the <img> hides on 404).
export const CATEGORY_ILLUSTRATION = {
  table: '/words/at-the-table.png',
}

// The preamble is stored as markdown "- " bullets; render as a plain list.
export function preambleBullets(preamble) {
  if (!preamble) return []
  return preamble.split('\n').map(l => l.replace(/^\s*-\s*/, '').trim()).filter(Boolean)
}

// Deep cuts subtitle is a formula, not stored content.
export const deepCutsSubtitle = cityName => `Words you won’t need, but ${cityName} does`
