// Real image-type 3D category icons (Microsoft Fluent Emoji 3D, MIT licence),
// loaded lazily from a pinned CDN. If the image cannot load (offline), the
// caller falls back to the matching emoji glyph, so an icon always shows.
const FLUENT_BASE =
  'https://cdn.jsdelivr.net/gh/microsoft/fluentui-emoji@1ffb34c752ecf5d402f04cfb4b392c77f57c54bc/assets/';

export interface CategoryEmoji { name: string; glyph: string }

const e = (name: string, glyph: string): CategoryEmoji => ({ name, glyph });

export const fluentEmojiUrl = (name: string) =>
  `${FLUENT_BASE}${encodeURIComponent(name)}/3D/${name.toLowerCase().replace(/[\s-]/g, '_')}_3d.png`;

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
  [/snack|biscuit/, e('Cookie', '🍪')],
  [/tea|coffee/, e('Hot beverage', '☕')],
  [/juice|soft drink/, e('Cup with straw', '🥤')],
  [/restaurant|hotel food|canteen|tiffin|food delivery|office food|travel food/, e('Hamburger', '🍔')],
  [/bakery|sweets|cake/, e('Birthday cake', '🎂')],
  [/ice cream/, e('Ice cream', '🍨')],
  [/fuel|petrol|diesel|fastag/, e('Fuel pump', '⛽')],
  [/bus/, e('Bus', '🚌')],
  [/metro|train/, e('Metro', '🚇')],
  [/auto|cab|taxi/, e('Taxi', '🚕')],
  [/bike|helmet/, e('Motorcycle', '🏍️')],
  [/tyre/, e('Wheel', '🛞')],
  [/parking/, e('Parking', '🅿️')],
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
  [/tailor/, e('Needle', '🪡')],
  [/tattoo/, e('Sparkles', '✨')],
  [/doctor|hospital|surgery|mental|health checkup|accidental/, e('Hospital', '🏥')],
  [/medicine|vaccination/, e('Syringe', '💉')],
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
  [/shifting|movers/, e('Truck', '🚚')],
  [/deposit|brokerage|rent|pg|hostel|home|housing/, e('House', '🏠')],
  [/emergency|unexpected|lost|stolen/, e('Police car light', '🚨')],
  [/miscellaneous|custom|adjustment|rounding|other/, e('Red question mark', '❓')],
];

/** Resolve the real image for a category: specific name first, then its icon. */
export function categoryEmoji(icon: string, label?: string | null): CategoryEmoji {
  const text = (label || '').toLowerCase();
  if (text) {
    // Match on the subcategory part when a full "Main › Sub" label is passed.
    const sub = text.split('›').pop()?.trim() || text;
    for (const [pattern, emoji] of KEYWORD_EMOJI) {
      if (pattern.test(sub)) return emoji;
    }
    for (const [pattern, emoji] of KEYWORD_EMOJI) {
      if (pattern.test(text)) return emoji;
    }
  }
  return ICON_EMOJI[icon] || ICON_EMOJI.CircleEllipsis;
}
