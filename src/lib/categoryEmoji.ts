// Real image-type 3D category icons (Microsoft Fluent Emoji 3D, MIT licence).
// The original PNGs are ~40 KB each, so a picker full of them buffered for
// seconds on phone data. They are served resized to 96px WebP (~3 KB each,
// 14x smaller) through the weserv image CDN, with the pinned jsDelivr PNG as
// fallback, and the matching emoji glyph underneath so an icon shows
// instantly and never as a blank tile. The service worker runtime-caches
// both hosts, so repeat opens are instant/offline.
const FLUENT_BASE =
  'https://cdn.jsdelivr.net/gh/microsoft/fluentui-emoji@1ffb34c752ecf5d402f04cfb4b392c77f57c54bc/assets/';

export interface CategoryEmoji { name: string; glyph: string }

const e = (name: string, glyph: string): CategoryEmoji => ({ name, glyph });

export const fluentEmojiUrl = (name: string) =>
  // Flexed biceps lives in a skin-tone subfolder in the Fluent repo.
  name === 'Flexed biceps'
    ? `${FLUENT_BASE}Flexed%20biceps/Default/3D/flexed_biceps_3d_default.png`
    : `${FLUENT_BASE}${encodeURIComponent(name)}/3D/${name.toLowerCase().replace(/\s/g, '_')}_3d.png`;

/** Fast 96px WebP version of the same 3D image (~3 KB instead of ~40 KB). */
export const fluentEmojiFastUrl = (name: string) =>
  `https://images.weserv.nl/?url=${encodeURIComponent(fluentEmojiUrl(name).replace('https://', ''))}&w=96&h=96&fit=contain&output=webp`;

/** Emoji image names for the 25 main categories (picker first paint). */
const MAIN_EMOJI_NAMES = [
  'House', 'High voltage', 'Basket', 'Automobile', 'Shopping bags', 'Sparkles',
  'Red heart', 'Flexed biceps', 'Graduation cap', 'Baby bottle',
  'Busts in silhouette', 'Dog', 'Clapper board', 'Airplane',
  'Wrapped gift', 'Handshake', 'Briefcase', 'Convenience store',
  'Mobile phone', 'Bank', 'Umbrella', 'Receipt', 'Seedling',
  'Hammer and wrench', 'Red question mark',
];

const preloaded = new Set<string>();
/** Warm the browser/SW cache for icon images in idle time, in small batches
 *  so it never competes with the page the user is looking at. */
export function preloadCategoryIcons(names: string[] = MAIN_EMOJI_NAMES) {
  if (typeof window === 'undefined') return;
  const queue = names.filter((name) => !preloaded.has(name));
  queue.forEach((name) => preloaded.add(name));
  const loadBatch = () => {
    queue.splice(0, 6).forEach((name) => { const img = new Image(); img.src = fluentEmojiFastUrl(name); });
    if (queue.length) schedule();
  };
  const schedule = () => {
    const w = window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void };
    if (w.requestIdleCallback) w.requestIdleCallback(loadBatch, { timeout: 3000 });
    else window.setTimeout(loadBatch, 300);
  };
  if (queue.length) schedule();
}

/** Icon-name (taxonomy) -> real 3D image. Covers every main + subcategory icon. */
export const ICON_EMOJI: Record<string, CategoryEmoji> = {
  Apple: e('Red apple', '🍎'), Armchair: e('Chair', '🪑'), Baby: e('Baby bottle', '🍼'),
  Backpack: e('Backpack', '🎒'), Beef: e('Cut of meat', '🥩'), Bike: e('Bicycle', '🚲'),
  Blocks: e('Puzzle piece', '🧩'), Briefcase: e('Briefcase', '💼'), Bus: e('Bus', '🚌'),
  CakeSlice: e('Shortcake', '🍰'), Camera: e('Camera', '📷'), Car: e('Automobile', '🚗'),
  CarTaxiFront: e('Taxi', '🚕'), Carrot: e('Carrot', '🥕'), Cigarette: e('Cigarette', '🚬'),
  CircleEllipsis: e('Red question mark', '❓'), Clapperboard: e('Clapper board', '🎬'),
  Coffee: e('Hot beverage', '☕'), CookingPot: e('Pot of food', '🍲'), CupSoda: e('Cup with straw', '🥤'),
  Droplets: e('Droplet', '💧'), Dumbbell: e('Flexed biceps', '💪'), Egg: e('Egg', '🥚'),
  Flame: e('Fire', '🔥'), Flower2: e('Blossom', '🌸'), Footprints: e('Footprints', '👣'),
  Fuel: e('Fuel pump', '⛽'), Gamepad2: e('Video game', '🎮'), Gem: e('Gem stone', '💎'),
  Gift: e('Wrapped gift', '🎁'), Glasses: e('Glasses', '👓'), GraduationCap: e('Graduation cap', '🎓'),
  HeartHandshake: e('Handshake', '🤝'), HeartPulse: e('Red heart', '❤️'), Home: e('House', '🏠'),
  Landmark: e('Bank', '🏦'), Laptop: e('Laptop', '💻'), Leaf: e('Herb', '🌿'),
  Microscope: e('Microscope', '🔬'), Milk: e('Glass of milk', '🥛'), Music: e('Musical note', '🎵'),
  Package: e('Package', '📦'), PaintRoller: e('Artist palette', '🎨'), PartyPopper: e('Party popper', '🎉'),
  PawPrint: e('Paw prints', '🐾'), Pill: e('Pill', '💊'), Plane: e('Airplane', '✈️'),
  PlugZap: e('Electric plug', '🔌'), Printer: e('Printer', '🖨️'), ReceiptText: e('Receipt', '🧾'),
  Refrigerator: e('Ice', '🧊'), Scissors: e('Scissors', '✂️'), ShieldCheck: e('Shield', '🛡️'),
  Shirt: e('T-shirt', '👕'), ShoppingBag: e('Shopping bags', '🛍️'), ShoppingBasket: e('Basket', '🧺'),
  Siren: e('Police car light', '🚨'), Smartphone: e('Mobile phone', '📱'), Sparkles: e('Sparkles', '✨'),
  Sprout: e('Seedling', '🌱'), Stethoscope: e('Stethoscope', '🩺'), Store: e('Convenience store', '🏪'),
  TrainFront: e('Train', '🚆'), Trash2: e('Wastebasket', '🗑️'), Trophy: e('Trophy', '🏆'),
  Users: e('Busts in silhouette', '👥'), Utensils: e('Fork and knife', '🍴'),
  WashingMachine: e('Bubbles', '🫧'), Watch: e('Watch', '⌚'), Waves: e('Water wave', '🌊'),
  Wifi: e('Antenna bars', '📶'), Wine: e('Wine glass', '🍷'), Wrench: e('Hammer and wrench', '🛠️'),
  Zap: e('High voltage', '⚡'),
};

/** Subcategory-name keyword -> more specific real image (checked in order). */
const KEYWORD_EMOJI: Array<[RegExp, CategoryEmoji]> = [
  [/electricity|electrician|inverter|generator|solar|ev charging|battery/, e('Light bulb', '💡')],
  [/water|plumbing|irrigation|borewell/, e('Potable water', '🚰')],
  [/lpg|piped gas|gas/, e('Fire', '🔥')],
  [/internet|wi-?fi|broadband|hosting|domain|website|cloud|software|ai tools|antivirus|email service|work software/, e('Globe with meridians', '🌐')],
  [/mobile|phone|recharge|postpaid|landline|charger|cable|tablet|apps|membership|news subscription|learning subscription/, e('Mobile phone', '📱')],
  [/dth|cable tv|tv repair|ott|streaming/, e('Television', '📺')],
  [/groceries|household items|toiletries/, e('Basket', '🧺')],
  [/vegetable/, e('Carrot', '🥕')],
  [/fruit/, e('Red apple', '🍎')],
  [/milk|curd|paneer/, e('Glass of milk', '🥛')],
  [/egg/, e('Egg', '🥚')],
  [/meat|chicken|mutton/, e('Cut of meat', '🥩')],
  [/fish|aquarium/, e('Fish', '🐟')],
  [/rice/, e('Cooked rice', '🍚')],
  [/atta|flour/, e('Flatbread', '🫓')],
  [/dal|pulses/, e('Bowl with spoon', '🥣')],
  [/oil|ghee/, e('Olive', '🫒')],
  [/spice/, e('Hot pepper', '🌶️')],
  [/tea|coffee/, e('Hot beverage', '☕')],
  [/snack|biscuit/, e('Cookie', '🍪')],
  [/juice|soft drink/, e('Cup with straw', '🥤')],
  [/restaurant|hotel food|canteen|tiffin|food delivery|office food|travel food|lunch|dinner|breakfast|brunch|meal/, e('Hamburger', '🍔')],
  [/bakery|sweets|cake/, e('Birthday cake', '🎂')],
  [/ice cream/, e('Ice cream', '🍨')],
  [/fuel|petrol|diesel|fastag/, e('Fuel pump', '⛽')],
  [/bus/, e('Bus', '🚌')],
  [/metro|train/, e('Metro', '🚇')],
  [/auto|cab|taxi/, e('Taxi', '🚕')],
  [/bike|helmet/, e('Motorcycle', '🏍️')],
  [/tyre/, e('Wheel', '🛞')],
  [/parking/, e('P button', '🅿️')],
  [/toll/, e('Motorway', '🛣️')],
  [/clothes|uniform/, e('T-shirt', '👕')],
  [/saree/, e('Sari', '🥻')],
  [/shoe|slipper|running/, e('Running shoe', '👟')],
  [/jewellery|gold loan/, e('Gem stone', '💎')],
  [/cosmetic|makeup|skincare|facial/, e('Lipstick', '💄')],
  [/perfume/, e('Lipstick', '💄')],
  [/electronics|laptop/, e('Laptop', '💻')],
  [/headphone/, e('Headphone', '🎧')],
  [/kitchen/, e('Pot of food', '🍲')],
  [/bedding/, e('Bed', '🛏️')],
  [/toy/, e('Teddy bear', '🧸')],
  [/online shopping|shopping/, e('Shopping bags', '🛍️')],
  [/haircut|salon|shaving|kids haircut/, e('Barber pole', '💈')],
  [/hair care/, e('Scissors', '✂️')],
  [/soap|shampoo|cleaning|maid|deep cleaning|sofa|bathroom/, e('Soap', '🧼')],
  [/laundry|dry cleaning|washing/, e('Bubbles', '🫧')],
  [/tailor/, e('Sewing needle', '🪡')],
  [/tattoo/, e('Sparkles', '✨')],
  [/doctor|hospital|surgery|mental|health checkup|accidental/, e('Hospital', '🏥')],
  [/medical|medicine|pharmacy|vaccination/, e('Pill', '💊')],
  [/lab|scan|x-ray/, e('Microscope', '🔬')],
  [/dental/, e('Tooth', '🦷')],
  [/eye|glasses|contact lens/, e('Glasses', '👓')],
  [/physio|ayurveda|homeopathy/, e('Herb', '🌿')],
  [/ambulance/, e('Ambulance', '🚑')],
  [/gym|protein|fitness/, e('Flexed biceps', '💪')],
  [/swimming/, e('Water wave', '🌊')],
  [/cricket/, e('Cricket game', '🏏')],
  [/football/, e('Soccer ball', '⚽')],
  [/badminton/, e('Badminton', '🏸')],
  [/sports/, e('Trophy', '🏆')],
  [/school|college|tuition|coaching|course|certification|exam|education|library|project/, e('Graduation cap', '🎓')],
  [/books|notebooks|stationery|magazines/, e('Books', '📚')],
  [/school bag|bag|luggage/, e('Backpack', '🎒')],
  [/baby|diaper|nanny|daycare|children|kids|pocket money/, e('Baby bottle', '🍼')],
  [/birthday/, e('Birthday cake', '🎂')],
  [/parents|elder|family|spouse|sibling/, e('Red heart', '❤️')],
  [/pet food|vet|pet|animal|cattle|poultry|birds/, e('Dog', '🐶')],
  [/movie|theatre|events|concert|hobbies/, e('Clapper board', '🎬')],
  [/music/, e('Musical note', '🎵')],
  [/amusement|outing|party|function/, e('Ferris wheel', '🎡')],
  [/alcohol/, e('Beer mug', '🍺')],
  [/tobacco/, e('Cigarette', '🚬')],
  [/photography|camera/, e('Camera', '📷')],
  [/flight|holiday|resort|homestay|sightseeing|tour|visa|travel/, e('Airplane', '✈️')],
  [/hotel/, e('Hotel', '🏨')],
  [/passport/, e('Passport control', '🛂')],
  [/pongal|diwali|holi|onam/, e('Diya lamp', '🪔')],
  [/christmas/, e('Christmas tree', '🎄')],
  [/new year/, e('Fireworks', '🎆')],
  [/ramadan|eid/, e('Crescent moon', '🌙')],
  [/raksha/, e('Ribbon', '🎀')],
  [/wedding/, e('Ring', '💍')],
  [/anniversary/, e('Bouquet', '💐')],
  [/flowers/, e('Bouquet', '💐')],
  [/gift|decoration|housewarming/, e('Wrapped gift', '🎁')],
  [/temple|pooja|prasadam|pilgrimage/, e('Hindu temple', '🛕')],
  [/church/, e('Church', '⛪')],
  [/mosque/, e('Mosque', '🕌')],
  [/charity|donation|ngo|community|crowdfunding|religion|giving/, e('Handshake', '🤝')],
  [/printing/, e('Printer', '🖨️')],
  [/courier|packaging|delivery/, e('Package', '📦')],
  [/resume|job|interview|work|office|professional/, e('Briefcase', '💼')],
  [/business|store|inventory|stock|raw material|equipment|staff|client|marketing/, e('Convenience store', '🏪')],
  [/salary/, e('Money with wings', '💸')],
  [/credit card|bnpl/, e('Credit card', '💳')],
  [/loan|emi|debt|interest|prepayment/, e('Bank', '🏦')],
  [/insurance|protection|pension|child plan/, e('Umbrella', '☂️')],
  [/tax|gst|fees|fine|challan|stamp|registration|licence|court|legal|certificate|government/, e('Receipt', '🧾')],
  [/seed|fertilizer|pesticide|agriculture|farm|land lease|crop/, e('Seedling', '🌱')],
  [/tractor/, e('Tractor', '🚜')],
  [/ac service|fridge|ro service|geyser|chimney|appliance/, e('Ice', '🧊')],
  [/locksmith|key/, e('Key', '🔑')],
  [/repair|renovation|carpenter|mason|maintenance|service/, e('Hammer and wrench', '🛠️')],
  [/painting/, e('Artist palette', '🎨')],
  [/pest/, e('Ant', '🐜')],
  [/gardener|garden/, e('Herb', '🌿')],
  [/security/, e('Shield', '🛡️')],
  [/cook/, e('Pot of food', '🍲')],
  [/furniture|decor/, e('Chair', '🪑')],
  [/shifting|movers/, e('Delivery truck', '🚚')],
  [/deposit|brokerage|rent|pg|hostel|home|housing/, e('House', '🏠')],
  [/emergency|unexpected|lost|stolen/, e('Police car light', '🚨')],
  [/miscellaneous|custom|adjustment|rounding|other/, e('Red question mark', '❓')],
];

/** Generic buckets: a specific title (Lunch, Bus Ticket) beats these. */
const GENERIC_PATTERN = /groceries|household items|toiletries|holiday|resort|homestay|sightseeing|tour|travel|emergency|unexpected|miscellaneous|custom|adjustment|rounding|other|shopping/;

/** Resolve the real image for a category. Label may be
 *  "Main › Subcategory" (picker) or "Subcategory | Title | Main"
 *  (expense list). Subcategory icon first; a specific title rescues
 *  a generic subcategory (Dinner under Groceries, Bus Ticket under
 *  Holiday Package); main category only as last fallback, so
 *  "Medical" under Other & Emergency is a pill, not a siren. */
export function categoryEmoji(icon: string, label?: string | null): CategoryEmoji {
  const raw = (label || '').toLowerCase();
  // "Sub | Title | Main" (expense list, already in priority order) vs
  // "Main › Sub" (picker: subcategory is last and wins over main).
  const parts = raw.includes('|')
    ? raw.split('|').map((part) => part.trim()).filter(Boolean)
    : raw.split('›').map((part) => part.trim()).filter(Boolean).reverse();
  const match = (text: string, skipGeneric: boolean) => {
    for (const [pattern, emoji] of KEYWORD_EMOJI) {
      // Per-alternative, whole-word matching: "groceries" must not hit
      // "rice", "holiday" must not hit "holi", and a generic word in a
      // pattern group must not skip its specific alternatives (lunch).
      for (const alt of pattern.source.split('|')) {
        if (skipGeneric && GENERIC_PATTERN.test(alt)) continue;
        if (new RegExp(`\\b(?:${alt})\\b`).test(text)) return emoji;
      }
    }
    return undefined;
  };
  if (parts.length >= 2) {
    // Specific subcategory/title first, generic buckets last.
    for (const part of parts) { const hit = match(part, true); if (hit) return hit; }
    for (const part of parts) { const hit = match(part, false); if (hit) return hit; }
  } else if (parts.length === 1) {
    const hit = match(parts[0], false);
    if (hit) return hit;
  }
  return ICON_EMOJI[icon] || ICON_EMOJI.CircleEllipsis;
}
