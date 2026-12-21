import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ExternalLink, Loader2, Newspaper, RefreshCw } from 'lucide-react';
import { supabase, SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '@/integrations/supabase/client';
import { cn } from '@/lib/utils';
import { extractFuelPriceDetail } from '@/lib/fuelPrices';
import { newsCacheKey, newsFallbackAttempts, resolveNewsServed, romanizeHeadline } from '@/lib/newsDisplay';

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
  { name: 'Nayara', short: 'N', domain: 'nayaraenergy.com', className: 'bg-violet-600 text-white', premium: true },
];

// Indicative normal (govt brand) prices, 21 Dec 2026. Shown unless a
// headline clearly reports a price for the selected state/city.
const STATE_FUEL_PRICES: Record<string, { petrol: number; diesel: number; city: string }> = {
  'Tamil Nadu': { petrol: 107.76, diesel: 99.55, city: 'Chennai' },
  Delhi: { petrol: 102.12, diesel: 95.20, city: 'Delhi' },
  Maharashtra: { petrol: 111.21, diesel: 97.83, city: 'Mumbai' },
  'West Bengal': { petrol: 113.51, diesel: 99.82, city: 'Kolkata' },
  Karnataka: { petrol: 111.68, diesel: 99.56, city: 'Bengaluru' },
  Telangana: { petrol: 116.15, diesel: 104.23, city: 'Hyderabad' },
};

type NewsLang = 'en' | 'hi' | 'ta' | 'te' | 'ml' | 'kn' | 'bn' | 'mr' | 'gu' | 'pa' | 'or' | 'as' | 'ur' | 'tanglish' | 'hinglish';
const NEWS_LANGS: Array<{ id: NewsLang; label: string }> = [
  { id: 'en', label: 'English' }, { id: 'hi', label: 'हिन्दी' }, { id: 'ta', label: 'தமிழ்' },
  { id: 'te', label: 'తెలుగు' }, { id: 'ml', label: 'മലയാളം' }, { id: 'kn', label: 'ಕನ್ನಡ' }, { id: 'bn', label: 'বাংলা' }, { id: 'mr', label: 'मराठी' }, { id: 'gu', label: 'ગુજરાતી' }, { id: 'pa', label: 'ਪੰਜਾਬੀ' }, { id: 'or', label: 'ଓଡ଼ିଆ' }, { id: 'as', label: 'অসমীয়া' }, { id: 'ur', label: 'اردو' }, { id: 'tanglish', label: 'Tanglish' }, { id: 'hinglish', label: 'Hinglish' },
];
const STR: Record<NewsLang, Record<string, string>> = {
  en: { title:'Economy News', sub:'Simple meaning, no confusion · Rates delayed/indicative', top:'Top', india:'India', gold:'Gold', stock:'Stock', petrol:'Petrol', myState:'My state', loading:'Loading latest news…', error:'News could not be loaded. Check internet and try again.', none:'No recent news found in this section.', breaking:'🔴 Breaking · Crisis watch', topStory:'⭐ Top story', crisis:'🔴 Crisis watch', market:'Market', economy:'India Economy', common:'Common price for all brands', vary:'Price may vary by pump. Check pump price.', footer:'Headlines from news sources (Google/Bing/publisher RSS). Tap a story to read the full report at the source. This is information only, not financial advice.', delayed:'delayed' },
  hi: { title:'अर्थव्यवस्था समाचार', sub:'आसान मतलब, कोई उलझन नहीं · दरें विलंबित/संकेतात्मक', top:'मुख्य', india:'भारत', gold:'सोना', stock:'शेयर', petrol:'पेट्रोल', myState:'मेरा राज्य', loading:'ताज़ा समाचार लोड हो रहे हैं…', error:'समाचार लोड नहीं हुए। इंटरनेट जाँचकर फिर कोशिश करें।', none:'इस भाग में हाल के समाचार नहीं मिले।', breaking:'🔴 ब्रेकिंग · संकट निगरानी', topStory:'⭐ मुख्य समाचार', crisis:'🔴 संकट निगरानी', market:'बाज़ार', economy:'भारत अर्थव्यवस्था', common:'सभी ब्रांड के लिए समान कीमत', vary:'⚠️ कीमत डीलर और क्षेत्र के अनुसार बदल सकती है। Shell प्रीमियम पेट्रोल महँगा हो सकता है। पंप पर पुष्टि करें।', footer:'शीर्षक Google News RSS से। पूरी रिपोर्ट के लिए समाचार पर टैप करें। यह जानकारी है, वित्तीय सलाह नहीं।', delayed:'विलंबित' },
  ta: { title:'பொருளாதார செய்திகள்', sub:'எளிய விளக்கம், குழப்பம் இல்லை · விலைகள் தாமதமானவை', top:'முக்கியம்', india:'இந்தியா', gold:'தங்கம்', stock:'பங்கு', petrol:'பெட்ரோல்', myState:'என் மாநிலம்', loading:'சமீபத்திய செய்திகள் ஏற்றப்படுகின்றன…', error:'செய்திகளை ஏற்ற முடியவில்லை. இணையத்தைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.', none:'இந்தப் பிரிவில் சமீபத்திய செய்திகள் இல்லை.', breaking:'🔴 அவசரம் · நெருக்கடி கண்காணிப்பு', topStory:'⭐ முக்கிய செய்தி', crisis:'🔴 நெருக்கடி கண்காணிப்பு', market:'சந்தை', economy:'இந்திய பொருளாதாரம்', common:'எல்லா பிராண்டுகளுக்கும் பொது விலை', vary:'⚠️ விலை டீலர் மற்றும் பகுதியைப் பொறுத்து மாறலாம். Shell பிரீமியம் பெட்ரோல் அதிகமாக இருக்கலாம். பம்பில் உறுதிப்படுத்தவும்.', footer:'தலைப்புகள் Google News RSS இலிருந்து. முழு அறிக்கைக்கு செய்தியைத் தட்டவும். இது தகவல் மட்டுமே, நிதி ஆலோசனை அல்ல.', delayed:'தாமதம்' },
  te: { title:'ఆర్థిక వార్తలు', sub:'సులభమైన అర్థం, గందరగోళం లేదు · ధరలు ఆలస్యం/సూచనాత్మకం', top:'ప్రధానం', india:'భారతదేశం', gold:'బంగారం', stock:'షేర్లు', petrol:'పెట్రోల్', myState:'నా రాష్ట్రం', loading:'తాజా వార్తలు లోడ్ అవుతున్నాయి…', error:'వార్తలు లోడ్ కాలేదు. ఇంటర్నెట్ చూసి మళ్లీ ప్రయత్నించండి.', none:'ఈ విభాగంలో తాజా వార్తలు లేవు.', breaking:'🔴 బ్రేకింగ్ · సంక్షోభ పర్యవేక్షణ', topStory:'⭐ ప్రధాన వార్త', crisis:'🔴 సంక్షోభ పర్యవేక్షణ', market:'మార్కెట్', economy:'భారత ఆర్థిక వ్యవస్థ', common:'అన్ని బ్రాండ్‌లకు ఉమ్మడి ధర', vary:'⚠️ ధర డీలర్ మరియు ప్రాంతం బట్టి మారవచ్చు. Shell ప్రీమియం పెట్రోల్ ఎక్కువ ఉండవచ్చు. పంప్ వద్ద నిర్ధారించండి.', footer:'శీర్షికలు Google News RSS నుండి. పూర్తి నివేదిక కోసం వార్తను నొక్కండి. ఇది సమాచారం మాత్రమే, ఆర్థిక సలహా కాదు.', delayed:'ఆలస్యం' },
  ml: { title:'സാമ്പത്തിക വാർത്തകൾ', sub:'ലളിതമായ അർത്ഥം, ആശയക്കുഴപ്പമില്ല · നിരക്കുകൾ വൈകിയത്', top:'പ്രധാനം', india:'ഇന്ത്യ', gold:'സ്വർണം', stock:'ഓഹരി', petrol:'പെട്രോൾ', myState:'എന്റെ സംസ്ഥാനം', loading:'ഏറ്റവും പുതിയ വാർത്തകൾ ലോഡ് ചെയ്യുന്നു…', error:'വാർത്തകൾ ലോഡ് ചെയ്യാനായില്ല. ഇന്റർനെറ്റ് പരിശോധിച്ച് വീണ്ടും ശ്രമിക്കുക.', none:'ഈ വിഭാഗത്തിൽ സമീപകാല വാർത്തകളില്ല.', breaking:'🔴 ബ്രേക്കിംഗ് · പ്രതിസന്ധി നിരീക്ഷണം', topStory:'⭐ പ്രധാന വാർത്ത', crisis:'🔴 പ്രതിസന്ധി നിരീക്ഷണം', market:'വിപണി', economy:'ഇന്ത്യൻ സമ്പദ്‌വ്യവസ്ഥ', common:'എല്ലാ ബ്രാൻഡുകൾക്കും പൊതു വില', vary:'⚠️ വില ഡീലറും പ്രദേശവും അനുസരിച്ച് മാറാം. Shell പ്രീമിയം പെട്രോളിന് കൂടുതൽ വിലയാകാം. പമ്പിൽ ഉറപ്പാക്കുക.', footer:'തലക്കെട്ടുകൾ Google News RSS-ൽ നിന്ന്. പൂർണ്ണ റിപ്പോർട്ടിന് വാർത്ത ടാപ്പ് ചെയ്യുക. ഇത് വിവരം മാത്രമാണ്, സാമ്പത്തിക ഉപദേശമല്ല.', delayed:'വൈകിയത്' },
  kn: { title:'ಆರ್ಥಿಕ ಸುದ್ದಿ', sub:'ಸರಳ ಅರ್ಥ, ಗೊಂದಲವಿಲ್ಲ · ದರಗಳು ವಿಳಂಬ', top:'ಮುಖ್ಯ', india:'ಭಾರತ', gold:'ಚಿನ್ನ', stock:'ಷೇರು', petrol:'ಪೆಟ್ರೋಲ್', myState:'ನನ್ನ ರಾಜ್ಯ', loading:'ಇತ್ತೀಚಿನ ಸುದ್ದಿ ಲೋಡ್ ಆಗುತ್ತಿದೆ…', error:'ಸುದ್ದಿ ಲೋಡ್ ಆಗಲಿಲ್ಲ. ಇಂಟರ್ನೆಟ್ ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.', none:'ಈ ವಿಭಾಗದಲ್ಲಿ ಇತ್ತೀಚಿನ ಸುದ್ದಿ ಇಲ್ಲ.', breaking:'🔴 ಬ್ರೇಕಿಂಗ್ · ಬಿಕ್ಕಟ್ಟು ವೀಕ್ಷಣೆ', topStory:'⭐ ಮುಖ್ಯ ಸುದ್ದಿ', crisis:'🔴 ಬಿಕ್ಕಟ್ಟು ವೀಕ್ಷಣೆ', market:'ಮಾರುಕಟ್ಟೆ', economy:'ಭಾರತದ ಆರ್ಥಿಕತೆ', common:'ಎಲ್ಲಾ ಬ್ರ್ಯಾಂಡ್‌ಗಳಿಗೆ ಸಾಮಾನ್ಯ ಬೆಲೆ', vary:'⚠️ ಬೆಲೆ ಡೀಲರ್ ಮತ್ತು ಪ್ರದೇಶದಂತೆ ಬದಲಾಗಬಹುದು. Shell ಪ್ರೀಮಿಯಂ ಪೆಟ್ರೋಲ್ ಹೆಚ್ಚಾಗಬಹುದು. ಪಂಪ್‌ನಲ್ಲಿ ಖಚಿತಪಡಿಸಿ.', footer:'ಶೀರ್ಷಿಕೆಗಳು Google News RSS ನಿಂದ. ಪೂರ್ಣ ವರದಿಗೆ ಸುದ್ದಿ ಟ್ಯಾಪ್ ಮಾಡಿ. ಇದು ಮಾಹಿತಿ ಮಾತ್ರ, ಹಣಕಾಸು ಸಲಹೆಯಲ್ಲ.', delayed:'ವಿಳಂಬ' },
  bn: { title:'অর্থনৈতিক খবর', sub:'সহজ অর্থ, কোনো বিভ্রান্তি নয় · দাম বিলম্বিত', top:'প্রধান', india:'ভারত', gold:'সোনা', stock:'শেয়ার', petrol:'পেট্রোল', myState:'আমার রাজ্য', loading:'সর্বশেষ খবর লোড হচ্ছে…', error:'খবর লোড হয়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।', none:'এই বিভাগে সাম্প্রতিক খবর নেই।', breaking:'🔴 ব্রেকিং · সংকট নজর', topStory:'⭐ প্রধান খবর', crisis:'🔴 সংকট নজর', market:'বাজার', economy:'ভারতের অর্থনীতি', common:'সব ব্র্যান্ডের জন্য একই দাম', vary:'⚠️ দাম ডিলার ও এলাকা অনুযায়ী বদলাতে পারে। Shell প্রিমিয়াম পেট্রোল বেশি হতে পারে। পাম্পে নিশ্চিত করুন।', footer:'শিরোনাম Google News RSS থেকে। পুরো রিপোর্টের জন্য খবরে ট্যাপ করুন। এটি তথ্য মাত্র, আর্থিক পরামর্শ নয়।', delayed:'বিলম্বিত' },
  mr: { title:'आर्थिक बातम्या', sub:'सोपा अर्थ, गोंधळ नाही · दर विलंबित', top:'मुख्य', india:'भारत', gold:'सोने', stock:'शेअर', petrol:'पेट्रोल', myState:'माझे राज्य', loading:'ताज्या बातम्या लोड होत आहेत…', error:'बातम्या लोड झाल्या नाहीत. इंटरनेट तपासून पुन्हा प्रयत्न करा.', none:'या विभागात अलीकडील बातम्या नाहीत.', breaking:'🔴 ब्रेकिंग · संकट निरीक्षण', topStory:'⭐ मुख्य बातमी', crisis:'🔴 संकट निरीक्षण', market:'बाजार', economy:'भारताची अर्थव्यवस्था', common:'सर्व ब्रँडसाठी समान किंमत', vary:'⚠️ किंमत डीलर व भागानुसार बदलू शकते. Shell प्रीमियम पेट्रोल महाग असू शकते. पंपावर खात्री करा.', footer:'मथळे Google News RSS मधून. पूर्ण अहवालासाठी बातमीवर टॅप करा. ही माहिती आहे, आर्थिक सल्ला नाही.', delayed:'विलंबित' },
  gu: { title:'આર્થિક સમાચાર', sub:'સરળ અર્થ, કોઈ મૂંઝવણ નહીં · દર વિલંબિત', top:'મુખ્ય', india:'ભારત', gold:'સોનું', stock:'શેર', petrol:'પેટ્રોલ', myState:'મારું રાજ્ય', loading:'તાજા સમાચાર લોડ થઈ રહ્યા છે…', error:'સમાચાર લોડ થયા નહીં. ઇન્ટરનેટ તપાસી ફરી પ્રયત્ન કરો.', none:'આ વિભાગમાં તાજા સમાચાર નથી.', breaking:'🔴 બ્રેકિંગ · સંકટ નજર', topStory:'⭐ મુખ્ય સમાચાર', crisis:'🔴 સંકટ નજર', market:'બજાર', economy:'ભારતનું અર્થતંત્ર', common:'બધા બ્રાન્ડ માટે સામાન્ય કિંમત', vary:'⚠️ કિંમત ડીલર અને વિસ્તાર પ્રમાણે બદલાઈ શકે છે. Shell પ્રીમિયમ પેટ્રોલ મોંઘું હોઈ શકે. પંપ પર ખાતરી કરો.', footer:'હેડલાઇન Google News RSS માંથી. સંપૂર્ણ રિપોર્ટ માટે સમાચાર ટેપ કરો. આ માહિતી છે, નાણાકીય સલાહ નથી.', delayed:'વિલંબિત' },
  pa: { title:'ਆਰਥਿਕ ਖ਼ਬਰਾਂ', sub:'ਸੌਖਾ ਮਤਲਬ, ਕੋਈ ਉਲਝਣ ਨਹੀਂ · ਦਰਾਂ ਦੇਰੀ ਨਾਲ', top:'ਮੁੱਖ', india:'ਭਾਰਤ', gold:'ਸੋਨਾ', stock:'ਸ਼ੇਅਰ', petrol:'ਪੈਟਰੋਲ', myState:'ਮੇਰਾ ਰਾਜ', loading:'ਤਾਜ਼ਾ ਖ਼ਬਰਾਂ ਲੋਡ ਹੋ ਰਹੀਆਂ ਹਨ…', error:'ਖ਼ਬਰਾਂ ਲੋਡ ਨਹੀਂ ਹੋਈਆਂ। ਇੰਟਰਨੈੱਟ ਵੇਖ ਕੇ ਫਿਰ ਕੋਸ਼ਿਸ਼ ਕਰੋ।', none:'ਇਸ ਹਿੱਸੇ ਵਿੱਚ ਹਾਲੀਆ ਖ਼ਬਰਾਂ ਨਹੀਂ।', breaking:'🔴 ਬ੍ਰੇਕਿੰਗ · ਸੰਕਟ ਨਿਗਰਾਨੀ', topStory:'⭐ ਮੁੱਖ ਖ਼ਬਰ', crisis:'🔴 ਸੰਕਟ ਨਿਗਰਾਨੀ', market:'ਬਾਜ਼ਾਰ', economy:'ਭਾਰਤ ਦੀ ਅਰਥਵਿਵਸਥਾ', common:'ਸਭ ਬ੍ਰਾਂਡਾਂ ਲਈ ਸਾਂਝੀ ਕੀਮਤ', vary:'⚠️ ਕੀਮਤ ਡੀਲਰ ਅਤੇ ਇਲਾਕੇ ਅਨੁਸਾਰ ਬਦਲ ਸਕਦੀ ਹੈ। Shell ਪ੍ਰੀਮੀਅਮ ਪੈਟਰੋਲ ਮਹਿੰਗਾ ਹੋ ਸਕਦਾ ਹੈ। ਪੰਪ ਤੇ ਪੱਕਾ ਕਰੋ।', footer:'ਸਿਰਲੇਖ Google News RSS ਤੋਂ। ਪੂਰੀ ਰਿਪੋਰਟ ਲਈ ਖ਼ਬਰ ਟੈਪ ਕਰੋ। ਇਹ ਜਾਣਕਾਰੀ ਹੈ, ਵਿੱਤੀ ਸਲਾਹ ਨਹੀਂ।', delayed:'ਦੇਰੀ' },
  or: { title:'ଆର୍ଥିକ ଖବର', sub:'ସହଜ ଅର୍ଥ, ଦ୍ୱନ୍ଦ୍ୱ ନାହିଁ · ଦର ବିଳମ୍ବିତ', top:'ମୁଖ୍ୟ', india:'ଭାରତ', gold:'ସୁନା', stock:'ସେୟାର', petrol:'ପେଟ୍ରୋଲ', myState:'ମୋ ରାଜ୍ୟ', loading:'ସଦ୍ୟ ଖବର ଲୋଡ୍ ହେଉଛି…', error:'ଖବର ଲୋଡ୍ ହେଲା ନାହିଁ। ଇଣ୍ଟରନେଟ୍ ଦେଖି ପୁଣି ଚେଷ୍ଟା କରନ୍ତୁ।', none:'ଏହି ବିଭାଗରେ ସାମ୍ପ୍ରତିକ ଖବର ନାହିଁ।', breaking:'🔴 ବ୍ରେକିଙ୍ଗ୍ · ସଙ୍କଟ ନଜର', topStory:'⭐ ମୁଖ୍ୟ ଖବର', crisis:'🔴 ସଙ୍କଟ ନଜର', market:'ବଜାର', economy:'ଭାରତ ଅର୍ଥନୀତି', common:'ସବୁ ବ୍ରାଣ୍ଡ ପାଇଁ ସାଧାରଣ ଦାମ', vary:'⚠️ ଦାମ ଡିଲର ଓ ଅଞ୍ଚଳ ଅନୁସାରେ ବଦଳିପାରେ। Shell ପ୍ରିମିୟମ ପେଟ୍ରୋଲ ଅଧିକ ହୋଇପାରେ। ପମ୍ପରେ ନିଶ୍ଚିତ କରନ୍ତୁ।', footer:'ଶୀର୍ଷକ Google News RSS ରୁ। ପୂର୍ଣ୍ଣ ରିପୋର୍ଟ ପାଇଁ ଖବର ଟ୍ୟାପ୍ କରନ୍ତୁ। ଏହା ସୂଚନା ମାତ୍ର, ଆର୍ଥିକ ପରାମର୍ଶ ନୁହେଁ।', delayed:'ବିଳମ୍ବିତ' },
  as: { title:'অৰ্থনৈতিক বাতৰি', sub:'সহজ অৰ্থ, বিভ্ৰান্তি নাই · দাম পলম', top:'মুখ্য', india:'ভাৰত', gold:'সোণ', stock:'শ্বেয়াৰ', petrol:'পেট্ৰল', myState:'মোৰ ৰাজ্য', loading:'শেহতীয়া বাতৰি লোড হৈ আছে…', error:'বাতৰি লোড নহ’ল। ইণ্টাৰনেট চাই আকৌ চেষ্টা কৰক।', none:'এই শাখাত শেহতীয়া বাতৰি নাই।', breaking:'🔴 ব্ৰেকিং · সংকট নিৰীক্ষণ', topStory:'⭐ মুখ্য বাতৰি', crisis:'🔴 সংকট নিৰীক্ষণ', market:'বজাৰ', economy:'ভাৰতৰ অৰ্থনীতি', common:'সকলো ব্ৰেণ্ডৰ বাবে উমৈহতীয়া দাম', vary:'⚠️ দাম ডিলাৰ আৰু অঞ্চল অনুসৰি সলনি হ’ব পাৰে। Shell প্ৰিমিয়াম পেট্ৰল বেছি হ’ব পাৰে। পাম্পত নিশ্চিত কৰক।', footer:'শিৰোনাম Google News RSS ৰ পৰা। সম্পূৰ্ণ প্ৰতিবেদনৰ বাবে বাতৰি টেপ কৰক। এইটো তথ্যহে, বিত্তীয় পৰামৰ্শ নহয়।', delayed:'পলম' },
  ur: { title:'معاشی خبریں', sub:'آسان مطلب، کوئی الجھن نہیں · قیمتیں تاخیر سے', top:'اہم', india:'بھارت', gold:'سونا', stock:'شیئر', petrol:'پیٹرول', myState:'میری ریاست', loading:'تازہ خبریں لوڈ ہو رہی ہیں…', error:'خبریں لوڈ نہیں ہوئیں۔ انٹرنیٹ دیکھ کر دوبارہ کوشش کریں۔', none:'اس حصے میں حالیہ خبریں نہیں ہیں۔', breaking:'🔴 بریکنگ · بحران نگرانی', topStory:'⭐ اہم خبر', crisis:'🔴 بحران نگرانی', market:'بازار', economy:'بھارت کی معیشت', common:'تمام برانڈز کے لیے مشترکہ قیمت', vary:'⚠️ قیمت ڈیلر اور علاقے کے مطابق بدل سکتی ہے۔ Shell پریمیم پیٹرول مہنگا ہو سکتا ہے۔ پمپ پر تصدیق کریں۔', footer:'سرخیاں Google News RSS سے۔ مکمل رپورٹ کے لیے خبر ٹیپ کریں۔ یہ معلومات ہے، مالی مشورہ نہیں۔', delayed:'تاخیر' },
  tanglish: { title:'Economy News', sub:'Simple meaning, confusion illa · Rates delayed', top:'Top', india:'India', gold:'Gold', stock:'Stock', petrol:'Petrol', myState:'En state', loading:'Latest news load aagudhu…', error:'News load aagala. Internet check panni again try pannunga.', none:'Indha section la recent news illa.', breaking:'🔴 Breaking · Crisis watch', topStory:'⭐ Top story', crisis:'🔴 Crisis watch', market:'Market', economy:'India Economy', common:'Ella brand kum common price', vary:'⚠️ Price dealer / area poruthu maaralam. Shell premium petrol adhigam irukkalam. Pump la confirm pannunga.', footer:'Headlines Google News RSS. Full report ku story tap pannunga. Idhu information dhaan, financial advice illa.', delayed:'delayed' },
  hinglish: { title:'Economy News', sub:'Simple matlab, confusion nahi · Rates delayed', top:'Top', india:'India', gold:'Gold', stock:'Stock', petrol:'Petrol', myState:'Mera state', loading:'Latest news load ho rahi hai…', error:'News load nahi hui. Internet check karke phir try karo.', none:'Is section mein recent news nahi mili.', breaking:'🔴 Breaking · Crisis watch', topStory:'⭐ Top story', crisis:'🔴 Crisis watch', market:'Market', economy:'India Economy', common:'Sab brand ke liye common price', vary:'⚠️ Price dealer / area se badal sakta hai. Shell premium petrol mehenga ho sakta hai. Pump par confirm karo.', footer:'Headlines Google News RSS se. Full report ke liye story tap karo. Yeh information hai, financial advice nahi.', delayed:'delayed' },
};
const MEANING: Record<NewsLang, Record<string, string>> = {
  en: { rbi:'Meaning: Loan EMI and FD rates may change. Check your EMI budget.', inflation:'Meaning: Daily expenses may go up. Keep emergency money ready.', gold:'Meaning: Your gold/silver investment value may change. See Investments.', stock:'Meaning: Mutual fund and stock values may move. Do not panic on one day.', petrol:'Meaning: Travel and delivery costs may change. Price varies by dealer.', rupee:'Meaning: Imported items and foreign travel may cost more or less.', tax:'Meaning: Check tax dates and keep your records ready.', state:'Meaning: This may affect prices, jobs or schemes in {state}.', general:'Meaning: This may affect prices, income or investments in India.' },
  hi: { rbi:'मतलब: लोन EMI और FD दरें बदल सकती हैं। अपना EMI बजट जाँचें।', inflation:'मतलब: रोज़ का खर्च बढ़ सकता है। आपातकालीन पैसे तैयार रखें।', gold:'मतलब: आपके सोने/चाँदी निवेश का मूल्य बदल सकता है। Investments देखें।', stock:'मतलब: म्यूचुअल फंड और शेयर मूल्य बदल सकते हैं। एक दिन में घबराएँ नहीं।', petrol:'मतलब: यात्रा और डिलीवरी खर्च बदल सकता है। कीमत डीलर अनुसार बदलती है।', rupee:'मतलब: आयातित सामान और विदेश यात्रा महँगी या सस्ती हो सकती है।', tax:'मतलब: कर तिथियाँ जाँचें और रिकॉर्ड तैयार रखें।', state:'मतलब: यह {state} में कीमतों, नौकरियों या योजनाओं को प्रभावित कर सकता है।', general:'मतलब: यह भारत में कीमतों, आय या निवेश को प्रभावित कर सकता है।' },
  ta: { rbi:'விளக்கம்: கடன் EMI மற்றும் FD வட்டி மாறலாம். உங்கள் EMI பட்ஜெட்டைச் சரிபார்க்கவும்.', inflation:'விளக்கம்: தினசரி செலவுகள் அதிகரிக்கலாம். அவசரப் பணத்தைத் தயாராக வைக்கவும்.', gold:'விளக்கம்: உங்கள் தங்கம்/வெள்ளி முதலீட்டு மதிப்பு மாறலாம். Investments பார்க்கவும்.', stock:'விளக்கம்: மியூச்சுவல் ஃபண்ட் மற்றும் பங்கு மதிப்புகள் மாறலாம். ஒரு நாளில் பதற்றமடைய வேண்டாம்.', petrol:'விளக்கம்: பயணம் மற்றும் டெலிவரி செலவுகள் மாறலாம். விலை டீலரைப் பொறுத்து மாறும்.', rupee:'விளக்கம்: இறக்குமதி பொருட்கள் மற்றும் வெளிநாட்டு பயணம் அதிகம்/குறைவாக இருக்கலாம்.', tax:'விளக்கம்: வரி தேதிகளைச் சரிபார்த்து பதிவுகளைத் தயாராக வைக்கவும்.', state:'விளக்கம்: இது {state} இல் விலைகள், வேலைகள் அல்லது திட்டங்களைப் பாதிக்கலாம்.', general:'விளக்கம்: இது இந்தியாவில் விலைகள், வருமானம் அல்லது முதலீடுகளைப் பாதிக்கலாம்.' },
  te: { rbi:'అర్థం: లోన్ EMI మరియు FD వడ్డీ మారవచ్చు. మీ EMI బడ్జెట్ చూడండి.', inflation:'అర్థం: రోజువారీ ఖర్చులు పెరగవచ్చు. అత్యవసర డబ్బు సిద్ధంగా ఉంచండి.', gold:'అర్థం: మీ బంగారం/వెండి పెట్టుబడి విలువ మారవచ్చు. Investments చూడండి.', stock:'అర్థం: మ్యూచువల్ ఫండ్ మరియు షేర్ విలువలు మారవచ్చు. ఒక రోజులో భయపడకండి.', petrol:'అర్థం: ప్రయాణం మరియు డెలివరీ ఖర్చులు మారవచ్చు. ధర డీలర్ బట్టి మారుతుంది.', rupee:'అర్థం: దిగుమతి వస్తువులు మరియు విదేశీ ప్రయాణం ఎక్కువ/తక్కువ కావచ్చు.', tax:'అర్థం: పన్ను తేదీలు చూసి రికార్డులు సిద్ధంగా ఉంచండి.', state:'అర్థం: ఇది {state} లో ధరలు, ఉద్యోగాలు లేదా పథకాలను ప్రభావితం చేయవచ్చు.', general:'అర్థం: ఇది భారతదేశంలో ధరలు, ఆదాయం లేదా పెట్టుబడులను ప్రభావితం చేయవచ్చు.' },
  ml: { rbi:'അർത്ഥം: വായ്പ EMI, FD നിരക്കുകൾ മാറാം. EMI ബജറ്റ് പരിശോധിക്കുക.', inflation:'അർത്ഥം: ദൈനംദിന ചെലവ് കൂടാം. അടിയന്തര പണം തയ്യാറാക്കുക.', gold:'അർത്ഥം: നിങ്ങളുടെ സ്വർണം/വെള്ളി നിക്ഷേപ മൂല്യം മാറാം. Investments കാണുക.', stock:'അർത്ഥം: മ്യൂച്വൽ ഫണ്ട്, ഓഹരി മൂല്യങ്ങൾ മാറാം. ഒരു ദിവസത്തിൽ ഭയപ്പെടരുത്.', petrol:'അർത്ഥം: യാത്ര, ഡെലിവറി ചെലവ് മാറാം. വില ഡീലറെ ആശ്രയിച്ചിരിക്കുന്നു.', rupee:'അർത്ഥം: ഇറക്കുമതി സാധനങ്ങൾ, വിദേശയാത്ര ചെലവ് മാറാം.', tax:'അർത്ഥം: നികുതി തീയതികൾ പരിശോധിച്ച് രേഖകൾ തയ്യാറാക്കുക.', state:'അർത്ഥം: ഇത് {state}-ൽ വില, ജോലി, പദ്ധതികളെ ബാധിക്കാം.', general:'അർത്ഥം: ഇത് ഇന്ത്യയിൽ വില, വരുമാനം, നിക്ഷേപങ്ങളെ ബാധിക്കാം.' },
  kn: { rbi:'ಅರ್ಥ: ಸಾಲ EMI, FD ದರಗಳು ಬದಲಾಗಬಹುದು. EMI ಬಜೆಟ್ ಪರಿಶೀಲಿಸಿ.', inflation:'ಅರ್ಥ: ದಿನನಿತ್ಯದ ಖರ್ಚು ಹೆಚ್ಚಬಹುದು. ತುರ್ತು ಹಣ ಸಿದ್ಧವಾಗಿಡಿ.', gold:'ಅರ್ಥ: ನಿಮ್ಮ ಚಿನ್ನ/ಬೆಳ್ಳಿ ಹೂಡಿಕೆ ಮೌಲ್ಯ ಬದಲಾಗಬಹುದು. Investments ನೋಡಿ.', stock:'ಅರ್ಥ: ಮ್ಯೂಚುವಲ್ ಫಂಡ್, ಷೇರು ಮೌಲ್ಯಗಳು ಬದಲಾಗಬಹುದು. ಒಂದು ದಿನದಲ್ಲಿ ಹೆದರಬೇಡಿ.', petrol:'ಅರ್ಥ: ಪ್ರಯಾಣ, ಡೆಲಿವರಿ ಖರ್ಚು ಬದಲಾಗಬಹುದು. ಬೆಲೆ ಡೀಲರ್ ಮೇಲೆ ಅವಲಂಬಿತ.', rupee:'ಅರ್ಥ: ಆಮದು ವಸ್ತುಗಳು, ವಿದೇಶ ಪ್ರಯಾಣ ಖರ್ಚು ಬದಲಾಗಬಹುದು.', tax:'ಅರ್ಥ: ತೆರಿಗೆ ದಿನಾಂಕಗಳನ್ನು ಪರಿಶೀಲಿಸಿ ದಾಖಲೆಗಳನ್ನು ಸಿದ್ಧವಾಗಿಡಿ.', state:'ಅರ್ಥ: ಇದು {state} ನಲ್ಲಿ ಬೆಲೆ, ಉದ್ಯೋಗ, ಯೋಜನೆಗಳ ಮೇಲೆ ಪರಿಣಾಮ ಬೀರಬಹುದು.', general:'ಅರ್ಥ: ಇದು ಭಾರತದಲ್ಲಿ ಬೆಲೆ, ಆದಾಯ, ಹೂಡಿಕೆಗಳ ಮೇಲೆ ಪರಿಣಾಮ ಬೀರಬಹುದು.' },
  bn: { rbi:'অর্থ: ঋণ EMI ও FD-র হার বদলাতে পারে। EMI বাজেট দেখুন।', inflation:'অর্থ: দৈনন্দিন খরচ বাড়তে পারে। জরুরি টাকা তৈরি রাখুন।', gold:'অর্থ: আপনার সোনা/রুপো বিনিয়োগের মূল্য বদলাতে পারে। Investments দেখুন।', stock:'অর্থ: মিউচুয়াল ফান্ড ও শেয়ারের মূল্য বদলাতে পারে। এক দিনে ভয় পাবেন না।', petrol:'অর্থ: যাতায়াত ও ডেলিভারি খরচ বদলাতে পারে। দাম ডিলার অনুযায়ী বদলায়।', rupee:'অর্থ: আমদানি জিনিস ও বিদেশ ভ্রমণের খরচ বদলাতে পারে।', tax:'অর্থ: করের তারিখ দেখে নথি তৈরি রাখুন।', state:'অর্থ: এটি {state}-এ দাম, চাকরি বা প্রকল্পে প্রভাব ফেলতে পারে।', general:'অর্থ: এটি ভারতে দাম, আয় বা বিনিয়োগে প্রভাব ফেলতে পারে।' },
  mr: { rbi:'अर्थ: कर्ज EMI आणि FD दर बदलू शकतात. EMI बजेट तपासा.', inflation:'अर्थ: दैनंदिन खर्च वाढू शकतो. आणीबाणीचे पैसे तयार ठेवा.', gold:'अर्थ: तुमच्या सोने/चांदी गुंतवणुकीचे मूल्य बदलू शकते. Investments पहा.', stock:'अर्थ: म्युच्युअल फंड आणि शेअर मूल्ये बदलू शकतात. एका दिवसात घाबरू नका.', petrol:'अर्थ: प्रवास व डिलिव्हरी खर्च बदलू शकतो. किंमत डीलरनुसार बदलते.', rupee:'अर्थ: आयात वस्तू व परदेश प्रवास खर्च बदलू शकतो.', tax:'अर्थ: कर तारखा तपासून नोंदी तयार ठेवा.', state:'अर्थ: याचा {state} मधील किंमती, नोकऱ्या किंवा योजनांवर परिणाम होऊ शकतो.', general:'अर्थ: याचा भारतातील किंमती, उत्पन्न किंवा गुंतवणुकीवर परिणाम होऊ शकतो.' },
  gu: { rbi:'અર્થ: લોન EMI અને FD દર બદલાઈ શકે છે. EMI બજેટ તપાસો.', inflation:'અર્થ: રોજિંદો ખર્ચ વધી શકે છે. કટોકટીના પૈસા તૈયાર રાખો.', gold:'અર્થ: તમારા સોના/ચાંદી રોકાણનું મૂલ્ય બદલાઈ શકે છે. Investments જુઓ.', stock:'અર્થ: મ્યુચ્યુઅલ ફંડ અને શેર મૂલ્યો બદલાઈ શકે છે. એક દિવસમાં ડરશો નહીં.', petrol:'અર્થ: મુસાફરી અને ડિલિવરી ખર્ચ બદલાઈ શકે છે. કિંમત ડીલર પ્રમાણે બદલાય છે.', rupee:'અર્થ: આયાત વસ્તુઓ અને વિદેશ પ્રવાસ ખર્ચ બદલાઈ શકે છે.', tax:'અર્થ: કર તારીખો તપાસી રેકોર્ડ તૈયાર રાખો.', state:'અર્થ: આ {state} માં કિંમતો, નોકરી કે યોજનાઓને અસર કરી શકે છે.', general:'અર્થ: આ ભારતમાં કિંમતો, આવક કે રોકાણને અસર કરી શકે છે.' },
  pa: { rbi:'ਮਤਲਬ: ਕਰਜ਼ਾ EMI ਅਤੇ FD ਦਰਾਂ ਬਦਲ ਸਕਦੀਆਂ ਹਨ। EMI ਬਜਟ ਵੇਖੋ।', inflation:'ਮਤਲਬ: ਰੋਜ਼ ਦਾ ਖਰਚ ਵਧ ਸਕਦਾ ਹੈ। ਐਮਰਜੈਂਸੀ ਪੈਸਾ ਤਿਆਰ ਰੱਖੋ।', gold:'ਮਤਲਬ: ਤੁਹਾਡੇ ਸੋਨੇ/ਚਾਂਦੀ ਨਿਵੇਸ਼ ਦੀ ਕੀਮਤ ਬਦਲ ਸਕਦੀ ਹੈ। Investments ਵੇਖੋ।', stock:'ਮਤਲਬ: ਮਿਊਚੁਅਲ ਫੰਡ ਅਤੇ ਸ਼ੇਅਰ ਕੀਮਤਾਂ ਬਦਲ ਸਕਦੀਆਂ ਹਨ। ਇਕ ਦਿਨ ਵਿੱਚ ਨਾ ਘਬਰਾਓ।', petrol:'ਮਤਲਬ: ਸਫ਼ਰ ਅਤੇ ਡਿਲਿਵਰੀ ਖਰਚ ਬਦਲ ਸਕਦਾ ਹੈ। ਕੀਮਤ ਡੀਲਰ ਅਨੁਸਾਰ ਬਦਲਦੀ ਹੈ।', rupee:'ਮਤਲਬ: ਆਯਾਤ ਚੀਜ਼ਾਂ ਅਤੇ ਵਿਦੇਸ਼ ਸਫ਼ਰ ਖਰਚ ਬਦਲ ਸਕਦਾ ਹੈ।', tax:'ਮਤਲਬ: ਟੈਕਸ ਤਾਰੀਖਾਂ ਵੇਖ ਕੇ ਰਿਕਾਰਡ ਤਿਆਰ ਰੱਖੋ।', state:'ਮਤਲਬ: ਇਹ {state} ਵਿੱਚ ਕੀਮਤਾਂ, ਨੌਕਰੀਆਂ ਜਾਂ ਯੋਜਨਾਵਾਂ ਨੂੰ ਪ੍ਰਭਾਵਿਤ ਕਰ ਸਕਦਾ ਹੈ।', general:'ਮਤਲਬ: ਇਹ ਭਾਰਤ ਵਿੱਚ ਕੀਮਤਾਂ, ਆਮਦਨ ਜਾਂ ਨਿਵੇਸ਼ ਨੂੰ ਪ੍ਰਭਾਵਿਤ ਕਰ ਸਕਦਾ ਹੈ।' },
  or: { rbi:'ଅର୍ଥ: ଋଣ EMI ଓ FD ଦର ବଦଳିପାରେ। EMI ବଜେଟ୍ ଦେଖନ୍ତୁ।', inflation:'ଅର୍ଥ: ଦୈନନ୍ଦିନ ଖର୍ଚ୍ଚ ବଢ଼ିପାରେ। ଜରୁରୀ ଟଙ୍କା ପ୍ରସ୍ତୁତ ରଖନ୍ତୁ।', gold:'ଅର୍ଥ: ଆପଣଙ୍କ ସୁନା/ରୂପା ବିନିଯୋଗ ମୂଲ୍ୟ ବଦଳିପାରେ। Investments ଦେଖନ୍ତୁ।', stock:'ଅର୍ଥ: ମ୍ୟୁଚୁଆଲ୍ ଫଣ୍ଡ ଓ ସେୟାର ମୂଲ୍ୟ ବଦଳିପାରେ। ଗୋଟିଏ ଦିନରେ ଭୟ କରନ୍ତୁ ନାହିଁ।', petrol:'ଅର୍ଥ: ଯାତ୍ରା ଓ ଡେଲିଭରୀ ଖର୍ଚ୍ଚ ବଦଳିପାରେ। ଦାମ ଡିଲର ଅନୁସାରେ ବଦଳେ।', rupee:'ଅର୍ଥ: ଆମଦାନୀ ଜିନିଷ ଓ ବିଦେଶ ଯାତ୍ରା ଖର୍ଚ୍ଚ ବଦଳିପାରେ।', tax:'ଅର୍ଥ: କର ତାରିଖ ଦେଖି ରେକର୍ଡ ପ୍ରସ୍ତୁତ ରଖନ୍ତୁ।', state:'ଅର୍ଥ: ଏହା {state} ରେ ଦାମ, ଚାକିରି କିମ୍ବା ଯୋଜନାକୁ ପ୍ରଭାବିତ କରିପାରେ।', general:'ଅର୍ଥ: ଏହା ଭାରତରେ ଦାମ, ଆୟ କିମ୍ବା ବିନିଯୋଗକୁ ପ୍ରଭାବିତ କରିପାରେ।' },
  as: { rbi:'অৰ্থ: ঋণ EMI আৰু FD-ৰ হাৰ সলনি হ’ব পাৰে। EMI বাজেট চাওক।', inflation:'অৰ্থ: দৈনন্দিন খৰচ বাঢ়িব পাৰে। জৰুৰী টকা সাজু ৰাখক।', gold:'অৰ্থ: আপোনাৰ সোণ/ৰূপ বিনিয়োগৰ মূল্য সলনি হ’ব পাৰে। Investments চাওক।', stock:'অৰ্থ: মিউচুৱেল ফাণ্ড আৰু শ্বেয়াৰ মূল্য সলনি হ’ব পাৰে। এদিনতে ভয় নাখাব।', petrol:'অৰ্থ: যাত্ৰা আৰু ডেলিভাৰী খৰচ সলনি হ’ব পাৰে। দাম ডিলাৰ অনুসৰি সলনি হয়।', rupee:'অৰ্থ: আমদানি বস্তু আৰু বিদেশ ভ্ৰমণ খৰচ সলনি হ’ব পাৰে।', tax:'অৰ্থ: কৰৰ তাৰিখ চাই নথি সাজু ৰাখক।', state:'অৰ্থ: ই {state}-ত দাম, চাকৰি বা আঁচনিত প্ৰভাৱ পেলাব পাৰে।', general:'অৰ্থ: ই ভাৰতত দাম, আয় বা বিনিয়োগত প্ৰভাৱ পেলাব পাৰে।' },
  ur: { rbi:'مطلب: قرض EMI اور FD کی شرح بدل سکتی ہے۔ EMI بجٹ دیکھیں۔', inflation:'مطلب: روزانہ خرچ بڑھ سکتا ہے۔ ہنگامی رقم تیار رکھیں۔', gold:'مطلب: آپ کی سونے/چاندی سرمایہ کاری کی قدر بدل سکتی ہے۔ Investments دیکھیں۔', stock:'مطلب: میوچل فنڈ اور شیئر قدریں بدل سکتی ہیں۔ ایک دن میں نہ گھبرائیں۔', petrol:'مطلب: سفر اور ڈیلیوری خرچ بدل سکتا ہے۔ قیمت ڈیلر کے مطابق بدلتی ہے۔', rupee:'مطلب: درآمدی اشیا اور غیر ملکی سفر خرچ بدل سکتا ہے۔', tax:'مطلب: ٹیکس تاریخیں دیکھ کر ریکارڈ تیار رکھیں۔', state:'مطلب: یہ {state} میں قیمتوں، نوکریوں یا اسکیموں کو متاثر کر سکتا ہے۔', general:'مطلب: یہ بھارت میں قیمتوں، آمدنی یا سرمایہ کاری کو متاثر کر سکتا ہے۔' },
  tanglish: { rbi:'Meaning: Loan EMI / FD rate maaralam. EMI budget check pannunga.', inflation:'Meaning: Daily selavu adhigam aagalam. Emergency money ready vechukkonga.', gold:'Meaning: Unga gold/silver investment value maaralam. Investments paarunga.', stock:'Meaning: Mutual fund / stock value maaralam. Oru naal la bayapadaadheenga.', petrol:'Meaning: Travel / delivery cost maaralam. Price dealer poruthu maarum.', rupee:'Meaning: Import items / foreign travel cost maaralam.', tax:'Meaning: Tax dates check panni records ready vechukkonga.', state:'Meaning: Idhu {state} la price, job, scheme affect pannalam.', general:'Meaning: Idhu India la price, income, investment affect pannalam.' },
  hinglish: { rbi:'Matlab: Loan EMI / FD rate badal sakta hai. EMI budget check karo.', inflation:'Matlab: Roz ka kharcha badh sakta hai. Emergency paisa ready rakho.', gold:'Matlab: Aapke gold/silver investment ki value badal sakti hai. Investments dekho.', stock:'Matlab: Mutual fund / stock value badal sakti hai. Ek din mein ghabrao mat.', petrol:'Matlab: Travel / delivery cost badal sakta hai. Price dealer se badalta hai.', rupee:'Matlab: Import items / foreign travel cost badal sakta hai.', tax:'Matlab: Tax dates check karke records ready rakho.', state:'Matlab: Yeh {state} mein price, job, scheme ko affect kar sakta hai.', general:'Matlab: Yeh India mein price, income, investment ko affect kar sakta hai.' },
};

const inr = (value: number, digits = 0) =>
  value.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits });

const cleanHeadline = (headline: string) => headline.replace(/\s+-\s+[^-]{2,60}$/, '').trim();
const isEnglishHeadline = (headline: string) => !/[^\u0000-\u024F]/.test(headline) && /[A-Za-z]{3,}/.test(headline);
const translateHeadline = async (headline: string, code: string): Promise<string> => {
  const cacheKey = `xpenzy-news-tr-${code}-${headline}`;
  try { const cached = localStorage.getItem(cacheKey); if (cached) return cached; } catch { /* optional */ }
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=${encodeURIComponent(code)}&dt=t&q=${encodeURIComponent(headline)}`;
    const response = await fetch(url);
    if (!response.ok) return headline;
    const data = await response.json();
    const translated = Array.isArray(data?.[0]) ? data[0].map((part: unknown) => Array.isArray(part) ? String(part[0] || '') : '').join('').trim() : '';
    if (!translated) return headline;
    try { localStorage.setItem(cacheKey, translated); } catch { /* optional */ }
    return translated;
  } catch { return headline; }
};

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
  // Native-script headlines (Tamil/Hindi/...) won't match English keywords;
  // the server already queried in that language/topic, so keep them.
  if (/[^\u0000-\u024F]/.test(story.headline)) return true;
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
  const [petrolStories, setPetrolStories] = useState<Story[]>([]);
  const [rates, setRates] = useState<Rates | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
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
      setFallbackNotice(null);
      try {
        const fetchFeed = async (language: string, topic: Tab = tab) => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 25000);
          let data: { stories?: Story[] } | null;
          let invokeError: unknown;
          try {
            ({ data, error: invokeError } = await supabase.functions.invoke('ai-assistant', {
              body: { action: 'india_economy_news_rss', input: { state: topic === 'state' || topic === 'petrol' ? state : undefined, topic, language } },
              signal: controller.signal,
            }));
          } finally { clearTimeout(timer); }
          if (invokeError) throw invokeError;
          return Array.isArray(data?.stories) ? data.stories.filter((s: Story) => s && typeof s.headline === 'string' && s.headline) : [];
        };
        const wanted = lang === 'tanglish' ? 'ta' : lang === 'hinglish' ? 'hi' : lang;
        const readCache = (key: string): Story[] => {
          try {
            const cached = JSON.parse(localStorage.getItem(key) || '[]');
            return Array.isArray(cached) ? cached.filter((x: Story) => x && typeof x.headline === 'string' && x.headline) : [];
          } catch { return []; }
        };
        // Show last-good stories immediately; a failed refresh keeps them
        // instead of replacing the page with an error. Only a true
        // language/topic match is ever cached under this key (see below).
        const seeded = readCache(newsCacheKey(tab, lang, state));
        if (seeded.length && !cancelled) setStories(seeded);
        if (tab === 'petrol') {
          const seededPetrol = readCache(`xpenzy-news-petrol-en-${state}`);
          if (!cancelled) setPetrolStories(seededPetrol);
        }
        // Requested language/topic first, then English same topic, then
        // English Top. Track what was actually served so a fallback is
        // banner-labelled and never cached under the requested key.
        let list: Story[] = [];
        let fetchedLang = wanted;
        let fetchedTopic: Tab = tab;
        for (const attempt of newsFallbackAttempts(wanted, tab)) {
          try { list = await fetchFeed(attempt.lang, attempt.topic); } catch { list = []; }
          if (list.length) { fetchedLang = attempt.lang; fetchedTopic = attempt.topic; break; }
        }
        const served = list.length
          ? resolveNewsServed({
              requestedLang: lang, requestedTopic: tab, fetchedLang, fetchedTopic,
              headlines: list.map((story) => story.headline), state,
            })
          : null;
        if (tab === 'petrol') {
          // English petrol headlines for price extraction. Reuse the list
          // already fetched when it is English petrol (no duplicate
          // request); never clear last-good headlines on a failed refresh,
          // and the indicative price table shows regardless.
          let en: Story[] = fetchedLang === 'en' && fetchedTopic === 'petrol' ? list : [];
          if (!en.length) {
            try { en = await fetchFeed('en', 'petrol'); } catch { en = []; }
          }
          if (en.length) {
            try { localStorage.setItem(`xpenzy-news-petrol-en-${state}`, JSON.stringify(en)); } catch { /* optional */ }
            if (!cancelled) setPetrolStories(en);
          }
        }
        if (list.length && served?.cacheKey) {
          // Actual served language/topic key only — a fallback must not
          // poison the requested language/topic cache.
          try { localStorage.setItem(served.cacheKey, JSON.stringify(list)); } catch { /* optional */ }
        } else if (!list.length && seeded.length) {
          list = seeded;
        }
        if (!cancelled) {
          setStories(list);
          setFallbackNotice(list.length && served ? served.notice : null);
          if (!list.length) setError(STR[lang].error);
        }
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
  const [translated, setTranslated] = useState<Record<string, string>>({});
  useEffect(() => {
    if (lang === 'en' || lang === 'tanglish' || lang === 'hinglish') { setTranslated({}); return; }
    let cancelled = false;
    const headlines = [...new Set(visible.map((s) => cleanHeadline(s.headline)).filter(isEnglishHeadline))];
    if (!headlines.length) { setTranslated({}); return; }
    Promise.all(headlines.map(async (h) => [h, await translateHeadline(h, lang)] as const))
      .then((pairs) => { if (!cancelled) setTranslated(Object.fromEntries(pairs)); })
      .catch(() => { if (!cancelled) setTranslated({}); });
    return () => { cancelled = true; };
  }, [visible, lang]);
  const displayHeadline = (story: Story) => {
    const clean = cleanHeadline(story.headline);
    // Tanglish/Hinglish must be Roman script: transliterate the native
    // Tamil/Hindi headline instead of showing native script.
    if (lang === 'tanglish' || lang === 'hinglish') return romanizeHeadline(clean, lang);
    return translated[clean] || clean;
  };
  const displaySource = (story: Story) => {
    const source = story.sourceTitle || 'News source';
    return lang === 'tanglish' || lang === 'hinglish' ? romanizeHeadline(source, lang) : source;
  };
  // Only a price explicitly tied to the reference city (e.g. Chennai for
  // Tamil Nadu) and within ₹0.30 of the indicative price is used; other-city
  // amounts (Mumbai ₹111.21, Coimbatore ₹108.51, state averages) are rejected
  // and the indicative state table below is shown instead.
  const fallbackFuel = STATE_FUEL_PRICES[state] || STATE_FUEL_PRICES['Tamil Nadu'];
  const fuelStories = [...petrolStories, ...visible];
  const petrolDetail = extractFuelPriceDetail(fuelStories, 'petrol', state, fallbackFuel.petrol);
  const dieselDetail = extractFuelPriceDetail(fuelStories, 'diesel', state, fallbackFuel.diesel);
  const reportedPetrol = petrolDetail?.price ?? fallbackFuel.petrol;
  const reportedDiesel = dieselDetail?.price ?? fallbackFuel.diesel;
  // Date shown with the price: the headline date when a headline price is
  // used, otherwise the indicative table date (21 Dec 2026).
  const fuelPriceDate = (() => {
    const published = petrolDetail?.publishedAt ? new Date(petrolDetail.publishedAt) : null;
    return published && !Number.isNaN(published.getTime())
      ? published.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' })
      : '21 Dec 2026';
  })();
  const isReferenceCityOnly = !STATE_FUEL_PRICES[state];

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
        <div className="scrollbar-hide flex gap-5 overflow-x-auto bg-[#052e16] px-4 py-2.5 text-xs text-white" aria-label="Market ticker, delayed indicative rates, percent change vs previous close">
          {/* % is vs previous close (yesterday / last trading day), from market-rates chartPreviousClose. */}
          <span className="shrink-0 font-semibold text-white/60">% vs prev close</span>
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
              <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-extrabold text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">News · Rates delayed</span>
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

          {/* Petrol prices always show on this tab (indicative table),
              even while headlines load or if the news feed fails. */}
            {tab === 'petrol' && (
              <div className="mt-3 rounded-[18px] border border-border bg-muted/40 p-4 dark:bg-white/5">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <strong>⛽ {t.petrol} ₹{inr(reportedPetrol, 2)}/L · {fallbackFuel.city}{isReferenceCityOnly ? ' reference' : ''} indicative</strong>
                  <small className="text-muted-foreground">{t.common}</small>
                </div>
                <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
                  <span className="text-2xl font-black">⛽ ₹{inr(reportedPetrol, 2)}<span className="text-sm font-bold text-muted-foreground">/L</span></span>
                  <span className="text-2xl font-black">🛢️ ₹{inr(reportedDiesel, 2)}<span className="text-sm font-bold text-muted-foreground">/L diesel</span></span>
                </div>
                <small className="text-muted-foreground">
                  {state} · As of {fuelPriceDate}
                  {isReferenceCityOnly ? ` · ${state} price not listed, showing ${fallbackFuel.city} reference` : ''}
                </small>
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
                      <span className="flex-1 font-semibold">{brand.name}{brand.premium ? ' *' : ''}{brand.premium && <small className="block font-normal text-muted-foreground">Premium approx.</small>}</span>
                      <span className="text-right">
                        <span className="block font-black">⛽ ₹{inr(reportedPetrol + (brand.premium ? 8 : 0), 2)}/L</span>
                        <small className="block font-bold text-muted-foreground">🛢️ Diesel ₹{inr(reportedDiesel + (brand.premium ? 5 : 0), 2)}/L</small>
                      </span>
                    </div>
                  ))}
                </div>
                <p className="mt-2.5 text-[11px] text-muted-foreground">* Shell / Nayara: Premium approx. (petrol +₹8, diesel +₹5 vs common). Govt brands common price. {t.vary}</p>
              </div>
            )}

          {!loading && fallbackNotice && !error && (
            <div className="mt-4 flex items-start gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-sm font-semibold" role="status">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>{fallbackNotice}</span>
            </div>
          )}

          {loading && (
            <div className="flex items-center justify-center gap-2 py-14 text-sm text-muted-foreground" role="status">
              <Loader2 className="h-5 w-5 animate-spin" /> {t.loading}
            </div>
          )}

          {!loading && error && (
            <div className="mt-4 flex items-start gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm" role="alert">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span className="flex-1">{error}</span>
              <button type="button" onClick={() => setReloadKey((key) => key + 1)} className="shrink-0 rounded-full bg-amber-600 px-3 py-1.5 text-xs font-bold text-white">Retry</button>
            </div>
          )}

          {!loading && !error && !breaking && (
            <div className="py-14 text-center">
              <p className="text-sm text-muted-foreground">{t.none}</p>
              <button type="button" onClick={() => setReloadKey((key) => key + 1)} className="mt-3 rounded-full bg-green-600 px-4 py-2 text-sm font-bold text-white">Retry</button>
            </div>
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
                <span className="mt-1.5 block text-[21px] font-black leading-snug">{displayHeadline(breaking)}</span>
                <span className="mt-1.5 block text-[13px] text-white/85">{meaningFor(breaking, tab, state, lang)}</span>
                <small className="mt-2 flex items-center gap-1 text-white/70">
                  {displaySource(breaking)}{breaking.publishedAt ? ` · ${timeAgo(breaking.publishedAt)}` : ''}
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
                      <span className="block font-bold leading-snug">{displayHeadline(story)}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">{meaningFor(story, tab, state, lang)}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {displaySource(story)}{story.publishedAt ? ` · ${timeAgo(story.publishedAt)}` : ''}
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
