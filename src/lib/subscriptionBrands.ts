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
export const brandIconUrl = (brand: SubscriptionBrand) =>
  `https://www.google.com/s2/favicons?domain=${brand.domain}&sz=128`;
export const findSubscriptionBrand = (title?: string) => {
  const t = (title || '').trim().toLowerCase();
  if (!t) return undefined;
  return subscriptionBrands.find((b) => t.includes(b.name.toLowerCase().replace(/ premium| plus| pro| one| gold| unlimited/g, '').trim())
    || b.name.toLowerCase().includes(t));
};
