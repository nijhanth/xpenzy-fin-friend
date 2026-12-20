import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ExternalLink, Loader2, Newspaper, RefreshCw } from 'lucide-react';
import { supabase, SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '@/integrations/supabase/client';
import { cn } from '@/lib/utils';

type Tab = 'top' | 'india' | 'state' | 'gold' | 'stock' | 'petrol';
type Story = {
  headline: string;
  summary?: string;
  sourceTitle?: string;
  sourceUrl?: string;
  publisherUrl?: string;
  publishedAt?: string | null;
};
type Rates = {
  sensex: { value: number; changePercent: number | null };
  nifty: { value: number; changePercent: number | null };
  gold: { perGram22k: number; perGram24k: number; changePercent: number | null };
  silver: { perGram: number; changePercent: number | null };
  usdInr?: number;
  asOf: string;
};

const STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat',
  'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh',
  'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab',
  'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh',
  'Uttarakhand', 'West Bengal', 'Andaman and Nicobar Islands', 'Chandigarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir', 'Ladakh',
  'Lakshadweep', 'Puducherry',
];

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'top', label: 'Top' },
  { id: 'india', label: 'India' },
  { id: 'state', label: 'State' },
  { id: 'gold', label: 'Gold' },
  { id: 'stock', label: 'Stock' },
  { id: 'petrol', label: 'Petrol' },
];

const PETROL_BRANDS = [
  { name: 'IndianOil', short: 'IO', domain: 'iocl.com', className: 'bg-orange-500 text-white' },
  { name: 'HP Petrol', short: 'HP', domain: 'hindustanpetroleum.com', className: 'bg-blue-600 text-white' },
  { name: 'Bharat Petroleum', short: 'BP', domain: 'bharatpetroleum.in', className: 'bg-green-600 text-white' },
  { name: 'Shell', short: 'S', domain: 'shell.in', className: 'bg-yellow-400 text-black', premium: true },
  { name: 'Nayara', short: 'N', domain: 'nayaraenergy.com', className: 'bg-violet-600 text-white' },
];

type NewsLang = 'en' | 'hi' | 'ta' | 'te' | 'tanglish' | 'hinglish';
const NEWS_LANGS: Array<{ id: NewsLang; label: string }> = [
  { id: 'en', label: 'English' }, { id: 'hi', label: 'हिन्दी' }, { id: 'ta', label: 'தமிழ்' },
  { id: 'te', label: 'తెలుగు' }, { id: 'tanglish', label: 'Tanglish' }, { id: 'hinglish', label: 'Hinglish' },
];
const STR: Record<NewsLang, Record<string, string>> = {
  en: { title:'Economy News', sub:'{t.sub}', top:'Top', india:'India', gold:'Gold', stock:'Stock', petrol:'Petrol', myState:'My state', loading:'{t.loading}', error:'News could not be loaded. Check internet and try again.', none:'{t.none}', breaking:'🔴 Breaking · Crisis watch', topStory:'⭐ Top story', crisis:'🔴 Crisis watch', market:'Market', economy:'India Economy', common:'Common price for all brands', vary:'⚠️ Price may vary by dealer and area. Shell premium petrol may cost more. Confirm at the pump.', footer:'{t.footer}', delayed:'delayed' },
  hi: { title:'अर्थव्यवस्था समाचार', sub:'आसान मतलब, कोई उलझन नहीं · दरें विलंबित/संकेतात्मक', top:'मुख्य', india:'भारत', gold:'सोना', stock:'शेयर', petrol:'पेट्रोल', myState:'मेरा राज्य', loading:'ताज़ा समाचार लोड हो रहे हैं…', error:'समाचार लोड नहीं हुए। इंटरनेट जाँचकर फिर कोशिश करें।', none:'इस भाग में हाल के समाचार नहीं मिले।', breaking:'🔴 ब्रेकिंग · संकट निगरानी', topStory:'⭐ मुख्य समाचार', crisis:'🔴 संकट निगरानी', market:'बाज़ार', economy:'भारत अर्थव्यवस्था', common:'सभी ब्रांड के लिए समान कीमत', vary:'⚠️ कीमत डीलर और क्षेत्र के अनुसार बदल सकती है। Shell प्रीमियम पेट्रोल महँगा हो सकता है। पंप पर पुष्टि करें।', footer:'शीर्षक Google News RSS से। पूरी रिपोर्ट के लिए समाचार पर टैप करें। यह जानकारी है, वित्तीय सलाह नहीं।', delayed:'विलंबित' },
  ta: { title:'பொருளாதார செய்திகள்', sub:'எளிய விளக்கம், குழப்பம் இல்லை · விலைகள் தாமதமானவை', top:'முக்கியம்', india:'இந்தியா', gold:'தங்கம்', stock:'பங்கு', petrol:'பெட்ரோல்', myState:'என் மாநிலம்', loading:'சமீபத்திய செய்திகள் ஏற்றப்படுகின்றன…', error:'செய்திகளை ஏற்ற முடியவில்லை. இணையத்தைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.', none:'இந்தப் பிரிவில் சமீபத்திய செய்திகள் இல்லை.', breaking:'🔴 அவசரம் · நெருக்கடி கண்காணிப்பு', topStory:'⭐ முக்கிய செய்தி', crisis:'🔴 நெருக்கடி கண்காணிப்பு', market:'சந்தை', economy:'இந்திய பொருளாதாரம்', common:'எல்லா பிராண்டுகளுக்கும் பொது விலை', vary:'⚠️ விலை டீலர் மற்றும் பகுதியைப் பொறுத்து மாறலாம். Shell பிரீமியம் பெட்ரோல் அதிகமாக இருக்கலாம். பம்பில் உறுதிப்படுத்தவும்.', footer:'தலைப்புகள் Google News RSS இலிருந்து. முழு அறிக்கைக்கு செய்தியைத் தட்டவும். இது தகவல் மட்டுமே, நிதி ஆலோசனை அல்ல.', delayed:'தாமதம்' },
  te: { title:'ఆర్థిక వార్తలు', sub:'సులభమైన అర్థం, గందరగోళం లేదు · ధరలు ఆలస్యం/సూచనాత్మకం', top:'ప్రధానం', india:'భారతదేశం', gold:'బంగారం', stock:'షేర్లు', petrol:'పెట్రోల్', myState:'నా రాష్ట్రం', loading:'తాజా వార్తలు లోడ్ అవుతున్నాయి…', error:'వార్తలు లోడ్ కాలేదు. ఇంటర్నెట్ చూసి మళ్లీ ప్రయత్నించండి.', none:'ఈ విభాగంలో తాజా వార్తలు లేవు.', breaking:'🔴 బ్రేకింగ్ · సంక్షోభ పర్యవేక్షణ', topStory:'⭐ ప్రధాన వార్త', crisis:'🔴 సంక్షోభ పర్యవేక్షణ', market:'మార్కెట్', economy:'భారత ఆర్థిక వ్యవస్థ', common:'అన్ని బ్రాండ్‌లకు ఉమ్మడి ధర', vary:'⚠️ ధర డీలర్ మరియు ప్రాంతం బట్టి మారవచ్చు. Shell ప్రీమియం పెట్రోల్ ఎక్కువ ఉండవచ్చు. పంప్ వద్ద నిర్ధారించండి.', footer:'శీర్షికలు Google News RSS నుండి. పూర్తి నివేదిక కోసం వార్తను నొక్కండి. ఇది సమాచారం మాత్రమే, ఆర్థిక సలహా కాదు.', delayed:'ఆలస్యం' },
  tanglish: { title:'Economy News', sub:'Simple meaning, confusion illa · Rates delayed', top:'Top', india:'India', gold:'Gold', stock:'Stock', petrol:'Petrol', myState:'En state', loading:'Latest news load aagudhu…', error:'News load aagala. Internet check panni again try pannunga.', none:'Indha section la recent news illa.', breaking:'🔴 Breaking · Crisis watch', topStory:'⭐ Top story', crisis:'🔴 Crisis watch', market:'Market', economy:'India Economy', common:'Ella brand kum common price', vary:'⚠️ Price dealer / area poruthu maaralam. Shell premium petrol adhigam irukkalam. Pump la confirm pannunga.', footer:'Headlines Google News RSS. Full report ku story tap pannunga. Idhu information dhaan, financial advice illa.', delayed:'delayed' },
  hinglish: { title:'Economy News', sub:'Simple matlab, confusion nahi · Rates delayed', top:'Top', india:'India', gold:'Gold', stock:'Stock', petrol:'Petrol', myState:'Mera state', loading:'Latest news load ho rahi hai…', error:'News load nahi hui. Internet check karke phir try karo.', none:'Is section mein recent news nahi mili.', breaking:'🔴 Breaking · Crisis watch', topStory:'⭐ Top story', crisis:'🔴 Crisis watch', market:'Market', economy:'India Economy', common:'Sab brand ke liye common price', vary:'⚠️ Price dealer / area se badal sakta hai. Shell premium petrol mehenga ho sakta hai. Pump par confirm karo.', footer:'Headlines Google News RSS se. Full report ke liye story tap karo. Yeh information hai, financial advice nahi.', delayed:'delayed' },
};
const MEANING: Record<NewsLang, Record<string, string>> = {
  en: { rbi:'Meaning: Loan EMI and FD rates may change. Check your EMI budget.', inflation:'Meaning: Daily expenses may go up. Keep emergency money ready.', gold:'Meaning: Your gold/silver investment value may change. See Investments.', stock:'Meaning: Mutual fund and stock values may move. Do not panic on one day.', petrol:'Meaning: Travel and delivery costs may change. Price varies by dealer.', rupee:'Meaning: Imported items and foreign travel may cost more or less.', tax:'Meaning: Check tax dates and keep your records ready.', state:'Meaning: This may affect prices, jobs or schemes in {state}.', general:'Meaning: This may affect prices, income or investments in India.' },
  hi: { rbi:'मतलब: लोन EMI और FD दरें बदल सकती हैं। अपना EMI बजट जाँचें।', inflation:'मतलब: रोज़ का खर्च बढ़ सकता है। आपातकालीन पैसे तैयार रखें।', gold:'मतलब: आपके सोने/चाँदी निवेश का मूल्य बदल सकता है। Investments देखें।', stock:'मतलब: म्यूचुअल फंड और शेयर मूल्य बदल सकते हैं। एक दिन में घबराएँ नहीं।', petrol:'मतलब: यात्रा और डिलीवरी खर्च बदल सकता है। कीमत डीलर अनुसार बदलती है।', rupee:'मतलब: आयातित सामान और विदेश यात्रा महँगी या सस्ती हो सकती है।', tax:'मतलब: कर तिथियाँ जाँचें और रिकॉर्ड तैयार रखें।', state:'मतलब: यह {state} में कीमतों, नौकरियों या योजनाओं को प्रभावित कर सकता है।', general:'मतलब: यह भारत में कीमतों, आय या निवेश को प्रभावित कर सकता है।' },
  ta: { rbi:'விளக்கம்: கடன் EMI மற்றும் FD வட்டி மாறலாம். உங்கள் EMI பட்ஜெட்டைச் சரிபார்க்கவும்.', inflation:'விளக்கம்: தினசரி செலவுகள் அதிகரிக்கலாம். அவசரப் பணத்தைத் தயாராக வைக்கவும்.', gold:'விளக்கம்: உங்கள் தங்கம்/வெள்ளி முதலீட்டு மதிப்பு மாறலாம். Investments பார்க்கவும்.', stock:'விளக்கம்: மியூச்சுவல் ஃபண்ட் மற்றும் பங்கு மதிப்புகள் மாறலாம். ஒரு நாளில் பதற்றமடைய வேண்டாம்.', petrol:'விளக்கம்: பயணம் மற்றும் டெலிவரி செலவுகள் மாறலாம். விலை டீலரைப் பொறுத்து மாறும்.', rupee:'விளக்கம்: இறக்குமதி பொருட்கள் மற்றும் வெளிநாட்டு பயணம் அதிகம்/குறைவாக இருக்கலாம்.', tax:'விளக்கம்: வரி தேதிகளைச் சரிபார்த்து பதிவுகளைத் தயாராக வைக்கவும்.', state:'விளக்கம்: இது {state} இல் விலைகள், வேலைகள் அல்லது திட்டங்களைப் பாதிக்கலாம்.', general:'விளக்கம்: இது இந்தியாவில் விலைகள், வருமானம் அல்லது முதலீடுகளைப் பாதிக்கலாம்.' },
  te: { rbi:'అర్థం: లోన్ EMI మరియు FD వడ్డీ మారవచ్చు. మీ EMI బడ్జెట్ చూడండి.', inflation:'అర్థం: రోజువారీ ఖర్చులు పెరగవచ్చు. అత్యవసర డబ్బు సిద్ధంగా ఉంచండి.', gold:'అర్థం: మీ బంగారం/వెండి పెట్టుబడి విలువ మారవచ్చు. Investments చూడండి.', stock:'అర్థం: మ్యూచువల్ ఫండ్ మరియు షేర్ విలువలు మారవచ్చు. ఒక రోజులో భయపడకండి.', petrol:'అర్థం: ప్రయాణం మరియు డెలివరీ ఖర్చులు మారవచ్చు. ధర డీలర్ బట్టి మారుతుంది.', rupee:'అర్థం: దిగుమతి వస్తువులు మరియు విదేశీ ప్రయాణం ఎక్కువ/తక్కువ కావచ్చు.', tax:'అర్థం: పన్ను తేదీలు చూసి రికార్డులు సిద్ధంగా ఉంచండి.', state:'అర్థం: ఇది {state} లో ధరలు, ఉద్యోగాలు లేదా పథకాలను ప్రభావితం చేయవచ్చు.', general:'అర్థం: ఇది భారతదేశంలో ధరలు, ఆదాయం లేదా పెట్టుబడులను ప్రభావితం చేయవచ్చు.' },
  tanglish: { rbi:'Meaning: Loan EMI / FD rate maaralam. EMI budget check pannunga.', inflation:'Meaning: Daily selavu adhigam aagalam. Emergency money ready vechukkonga.', gold:'Meaning: Unga gold/silver investment value maaralam. Investments paarunga.', stock:'Meaning: Mutual fund / stock value maaralam. Oru naal la bayapadaadheenga.', petrol:'Meaning: Travel / delivery cost maaralam. Price dealer poruthu maarum.', rupee:'Meaning: Import items / foreign travel cost maaralam.', tax:'Meaning: Tax dates check panni records ready vechukkonga.', state:'Meaning: Idhu {state} la price, job, scheme affect pannalam.', general:'Meaning: Idhu India la price, income, investment affect pannalam.' },
  hinglish: { rbi:'Matlab: Loan EMI / FD rate badal sakta hai. EMI budget check karo.', inflation:'Matlab: Roz ka kharcha badh sakta hai. Emergency paisa ready rakho.', gold:'Matlab: Aapke gold/silver investment ki value badal sakti hai. Investments dekho.', stock:'Matlab: Mutual fund / stock value badal sakti hai. Ek din mein ghabrao mat.', petrol:'Matlab: Travel / delivery cost badal sakta hai. Price dealer se badalta hai.', rupee:'Matlab: Import items / foreign travel cost badal sakta hai.', tax:'Matlab: Tax dates check karke records ready rakho.', state:'Matlab: Yeh {state} mein price, job, scheme ko affect kar sakta hai.', general:'Matlab: Yeh India mein price, income, investment ko affect kar sakta hai.' },
};

const inr = (value: number, digits = 0) =>
  value.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits });

const cleanHeadline = (headline: string) => headline.replace(/\s+-\s+[^-]{2,60}$/, '').trim();

const timeAgo = (iso?: string | null) => {
  if (!iso) return '';
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 60) return `${Math.max(1, mins)}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
};

const isCrisis = (text: string) =>
  /(crisis|crash|fall|falls|drop|plunge|inflation|rate hike|raise rates|recession|default|war|shock|slump|layoff|unemployment)/i.test(text);

const meaningFor = (story: Story, tab: Tab, state: string, lang: NewsLang = 'en') => { const m = MEANING[lang];
  const text = story.headline.toLowerCase();
  if (/(rbi|repo|interest rate|rate hike|raise rates)/.test(text)) return m.rbi;
  if (/(inflation|price rise|costlier|food price)/.test(text)) return m.inflation;
  if (/(gold|silver)/.test(text) || tab === 'gold') return m.gold;
  if (/(sensex|nifty|stock|market|shares)/.test(text) || tab === 'stock') return m.stock;
  if (/(petrol|diesel|fuel|lpg)/.test(text) || tab === 'petrol') return m.petrol;
  if (/(rupee|dollar|usd)/.test(text)) return m.rupee;
  if (/(tax|gst|itr)/.test(text)) return m.tax;
  if (tab === 'state') return m.state.replace('{state}', state);
  return m.general;
};

const emojiFor = (story: Story, tab: Tab) => {
  const text = story.headline.toLowerCase();
  if (/(gold|silver)/.test(text) || tab === 'gold') return '🥇';
  if (/(petrol|diesel|fuel|lpg)/.test(text) || tab === 'petrol') return '⛽';
  if (/(sensex|nifty|stock|market|shares)/.test(text) || tab === 'stock') return '📈';
  if (/(rbi|bank|loan|emi|interest)/.test(text)) return '🏦';
  if (/(tax|gst|itr|budget)/.test(text)) return '🧾';
  if (/(rupee|dollar)/.test(text)) return '💱';
  if (isCrisis(text)) return '🔴';
  return '📰';
};

const categoryFor = (story: Story, tab: Tab, state: string, lang: NewsLang = 'en') => {
  if (isCrisis(story.headline)) return STR[lang].crisis;
  if (tab === 'state') return state.toUpperCase();
  if (tab === 'gold') return STR[lang].gold;
  if (tab === 'stock') return STR[lang].market;
  if (tab === 'petrol') return `${STR[lang].petrol} · ${state}`;
  return STR[lang].economy;
};

const matchesTab = (story: Story, tab: Tab) => {
  const text = story.headline.toLowerCase();
  if (tab === 'gold') return /(gold|silver|bullion)/.test(text);
  if (tab === 'stock') return /(sensex|nifty|stock|shares|market|bse|nse)/.test(text);
  if (tab === 'petrol') return /(petrol|diesel|fuel|lpg|crude)/.test(text);
  return true;
};

export const News = () => {
  const [tab, setTab] = useState<Tab>('top');
  const [state, setState] = useState(() => {
    try { return localStorage.getItem('xpenzy-news-state') || 'Tamil Nadu'; } catch { return 'Tamil Nadu'; }
  });
  const [stories, setStories] = useState<Story[]>([]);
  const [rates, setRates] = useState<Rates | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [lang, setLang] = useState<NewsLang>(() => {
    try {
      const saved = localStorage.getItem('xpenzy-news-language');
      if (saved && NEWS_LANGS.some((l) => l.id === saved)) return saved as NewsLang;
      const app = localStorage.getItem('xpenzy-ai-chat-language');
      return app === 'hi' || app === 'ta' || app === 'te' ? app : 'en';
    } catch { return 'en'; }
  });
  const t = STR[lang];
  const changeLang = (value: NewsLang) => { setLang(value); try { localStorage.setItem('xpenzy-news-language', value); } catch { /* optional */ } };

  useEffect(() => {
    let cancelled = false;
    fetch(`${SUPABASE_URL}/functions/v1/market-rates`, { headers: { apikey: SUPABASE_PUBLISHABLE_KEY } })
      .then(async (response) => {
        if (!response.ok) throw new Error('rates unavailable');
        return response.json() as Promise<Rates>;
      })
      .then((data) => { if (!cancelled) setRates(data); })
      .catch(() => { if (!cancelled) setRates(null); });
    return () => { cancelled = true; };
  }, [reloadKey]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError('');
      try {
        const { data, error: invokeError } = await supabase.functions.invoke('ai-assistant', {
          body: {
            action: 'india_economy_news_rss',
            input: {
              state: tab === 'state' || tab === 'petrol' ? state : undefined,
              topic: tab,
              language: lang === 'tanglish' ? 'ta' : lang === 'hinglish' ? 'hi' : lang,
            },
          },
        });
        if (invokeError) throw invokeError;
        const list = Array.isArray(data?.stories)
          ? data.stories.filter((s: Story) => s && typeof s.headline === 'string' && s.headline)
          : [];
        if (!cancelled) setStories(list);
      } catch {
        if (!cancelled) {
          setStories([]);
          setError(STR[lang].error);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [tab, state, reloadKey, lang]);

  const visible = useMemo(() => {
    const filtered = stories.filter((story) => matchesTab(story, tab));
    return filtered.length ? filtered : stories;
  }, [stories, tab]);

  const breaking = visible.find((story) => isCrisis(story.headline)) || visible[0];
  const rest = visible.filter((story) => story !== breaking).slice(0, 9);
  const reportedPetrol = useMemo(() => {
    const text = visible.map((s) => `${s.headline} ${s.summary || ''}`).join(' ');
    const match = text.match(/₹\s?(\d{2,3}(?:\.\d{1,2})?)\s*(?:\/|per)\s*(?:litre|liter|l\b)/i);
    return match ? Number(match[1]) : null;
  }, [visible]);

  const changeState = (value: string) => {
    setState(value);
    try { localStorage.setItem('xpenzy-news-state', value); } catch { /* optional */ }
  };

  const tickerItem = (label: string, value?: string, change?: number | null) => (
    <span key={label} className="shrink-0">
      {label}{' '}
      <strong className={change == null ? 'text-amber-300' : change >= 0 ? 'text-green-300' : 'text-red-300'}>
        {value || '—'}{change != null ? ` ${change >= 0 ? '▲' : '▼'}${Math.abs(change).toFixed(2)}%` : ''}
      </strong>
    </span>
  );

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 pb-6">
      <section className="overflow-hidden rounded-[22px] bg-white text-foreground shadow-[0_16px_38px_rgba(0,0,0,0.12)] dark:border dark:border-[#2a2a2a] dark:bg-[#050505] dark:shadow-none">
        <div className="scrollbar-hide flex gap-5 overflow-x-auto bg-[#052e16] px-4 py-2.5 text-xs text-white" aria-label="Market ticker, delayed indicative rates">
          {tickerItem('SENSEX', rates ? inr(rates.sensex.value) : undefined, rates?.sensex.changePercent)}
          {tickerItem('NIFTY', rates ? inr(rates.nifty.value) : undefined, rates?.nifty.changePercent)}
          {tickerItem('GOLD 22K', rates ? `₹${inr(rates.gold.perGram22k)}/g` : undefined, rates?.gold.changePercent)}
          {tickerItem('SILVER', rates ? `₹${inr(rates.silver.perGram, 2)}/g` : undefined, rates?.silver.changePercent)}
          {tickerItem('USD', rates?.usdInr ? `₹${inr(rates.usdInr, 2)}` : undefined, null)}
        </div>

        <div className="p-4 sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="flex items-center gap-2 text-[22px] font-black leading-tight">
                <Newspaper className="h-6 w-6 text-green-700 dark:text-green-300" /> {t.title}
              </h1>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {t.sub}
                {rates?.asOf ? ` · ${new Date(rates.asOf).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : ''}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="rounded-full bg-red-600 px-2.5 py-1 text-[11px] font-extrabold text-white">● LIVE</span>
              <button type="button" onClick={() => setReloadKey((key) => key + 1)} aria-label="Refresh news" className="rounded-full bg-muted p-2 transition hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
              </button>
            </div>
          </div>

          <div className="scrollbar-hide mt-4 flex gap-5 overflow-x-auto border-b border-border text-sm" role="tablist" aria-label="News categories">
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                onClick={() => setTab(item.id)}
                className={cn(
                  'shrink-0 border-b-[3px] pb-2.5 font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  tab === item.id
                    ? 'border-green-600 text-green-700 dark:border-green-500 dark:text-green-300'
                    : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                {item.id === 'state' ? state : t[item.id]}
              </button>
            ))}
          </div>

          <div className="scrollbar-hide mt-3 flex gap-2 overflow-x-auto" role="group" aria-label="News language">
            {NEWS_LANGS.map((l) => (
              <button key={l.id} type="button" onClick={() => changeLang(l.id)} aria-pressed={lang === l.id}
                className={cn('shrink-0 rounded-full px-3 py-1.5 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  lang === l.id ? 'bg-green-600 text-white' : 'bg-muted text-muted-foreground hover:text-foreground')}>
                {l.label}
              </button>
            ))}
          </div>

          {(tab === 'state' || tab === 'petrol') && (
            <label className="mt-3 flex items-center justify-between gap-3 rounded-2xl bg-muted/60 px-3.5 py-2.5 text-sm">
              <span className="font-semibold">{t.myState}</span>
              <select
                value={state}
                onChange={(event) => changeState(event.target.value)}
                className="max-w-[60%] rounded-full border border-border bg-background px-3 py-1.5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label="Select state"
              >
                {STATES.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </label>
          )}

          {loading && (
            <div className="flex items-center justify-center gap-2 py-14 text-sm text-muted-foreground" role="status">
              <Loader2 className="h-5 w-5 animate-spin" /> {t.loading}
            </div>
          )}

          {!loading && error && (
            <div className="mt-4 flex items-start gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm" role="alert">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>{error}</span>
            </div>
          )}

          {!loading && !error && !breaking && (
            <p className="py-14 text-center text-sm text-muted-foreground">{t.none}</p>
          )}

          {!loading && breaking && (
            <>
              <a
                href={breaking.sourceUrl || breaking.publisherUrl || '#'}
                target="_blank"
                rel="noreferrer"
                className={cn(
                  'mt-4 block rounded-[18px] p-4 text-white transition hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  isCrisis(breaking.headline)
                    ? 'border border-red-500 bg-gradient-to-br from-[#450a0a] to-[#991b1b]'
                    : 'bg-gradient-to-br from-[#052e16] to-[#14532d]',
                )}
              >
                <small className="font-extrabold uppercase tracking-wide">
                  {isCrisis(breaking.headline) ? t.breaking : t.topStory}
                </small>
                <span className="mt-1.5 block text-[21px] font-black leading-snug">{cleanHeadline(breaking.headline)}</span>
                <span className="mt-1.5 block text-[13px] text-white/85">{meaningFor(breaking, tab, state, lang)}</span>
                <small className="mt-2 flex items-center gap-1 text-white/70">
                  {breaking.sourceTitle || 'News source'}{breaking.publishedAt ? ` · ${timeAgo(breaking.publishedAt)}` : ''}
                  <ExternalLink className="h-3 w-3" />
                </small>
              </a>

              {(tab === 'gold' || tab === 'top') && rates && (
                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  <div className="rounded-[18px] bg-gradient-to-br from-[#052e16] to-[#14532d] p-3.5 text-white">
                    <small>🥇 GOLD 22K</small>
                    <div className="text-xl font-black">₹{inr(rates.gold.perGram22k)}/g</div>
                    <small className="text-white/75">24K ₹{inr(rates.gold.perGram24k)}/g · {t.delayed}</small>
                  </div>
                  <div className="rounded-[18px] bg-gradient-to-br from-[#172554] to-[#1d4ed8] p-3.5 text-white">
                    <small>📈 SENSEX</small>
                    <div className="text-xl font-black">{inr(rates.sensex.value)}</div>
                    <small className="text-white/75">Nifty {inr(rates.nifty.value)} · {t.delayed}</small>
                  </div>
                </div>
              )}

              {tab === 'petrol' && (
                <div className="mt-3 rounded-[18px] border border-border bg-muted/40 p-4 dark:bg-white/5">
                  <div className="flex items-center justify-between gap-3">
                    <strong>⛽ {t.petrol} · {state}</strong>
                    <small className="text-muted-foreground">{t.common}</small>
                  </div>
                  {reportedPetrol && (
                    <div className="mt-2 text-2xl font-black">₹{inr(reportedPetrol, 2)}<span className="text-sm font-bold text-muted-foreground">/L</span></div>
                  )}
                  <div className="mt-3 space-y-2">
                    {PETROL_BRANDS.map((brand) => (
                      <div key={brand.name} className="flex items-center gap-3 rounded-xl bg-white/70 px-3 py-2 text-sm dark:bg-white/5">
                        <span className={cn('relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full text-xs font-black', brand.className)} aria-hidden>
                          {brand.short}
                          <img
                            src={`https://www.google.com/s2/favicons?domain=${brand.domain}&sz=64`}
                            alt=""
                            loading="lazy"
                            className="absolute inset-0 h-full w-full bg-white object-contain p-1"
                            onError={(event) => { event.currentTarget.style.display = 'none'; }}
                          />
                        </span>
                        <span className="flex-1 font-semibold">{brand.name}{brand.premium ? ' *' : ''}</span>
                        <span className="font-black">{reportedPetrol ? `₹${inr(reportedPetrol, 2)}/L` : '—'}</span>
                      </div>
                    ))}
                  </div>
                  <p className="mt-2.5 text-[11px] text-muted-foreground">{t.vary}</p>
                </div>
              )}

              <div>
                {rest.map((story, index) => (
                  <a
                    key={`${story.headline}-${index}`}
                    href={story.sourceUrl || story.publisherUrl || '#'}
                    target="_blank"
                    rel="noreferrer"
                    className="flex gap-3 border-b border-border/70 py-3.5 last:border-b-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="min-w-0 flex-1">
                      <small className="font-extrabold uppercase tracking-wide text-[#b8860b] dark:text-[#d4af37]">
                        {categoryFor(story, tab, state, lang)}
                      </small>
                      <span className="block font-bold leading-snug">{cleanHeadline(story.headline)}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">{meaningFor(story, tab, state, lang)}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {story.sourceTitle || 'News source'}{story.publishedAt ? ` · ${timeAgo(story.publishedAt)}` : ''}
                      </span>
                    </span>
                    <span className="flex h-[74px] w-[74px] shrink-0 items-center justify-center rounded-[14px] bg-gradient-to-br from-[#052e16] to-[#16a34a] text-3xl" aria-hidden>
                      {emojiFor(story, tab)}
                    </span>
                  </a>
                ))}
              </div>

              <p className="mt-3 text-center text-[11px] text-muted-foreground">
                {t.footer}
              </p>
            </>
          )}
        </div>
      </section>
    </div>
  );
};
