export interface AiExpenseTextDraft {
  mode: 'create_expense' | 'create_income';
  amount: number;
  category: string;
  date: string;
  paymentMode: string;
  notes: string;
}

const MONTHS: Record<string, number> = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3,
  may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7, sep: 8, sept: 8,
  september: 8, oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11,
};
const MONTH_PATTERN = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join('|');

const isoDate = (year: number, monthIndex: number, day: number): string | null => {
  if (!Number.isInteger(year) || !Number.isInteger(monthIndex) || !Number.isInteger(day)) return null;
  if (year < 1900 || year > 2100 || monthIndex < 0 || monthIndex > 11 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, monthIndex, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== monthIndex || date.getUTCDate() !== day) return null;
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
};

const localIso = (base: Date, offsetDays = 0) => {
  // Xpenzy is India-only: "today" / "yesterday" always mean the IST
  // calendar day, even if the phone/browser timezone is set elsewhere.
  // (A UTC or foreign-timezone date made "spent today" save as yesterday.)
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(base);
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const date = new Date(Date.UTC(value('year'), value('month') - 1, value('day') + offsetDays));
  return isoDate(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) || '';
};

export const localIsoDate = (now = new Date(), offsetDays = 0) => localIso(now, offsetDays);

interface DateMatch { date: string; start: number; end: number }

export const findTextDate = (text: string, now = new Date()): DateMatch | null => {
  const patterns: Array<{ regex: RegExp; parse: (match: RegExpMatchArray) => string | null }> = [
    {
      regex: /\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/,
      parse: (m) => isoDate(Number(m[1]), Number(m[2]) - 1, Number(m[3])),
    },
    {
      regex: new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?[\\s,-]+(${MONTH_PATTERN})(?:[\\s,-]+(\\d{2,4}))?\\b`, 'i'),
      parse: (m) => isoDate(m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : Number(localIso(now).slice(0, 4)), MONTHS[m[2].toLowerCase()], Number(m[1])),
    },
    {
      regex: new RegExp(`\\b(${MONTH_PATTERN})[\\s,-]+(\\d{1,2})(?:st|nd|rd|th)?(?:[\\s,-]+(\\d{2,4}))?\\b`, 'i'),
      parse: (m) => isoDate(m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : Number(localIso(now).slice(0, 4)), MONTHS[m[1].toLowerCase()], Number(m[2])),
    },
    {
      // Indian day-first numeric dates: 10/12/2026, 10-12-26.
      regex: /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/,
      parse: (m) => isoDate(m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]), Number(m[2]) - 1, Number(m[1])),
    },
  ];
  for (const { regex, parse } of patterns) {
    const match = text.match(regex);
    if (match?.index !== undefined) {
      const date = parse(match);
      if (date) return { date, start: match.index, end: match.index + match[0].length };
    }
  }
  const relative = text.match(/\b(today|yesterday|tomorrow)\b/i);
  if (relative?.index !== undefined) {
    const offset = /yesterday/i.test(relative[1]) ? -1 : /tomorrow/i.test(relative[1]) ? 1 : 0;
    return { date: localIso(now, offset), start: relative.index, end: relative.index + relative[0].length };
  }
  return null;
};

const maskSpan = (text: string, start: number, end: number) =>
  `${text.slice(0, start)}${' '.repeat(Math.max(0, end - start))}${text.slice(end)}`;

interface AmountMatch { amount: number; start: number; end: number; score: number }

const findAmount = (text: string, dateMatch: DateMatch | null): AmountMatch | null => {
  let searchable = dateMatch ? maskSpan(text, dateMatch.start, dateMatch.end) : text;
  // Times and account/card endings are not amounts.
  searchable = searchable
    .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?\b/gi, (value) => ' '.repeat(value.length))
    .replace(/\b(?:ending|ends?\s+with|last\s*(?:4|four|digits?)?|a\/c|account|card)\s*(?:no\.?|number)?\s*[:#-]?\s*(?:x{2,}|\*{2,}|•{2,})?\s*\d{2,4}\b/gi, (value) => ' '.repeat(value.length))
    .replace(/(?:x{3,}|\*{3,}|•{3,})\s*\d{2,4}\b/gi, (value) => ' '.repeat(value.length));

  const candidates: AmountMatch[] = [];
  const addCandidate = (raw: string, start: number, end: number, score: number) => {
    const amount = Number(raw.replace(/,/g, ''));
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000) return;
    candidates.push({ amount, start, end, score });
  };

  const currencyPatterns = [
    /(?:₹|rs\.?|inr|rupees?)\s*([\d,]+(?:\.\d{1,2})?)/gi,
    /([\d,]+(?:\.\d{1,2})?)\s*(?:₹|rs\.?|inr|rupees?|\/-)\b/gi,
  ];
  for (const pattern of currencyPatterns) {
    for (const match of searchable.matchAll(pattern)) {
      if (match.index === undefined) continue;
      addCandidate(match[1], match.index, match.index + match[0].length, 120);
    }
  }

  for (const match of searchable.matchAll(/(?<![\w.])([\d,]+(?:\.\d{1,2})?)(?![\w.])/g)) {
    if (match.index === undefined) continue;
    const raw = match[1];
    const digits = raw.replace(/[,.]/g, '');
    const amount = Number(raw.replace(/,/g, ''));
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000) continue;
    const before = searchable.slice(Math.max(0, match.index - 28), match.index).toLowerCase();
    const after = searchable.slice(match.index + match[0].length, match.index + match[0].length + 24).toLowerCase();
    let score = searchable.trim().split(/\s+/).length <= 14 ? 15 : 0;
    if (match.index === 0) score += 25;
    if (match.index + match[0].length >= searchable.trimEnd().length) score += 35;
    if (/\.\d{2}$/.test(raw)) score += 20;
    if (raw.includes(',')) score += 12;
    if (/\b(?:paid|pay|spent|spend|bought|buy|purchased|purchase|sent|transfer(?:red)?|amount|total|for|to|of)\s*$/.test(before)) score += 35;
    if (/^\s*(?:for|to|at|via|using|on|today|yesterday|tomorrow|cash|upi|card|gpay|phonepe|bhim|paytm)\b/.test(after)) score += 18;
    if (/^\s*(?:kg|g|gm|grams?|l|litres?|liters?|ml|pcs?|pieces?|packs?|items?|nos?|%)\b/.test(after)) score -= 90;
    if (/\b(?:txn|transaction|order|ref|reference|id|phone|mobile|otp|pin)\s*(?:id|no\.?|number)?\s*[:#-]?\s*$/.test(before)) score -= 120;
    if (digits.length >= 8 && !raw.includes(',')) score -= 120; // transaction / phone-like
    if (/^(?:19|20)\d{2}$/.test(raw) && !raw.includes('.')) score -= 100; // bare year
    if (amount < 1) score -= 50;
    candidates.push({ amount, start: match.index, end: match.index + match[0].length, score });
  }

  return candidates.sort((a, b) => b.score - a.score || b.amount - a.amount)[0] || null;
};

const CATEGORY_MAP: Array<[RegExp, string]> = [
  // Specific subcategory first: a bus ticket is Transport > Bus, never
  // Fuel; dinner/tea are Restaurant/Tea, never Groceries. Values are
  // full taxonomy values so resolveCategory cannot fall back to the
  // main category's preferred/first subcategory.
  [/\b(?:bus\s*ticket|bus|ksrtc|tnstc|bmtc)\b/i, 'Transport & Vehicle › Bus'],
  [/\bmetro\b/i, 'Transport & Vehicle › Metro'],
  [/\b(?:local\s+train|train\s*ticket|train)\b/i, 'Transport & Vehicle › Local Train'],
  [/\bauto(?:\s*rickshaw)?\b/i, 'Transport & Vehicle › Auto'],
  [/\b(?:uber|ola|rapido|taxi|cab)\b/i, 'Transport & Vehicle › Cab'],
  [/\bflight\b/i, 'Travel & Stay › Flight'],
  [/\b(?:petrol|diesel|fuel)\b/i, 'Transport & Vehicle › Fuel'],
  [/\btea\b/i, 'Food & Groceries › Tea'],
  [/\bcoffee\b/i, 'Food & Groceries › Coffee'],
  [/\b(?:swiggy|zomato|food\s*delivery)\b/i, 'Food & Groceries › Food Delivery'],
  // Broad nearest-subcategory rules: an unknown item name returned by
  // AI must land in its nearest real subcategory, never Other &
  // Emergency. Other is only for truly unknown items.
  [/\b(?:plumber|plumbing|electrician|carpenter|painter|painting|mason|pest\s*control|deep\s*cleaning|sofa\s*cleaning|bathroom\s*cleaning|kitchen\s*cleaning|ac\s*service|fridge\s*repair|washing\s*machine\s*repair|tv\s*repair|ro\s*service|geyser\s*service|chimney\s*service|locksmith|key\s*making|home\s*repair|repair\s*work)\b/i, 'Home Services & Repairs › Deep Cleaning'],
  [/\b(?:maid|house\s*help|domestic\s*help)\b/i, 'Home & Housing › Maid'],
  [/\bcook\b/i, 'Home & Housing › Cook'],
  [/\b(?:bucket|mug|stool|ladder|hanger|clothes\s*stand|drying\s*stand|storage\s*bin|basket|mirror|lock|padlock|bulb|tube\s*light|led\s*light|switch\s*board|extension\s*board|wire|cable\s*tie|tape|glue|scissors|needle|thread|battery\s*cells?|aa\s*battery|aaa\s*battery|torch|umbrella|raincoat|household\s*items?|home\s*items?)\b/i, 'Shopping › Household Items'],
  [/\b(?:tap|shower|pipe|faucet|flush|sanitary|bathroom\s*fittings?)\b/i, 'Home & Housing › Plumbing'],
  [/\b(?:haircut|hair\s*cut|salon|barber)\b/i, 'Personal Care & Beauty › Haircut'],
  [/\b(?:shaving|razor|shave|trimmer)\b/i, 'Personal Care & Beauty › Shaving'],
  [/\b(?:soap|shampoo|conditioner|toothpaste|toothbrush|body\s*wash|face\s*wash|handwash|hand\s*wash)\b/i, 'Personal Care & Beauty › Soap/Shampoo'],
  [/\b(?:perfume|deodorant|deo|body\s*spray)\b/i, 'Personal Care & Beauty › Perfume'],
  [/\b(?:sunscreen|moisturiser|moisturizer|lotion|skincare|skin\s*care|lip\s*balm|makeup|lipstick|foundation|kajal|eyeliner|nail\s*polish)\b/i, 'Personal Care & Beauty › Skincare'],
  [/\b(?:laundry|dry\s*cleaning|ironing|tailor|stitching|alteration)\b/i, 'Personal Care & Beauty › Laundry'],
  [/\b(?:paracetamol|dolo|crocin|cough\s*syrup|tablet|tablets|capsule|ointment|bandage|band\s*aid|thermometer|ors|vitamin|supplement\s*tablet)\b/i, 'Health & Medical › Medicine'],
  [/\b(?:dental|dentist|tooth)\b/i, 'Health & Medical › Dental'],
  [/\b(?:eye\s*check|eye\s*test|optical|spectacles|eyeglasses|contact\s*lens)\b/i, 'Health & Medical › Eye Check'],
  [/\b(?:lab\s*test|blood\s*test|scan|x\s*ray|xray|mri|ct\s*scan|ultrasound)\b/i, 'Health & Medical › Lab Test'],
  [/\b(?:doctor|clinic|consultation)\b/i, 'Health & Medical › Doctor Visit'],
  [/\b(?:charger|charging\s*cable|usb\s*cable|data\s*cable|adapter|power\s*bank)\b/i, 'Shopping › Charger/Cable'],
  [/\b(?:headphones?|earbuds?|earphones?|airpods|neckband|speaker|bluetooth\s*speaker)\b/i, 'Shopping › Headphones'],
  [/\b(?:mobile\s*phone|smartphone|iphone|android\s*phone)\b/i, 'Shopping › Mobile Phone'],
  [/\b(?:laptop|macbook|notebook\s*computer)\b/i, 'Shopping › Laptop'],
  [/\b(?:watch|smartwatch|smart\s*watch)\b/i, 'Shopping › Watch'],
  [/\b(?:bag|backpack|handbag|wallet|purse|suitcase|trolley\s*bag)\b/i, 'Shopping › Bag'],
  [/\b(?:saree|sari|shirt|t\s*shirt|tshirt|pant|pants|jeans|kurta|kurti|churidar|leggings|shorts|innerwear|underwear|vest|nighty|frock|gown)\b/i, 'Shopping › Clothes'],
  [/\b(?:slippers?|sandals?|sneakers?|sports\s*shoes|formal\s*shoes|footwear|chappal)\b/i, 'Shopping › Shoes'],
  [/\b(?:jewellery|jewelry|gold\s*chain|silver\s*chain|earrings?|bangles?|necklace|anklet)\b/i, 'Shopping › Jewellery'],
  [/\b(?:chicken|mutton|meat|beef|pork)\b/i, 'Food & Groceries › Meat'],
  [/\b(?:fish|prawns?|crab|seafood)\b/i, 'Food & Groceries › Fish'],
  [/\b(?:cooking\s*oil|sunflower\s*oil|groundnut\s*oil|ghee|butter|cheese)\b/i, 'Food & Groceries › Oil/Ghee'],
  [/\b(?:spices?|masala|turmeric|chilli\s*powder|pepper|salt|sugar|jaggery)\b/i, 'Food & Groceries › Spices'],
  [/\b(?:biscuits?|cookies?|cake|bakery|bun|puffs?)\b/i, 'Food & Groceries › Bakery'],
  [/\b(?:sweets?|laddu|jalebi|mithai|chocolate|chocolates)\b/i, 'Food & Groceries › Sweets'],
  [/\bice\s*cream\b/i, 'Food & Groceries › Ice Cream'],
  [/\b(?:juice|soft\s*drink|soda|cola|pepsi|coke|sprite|fanta|maaza|frooti)\b/i, 'Food & Groceries › Juice'],
  [/\b(?:lpg|gas\s*cylinder|cooking\s*gas|indane|bharat\s*gas|hp\s*gas)\b/i, 'Utilities & Bills › LPG Cylinder'],
  [/\b(?:wifi|wi\s*fi|broadband|fibernet|internet\s*bill|act\s*fibernet|jiofiber|airtel\s*xstream)\b/i, 'Utilities & Bills › Internet Wi-Fi'],
  [/\b(?:dth|tata\s*play|dish\s*tv|sun\s*direct|cable\s*tv)\b/i, 'Utilities & Bills › DTH'],
  [/\b(?:water\s*can|drinking\s*water|water\s*bill|metro\s*water)\b/i, 'Utilities & Bills › Water'],
  [/\b(?:parking|toll|fastag)\b/i, 'Transport & Vehicle › Parking'],
  [/\b(?:helmet|bike\s*accessories|car\s*accessories|seat\s*cover|mobile\s*holder)\b/i, 'Transport & Vehicle › Helmet'],
  [/\b(?:tyre|tire|puncture|wheel\s*alignment)\b/i, 'Transport & Vehicle › Tyres'],
  [/\b(?:bike\s*service|two\s*wheeler\s*service|scooter\s*service)\b/i, 'Transport & Vehicle › Bike Service'],
  [/\b(?:car\s*service|car\s*wash|bike\s*wash|vehicle\s*wash)\b/i, 'Transport & Vehicle › Car Service'],
  [/\b(?:notebook|notebooks|pen|pencil|eraser|sharpener|stationery|geometry\s*box|school\s*bag)\b/i, 'Education & Learning › Stationery'],
  [/\b(?:exam\s*fee|exam\s*fees|application\s*fee|admission\s*fee)\b/i, 'Education & Learning › Exam Fees'],
  [/\b(?:online\s*course|udemy|coursera|skill\s*course|certification)\b/i, 'Education & Learning › Online Course'],
  [/\b(?:diaper|diapers|baby\s*food|baby\s*clothes|baby\s*care|feeding\s*bottle)\b/i, 'Children & Baby › Diapers'],
  [/\b(?:toys?|toy\s*car|teddy|doll|lego)\b/i, 'Children & Baby › Toys'],
  [/\b(?:dog\s*food|cat\s*food|pet\s*food|pedigree|whiskas)\b/i, 'Pets & Animals › Pet Food'],
  [/\b(?:vet|veterinary|pet\s*grooming|aquarium|fish\s*food|bird\s*food|cattle\s*feed)\b/i, 'Pets & Animals › Vet Doctor'],
  [/\b(?:movie\s*ticket|cinema|pvr|inox)\b/i, 'Entertainment & Fun › Movies'],
  [/\b(?:game|gaming|playstation|xbox|steam)\b/i, 'Entertainment & Fun › Games'],
  [/\b(?:hotel\s*booking|room\s*booking|resort|homestay|oyo|airbnb)\b/i, 'Travel & Stay › Hotel'],
  [/\b(?:passport|visa)\b/i, 'Travel & Stay › Passport'],
  [/\b(?:luggage|travel\s*bag)\b/i, 'Travel & Stay › Luggage'],
  [/\b(?:flowers?|bouquet|garland)\b/i, 'Festivals, Events & Gifts › Flowers'],
  [/\b(?:diwali|deepavali|pongal|christmas|new\s*year|ramadan|eid|onam|holi|raksha\s*bandhan|festival\s*shopping)\b/i, 'Festivals, Events & Gifts › Diwali'],
  [/\b(?:temple|church|mosque|donation|charity|pooja|prasadam|hundi)\b/i, 'Religion & Giving › Temple Donation'],
  [/\b(?:courier|parcel|speed\s*post|printing|printout|xerox|photocopy|lamination)\b/i, 'Work & Career › Courier'],
  [/\b(?:term\s*insurance|term\s*plan)\b/i, 'Insurance & Protection › Term Insurance'],
  [/\b(?:health\s*insurance|mediclaim|star\s*health)\b/i, 'Insurance & Protection › Health Insurance'],
  [/\b(?:vehicle\s*insurance|car\s*insurance|bike\s*insurance|motor\s*insurance)\b/i, 'Insurance & Protection › Vehicle Insurance'],
  [/\b(?:credit\s*card\s*bill|card\s*bill|credit\s*card\s*payment)\b/i, 'Loans, EMI & Credit › Credit Card Bill'],
  [/\b(?:challan|traffic\s*fine|fine|penalty)\b/i, 'Taxes, Fees & Government › Challan'],
  [/\b(?:property\s*tax|house\s*tax)\b/i, 'Taxes, Fees & Government › Property Tax'],
  [/\bgst\b/i, 'Taxes, Fees & Government › GST'],
  [/\b(?:protein|whey|creatine|supplements?)\b/i, 'Fitness & Sports › Protein/Supplements'],
  [/\b(?:cricket\s*bat|cricket|football|badminton|shuttlecock|sports\s*equipment|dumbbell|yoga\s*block)\b/i, 'Fitness & Sports › Sports Equipment'],
  [/\b(?:restaurant|hotel|lunch|dinner|breakfast|biryani|biriyani|omelette|omlet|tiffin|canteen|eating\s*out)\b/i, 'Food & Groceries › Restaurant'],
  // Specific food items before generic Groceries: "spent vegetables 90"
  // is Vegetables, never the Groceries list.
  [/\b(?:vegetables?|veggies?|broccoli|cauliflower|tomatoes?|potatoes?|onions?|carrots?|spinach|brinjal|okra|beans|cabbage)\b/i, 'Food & Groceries › Vegetables'],
  [/\b(?:fruits?|banana|apple|mango|orange|grapes?|papaya|watermelon|pineapple)\b/i, 'Food & Groceries › Fruits'],
  [/\bcurd\b|\bpaneer\b/i, 'Food & Groceries › Curd/Paneer'],
  [/\bmilk\b/i, 'Food & Groceries › Milk'],
  [/\beggs?\b/i, 'Food & Groceries › Eggs'],
  [/\brice\b/i, 'Food & Groceries › Rice'],
  [/\batta\b/i, 'Food & Groceries › Atta'],
  [/\b(?:dal|pulses?|lentils?)\b/i, 'Food & Groceries › Dal/Pulses'],
  [/\bsnacks?\b/i, 'Food & Groceries › Snacks'],
  [/\b(?:zepto(?:now)?|blinkit|instamart|bigbasket|jiomart|dmart|supermarket|grocer(?:y|ies)|bread)\b/i, 'Food & Groceries › Groceries'],
  [/\bfood\b/i, 'Food & Groceries › Restaurant'],
  [/\b(?:spotify|netflix|prime video|hotstar|youtube premium)\b/i, 'Entertainment & Fun › OTT Streaming'],
  [/\b(?:entertainment|movie)\b/i, 'Entertainment & Fun › Movies'],
  // Home items not in the subcategory list by name (floor mat, rug,
  // curtain) belong to Home Decor — never Other & Emergency. The icon
  // already matched by title; the category must match too.
  [/\b(?:floor\s*mat|door\s*mat|doormat|bath\s*mat|yoga\s*mat|rug|carpet|curtains?|bed\s*sheets?|bedsheets?|pillows?|blankets?|home\s*decor|decor|wall\s*clock|lamps?|cushions?|table\s*cloth|towels?)\b/i, 'Home & Housing › Home Decor'],
  [/\b(?:furniture|sofa|wardrobe|dining\s*table|study\s*table|chairs?|cot|bed\s*frame|bookshelf|cupboard)\b/i, 'Home & Housing › Furniture'],
  [/\b(?:appliances?|fridge|refrigerator|washing\s*machine|microwave|mixer|grinder|ceiling\s*fan|air\s*conditioner|water\s*purifier|geyser|iron\s*box)\b/i, 'Home & Housing › Appliances'],
  [/\b(?:kitchen\s*setup|utensils?|cooker|pressure\s*cooker|frying\s*pan|tawa|kadai|plates?|glasses?|cups?|bottles?|storage\s*box|containers?)\b/i, 'Home & Housing › Kitchen Setup'],
  [/\b(?:cleaning\s*supplies|cleaning\s*duster|duster|cleaning\s*cloth|microfibre|microfiber|sponge|scrub(?:ber)?|detergent|washing\s*powder|floor\s*cleaner|toilet\s*cleaner|bathroom\s*cleaner|kitchen\s*cleaner|glass\s*cleaner|phenyl|harpic|lizol|colin|vim|surf|tide|ariel|bleach|dishwash|mop|broom|wiper|dustbin|garbage\s*bags?|trash\s*bags?|tissue\s*paper|paper\s*towels?|napkins?|air\s*freshener|room\s*freshener|mosquito\s*(?:coil|liquid|repellent)|hit|mortein|good\s*knight)\b/i, 'Home & Housing › Cleaning Supplies'],

  [/\b(?:amazon|flipkart|myntra|ajio|shopping|clothes?|dress|shoes?)\b/i, 'Shopping › Clothes'],
  [/\b(?:recharge|mobile|jio|airtel|vodafone|vi)\b/i, 'Utilities & Bills › Mobile Recharge'],
  [/\b(?:electricity|electric|current bill)\b/i, 'Utilities & Bills › Electricity'],
  [/\b(?:water bill|gas bill|broadband|wifi|internet|bills?)\b/i, 'Utilities & Bills › Electricity'],
  [/\b(?:medicine|medical|pharmacy)\b/i, 'Health & Medical › Medicine'],
  [/\b(?:hospital|doctor|health)\b/i, 'Health & Medical › Medicine'],
  [/\b(?:school|college|course|tuition|books?|education)\b/i, 'Education & Learning › School Fees'],
  [/\brent\b/i, 'Home & Housing › Rent'],
  [/\bgym\b/i, 'Fitness & Sports › Gym'],
  [/\binsurance\b/i, 'Insurance & Protection › Health Insurance'],
  [/\b(?:emi|loan)\b/i, 'Loans, EMI & Credit › Personal Loan EMI'],
  [/\btax\b/i, 'Taxes, Fees & Government › Income Tax'],
  [/\bgift\b/i, 'Festivals, Events & Gifts › Gift'],
  [/\btravel\b/i, 'Travel & Stay › Holiday Package'],
];

export const inferExpenseCategory = (text: string, fallback = '') =>
  CATEGORY_MAP.find(([pattern]) => pattern.test(text))?.[1] || fallback;

/**
 * Server AI often returns a generic category ("Transport", "Food").
 * Resolving that alone picks Fuel/Groceries. When the user's words name
 * a specific subcategory (bus ticket, dinner, tea), that wins; a
 * specific AI category (already containing ›) is kept as-is.
 */
export const mapAiExpenseCategory = (category: string, text: string): string => {
  const raw = (category || '').trim();
  const inferred = inferExpenseCategory(text) || inferExpenseCategory(raw);
  if (raw.includes('›')) {
    // A generic subcategory from the server (Groceries) must not hide a
    // specific item the user named (vegetables) in the same main. An
    // Other & Emergency bucket must never hide a known item either:
    // "Home Floor Mat" saved as Other & Emergency while only its icon
    // was right — the named home item wins as Home Decor.
    const [main, sub] = raw.split('›').map((part) => part.trim());
    if (inferred && inferred !== raw && (main.toLowerCase() === 'other & emergency'
      || (inferred.startsWith(`${main} ›`)
        && ['groceries', 'grocery', 'other', 'general', 'miscellaneous'].includes((sub || '').toLowerCase())))) {
      return inferred;
    }
    return raw;
  }
  // Main-category-only replies ("Food & Groceries") are generic too:
  // resolving them alone picks the first subcategory (Groceries). An
  // unknown item name returned as the category ("Home Floor Mat") is
  // not a taxonomy category at all — resolving it falls back to
  // Other & Emergency, so the item the user named wins instead.
  if (inferred) return inferred;
  return raw || 'Other';
};

export const detectPaymentMode = (text: string): string => {
  if (/\bcash\b/i.test(text)) return 'Cash';
  if (/\b(?:credit card|debit card|card)\b/i.test(text)) return 'Card';
  if (/\bnet\s*banking\b/i.test(text)) return 'Net Banking';
  if (/\b(?:bank transfer|neft|imps|rtgs)\b/i.test(text)) return 'Bank Transfer';
  return 'UPI'; // UPI / GPay / PhonePe / BHIM / Paytm and the app default.
};

const titleCase = (value: string) => value
  .replace(/\b\w/g, (letter) => letter.toUpperCase())
  .replace(/\b(?:Upi|Gpay|Phonepe|Bhim|Icici|Hdfc|Sbi|Atm|Emi)\b/g, (word) => word.toUpperCase() === 'GPAY' ? 'GPay' : word.toUpperCase() === 'PHONEPE' ? 'PhonePe' : word.toUpperCase());

const cleanItem = (text: string, amount: AmountMatch, dateMatch: DateMatch | null) => {
  let item = maskSpan(text, amount.start, amount.end);
  if (dateMatch) item = maskSpan(item, dateMatch.start, dateMatch.end);
  item = item
    .replace(/\b(?:txn|transaction|order|ref|reference)\s*(?:id|no\.?|number)?\s*[:#-]?\s*[\w-]{4,}\b/gi, ' ')
    .replace(/\bamount\b/gi, ' ')
    .replace(/\b(?:please|add|record|log|save|enter|create|expense|spent|spend|paid|pay|bought|buy|purchased|purchase|sent|send|transferred|transfer|for|to|at|via|using|through|on|today|yesterday|tomorrow)\b/gi, ' ')
    .replace(/\b(?:gpay|google pay|phonepe|bhim|paytm|amazon pay|upi|cash|credit card|debit card|card|bank transfer|net banking|neft|imps|rtgs)\b/gi, ' ')
    .replace(/\b(?:ending|ends with|last digits?|account|a\/c)\b[^a-z]*\d{0,4}\b/gi, ' ')
    .replace(/(?:x{2,}|\*{2,}|•{2,})\s*\d{2,4}\b/gi, ' ')
    .replace(/\b(?:icici|hdfc|sbi|axis|kotak|pnb|canara|indian bank|bank of baroda|bob)\s*(?:bank)?\b/gi, ' ')
    .replace(/[₹|•·:;,()[\]{}_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
  return titleCase(item);
};

const EXCLUDED = /\b(?:budget|savings?|investment|goal|target|balance|income|salary|received|credited|refund|got\s+paid|was\s+paid|edit|delete|change|update|remove|correct|reminder|due date|price|rate|limit|how much|total spent|spending total)\b/i;
const QUESTION = /^(?:how|what|why|when|which|where|who|show|list|tell|give|check)\b/i;
const SPEND_VERB = /\b(?:spent|spend|paid|pay|bought|buy|purchased|purchase|sent|send|transferred|transfer)\b/i;
const ACTION = /\b(?:add|record|log|save|enter|create)\b/i;

export const parseExpenseTextStatement = (text: string, now = new Date()): AiExpenseTextDraft | null => {
  const trimmed = text.trim().replace(/\s+/g, ' ');
  if (!trimmed || trimmed.length > 240) return null;
  const words = trimmed.split(/\s+/).filter(Boolean);
  const explicit = ACTION.test(trimmed) || SPEND_VERB.test(trimmed);
  if (QUESTION.test(trimmed)) return null;
  if (trimmed.includes('?') && !explicit) return null;
  if (EXCLUDED.test(trimmed)) return null;
  // A short item + amount statement is an expense even without a verb or
  // currency word: "Zepto 254", "254 Zepto", "GPay Zepto 254".
  if (!explicit && words.length > 14) return null;

  const dateMatch = findTextDate(trimmed, now);
  const amountMatch = findAmount(trimmed, dateMatch);
  if (!amountMatch) return null;
  const item = cleanItem(trimmed, amountMatch, dateMatch);
  if (!item && !explicit) return null;
  if (!explicit && amountMatch.score < 10) return null;

  const category = inferExpenseCategory(`${item} ${trimmed}`, item || 'Other');
  return {
    mode: 'create_expense',
    amount: amountMatch.amount,
    category,
    date: dateMatch?.date || localIso(now),
    paymentMode: detectPaymentMode(trimmed),
    notes: (item || category).slice(0, 500),
  };
};

export const isExpenseTextStatement = (text: string) => parseExpenseTextStatement(text) !== null;

const INCOME_SIGNAL = /\b(?:received|credited|salary|income|earned|earnings|got\s+paid|was\s+paid|refund(?:ed)?|cashback|dividend|bonus)\b/i;
const INCOME_EXCLUDED = /\b(?:budget|savings?\s+goal|investment\s+goal|target|balance|edit|delete|change|update|remove|correct|reminder|how much|total)\b/i;

const inferIncomeCategory = (text: string): string => {
  if (/\bsalary\b/i.test(text)) return 'Salary';
  if (/\b(?:freelance|freelancing|client payment)\b/i.test(text)) return 'Freelance';
  if (/\bgift\b/i.test(text)) return 'Gift';
  if (/\b(?:dividend|interest|investment|mutual fund|stocks?|shares?)\b/i.test(text)) return 'Investment';
  if (/\b(?:business|sales|shop)\b/i.test(text)) return 'Business';
  return 'Custom';
};

// Income twin of parseExpenseTextStatement, sharing the same amount
// scoring (quantity numbers like "2 kg" never win), local date, and
// payment-mode detection, so offline income gets the same Review card
// as online instead of a silent first-number direct save.
export const parseIncomeTextStatement = (text: string, now = new Date()): AiExpenseTextDraft | null => {
  const trimmed = text.trim().replace(/\s+/g, ' ');
  if (!trimmed || trimmed.length > 240) return null;
  if (QUESTION.test(trimmed) || INCOME_EXCLUDED.test(trimmed)) return null;
  if (!INCOME_SIGNAL.test(trimmed)) return null;
  // A spend verb means it is an expense (or ambiguous); "got paid" /
  // "was paid" are the income exceptions.
  if (SPEND_VERB.test(trimmed) && !/\b(?:got|was)\s+paid\b/i.test(trimmed)) return null;

  const dateMatch = findTextDate(trimmed, now);
  const amountMatch = findAmount(trimmed, dateMatch);
  if (!amountMatch) return null;

  const category = inferIncomeCategory(trimmed);
  const item = cleanItem(trimmed, amountMatch, dateMatch)
    .replace(/\b(?:Received|Credited|Earned|Earnings|Income|Got|Was|From)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const paymentMentioned = /\b(?:cash|upi|gpay|google pay|phonepe|bhim|paytm|card|bank transfer|net banking|neft|imps|rtgs)\b/i.test(trimmed);
  return {
    mode: 'create_income',
    amount: amountMatch.amount,
    category,
    date: dateMatch?.date || localIso(now),
    // Salary / credited money lands in a bank unless the user said how.
    paymentMode: !paymentMentioned && /\b(?:salary|credited)\b/i.test(trimmed)
      ? 'Bank Transfer'
      : detectPaymentMode(trimmed),
    notes: (item || (category === 'Custom' ? 'Income' : category)).slice(0, 500),
  };
};

export const isIncomeTextStatement = (text: string) => parseIncomeTextStatement(text) !== null;

const plainField = (content: string, labels: string[]) => {
  for (const label of labels) {
    const pattern = new RegExp(
      `(?:^|[\\n|;])\\s*(?:[-*•]\\s*)?\\*{0,2}${label}\\*{0,2}\\s*(?:[:=\\-])\\s*\\*{0,2}([^\\n|;]+?)\\*{0,2}(?=\\s*(?:\\n|\\||;|$|\\b(?:amount|date|category|payment(?: method| mode)?|description|merchant|notes?)\\b\\s*[:=\\-]))`,
      'im',
    );
    const match = content.match(pattern);
    if (match?.[1]?.trim()) return match[1].trim().replace(/\*+$/g, '').trim();
  }
  return '';
};

// Safety net for an AI reply that describes the entry in text instead of
// returning the structured action. Accepts list, inline, and table formats,
// with or without a category / confirmation sentence.
export const parsePlainTextConfirmation = (
  content: string,
  userText: string,
  now = new Date(),
): AiExpenseTextDraft | null => {
  const amountText = plainField(content, ['Amount', 'Total']);
  const description = plainField(content, ['Description', 'Merchant', 'Payee', 'Item', 'Notes', 'Note']);
  const categoryText = plainField(content, ['Category']);
  const dateText = plainField(content, ['Date']);
  const paymentText = plainField(content, ['Payment method', 'Payment mode', 'Payment']);
  const hasConfirmWording = /(?:would you like me to|shall i|please confirm|confirm if|record this|add this|save this|is this correct)/i.test(content);
  const structuredFields = [amountText, description, categoryText, dateText, paymentText].filter(Boolean).length;
  if (!amountText || (!hasConfirmWording && structuredFields < 3)) return null;

  const amount = Number(amountText.replace(/,/g, '').match(/[\d]+(?:\.\d{1,2})?/)?.[0] || 0);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000) return null;
  const local = parseExpenseTextStatement(userText, now);
  const notes = (description || local?.notes || userText).slice(0, 500);
  const category = mapAiExpenseCategory(categoryText || local?.category || '', `${notes} ${userText}`).slice(0, 100);
  const date = findTextDate(dateText, now)?.date || local?.date || localIso(now);
  const isIncome = /\b(?:income|salary|received|credited)\b/i.test(`${content} ${userText}`)
    && !/\bexpense\b/i.test(content);
  return {
    mode: isIncome ? 'create_income' : 'create_expense',
    amount,
    category,
    date,
    paymentMode: detectPaymentMode(paymentText || userText),
    notes,
  };
};

export interface SavedAiEntry {
  label: string;
  category?: string;
  amount?: number;
  date?: string;
  account?: string;
  location: string;
  sourceText?: string;
}

export interface AiChatMessageLike { role: 'user' | 'assistant'; content: string }

const savedEntryKey = (entry: SavedAiEntry) => [
  entry.location,
  (entry.label || '').toLowerCase(),
  (entry.category || '').toLowerCase(),
  entry.amount ?? '',
  entry.date || '',
  (entry.account || '').toLowerCase(),
].join('|');

export const dedupeSavedAiEntries = (entries: SavedAiEntry[]): SavedAiEntry[] => {
  const byKey = new Map<string, SavedAiEntry>();
  entries.forEach((entry) => {
    if (!entry?.label) return;
    const key = savedEntryKey(entry);
    const existing = byKey.get(key);
    // Keep the richer record (session records carry the user's own words,
    // e.g. "Bus Ticket", where history only says category "Travel").
    if (!existing || (entry.sourceText && !existing.sourceText)) byKey.set(key, entry);
  });
  return [...byKey.values()];
};

const cleanSavedLabel = (value: string) => value
  .replace(/\*\*/g, '')
  .replace(/\s+/g, ' ')
  .trim()
  .replace(/[.:]+$/, '');

const labelFromSourceText = (text?: string) => {
  if (!text) return '';
  const parsed = parseExpenseTextStatement(text) ?? parseIncomeTextStatement(text);
  return cleanSavedLabel(parsed?.notes || '');
};

/**
 * Every entry this chat has actually saved, recovered from history.
 * The old "where saved?" check only looked at the LAST assistant
 * message, so after Bus + Dinner saves (or any later reply) it fell
 * through to the AI, which wrongly said nothing was saved. Labels come
 * from the user's own preceding words ("Bus ticket 20 spent today")
 * so "bus/dinner entries" can be matched, not just categories.
 */
export const extractSavedAiEntries = (messages: AiChatMessageLike[]): SavedAiEntry[] => {
  const entries: SavedAiEntry[] = [];
  let lastUserText = '';
  let lastDescription = '';
  messages.forEach((message) => {
    const content = message.content || '';
    if (message.role === 'user') {
      if (!/where|already saved|did you save/i.test(content)) lastUserText = content;
      return;
    }
    const description = content.match(/(?:Description|Merchant|Item|Notes?)\*{0,2}\s*[:=]\s*\*{0,2}([^\n|]+)/i)?.[1];
    if (description) lastDescription = cleanSavedLabel(description);
    // Screenshot draft success: "**Saved expense transaction**" + fields.
    const draft = content.match(/\*\*Saved (expense|income|savings|investment) transaction\*\*/i);
    if (draft) {
      const field = (label: string) => content.match(new RegExp(`- \\*\\*${label}:\\*\\*\\s*([^\\n]+)`, 'i'))?.[1]?.trim();
      const amount = Number((field('Amount') || '').replace(/[^0-9.]/g, ''));
      const rawDate = field('Date') || '';
      const parsedDate = Number.isNaN(Date.parse(rawDate)) ? '' : new Date(rawDate).toISOString().slice(0, 10);
      entries.push({
        label: cleanSavedLabel(field('Description') || field('Category') || draft[1]),
        category: field('Category'),
        amount: amount > 0 ? amount : undefined,
        date: parsedDate || rawDate || undefined,
        account: field('Account'),
        location: draft[1].toLowerCase() === 'income' ? 'Income' : draft[1].toLowerCase() === 'savings' ? 'Savings' : draft[1].toLowerCase() === 'investment' ? 'Investments' : 'Expenses',
        sourceText: lastUserText || undefined,
      });
      return;
    }
    // "It is saved in Expenses. Saved expense ..." repeats an earlier
    // success message; the original is already recorded above.
    const body = content.replace(/^It is saved in [A-Za-z ]+\.\s*/i, '');
    const saved = body.match(/^Saved (expense|income|savings deposit|investment contribution)(?: \(([^)]+)\))?(?: for ([^.]+?))? of (?:INR|₹)\s*([\d,]+(?:\.\d+)?) on (\d{4}-\d{2}-\d{2})\.?(?: Account: ([^.]+)\.)?/i);
    if (saved) {
      const kind = saved[1].toLowerCase();
      entries.push({
        label: cleanSavedLabel(labelFromSourceText(lastUserText) || lastDescription || saved[3] || saved[2] || kind),
        category: saved[2] || saved[3],
        amount: Number(saved[4].replace(/,/g, '')),
        date: saved[5],
        account: saved[6]?.trim(),
        location: kind === 'income' ? 'Income' : kind.startsWith('savings') ? 'Savings' : kind.startsWith('investment') ? 'Investments' : 'Expenses',
        sourceText: lastUserText || undefined,
      });
      return;
    }
    const recorded = body.match(/^Recorded (.+?) income of (?:INR|₹)\s*([\d,]+(?:\.\d+)?) on (\d{4}-\d{2}-\d{2})\.?(?: Account: ([^.]+)\.)?/i);
    if (recorded) {
      entries.push({
        label: cleanSavedLabel(labelFromSourceText(lastUserText) || recorded[1]),
        category: recorded[1],
        amount: Number(recorded[2].replace(/,/g, '')),
        date: recorded[3],
        account: recorded[4]?.trim(),
        location: 'Income',
        sourceText: lastUserText || undefined,
      });
      return;
    }
    const created = body.match(/^Created (?:your \w+ \w+ budget for (.+?) to|the (.+?) savings goal with a target of|the .+? investment holding (.+?)\.)\s*(?:INR|₹)?\s*([\d,]+(?:\.\d+)?)?/i);
    if (created) {
      entries.push({
        label: cleanSavedLabel(created[1] || created[2] || created[3] || 'Entry'),
        category: created[1],
        amount: created[4] ? Number(created[4].replace(/,/g, '')) : undefined,
        location: created[1] ? 'Budgets' : created[2] ? 'Savings' : 'Investments',
        sourceText: lastUserText || undefined,
      });
    }
  });
  return dedupeSavedAiEntries(entries);
};

/** "Where did you already save bus/dinner entries?" and friends. */
export const isSavedLocationQuestion = (text: string): boolean => {
  const value = (text || '').trim().toLowerCase();
  if (!value) return false;
  return /\bwhere\b[^?]*\b(save|saved|record|recorded|add|added|put|store|stored)\b/.test(value)
    || /\b(already saved|did you save|have you saved|is it saved|was it saved|saved where|where is it|where are they)\b/.test(value)
    || /\bwhere\b[^?]*\b(entries|entry|expense|expenses|income)\b/.test(value);
};

const QUESTION_STOP_WORDS = new Set([
  'where', 'did', 'you', 'already', 'save', 'saved', 'record', 'recorded', 'add', 'added',
  'put', 'store', 'stored', 'the', 'a', 'an', 'my', 'me', 'it', 'is', 'are', 'was', 'were',
  'entry', 'entries', 'expense', 'expenses', 'income', 'and', 'or', 'for', 'in', 'on', 'to',
  'please', 'tell', 'show', 'list', 'what', 'which', 'have', 'has',
]);

/**
 * Answer from tracked saved entries only — never "haven't saved" when
 * this chat did save them. Mentioned items (bus, dinner) or amounts
 * select matching entries; otherwise the most recent saves are listed.
 */
export const answerSavedAiEntries = (question: string, entries: SavedAiEntry[]): string => {
  const all = dedupeSavedAiEntries(entries);
  if (!all.length) {
    return 'I do not see a saved entry in this chat yet. An entry is saved only after you tap Confirm on its review card; saved expenses then appear in Expenses and saved income in Income.';
  }
  const words = question.toLowerCase().replace(/[^a-z0-9₹ ]/g, ' ').split(/\s+/).filter(Boolean);
  const terms = words.filter((word) => word.length > 2 && !QUESTION_STOP_WORDS.has(word) && !/^\d+$/.test(word));
  const amounts = words.filter((word) => /^\d+(?:\.\d+)?$/.test(word)).map(Number);
  const matchesTerm = (entry: SavedAiEntry, term: string) => {
    const haystack = `${entry.label} ${entry.category || ''} ${entry.sourceText || ''}`.toLowerCase();
    return haystack.includes(term) || (term.endsWith('s') && haystack.includes(term.slice(0, -1)));
  };
  let selected = terms.length
    ? all.filter((entry) => terms.some((term) => matchesTerm(entry, term)))
    : [];
  if (!selected.length && amounts.length) {
    selected = all.filter((entry) => entry.amount != null && amounts.includes(entry.amount));
  }
  if (!selected.length) selected = all.slice(-5);
  const lines = selected.map((entry) => {
    const parts = [
      entry.amount != null ? `₹${entry.amount.toLocaleString('en-IN')}` : '',
      entry.date ? `on ${entry.date}` : '',
      entry.account ? `account ${entry.account}` : '',
      entry.category && entry.category.toLowerCase() !== entry.label.toLowerCase() ? `category ${entry.category}` : '',
    ].filter(Boolean).join(', ');
    return `- **${entry.label}**${parts ? ` (${parts})` : ''} — saved in **${entry.location}**`;
  });
  return `${selected.length === 1 ? 'Yes, it is saved:' : `Yes, these ${selected.length} entries are saved:`}\n${lines.join('\n')}`;
};
