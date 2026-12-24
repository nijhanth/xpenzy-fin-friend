import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type AppLanguage = 'en' | 'ta' | 'hi' | 'te';
export const APP_LANGUAGE_KEY = 'xpenzy-app-language';
export const APP_LANGUAGE_EVENT = 'xpenzy-app-language-change';
export const languageOptions: Array<{ value: AppLanguage; label: string; native: string }> = [
  { value: 'en', label: 'English', native: 'English' },
  { value: 'ta', label: 'Tamil', native: 'தமிழ்' },
  { value: 'hi', label: 'Hindi', native: 'हिन्दी' },
  { value: 'te', label: 'Telugu', native: 'తెలుగు' },
];
export const localeFor = (l: AppLanguage) => ({ en: 'en-IN', ta: 'ta-IN', hi: 'hi-IN', te: 'te-IN' }[l]);
export const getSavedAppLanguage = (): AppLanguage => {
  try {
    const saved = window.localStorage.getItem(APP_LANGUAGE_KEY) || window.localStorage.getItem('xpenzy-ai-chat-language');
    return languageOptions.some((o) => o.value === saved) ? (saved as AppLanguage) : 'en';
  } catch { return 'en'; }
};

// key: [en, ta, hi, te] — missing/empty falls back to English.
const dict: Record<string, [string, string, string, string]> = {
  home: ['Home', 'முகப்பு', 'होम', 'హోమ్'],
  expenses: ['Expenses', 'செலவுகள்', 'खर्च', 'ఖర్చులు'],
  budgets: ['Budgets', 'பட்ஜெட்', 'बजट', 'బడ్జెట్లు'],
  budget: ['Budget', 'பட்ஜெட்', 'बजट', 'బడ్జెట్'],
  add: ['Add', 'சேர்', 'जोड़ें', 'జోడించు'],
  more: ['More', 'மேலும்', 'और', 'మరిన్ని'],
  income: ['Income', 'வருமானம்', 'आय', 'ఆదాయం'],
  savings: ['Savings', 'சேமிப்பு', 'बचत', 'పొదుపు'],
  investments: ['Investments', 'முதலீடுகள்', 'निवेश', 'పెట్టుబడులు'],
  investment: ['Investment', 'முதலீடு', 'निवेश', 'పెట్టుబడి'],
  calendar: ['Calendar', 'நாட்காட்டி', 'कैलेंडर', 'క్యాలెండర్'],
  reminders: ['Reminders', 'நினைவூட்டல்கள்', 'रिमाइंडर', 'రిమైండర్లు'],
  reminder: ['Reminder', 'நினைவூட்டல்', 'रिमाइंडर', 'రిమైండర్'],
  reports: ['Reports', 'அறிக்கைகள்', 'रिपोर्ट', 'నివేదికలు'],
  lendBorrow: ['Lend & Borrow','கொடுத்தல் & வாங்குதல்','उधार दिया / लिया','ఇచ్చిన / తీసుకున్న'],
  lendMoney: ['Lend money','பணம் கொடு','पैसे उधार दें','డబ్బు ఇవ్వండి'],
  borrowMoney: ['Borrow money','பணம் வாங்கு','पैसे उधार लें','డబ్బు తీసుకోండి'],
  toReceive: ['To receive','வர வேண்டியது','मिलना है','రావాలి'],
  toPay: ['To pay','கொடுக்க வேண்டியது','देना है','ఇవ్వాలి'],
  waitingApprovals: ['Waiting Approvals', 'காத்திருக்கும் ஒப்புதல்கள்', 'प्रतीक्षा अनुमोदन', 'వేచి ఉన్న ఆమోదాలు'],
  news: ['News', 'செய்திகள்', 'समाचार', 'వార్తలు'],
  subscription: ['Subscription', 'சந்தா', 'सदस्यता', 'సభ్యత్వం'],
  settings: ['Settings', 'அமைப்புகள்', 'सेटिंग्स', 'సెట్టింగులు'],
  expense: ['Expense', 'செலவு', 'खर्च', 'ఖర్చు'],
  current: ['Current', 'தற்போதைய', 'वर्तमान', 'ప్రస్తుతం'],
  allSections: ['All sections', 'அனைத்து பிரிவுகள்', 'सभी खंड', 'అన్ని విభాగాలు'],
  youAreIn: ['You are in', 'நீங்கள் இங்கே', 'आप यहाँ हैं', 'మీరు ఇక్కడ ఉన్నారు'],
  moneyOut: ['Money going out', 'பணம் வெளியே', 'पैसे बाहर', 'డబ్బు బయటకు'],
  moneyIn: ['Money coming in', 'பணம் உள்ளே', 'पैसे अंदर', 'డబ్బు లోపలికి'],
  newGoal: ['New savings goal', 'புதிய சேமிப்பு இலக்கு', 'नया बचत लक्ष्य', 'కొత్త పొదుపు లక్ష్యం'],
  addHolding: ['Add a holding', 'முதலீடு சேர்', 'निवेश जोड़ें', 'పెట్టుబడి జోడించు'],
  billDue: ['Bill or due date', 'பில் / கடைசி தேதி', 'बिल या देय तिथि', 'బిల్లు / గడువు తేదీ'],
  categoryLimit: ['Category limit', 'வகை வரம்பு', 'श्रेणी सीमा', 'వర్గ పరిమితి'],
  language: ['Language', 'மொழி', 'भाषा', 'భాష'],
  languageHint: ['App and AI reply language', 'ஆப் மற்றும் AI பதில் மொழி', 'ऐप और AI जवाब की भाषा', 'యాప్ మరియు AI సమాధాన భాష'],
  appearance: ['Appearance', 'தோற்றம்', 'दिखावट', 'రూపం'],
  accounts: ['Accounts', 'கணக்குகள்', 'खाते', 'ఖాతాలు'],
  security: ['Security', 'பாதுகாப்பு', 'सुरक्षा', 'భద్రత'],
  save: ['Save', 'சேமி', 'सहेजें', 'సేవ్ చేయి'],
  cancel: ['Cancel', 'ரத்து', 'रद्द करें', 'రద్దు'],
  delete: ['Delete', 'நீக்கு', 'हटाएँ', 'తొలగించు'],
  edit: ['Edit', 'திருத்து', 'बदलें', 'మార్చు'],
  amount: ['Amount', 'தொகை', 'राशि', 'మొత్తం'],
  date: ['Date', 'தேதி', 'तारीख', 'తేదీ'],
  category: ['Category', 'வகை', 'श्रेणी', 'వర్గం'],
  account: ['Account', 'கணக்கு', 'खाता', 'ఖాతా'],
  note: ['Note', 'குறிப்பு', 'नोट', 'గమనిక'],
  notes: ['Notes', 'குறிப்புகள்', 'नोट्स', 'గమనికలు'],
  optional: ['Optional', 'விருப்பம்', 'वैकल्पिक', 'ఐచ్ఛికం'],
  search: ['Search', 'தேடு', 'खोजें', 'వెతుకు'],
  thisMonth: ['This month', 'இந்த மாதம்', 'इस महीने', 'ఈ నెల'],
  lastMonth: ['Last month', 'கடந்த மாதம்', 'पिछले महीने', 'గత నెల'],
  all: ['All', 'அனைத்தும்', 'सभी', 'అన్నీ'],
  total: ['Total', 'மொத்தம்', 'कुल', 'మొత్తం'],
  actualCashLeft: ['Actual cash left', 'உண்மையான பணம் மீதம்', 'वास्तविक नकदी बची', 'అసలు నగదు మిగిలింది'],
  cashLeft: ['Cash left', 'பணம் மீதம்', 'नकदी बची', 'నగదు మిగిలింది'],
  planLeft: ['Plan left', 'திட்டம் மீதம்', 'योजना बची', 'ప్లాన్ మిగిలింది'],
  used: ['Used', 'பயன்படுத்தியது', 'उपयोग हुआ', 'వాడినది'],
  safePerDay: ['Safe', 'பாதுகாப்பு', 'सुरक्षित', 'సురక్షితం'],
  perDay: ['/day', '/நாள்', '/दिन', '/రోజు'],
  daysLeft: ['days left', 'நாட்கள் மீதம்', 'दिन बचे', 'రోజులు మిగిలాయి'],
  monthlyBudget: ['Monthly budget', 'மாதாந்திர பட்ஜெட்', 'मासिक बजट', 'నెలవారీ బడ్జెట్'],
  manage: ['Manage', 'நிர்வகி', 'प्रबंधित करें', 'నిర్వహించు'],
  addedIn: ['Added in', 'சேர்த்தது', 'जोड़ा गया', 'జోడించినది'],
  showMore: ['Show more', 'மேலும் காட்டு', 'और दिखाएँ', 'మరిన్ని చూపించు'],
  showing: ['Showing', 'காட்டுகிறது', 'दिखा रहा है', 'చూపిస్తోంది'],
  of: ['of', 'இல்', 'में से', 'లో'],
  top: ['Top', 'மேலே', 'ऊपर', 'పైకి'],
  addExpense: ['Add Expense', 'செலவு சேர்', 'खर्च जोड़ें', 'ఖర్చు జోడించు'],
  addIncome: ['Add Income', 'வருமானம் சேர்', 'आय जोड़ें', 'ఆదాయం జోడించు'],
  addMoney: ['Add money', 'பணம் சேர்', 'पैसे जोड़ें', 'డబ్బు జోడించు'],
  whereKept: ['Where is this money kept?', 'இந்த பணம் எங்கே வைக்கப்பட்டுள்ளது?', 'यह पैसे कहाँ रखे हैं?', 'ఈ డబ్బు ఎక్కడ ఉంచారు?'],
  fromAccount: ['From account', 'எந்த கணக்கிலிருந்து', 'किस खाते से', 'ఏ ఖాతా నుండి'],
  required: ['required', 'தேவை', 'आवश्यक', 'అవసరం'],
  enterAmount: ['Enter amount', 'தொகையை உள்ளிடவும்', 'राशि डालें', 'మొత్తం నమోదు చేయండి'],
  askAi: ['Ask AI', 'AI கேள்', 'AI से पूछें', 'AI ని అడగండి'],
  goodMorning: ['Good morning', 'காலை வணக்கம்', 'सुप्रभात', 'శుభోదయం'],
  goodAfternoon: ['Good afternoon', 'மதிய வணக்கம்', 'शुभ दोपहर', 'శుభ మధ్యాహ్నం'],
  goodEvening: ['Good evening', 'மாலை வணக்கம்', 'शुभ संध्या', 'శుభ సాయంత్రం'],
  loading: ['Loading', 'ஏற்றுகிறது', 'लोड हो रहा है', 'లోడ్ అవుతోంది'],
  retry: ['Retry', 'மீண்டும் முயற்சி', 'फिर कोशिश करें', 'మళ్లీ ప్రయత్నించు'],
  noExpenses: ['No expenses', 'செலவுகள் இல்லை', 'कोई खर्च नहीं', 'ఖర్చులు లేవు'],
  matchingExpenses: ['Matching expenses', 'பொருந்தும் செலவுகள்', 'मेल खाते खर्च', 'సరిపోలే ఖర్చులు'],
  allExpenses: ['All expenses', 'அனைத்து செலவுகள்', 'सभी खर्च', 'అన్ని ఖర్చులు'],
};
const idx: Record<AppLanguage, number> = { en: 0, ta: 1, hi: 2, te: 3 };
export const translate = (language: AppLanguage, key: string): string => {
  const row = dict[key];
  if (!row) return key;
  return row[idx[language]] || row[0];
};
export const formatMoney = (language: AppLanguage, value: number) =>
  new Intl.NumberFormat(localeFor(language), { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(value);
export const formatDateLocale = (language: AppLanguage, date: Date, options?: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(localeFor(language), options || { day: 'numeric', month: 'short', year: 'numeric' }).format(date);

interface Ctx { language: AppLanguage; setLanguage: (l: AppLanguage) => void; t: (key: string) => string; locale: string; }
const LanguageContext = createContext<Ctx>({ language: 'en', setLanguage: () => {}, t: (k) => translate('en', k), locale: 'en-IN' });
export const useLanguage = () => useContext(LanguageContext);

export const LanguageProvider = ({ children }: { children: ReactNode }) => {
  const [language, setLanguageState] = useState<AppLanguage>(getSavedAppLanguage);
  const setLanguage = useCallback((l: AppLanguage) => {
    setLanguageState(l);
    try {
      window.localStorage.setItem(APP_LANGUAGE_KEY, l);
      window.localStorage.setItem('xpenzy-ai-chat-language', l); // AI reply follows app language
    } catch { /* session only */ }
    window.dispatchEvent(new CustomEvent(APP_LANGUAGE_EVENT, { detail: l }));
  }, []);
  useEffect(() => {
    document.documentElement.lang = localeFor(language);
    const onChange = (e: Event) => { const l = (e as CustomEvent).detail as AppLanguage; if (l && l !== language) setLanguageState(l); };
    window.addEventListener(APP_LANGUAGE_EVENT, onChange);
    return () => window.removeEventListener(APP_LANGUAGE_EVENT, onChange);
  }, [language]);
  const value = useMemo<Ctx>(() => ({
    language, setLanguage, t: (k) => translate(language, k), locale: localeFor(language),
  }), [language, setLanguage]);
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
};
