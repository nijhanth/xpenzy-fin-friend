export interface SubscriptionBrand { name: string; domain: string; color: string; }
export const subscriptionBrands: SubscriptionBrand[] = [
  { name: 'Netflix', domain: 'netflix.com', color: '#e50914' },
  { name: 'Prime Video', domain: 'primevideo.com', color: '#00a8e1' },
  { name: 'Disney+ Hotstar', domain: 'hotstar.com', color: '#1f80e0' },
  { name: 'Sony LIV', domain: 'sonyliv.com', color: '#111111' },
  { name: 'ZEE5', domain: 'zee5.com', color: '#8230c6' },
  { name: 'JioCinema', domain: 'jiocinema.com', color: '#d9008d' },
  { name: 'YouTube Premium', domain: 'youtube.com', color: '#ff0000' },
  { name: 'Spotify', domain: 'spotify.com', color: '#1db954' },
  { name: 'Apple Music', domain: 'music.apple.com', color: '#fa2c55' },
  { name: 'Amazon Music', domain: 'music.amazon.in', color: '#25d1da' },
  { name: 'JioSaavn', domain: 'jiosaavn.com', color: '#2bc5b4' },
  { name: 'Gaana', domain: 'gaana.com', color: '#e72c30' },
  { name: 'Audible', domain: 'audible.in', color: '#f8991c' },
  { name: 'Kindle Unlimited', domain: 'amazon.in', color: '#ff9900' },
  { name: 'iCloud+', domain: 'icloud.com', color: '#3693f3' },
  { name: 'Google One', domain: 'one.google.com', color: '#4285f4' },
  { name: 'Microsoft 365', domain: 'microsoft.com', color: '#d83b01' },
  { name: 'ChatGPT Plus', domain: 'chatgpt.com', color: '#10a37f' },
  { name: 'Claude Pro', domain: 'claude.ai', color: '#d97757' },
  { name: 'Canva Pro', domain: 'canva.com', color: '#00c4cc' },
  { name: 'Notion', domain: 'notion.so', color: '#111111' },
  { name: 'Adobe', domain: 'adobe.com', color: '#ed1c24' },
  { name: 'LinkedIn Premium', domain: 'linkedin.com', color: '#0a66c2' },
  { name: 'Jio', domain: 'jio.com', color: '#0a2885' },
  { name: 'Airtel', domain: 'airtel.in', color: '#ed1c24' },
  { name: 'Vi', domain: 'myvi.in', color: '#e60000' },
  { name: 'BSNL', domain: 'bsnl.co.in', color: '#005baa' },
  { name: 'ACT Fibernet', domain: 'actcorp.in', color: '#ed1c24' },
  { name: 'Tata Play', domain: 'tataplay.com', color: '#e31837' },
  { name: 'Swiggy One', domain: 'swiggy.com', color: '#fc8019' },
  { name: 'Zomato Gold', domain: 'zomato.com', color: '#e23744' },
  { name: 'Amazon Prime', domain: 'amazon.in', color: '#ff9900' },
];

export const reminderBrands: Record<string, SubscriptionBrand[]> = {
  Bills: [
    { name: 'Electricity Bill', domain: 'tangedco.gov.in', color: '#f59e0b' },
    { name: 'TNEB', domain: 'tnebnet.org', color: '#f59e0b' },
    { name: 'BESCOM', domain: 'bescom.karnataka.gov.in', color: '#2563eb' },
    { name: 'MSEDCL', domain: 'mahadiscom.in', color: '#dc2626' },
    { name: 'Tata Power', domain: 'tatapower.com', color: '#005baa' },
    { name: 'Adani Electricity', domain: 'adanielectricity.com', color: '#00a651' },
    { name: 'Indane Gas', domain: 'iocl.com', color: '#f26522' },
    { name: 'HP Gas', domain: 'hindustanpetroleum.com', color: '#005baa' },
    { name: 'Bharat Gas', domain: 'bharatpetroleum.in', color: '#ffd200' },
    { name: 'JioFiber', domain: 'jio.com', color: '#0a2885' },
    { name: 'Airtel Xstream', domain: 'airtel.in', color: '#ed1c24' },
    { name: 'ACT Fibernet', domain: 'actcorp.in', color: '#ed1c24' },
    { name: 'Water Bill', domain: 'chennaimetrowater.tn.gov.in', color: '#0284c7' },
    { name: 'FASTag', domain: 'ihmcl.co.in', color: '#16a34a' },
    { name: 'Credit Card Bill', domain: 'visa.co.in', color: '#1a1f71' },
    { name: 'Rent', domain: 'nobroker.in', color: '#7c3aed' },
  ],
  EMI: [
    { name: 'HDFC Bank EMI', domain: 'hdfcbank.com', color: '#004c8f' },
    { name: 'ICICI Bank EMI', domain: 'icicibank.com', color: '#f26522' },
    { name: 'SBI EMI', domain: 'sbi.co.in', color: '#22409a' },
    { name: 'Axis Bank EMI', domain: 'axisbank.com', color: '#97144d' },
    { name: 'Kotak EMI', domain: 'kotak.com', color: '#ed1c24' },
    { name: 'Bajaj Finserv EMI', domain: 'bajajfinserv.in', color: '#005dac' },
    { name: 'Tata Capital EMI', domain: 'tatacapital.com', color: '#005baa' },
    { name: 'Home Loan EMI', domain: 'nhb.org.in', color: '#16a34a' },
    { name: 'Car Loan EMI', domain: 'marutisuzuki.com', color: '#111827' },
    { name: 'Bike Loan EMI', domain: 'heromotocorp.com', color: '#dc2626' },
    { name: 'Personal Loan EMI', domain: 'moneycontrol.com', color: '#7c3aed' },
    { name: 'Education Loan EMI', domain: 'vidyalakshmi.co.in', color: '#0284c7' },
  ],
  Insurance: [
    { name: 'LIC', domain: 'licindia.in', color: '#005baa' },
    { name: 'HDFC Life', domain: 'hdfclife.com', color: '#004c8f' },
    { name: 'ICICI Prudential', domain: 'iciciprulife.com', color: '#f26522' },
    { name: 'SBI Life', domain: 'sbilife.co.in', color: '#22409a' },
    { name: 'Max Life', domain: 'maxlifeinsurance.com', color: '#c8102e' },
    { name: 'Star Health', domain: 'starhealth.in', color: '#005baa' },
    { name: 'Niva Bupa', domain: 'nivabupa.com', color: '#e31837' },
    { name: 'Care Health', domain: 'careinsurance.com', color: '#00a651' },
    { name: 'ACKO', domain: 'acko.com', color: '#582c83' },
    { name: 'Digit Insurance', domain: 'godigit.com', color: '#00b9f1' },
    { name: 'Policybazaar', domain: 'policybazaar.com', color: '#005baa' },
    { name: 'Vehicle Insurance', domain: 'irdai.gov.in', color: '#f59e0b' },
  ],
  Tax: [
    { name: 'Income Tax', domain: 'incometax.gov.in', color: '#1e3a8a' },
    { name: 'GST', domain: 'gst.gov.in', color: '#b45309' },
    { name: 'Property Tax', domain: 'chennaicorporation.gov.in', color: '#16a34a' },
    { name: 'Professional Tax', domain: 'tn.gov.in', color: '#7c3aed' },
    { name: 'Road Tax', domain: 'parivahan.gov.in', color: '#dc2626' },
    { name: 'TDS', domain: 'tdscpc.gov.in', color: '#0284c7' },
    { name: 'Advance Tax', domain: 'tin-nsdl.com', color: '#005baa' },
    { name: 'Water Tax', domain: 'chennaimetrowater.tn.gov.in', color: '#0891b2' },
  ],
};
export const allReminderBrands = [...subscriptionBrands, ...Object.values(reminderBrands).flat()];

export const brandIconUrl = (brand: SubscriptionBrand) =>
  `https://www.google.com/s2/favicons?domain=${brand.domain}&sz=128`;
const normalizeBrandText = (value?: string | null) =>
  ` ${(value || '').toLowerCase().replace(/[^a-z0-9+]+/g, ' ').trim()} `;
const brandKey = (name: string) =>
  name.toLowerCase().replace(/\b(premium|plus|pro|one|gold|unlimited)\b/g, '').replace(/[^a-z0-9+]+/g, ' ').trim();
/** Exact whole-word/phrase brand match only. Substring matching made
 *  "Hero Honda Splendor service" show the Vi logo ("ser**vi**ce"). */
export const findSubscriptionBrand = (title?: string) => {
  const t = normalizeBrandText(title);
  if (t.trim().length < 2) return undefined;
  return allReminderBrands.find((b) => t.includes(` ${brandKey(b.name)} `));
};
const TELECOM_BRANDS = new Set(['Jio', 'Airtel', 'Vi', 'BSNL', 'ACT Fibernet', 'JioFiber', 'Airtel Xstream']);
const OTT_BRANDS = new Set(['Netflix', 'Prime Video', 'Disney+ Hotstar', 'Sony LIV', 'ZEE5', 'JioCinema', 'YouTube Premium', 'Amazon Prime', 'Tata Play']);
const MUSIC_BRANDS = new Set(['Spotify', 'Apple Music', 'Amazon Music', 'JioSaavn', 'Gaana', 'Audible', 'Kindle Unlimited']);
/** A brand logo may replace the category icon only when the expense
 *  category actually is that brand's kind (recharge, OTT, EMI...).
 *  Otherwise the subcategory icon wins (Amazon + Mobile Recharge must
 *  not show Prime Video just because a reminder is linked). */
export const brandMatchesExpenseCategory = (brand: SubscriptionBrand, categoryText?: string | null) => {
  const c = (categoryText || '').toLowerCase();
  if (!c) return false;
  if (TELECOM_BRANDS.has(brand.name)) return /recharge|mobile|broadband|internet|wi-?fi|postpaid|dth|landline/.test(c);
  if (OTT_BRANDS.has(brand.name)) return /ott|streaming|subscription|entertainment|movie|tv|dth/.test(c);
  if (MUSIC_BRANDS.has(brand.name)) return /music|subscription|entertainment|ott|streaming|books|reading/.test(c);
  if (/emi|loan/.test(brand.name.toLowerCase())) return /emi|loan|credit/.test(c);
  if (/insurance|lic|health|life|prudential|niva|care|acko|digit|policy/.test(brand.name.toLowerCase())) return /insurance|protection/.test(c);
  if (/tax|gst|tds/.test(brand.name.toLowerCase())) return /tax|gst|government|fees/.test(c);
  if (/bill|electricity|gas|water|fastag|rent/.test(brand.name.toLowerCase())) return /bill|electricity|gas|water|fastag|rent|utilities/.test(c);
  // Software/cloud subscriptions (iCloud+, Google One, ChatGPT...)
  return /subscription|software|cloud|apps|technology|membership|ai tools/.test(c);
};
