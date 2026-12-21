// News display helpers: fallback detection, banner text, cache keys and
// Tanglish/Hinglish Roman-script transliteration. Pure functions so the
// fallback behaviour can be simulated in tests without the network.

export type NewsTopic = 'top' | 'india' | 'state' | 'gold' | 'stock' | 'petrol';

// Indic + Arabic script blocks used by the supported news languages.
// (₹, emoji and punctuation must not count as "native script".)
const INDIC_SCRIPT = /[\u0600-\u06FF\u0900-\u097F\u0980-\u09FF\u0A00-\u0A7F\u0A80-\u0AFF\u0B00-\u0B7F\u0B80-\u0BFF\u0C00-\u0C7F\u0C80-\u0CFF\u0D00-\u0D7F]/;

export const hasNativeScript = (text: string) => INDIC_SCRIPT.test(text);

const LANG_NAMES: Record<string, string> = {
  en: 'English', hi: 'Hindi', ta: 'Tamil', te: 'Telugu', ml: 'Malayalam',
  kn: 'Kannada', bn: 'Bengali', mr: 'Marathi', gu: 'Gujarati', pa: 'Punjabi',
  or: 'Odia', as: 'Assamese', ur: 'Urdu', tanglish: 'Tanglish', hinglish: 'Hinglish',
};

const topicName = (topic: NewsTopic) =>
  topic.charAt(0).toUpperCase() + topic.slice(1);

// "Tamil Gold" / "English Top", but "Tamil Nadu (Tamil)" for the state tab
// so the banner never reads "no Tamil Tamil Nadu news found".
const feedLabel = (lang: string, topic: NewsTopic, state: string) =>
  topic === 'state'
    ? `${state} (${LANG_NAMES[lang] || lang})`
    : `${LANG_NAMES[lang] || lang} ${topicName(topic)}`;

// v2: v1 entries could hold fallback stories cached under the requested
// language/topic, so they are deliberately abandoned.
export const newsCacheKey = (topic: NewsTopic, lang: string, state: string) =>
  `xpenzy-news-cache-v2-${topic}-${lang}-${state}`;

// Feed attempts in order: requested language/topic, then English same
// topic, then English Top. Deduped (e.g. English Top is a single attempt).
export const newsFallbackAttempts = (wantedLang: string, tab: NewsTopic) => {
  const attempts = [
    { lang: wantedLang, topic: tab },
    { lang: 'en', topic: tab },
    { lang: 'en', topic: 'top' as NewsTopic },
  ];
  return attempts.filter((attempt, index) =>
    attempts.findIndex((other) => other.lang === attempt.lang && other.topic === attempt.topic) === index);
};

const TOPIC_PATTERNS: Partial<Record<NewsTopic, RegExp>> = {
  gold: /(gold|silver|bullion)/i,
  stock: /(sensex|nifty|stock|shares|market|bse|nse)/i,
  petrol: /(petrol|diesel|fuel|lpg|crude)/i,
};

export type NewsServed = {
  servedLang: string;
  servedTopic: NewsTopic;
  isFallback: boolean;
  notice: string | null;
  // Cache only under the actual served language/topic key, or not at all
  // (null) when the served topic had to be inferred from headline content.
  cacheKey: string | null;
};

// Work out what was actually served. The edge function itself falls back
// (Google -> Bing English query -> English publisher RSS), so a Tamil
// request can return English headlines; script share detects that.
export const resolveNewsServed = (input: {
  requestedLang: string; // display language, e.g. 'ta' | 'tanglish' | 'en'
  requestedTopic: NewsTopic;
  fetchedLang: string; // language code sent to the edge function
  fetchedTopic: NewsTopic;
  headlines: string[];
  state: string;
}): NewsServed => {
  const { requestedLang, requestedTopic, fetchedLang, fetchedTopic, headlines, state } = input;
  const nativeShare = headlines.length
    ? headlines.filter(hasNativeScript).length / headlines.length
    : 0;
  const contentLang = fetchedLang !== 'en' && nativeShare >= 0.5 ? fetchedLang : 'en';
  const servedLang =
    requestedLang === 'tanglish' && contentLang === 'ta' ? 'tanglish'
    : requestedLang === 'hinglish' && contentLang === 'hi' ? 'hinglish'
    : contentLang;

  // Topic fallback hidden inside a same-topic response: Latin headlines for
  // a keyword tab (Gold/Stock/Petrol) with no keyword match are general
  // news, whatever topic was requested. Native headlines cannot be judged
  // this way and are trusted to match the queried topic.
  const pattern = TOPIC_PATTERNS[fetchedTopic];
  const latinHeadlines = headlines.filter((headline) => !hasNativeScript(headline));
  const topicInferred = Boolean(
    pattern && latinHeadlines.length && !latinHeadlines.some((headline) => pattern.test(headline)),
  );
  const servedTopic: NewsTopic = topicInferred ? 'top' : fetchedTopic;

  const isFallback = servedLang !== requestedLang || servedTopic !== requestedTopic;
  const translatedNote =
    servedLang === 'en' && !['en', 'tanglish', 'hinglish'].includes(requestedLang)
      ? ' (translated)'
      : '';
  const notice = isFallback
    ? `Showing ${feedLabel(servedLang, servedTopic, state)} news${translatedNote} — no ${feedLabel(requestedLang, requestedTopic, state)} news found`
    : null;

  return {
    servedLang,
    servedTopic,
    isFallback,
    notice,
    cacheKey: topicInferred ? null : newsCacheKey(servedTopic, servedLang, state),
  };
};

// --- Roman transliteration for Tanglish (Tamil) / Hinglish (Devanagari) ---
// Deterministic and offline; Latin words, numbers and ₹ pass through.

const TAMIL_VOWELS: Record<string, string> = {
  'அ': 'a', 'ஆ': 'aa', 'இ': 'i', 'ஈ': 'ee', 'உ': 'u', 'ஊ': 'oo',
  'எ': 'e', 'ஏ': 'ae', 'ஐ': 'ai', 'ஒ': 'o', 'ஓ': 'oa', 'ஔ': 'au', 'ஃ': 'h',
};
const TAMIL_CONSONANTS: Record<string, string> = {
  'க': 'k', 'ங': 'ng', 'ச': 's', 'ஞ': 'ny', 'ட': 'd', 'ண': 'n', 'த': 'th',
  'ந': 'n', 'ப': 'p', 'ம': 'm', 'ய': 'y', 'ர': 'r', 'ல': 'l', 'வ': 'v',
  'ழ': 'zh', 'ள': 'l', 'ற': 'r', 'ன': 'n', 'ஜ': 'j', 'ஷ': 'sh', 'ஸ': 's', 'ஹ': 'h',
};
const TAMIL_SIGNS: Record<string, string> = {
  'ா': 'aa', 'ி': 'i', 'ீ': 'ee', 'ு': 'u', 'ூ': 'oo', 'ெ': 'e',
  'ே': 'ae', 'ை': 'ai', 'ொ': 'o', 'ோ': 'oa', 'ௌ': 'au', '்': '',
};

const DEVANAGARI_VOWELS: Record<string, string> = {
  'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo', 'ऋ': 'ri',
  'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऑ': 'o', 'ऍ': 'e',
};
const DEVANAGARI_CONSONANTS: Record<string, string> = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'ng', 'च': 'ch', 'छ': 'chh',
  'ज': 'j', 'झ': 'jh', 'ञ': 'ny', 'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh',
  'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n', 'प': 'p',
  'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l',
  'व': 'v', 'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h',
};
const DEVANAGARI_NUKTA: Record<string, string> = {
  'क': 'q', 'ख': 'kh', 'ग': 'gh', 'ज': 'z', 'ड': 'd', 'ढ': 'dh', 'फ': 'f',
};
const DEVANAGARI_SIGNS: Record<string, string> = {
  'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri', 'े': 'e',
  'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ॅ': 'e', '्': '',
};

const transliterate = (
  text: string,
  vowels: Record<string, string>,
  consonants: Record<string, string>,
  signs: Record<string, string>,
  options: { nukta?: Record<string, string>; dropFinalSchwa?: boolean; digitZero: number },
) => {
  const chars = [...text];
  let out = '';
  for (let i = 0; i < chars.length; i += 1) {
    const char = chars[i];
    const code = char.codePointAt(0) || 0;
    if (code >= options.digitZero && code <= options.digitZero + 9) {
      out += String(code - options.digitZero);
    } else if (vowels[char] !== undefined) {
      out += vowels[char];
    } else if (consonants[char] !== undefined) {
      let stem = consonants[char];
      let next = chars[i + 1];
      if (next === '़' && options.nukta?.[char]) {
        stem = options.nukta[char];
        i += 1;
        next = chars[i + 1];
      }
      if (next !== undefined && signs[next] !== undefined) {
        out += stem + signs[next];
        i += 1;
      } else if (
        options.dropFinalSchwa
        && (next === undefined || /[\s.,;:!?()[\]{}"'|/-]/.test(next))
        && i > 0 && /[\u0900-\u097F]/.test(chars[i - 1])
      ) {
        out += stem; // word-final inherent 'a' is not pronounced in Hindi
      } else {
        out += `${stem}a`;
      }
    } else if (char === 'ं' || char === 'ँ') {
      out += 'n';
    } else if (char === 'ः') {
      out += 'h';
    } else if (signs[char] !== undefined) {
      out += signs[char];
    } else {
      out += char;
    }
  }
  return out;
};

export const romanizeHeadline = (text: string, lang: string) => {
  if (lang === 'tanglish') {
    return transliterate(text, TAMIL_VOWELS, TAMIL_CONSONANTS, TAMIL_SIGNS, { digitZero: 0x0be6 });
  }
  if (lang === 'hinglish') {
    return transliterate(text, DEVANAGARI_VOWELS, DEVANAGARI_CONSONANTS, DEVANAGARI_SIGNS, {
      nukta: DEVANAGARI_NUKTA, dropFinalSchwa: true, digitZero: 0x0966,
    });
  }
  return text;
};
