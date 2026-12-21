// Fuel price extraction from news headlines.
//
// Headlines returned for a state petrol feed regularly mention other cities
// (e.g. "Petrol ₹111.21 in Mumbai, ₹107.76 in Chennai"). Taking the first
// amount in the first story therefore shows another city's price under the
// selected state. A price is only accepted when:
//   1. the nearest city/state named around the amount is the selected state
//      (or one of its cities) — amounts tied to another place, or to no
//      place at all, are rejected;
//   2. the nearest fuel keyword (petrol/diesel) matches the requested kind;
//   3. it is not a premium-fuel price (Shell/Nayara/Power/XP95/Speed);
//   4. it is within ₹1.50 of the known indicative price for that state, so a
//      stray or premium figure can never replace the normal price.
// Otherwise the caller falls back to the indicative state table.

export type FuelKind = 'petrol' | 'diesel';
export type FuelStory = { headline: string; summary?: string };

const STATE_ALIASES: Record<string, string[]> = {
  'Tamil Nadu': ['tamil nadu', 'chennai', 'coimbatore', 'madurai', 'tiruchirappalli', 'trichy', 'salem', 'tirunelveli', 'vellore', 'erode', 'thoothukudi', 'tuticorin', 'thanjavur', 'dindigul', 'kanchipuram'],
  Delhi: ['delhi', 'new delhi'],
  Maharashtra: ['maharashtra', 'mumbai', 'pune', 'nagpur', 'nashik', 'thane', 'aurangabad'],
  'West Bengal': ['west bengal', 'kolkata', 'howrah', 'durgapur', 'siliguri', 'asansol'],
  Karnataka: ['karnataka', 'bengaluru', 'bangalore', 'mysuru', 'mysore', 'mangaluru', 'hubballi', 'belagavi'],
  Telangana: ['telangana', 'hyderabad', 'warangal', 'nizamabad'],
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

type Mention = { index: number; end: number; target: boolean };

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
        mentions.push({ index, end: index + phrase.length, target });
      }
      from = index + phrase.length;
    }
  }
  return mentions;
};

export const extractFuelPrice = (
  stories: FuelStory[],
  kind: FuelKind,
  state: string,
  fallbackPrice: number,
): number | null => {
  const targetAliases = STATE_ALIASES[state] || [state.toLowerCase()];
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
      // Normal price only: reject anything far from the known state price
      // (other-city and premium figures land here too).
      if (Math.abs(value - fallbackPrice) > 1.5) continue;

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

      // Nearest place named around the amount must be the selected state /
      // one of its cities. A clause break (comma/semicolon) between a place
      // and the amount weakens that link, so "₹111.21 in Mumbai, ₹107.76 in
      // Chennai" ties the second amount to Chennai, not Mumbai.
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
      if (!associated || !associated.target) continue;

      return value;
    }
  }
  return null;
};
