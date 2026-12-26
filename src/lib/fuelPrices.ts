// Fuel price extraction from news headlines.
//
// Headlines returned for a state petrol feed regularly mention other cities
// (e.g. "Petrol ₹111.21 in Mumbai, ₹107.76 in Chennai"). Taking the first
// amount in the first story therefore shows another city's price under the
// selected state. The card is labelled with one reference city per state
// (Chennai for Tamil Nadu, Mumbai for Maharashtra, …), so a price is only
// accepted when:
//   1. the nearest place named around the amount is that reference city
//      itself — another city in the same state (e.g. Coimbatore ₹108.51),
//      a state average ("Tamil Nadu petrol ₹108.51"), another state, or no
//      place at all are all rejected;
//   2. the nearest fuel keyword (petrol/diesel) matches the requested kind;
//   3. it is not a premium-fuel price (Shell/Nayara/Power/XP95/Speed);
//   4. it is within ₹0.30 of the known indicative reference-city price, so
//      a stray, average or premium figure can never replace the normal
//      price (daily revisions are normally a few paise).
// Otherwise the caller falls back to the indicative state table.

export type FuelKind = 'petrol' | 'diesel';
export type FuelStory = { headline: string; summary?: string; publishedAt?: string | null };
export type FuelPriceDetail = { price: number; publishedAt: string | null };

const STATE_ALIASES: Record<string, string[]> = {
  'Tamil Nadu': ['tamil nadu', 'chennai', 'coimbatore', 'madurai', 'tiruchirappalli', 'trichy', 'salem', 'tirunelveli', 'vellore', 'erode', 'thoothukudi', 'tuticorin', 'thanjavur', 'dindigul', 'kanchipuram'],
  Delhi: ['delhi', 'new delhi'],
  Maharashtra: ['maharashtra', 'mumbai', 'pune', 'nagpur', 'nashik', 'thane', 'aurangabad'],
  'West Bengal': ['west bengal', 'kolkata', 'howrah', 'durgapur', 'siliguri', 'asansol'],
  Karnataka: ['karnataka', 'bengaluru', 'bangalore', 'mysuru', 'mysore', 'mangaluru', 'hubballi', 'belagavi'],
  Telangana: ['telangana', 'hyderabad', 'warangal', 'nizamabad'],
};

// The one city each state's indicative price (and card label) refers to.
// Only an amount explicitly tied to this city may replace the table price.
const REFERENCE_CITY_ALIASES: Record<string, string[]> = {
  'Tamil Nadu': ['chennai'],
  Delhi: ['delhi', 'new delhi'],
  Maharashtra: ['mumbai'],
  'West Bengal': ['kolkata'],
  Karnataka: ['bengaluru', 'bangalore'],
  Telangana: ['hyderabad'],
};

// Other places whose prices must never be shown for the selected state.
const OTHER_PLACES = [
  'andhra pradesh', 'visakhapatnam', 'vizag', 'vijayawada', 'guntur', 'tirupati',
  'kerala', 'kochi', 'thiruvananthapuram', 'kozhikode', 'thrissur',
  'gujarat', 'ahmedabad', 'surat', 'vadodara', 'rajkot',
  'rajasthan', 'jaipur', 'jodhpur', 'udaipur', 'kota',
  'uttar pradesh', 'lucknow', 'kanpur', 'agra', 'varanasi', 'noida', 'ghaziabad', 'meerut', 'prayagraj',
  'madhya pradesh', 'indore', 'bhopal', 'jabalpur', 'gwalior',
  'punjab', 'ludhiana', 'amritsar', 'jalandhar', 'patiala',
  'haryana', 'gurugram', 'gurgaon', 'faridabad', 'ambala', 'karnal',
  'bihar', 'patna', 'gaya', 'muzaffarpur',
  'odisha', 'bhubaneswar', 'cuttack', 'rourkela',
  'assam', 'guwahati', 'dibrugarh', 'silchar',
  'jharkhand', 'ranchi', 'jamshedpur', 'dhanbad',
  'chhattisgarh', 'raipur', 'bhilai',
  'uttarakhand', 'dehradun', 'haridwar',
  'himachal pradesh', 'shimla', 'dharamshala',
  'jammu', 'kashmir', 'srinagar', 'ladakh', 'leh',
  'goa', 'panaji', 'vasco',
  'chandigarh', 'puducherry', 'pondicherry',
];

const PREMIUM_TERMS = /(premium|shell|nayara|power petrol|xp\s?95|xp\s?100|speed petrol|v-power)/i;

type Mention = { index: number; end: number; target: boolean; phrase: string };

const findMentions = (text: string, phrases: string[], target: boolean): Mention[] => {
  const mentions: Mention[] = [];
  for (const phrase of phrases) {
    let from = 0;
    for (;;) {
      const index = text.indexOf(phrase, from);
      if (index === -1) break;
      // Word-boundary check so e.g. "salem" does not match inside a word.
      const before = index === 0 ? ' ' : text[index - 1];
      const after = text[index + phrase.length] || ' ';
      if (!/[a-z]/.test(before) && !/[a-z]/.test(after)) {
        mentions.push({ index, end: index + phrase.length, target, phrase });
      }
      from = index + phrase.length;
    }
  }
  return mentions;
};

export const extractFuelPriceDetail = (
  stories: FuelStory[],
  kind: FuelKind,
  state: string,
  fallbackPrice: number,
): FuelPriceDetail | null => {
  const targetAliases = STATE_ALIASES[state] || [state.toLowerCase()];
  // States without a table entry fall back to the Chennai reference price,
  // so only an explicit Chennai amount may replace it there too.
  const referenceAliases = REFERENCE_CITY_ALIASES[state] || ['chennai'];
  const otherAliases = [
    ...Object.entries(STATE_ALIASES)
      .filter(([name]) => name !== state)
      .flatMap(([, aliases]) => aliases),
    ...OTHER_PLACES,
  ].filter((alias) => !targetAliases.includes(alias));

  for (const story of stories) {
    const text = `${story.headline} ${story.summary || ''}`.toLowerCase();
    if (!text.includes(kind)) continue;

    const mentions = [
      ...findMentions(text, targetAliases, true),
      ...findMentions(text, otherAliases, false),
    ].sort((a, b) => a.index - b.index);
    if (!mentions.some((m) => m.target)) continue;

    const fuelKeywords = [...text.matchAll(/\b(petrol|diesel)\b/g)]
      .map((m) => ({ kind: m[1] as FuelKind, index: m.index ?? 0 }));

    for (const match of text.matchAll(/(?:₹|rs\.?|inr)\s?(\d{2,3}(?:\.\d{1,2})?)/gi)) {
      const value = Number(match[1]);
      const index = match.index ?? 0;
      if (!(value >= 80 && value <= 130)) continue;
      // Reference-city price only: reject anything more than a small daily
      // revision away from the known indicative price (other-city, state
      // average and premium figures land here too).
      if (Math.abs(value - fallbackPrice) > 0.3) continue;

      const windowStart = Math.max(0, index - 90);
      const contextBefore = text.slice(windowStart, index);
      if (PREMIUM_TERMS.test(contextBefore.slice(-60))) continue;

      // Nearest fuel keyword must be the requested kind.
      let nearestFuel: { kind: FuelKind; distance: number } | null = null;
      for (const keyword of fuelKeywords) {
        const distance = keyword.index <= index
          ? index - keyword.index
          : keyword.index - index + 40; // following keyword is weaker evidence
        if (!nearestFuel || distance < nearestFuel.distance) {
          nearestFuel = { kind: keyword.kind, distance };
        }
      }
      if (!nearestFuel || nearestFuel.kind !== kind || nearestFuel.distance > 140) continue;

      // Nearest place named around the amount must be the reference city
      // itself. A clause break (comma/semicolon) between a place and the
      // amount weakens that link, so "₹111.21 in Mumbai, ₹107.76 in
      // Chennai" ties the second amount to Chennai, not Mumbai; likewise
      // "Coimbatore petrol ₹108.51, Chennai ₹107.76" keeps the Coimbatore
      // amount tied to Coimbatore even though Chennai is named nearby.
      const amountEnd = index + match[0].length;
      let associated: Mention | null = null;
      let bestScore = Infinity;
      for (const mention of mentions) {
        let distance: number;
        let between: string;
        if (mention.end <= index) {
          distance = index - mention.end;
          between = text.slice(mention.end, index);
        } else if (mention.index >= amountEnd) {
          distance = mention.index - amountEnd;
          between = text.slice(amountEnd, mention.index);
        } else {
          continue;
        }
        if (distance > 140) continue;
        const score = distance + (/[,;|•]/.test(between) ? 60 : 0);
        if (score < bestScore) {
          bestScore = score;
          associated = mention;
        }
      }
      if (!associated || !referenceAliases.includes(associated.phrase)) continue;

      return { price: value, publishedAt: story.publishedAt ?? null };
    }
  }
  return null;
};

export const extractFuelPrice = (
  stories: FuelStory[],
  kind: FuelKind,
  state: string,
  fallbackPrice: number,
): number | null => extractFuelPriceDetail(stories, kind, state, fallbackPrice)?.price ?? null;
