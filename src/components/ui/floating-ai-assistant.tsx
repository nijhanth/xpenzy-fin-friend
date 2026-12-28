import { useState, useRef, useEffect } from 'react';
import { X, Send, Sparkles, Loader2, Trash2, ImagePlus, Mic, Square, Volume2, VolumeX, SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { supabase, SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '@/integrations/supabase/client';
import ReactMarkdown from 'react-markdown';
import { useFinancial } from '@/contexts/FinancialContext';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import { Progress } from '@/components/ui/progress';
import { AccountPicker } from '@/components/forms/AccountPicker';
import { getAccountBalances, getDefaultAccountId } from '@/lib/financialAccounts';
import { useKeyboardOpen } from '@/hooks/useKeyboardOpen';
import { parseExpenseTextStatement, parseIncomeTextStatement, localIsoDate, findTextDate, mapAiExpenseCategory, parsePlainTextConfirmation as parseAiPlainTextConfirmation, extractSavedAiEntries, isSavedLocationQuestion, answerSavedAiEntries, dedupeSavedAiEntries, type SavedAiEntry } from '@/lib/aiExpenseText';
import { getOnline } from '@/lib/connectivity';
import { istMonthRange, nextIstMonthStartLabel } from '@/lib/planLimits';
import { aiLearnedKey, grantAiDataUseConsent, hasAiDataUseConsent } from '@/lib/userIsolation';
import { resolveCategory } from '@/lib/categoryTaxonomy';

const CHAT_URL = `${SUPABASE_URL}/functions/v1/ai-assistant`;
const MAX_HISTORY_MESSAGES = 20;
const MAX_CONTEXT_TOKENS = 6000;
const CHARACTERS_PER_ESTIMATED_TOKEN = 3;
const MAX_RECEIPT_IMAGE_BYTES = 3 * 1024 * 1024;
const RECEIPT_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
// iPhone screenshots are large PNGs; a near-3 MB upload is ~4 MB of JSON and
// Safari often drops it ("Load failed"). Downscale + re-encode to JPEG first.
const RECEIPT_IMAGE_MAX_DIMENSION = 1600;
const RECEIPT_IMAGE_TARGET_CHARS = 1_000_000; // ~750 KB of JPEG

const readFileAsDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onerror = () => reject(new Error('Could not read the selected image.'));
  reader.onload = () => {
    if (typeof reader.result !== 'string') {
      reject(new Error('Could not read the selected image.'));
      return;
    }
    resolve(reader.result);
  };
  reader.readAsDataURL(file);
});

const compressReceiptImage = async (file: File): Promise<string> => {
  let bitmap: ImageBitmap | HTMLImageElement;
  let objectUrl = '';
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    objectUrl = URL.createObjectURL(file);
    bitmap = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('decode failed'));
      img.src = objectUrl;
    });
  }
  try {
    const width = 'naturalWidth' in bitmap ? bitmap.naturalWidth : bitmap.width;
    const height = 'naturalHeight' in bitmap ? bitmap.naturalHeight : bitmap.height;
    if (!width || !height) throw new Error('decode failed');
    let scale = Math.min(1, RECEIPT_IMAGE_MAX_DIMENSION / Math.max(width, height));
    let quality = 0.85;
    let dataUrl = '';
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('decode failed');
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (dataUrl.length <= RECEIPT_IMAGE_TARGET_CHARS) break;
      quality = Math.max(0.5, quality - 0.15);
      scale *= 0.8;
    }
    return dataUrl;
  } finally {
    if ('close' in bitmap) bitmap.close();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
};
const PAYMENT_MODES = ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Net Banking'] as const;
const INCOME_CATEGORIES = ['Salary', 'Freelance', 'Gift', 'Investment', 'Business', 'Custom'] as const;


// Encode recorded microphone samples as a 16 kHz mono WAV (base64) for the AI edge function.
const encodeWavBase64 = (chunks: Float32Array[], sourceRate: number): string => {
  const targetRate = 16000;
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const merged = new Float32Array(total);
  let offset = 0;
  for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.length; }
  const ratio = sourceRate / targetRate;
  const outLength = Math.floor(total / ratio);
  const pcm = new Int16Array(outLength);
  for (let i = 0; i < outLength; i += 1) {
    const sample = Math.max(-1, Math.min(1, merged[Math.floor(i * ratio)] || 0));
    pcm[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  const buffer = new ArrayBuffer(44 + pcm.length * 2);
  const view = new DataView(buffer);
  const writeText = (pos: number, text: string) => { for (let i = 0; i < text.length; i += 1) view.setUint8(pos + i, text.charCodeAt(i)); };
  writeText(0, 'RIFF'); view.setUint32(4, 36 + pcm.length * 2, true); writeText(8, 'WAVE');
  writeText(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  writeText(36, 'data'); view.setUint32(40, pcm.length * 2, true);
  pcm.forEach((value, i) => view.setInt16(44 + i * 2, value, true));
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
};

type TransactionType = 'expense' | 'income' | 'savings' | 'investment' | 'unknown';
type PaymentMode = (typeof PAYMENT_MODES)[number] | 'Unknown';
type ChatLanguage = 'en' | 'hi' | 'ta' | 'te';

const chatLanguages: Array<{ value: ChatLanguage; label: string }> = [
  { value: 'en', label: 'English' },
  { value: 'hi', label: 'हिन्दी' },
  { value: 'ta', label: 'தமிழ்' },
  { value: 'te', label: 'తెలుగు' },
];

const chatWelcome: Record<ChatLanguage, string> = {
  en: "Hi! I'm **Xpenzy AI** 🤖\n\nI can help you with spending analysis, money-saving tips, and financial insights. Ask me anything about your finances!",
  hi: "नमस्ते! मैं **Xpenzy AI** हूँ 🤖\n\nमैं खर्च का विश्लेषण, पैसे बचाने के सुझाव और वित्तीय जानकारी देने में मदद कर सकता हूँ। अपने पैसों के बारे में कुछ भी पूछें!",
  ta: "வணக்கம்! நான் **Xpenzy AI** 🤖\n\nசெலவு பகுப்பாய்வு, பணத்தைச் சேமிக்கும் வழிகள் மற்றும் நிதித் தகவல்களில் உதவுவேன். உங்கள் பணம் குறித்து எதையும் கேளுங்கள்!",
  te: "నమస్కారం! నేను **Xpenzy AI** 🤖\n\nఖర్చుల విశ్లేషణ, డబ్బు ఆదా చేసే సూచనలు, ఆర్థిక సమాచారంలో సహాయం చేస్తాను. మీ ఆర్థిక విషయాల గురించి ఏదైనా అడగండి!",
};

const voiceTypes = [
  { value: 'butler', label: 'Smart Assistant', gemini: 'Charon' },
  { value: 'leader', label: 'Deep Leader', gemini: 'Algenib' },
  { value: 'young-male', label: 'Young Male', gemini: 'Puck' },
  { value: 'male-calm', label: 'Male Calm', gemini: 'Orus' },
  { value: 'female-soft', label: 'Female Soft', gemini: 'Aoede' },
  { value: 'female-clear', label: 'Female Clear', gemini: 'Kore' },
] as const;
type VoiceName = (typeof voiceTypes)[number]['value'];
const getSavedVoiceName = (): VoiceName => {
  try {
    const saved = window.localStorage.getItem('xpenzy-ai-voice-name');
    if (voiceTypes.some((voice) => voice.value === saved)) return saved as VoiceName;
    const legacy: Record<string, VoiceName> = {
      Aoede: 'female-soft', Kore: 'female-clear', Leda: 'female-soft',
      Charon: 'butler', Puck: 'young-male', Fenrir: 'leader',
    };
    return (saved && legacy[saved]) || 'butler';
  } catch {
    return 'butler';
  }
};

const chatLanguageLabel: Record<ChatLanguage, string> = {
  en: 'AI replies in', hi: 'जवाब की भाषा', ta: 'பதில் மொழி', te: 'సమాధానం భాష',
};

const makeWelcomeMessage = (language: ChatLanguage): Message => ({ id: '1', role: 'assistant', content: chatWelcome[language] });

const getSavedChatLanguage = (): ChatLanguage => {
  if (typeof window === 'undefined') return 'en';
  try {
    const saved = window.localStorage.getItem('xpenzy-app-language') || window.localStorage.getItem('xpenzy-ai-chat-language');
    return chatLanguages.some((language) => language.value === saved) ? saved as ChatLanguage : 'en';
  } catch {
    return 'en';
  }
};

interface TransactionDraft {
  transactionType: TransactionType;
  amount: number;
  date: string;
  description: string;
  category: string;
  paymentMode: PaymentMode;
}

interface PendingRecordChange {
  mode: 'create_income' | 'create_expense' | 'edit_income' | 'edit_expense' | 'create_savings_goal' | 'create_savings_contribution' | 'create_investment_holding' | 'create_investment_contribution' | 'create_budget' | 'edit_budget';
  id?: string;
  before?: { amount: number; category: string; date: string; paymentMode: string; notes: string };
  amount: number;
  category: string;
  date: string;
  paymentMode: string;
  notes: string;
  accountId?: string | null;
  sourceText?: string;
  name?: string;
  target?: number;
  targetId?: string;
  targetName?: string;
  investmentType?: string;
  customType?: string;
  beforeBudget?: { category: string; amount: number; period: string; budgetType: string };
  budgetType?: 'expenses' | 'savings' | 'investment';
  budgetPeriod?: 'weekly' | 'monthly' | 'yearly';
  year?: number;
  month?: number;
  week?: number;
}

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
}

const estimateTokens = (content: string) =>
  Math.ceil(Array.from(content).length / CHARACTERS_PER_ESTIMATED_TOKEN);

const limitContext = (messages: Message[]) => {
  const recentMessages = messages.slice(-MAX_HISTORY_MESSAGES);
  const context: Message[] = [];
  let tokenCount = 0;

  for (let index = recentMessages.length - 1; index >= 0; index--) {
    const message = recentMessages[index];
    const messageTokens = estimateTokens(message.content);
    const remainingTokens = MAX_CONTEXT_TOKENS - tokenCount;

    if (messageTokens <= remainingTokens) {
      context.unshift(message);
      tokenCount += messageTokens;
      continue;
    }

    if (context.length === 0 && message.role === 'user' && remainingTokens > 0) {
      const maxCharacters = remainingTokens * CHARACTERS_PER_ESTIMATED_TOKEN;
      context.unshift({ ...message, content: Array.from(message.content).slice(-maxCharacters).join('') });
    }
    break;
  }

  return context;
};

const getChatHistoryError = (action: 'load' | 'save', error: { message: string }) =>
  new Error(`Could not ${action} chat history: ${error.message}`);

const isExplicitExpenseCreationRequest = (message: string) =>
  parseExpenseTextStatement(message) !== null
  || (/(add|record|log|save|enter|create|சேர்|பதிவு|जोड़|दर्ज|జోడించ|నమోదు)/i.test(message)
    && /(expense|spending|spent|purchase|செலவு|खर्च|ఖర్చు|selavu|kharcha|karchu)/i.test(message))
  || (/(spend|spent|pay|paid|buy|bought|purchase|செலவு செய்|வாங்கின|खर्च किया|खरीदा|ఖర్చు చేశ|కొన్న|selavu pannen|vanginen|kharcha kiya|konnanu)/i.test(message)
    && /(₹|\d|ரூபாய்|रुपये|రూపాయలు|rupees)/i.test(message));

// Text expense formats are parsed locally first ("Zepto 254", "254 Zepto",
// "Paid 254 to Zeptonow via GPay", "Zepto 254 on 10 Dec"). This guarantees
// the editable confirmation card even if the AI would reply in plain text,
// return empty content, or time out.
const parseLocalExpenseStatement = (text: string): PendingRecordChange | null =>
  parseExpenseTextStatement(text);

// Income gets the same instant local Review card as expense, online and
// offline alike — never a silent direct save (the old offline branch
// saved income/expense immediately with the first number in the text,
// a UTC date, and a silently chosen default account).
const parseLocalIncomeStatement = (text: string): PendingRecordChange | null =>
  parseIncomeTextStatement(text);

const parsePlainTextConfirmation = (content: string, userText: string): PendingRecordChange | null =>
  parseAiPlainTextConfirmation(content, userText);

export const FloatingAIAssistant = ({ hideLauncher = false }: { hideLauncher?: boolean }) => {
  const {
    data: financialData,
    addExpense,
    addIncome,
    addSavingsGoal,
    addSavingsTransaction,
    addBudget,
    updateBudget,
    updateIncome,
    updateExpense,
    addInvestment,
    addInvestmentTransaction,
    getMonthlyExpenseLimitReached,
    getActiveSavingsGoalLimitReached,
    refreshBudgets,
    refreshExpenses,
    refreshIncome,
    refreshSavings,
    refreshSavingsTransactions,
    refreshInvestmentTransactions,
  } = useFinancial();
  const { user, loading: authLoading } = useAuth();
  const userId = user?.id;
  const [chatLanguage, setChatLanguage] = useState<ChatLanguage>(getSavedChatLanguage);
  const [isOpen, setIsOpen] = useState(false);
  const keyboardOpen = useKeyboardOpen();
  const [messages, setMessages] = useState<Message[]>(() => [makeWelcomeMessage(chatLanguage)]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isHistoryLoading, setIsHistoryLoading] = useState(true);
  const [isClearingMemories, setIsClearingMemories] = useState(false);
  // AI data-use consent is per account: another user signing in on
  // this phone must consent for themselves, never inherit it.
  const [hasAcceptedDataUse, setHasAcceptedDataUse] = useState(() => hasAiDataUseConsent(userId));
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [voiceReply, setVoiceReply] = useState(() => {
    try { return window.localStorage.getItem('xpenzy-ai-voice-reply') === 'on'; } catch { return false; }
  });
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [conversationMode, setConversationMode] = useState(false);
  const [voiceName, setVoiceName] = useState<VoiceName>(getSavedVoiceName);
  const [showVoiceSettings, setShowVoiceSettings] = useState(false);
  const [voiceServerOutdated, setVoiceServerOutdated] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState('');
  const voiceNameRef = useRef(voiceName);
  const voiceReplyRef = useRef(voiceReply);
  const conversationModeRef = useRef(false);
  const startListeningRef = useRef<() => Promise<void>>(async () => undefined);
  const stopRecordingRef = useRef<(send: boolean) => Promise<void>>(async () => undefined);
  const speakingAudioRef = useRef<HTMLAudioElement | null>(null);
  const speakSessionRef = useRef(0);
  const pendingRecordChangeRef = useRef<PendingRecordChange | null>(null);
  const queuedSendRef = useRef<string | null>(null);
  const messagesRef = useRef<Message[]>([]);
  // Source texts already confirmed/cancelled in this session (and persisted
  // per account) must never be "recovered" from chat history as a new card:
  // that recreated an already-saved expense, and the next message then
  // modified/confirmed the stale card instead of opening its own card.
  const normalizeSourceText = (text?: string) => (text || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const handledSourceTextsRef = useRef<Set<string>>(new Set());
  const markSourceHandled = (text?: string) => {
    const key = normalizeSourceText(text);
    if (!key) return;
    handledSourceTextsRef.current.add(key);
    try {
      const storageKey = `xpenzy-ai-handled-${userId || 'anon'}`;
      const saved = JSON.parse(window.localStorage.getItem(storageKey) || '[]') as string[];
      window.localStorage.setItem(storageKey, JSON.stringify([...new Set([...saved, key])].slice(-30)));
    } catch { /* session guard still applies */ }
  };
  const isSourceHandled = (text?: string) => {
    const key = normalizeSourceText(text);
    if (!key) return false;
    if (handledSourceTextsRef.current.has(key)) return true;
    try {
      const saved = JSON.parse(window.localStorage.getItem(`xpenzy-ai-handled-${userId || 'anon'}`) || '[]') as string[];
      return saved.includes(key);
    } catch { return false; }
  };
  // Entries saved in this session, persisted per account. Together with
  // chat-history recovery this lets "Where did you already save
  // bus/dinner entries?" list every save with date/account instead of
  // the AI wrongly saying nothing was saved.
  const savedAiEntriesRef = useRef<SavedAiEntry[]>([]);
  const loadSavedAiEntries = (id: string | undefined): SavedAiEntry[] => {
    if (!id) return [];
    try {
      const parsed = JSON.parse(window.localStorage.getItem(`xpenzy-ai-saved-${id}`) || '[]');
      return Array.isArray(parsed) ? dedupeSavedAiEntries(parsed.filter((entry) => entry && typeof entry.label === 'string' && typeof entry.location === 'string')) : [];
    } catch { return []; }
  };
  const rememberSavedAiEntry = (entry: SavedAiEntry) => {
    savedAiEntriesRef.current = dedupeSavedAiEntries([...savedAiEntriesRef.current, entry]).slice(-20);
    try {
      window.localStorage.setItem(`xpenzy-ai-saved-${userId || 'anon'}`, JSON.stringify(savedAiEntriesRef.current));
    } catch { /* session tracking still applies */ }
  };
  const lastSpokenRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const warnedOldVoiceServerRef = useRef(false);
  const voiceAudioCacheRef = useRef(new Map<string, string>());
  const originalPendingRef = useRef<PendingRecordChange | null>(null);
  // NOTE: useRef does NOT call an initializer function (unlike useState).
  // Passing `() => ({...})` here stored the function itself, so
  // learnedRef.current.category was undefined and applyLearnedDefaults
  // threw on every text expense — Send looked completely dead with the
  // text stuck in the box and no toast. Invoke it and validate the shape.
  // Learned defaults are per account too (they hold account ids).
  const loadLearnedFor = (id: string | undefined) => {
    const empty = { payment: {}, account: {}, category: {} };
    try { window.localStorage.removeItem('xpenzy-ai-learned'); } catch { /* ignore */ }
    if (!id) return empty;
    try {
      const parsed = JSON.parse(window.localStorage.getItem(aiLearnedKey(id)) || '{}');
      const record = (value: unknown): Record<string, string> =>
        value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, string> : {};
      return { payment: record(parsed?.payment), account: record(parsed?.account), category: record(parsed?.category) };
    } catch { return empty; }
  };
  const learnedRef = useRef<{ payment: Record<string, string>; account: Record<string, string>; category: Record<string, string> }>(loadLearnedFor(userId));
  // Self-heal if the cache shape is ever wrong again: never let a bad
  // learned-preferences object break sending.
  const getLearned = () => {
    const current = learnedRef.current as Partial<{ payment: Record<string, string>; account: Record<string, string>; category: Record<string, string> }> | null;
    if (!current || typeof current !== 'object'
      || !current.payment || typeof current.payment !== 'object'
      || !current.account || typeof current.account !== 'object'
      || !current.category || typeof current.category !== 'object') {
      learnedRef.current = { payment: {}, account: {}, category: {} };
    }
    return learnedRef.current;
  };
  // Account switch on this phone: consent + learned defaults follow
  // the signed-in account, not whoever used the phone before.
  useEffect(() => {
    setHasAcceptedDataUse(hasAiDataUseConsent(userId));
    learnedRef.current = loadLearnedFor(userId);
    savedAiEntriesRef.current = loadSavedAiEntries(userId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const recorderRef = useRef<{ stream: MediaStream; context: AudioContext; processor: ScriptProcessorNode; chunks: Float32Array[]; timer: number } | null>(null);
  const [transactionDraft, setTransactionDraft] = useState<TransactionDraft | null>(null);
  const [draftAccountId, setDraftAccountId] = useState<string | null>(null);
  const [pendingRecordChange, setPendingRecordChange] = useState<PendingRecordChange | null>(null);
  const [selectedTargetId, setSelectedTargetId] = useState('');
  // Double-tap guard for every AI confirmation flow (typed/voice pending
  // card and screenshot draft card). The ref locks synchronously on the
  // first tap — before any await or re-render — so a second tap, a spoken
  // "confirm", or a typed "yes" during the save can never save twice.
  // The state only drives the disabled "Saving…" button UI.
  const [isConfirmSaving, setIsConfirmSaving] = useState(false);
  const confirmSavingRef = useRef(false);
  const confirmSavingStartedRef = useRef(0);
  const loadingStartedRef = useRef(0);
  const beginConfirmSave = (): boolean => {
    if (confirmSavingRef.current) return false;
    confirmSavingRef.current = true;
    confirmSavingStartedRef.current = Date.now();
    setIsConfirmSaving(true);
    return true;
  };
  const endConfirmSave = () => {
    confirmSavingRef.current = false;
    confirmSavingStartedRef.current = 0;
    setIsConfirmSaving(false);
  };

  // Stuck-state watchdogs: a hung history query, AI call, or save must never
  // leave the chat dead (send button doing nothing, text stuck in the box).
  // Each flag force-clears after a generous limit so sending works again.
  useEffect(() => {
    if (!isHistoryLoading) return;
    const timer = window.setTimeout(() => setIsHistoryLoading(false), 12_000);
    return () => window.clearTimeout(timer);
  }, [isHistoryLoading]);
  useEffect(() => {
    if (!isLoading) { loadingStartedRef.current = 0; return; }
    if (!loadingStartedRef.current) loadingStartedRef.current = Date.now();
    const timer = window.setTimeout(() => {
      setIsLoading(false);
      toast.error('AI took too long, so the chat was reset. Please send again.');
    }, 90_000);
    return () => window.clearTimeout(timer);
  }, [isLoading]);
  useEffect(() => {
    if (!isConfirmSaving) return;
    const timer = window.setTimeout(() => {
      endConfirmSave();
      setIsLoading(false);
      toast.error('Saving took too long. Check Expenses before confirming again, so it is not added twice.');
    }, 45_000);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isConfirmSaving]);
  // Opening the chat also clears any stale busy flag left from an earlier
  // hung call, so the first tap on Send always does something.
  useEffect(() => {
    if (!isOpen) return;
    if (isLoading && loadingStartedRef.current && Date.now() - loadingStartedRef.current > 90_000) {
      setIsLoading(false);
    }
    if (confirmSavingRef.current && confirmSavingStartedRef.current
      && Date.now() - confirmSavingStartedRef.current > 45_000) {
      endConfirmSave();
      setIsLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);
  const [tokenUsage, setTokenUsage] = useState<{ used: number; limit: number | null }>({ used: 0, limit: null });
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [viewportBox, setViewportBox] = useState<{ height: number; offsetTop: number } | null>(null);
  useEffect(() => {
    if (!isOpen) { setViewportBox(null); return; }
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => setViewportBox({ height: vv.height, offsetTop: vv.offsetTop });
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => { vv.removeEventListener('resize', update); vv.removeEventListener('scroll', update); };
  }, [isOpen]);
  const chatLanguageRef = useRef(chatLanguage);

  pendingRecordChangeRef.current = pendingRecordChange;
  messagesRef.current = messages;
  voiceNameRef.current = voiceName;

  // Which account money moves from/to must be visible before confirming and
  // in the saved message — never leave the user guessing where it deducted.
  const accountNameFor = (accountId?: string | null) =>
    accountId ? financialData.accounts.find((account) => account.id === accountId)?.name : undefined;
  const accountLabelFor = (accountId?: string | null) => {
    const account = accountId ? financialData.accounts.find((item) => item.id === accountId) : undefined;
    if (!account) return 'Not specified';
    const parts = [account.name];
    if (account.bankName && account.bankName !== account.name) parts.push(account.bankName);
    if (account.lastFour) parts.push(`••${account.lastFour}`);
    return parts.join(' · ');
  };
  const ACCOUNT_MODES: PendingRecordChange['mode'][] = ['create_expense', 'create_income', 'edit_expense', 'edit_income', 'create_savings_contribution', 'create_investment_contribution'];
  // Review-card wording: an unselected account must read as an action
  // ("tap to select", tapping focuses the picker above), not a dead end.
  const reviewAccountLabelFor = (accountId?: string | null) =>
    accountNameFor(accountId)
      ? accountLabelFor(accountId)
      : financialData.accounts.length > 0
        ? 'Not specified — tap to select'
        : 'Not specified — no account added yet';
  // A learned/mentioned account id can go stale (account deleted since).
  // The picker would show "Not specified" while Confirm silently saved the
  // orphan id and the success message disagreed — fall back to the default
  // account instead, visibly, before confirming. Guarded on accounts being
  // loaded so a still-loading empty list never clears a valid selection.
  useEffect(() => {
    if (!financialData.accounts.length) return;
    const known = (id?: string | null) => !id || financialData.accounts.some((a) => a.id === id);
    if (pendingRecordChange && ACCOUNT_MODES.includes(pendingRecordChange.mode) && !known(pendingRecordChange.accountId)) {
      const next = { ...pendingRecordChange, accountId: getDefaultAccountId(financialData.accounts) };
      pendingRecordChangeRef.current = next;
      setPendingRecordChange(next);
    }
    if (draftAccountId && !known(draftAccountId)) {
      setDraftAccountId(getDefaultAccountId(financialData.accounts));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingRecordChange, draftAccountId, financialData.accounts]);

  const stopSpeaking = () => {
    speakSessionRef.current += 1;
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    const playing = speakingAudioRef.current;
    speakingAudioRef.current = null;
    if (playing) {
      // Fade out quickly so stopping does not click/glitch.
      const fade = window.setInterval(() => {
        playing.volume = Math.max(0, playing.volume - 0.25);
        if (playing.volume <= 0) { window.clearInterval(fade); playing.pause(); }
      }, 20);
      window.setTimeout(() => { window.clearInterval(fade); playing.pause(); }, 120);
    }
    setIsSpeaking(false);
  };

  const speakReply = async (text: string, options?: { test?: boolean }) => {
    const clean = text.replace(/[*_`#>]/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim().slice(0, 1200);
    if (!clean) return;
    lastSpokenRef.current = { text: clean, at: Date.now() };
    const session = speakSessionRef.current + 1;
    speakSessionRef.current = session;
    const isCurrent = () => speakSessionRef.current === session;

    // One voice request per reply. Splitting into pieces burned the small
    // Gemini voice quota 2-3x faster, so voice stopped after a few replies
    // while text kept coming. Voice answers are already capped short.
    const chunks = [clean.slice(0, 700)];

    const fetchServerVoice = async (chunk: string, accessToken: string): Promise<HTMLAudioElement | null> => {
      const cacheKey = `${voiceNameRef.current}|${chatLanguageRef.current}|${chunk}`;
      let cachedUrl = voiceAudioCacheRef.current.get(cacheKey);
      if (!cachedUrl) {
        try {
          const saved = window.localStorage.getItem(`xpenzy-voice-cache:${cacheKey}`);
          if (saved) {
            const pcmSaved = Uint8Array.from(atob(saved), (char) => char.charCodeAt(0));
            const wavSaved = new ArrayBuffer(44 + pcmSaved.length);
            const viewSaved = new DataView(wavSaved);
            const writeSaved = (offset: number, value: string) => { for (let i = 0; i < value.length; i += 1) viewSaved.setUint8(offset + i, value.charCodeAt(i)); };
            writeSaved(0, 'RIFF'); viewSaved.setUint32(4, 36 + pcmSaved.length, true); writeSaved(8, 'WAVEfmt ');
            viewSaved.setUint32(16, 16, true); viewSaved.setUint16(20, 1, true); viewSaved.setUint16(22, 1, true);
            viewSaved.setUint32(24, 24000, true); viewSaved.setUint32(28, 48000, true);
            viewSaved.setUint16(32, 2, true); viewSaved.setUint16(34, 16, true); writeSaved(36, 'data');
            viewSaved.setUint32(40, pcmSaved.length, true);
            new Uint8Array(wavSaved, 44).set(pcmSaved);
            cachedUrl = URL.createObjectURL(new Blob([wavSaved], { type: 'audio/wav' }));
            voiceAudioCacheRef.current.set(cacheKey, cachedUrl);
          }
        } catch { /* ignore saved cache errors */ }
      }
      if (cachedUrl) {
        setVoiceStatus(`Playing server voice: ${voiceTypes.find((voice) => voice.value === voiceNameRef.current)?.gemini || ''} (${voiceNameRef.current})`);
        return new Audio(cachedUrl);
      }
      try {
        const response = await fetch(CHAT_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify({ action: 'speak_text', input: chunk, language: chatLanguageRef.current, voiceName: voiceTypes.find((voice) => voice.value === voiceNameRef.current)?.gemini, voiceStyle: voiceNameRef.current }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || typeof result.audio !== 'string' || !result.audio) {
          setVoiceStatus(result.ttsStatus === 429 ? `Voice limit reached. ${result.quotaInfo ? `Google says: ${String(result.quotaInfo).slice(0, 220)}` : 'Wait a minute, then tap Test voice again.'}` : `Server voice failed (${response.status}${result.ttsStatus ? `, voice model ${result.ttsStatus}` : ''}). Device voice would be used instead.`);
          return null;
        }
        setVoiceStatus(`Playing server voice: ${result.voiceName || 'unknown'} (${result.voiceStyle || 'default'})`);
        if (result.voiceStyle !== voiceNameRef.current) {
          setVoiceServerOutdated(true);
          setShowVoiceSettings(true);
        } else {
          setVoiceServerOutdated(false);
        }
        const pcm = Uint8Array.from(atob(result.audio), (char) => char.charCodeAt(0));
        const sampleRate = Number(result.sampleRate) || 24000;
        const wav = new ArrayBuffer(44 + pcm.length);
        const view = new DataView(wav);
        const writeText = (offset: number, value: string) => { for (let i = 0; i < value.length; i += 1) view.setUint8(offset + i, value.charCodeAt(i)); };
        writeText(0, 'RIFF'); view.setUint32(4, 36 + pcm.length, true); writeText(8, 'WAVEfmt ');
        view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
        view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true);
        view.setUint16(32, 2, true); view.setUint16(34, 16, true); writeText(36, 'data');
        view.setUint32(40, pcm.length, true);
        new Uint8Array(wav, 44).set(pcm);
        const audioUrl = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
        if (voiceAudioCacheRef.current.size > 24) voiceAudioCacheRef.current.clear();
        voiceAudioCacheRef.current.set(cacheKey, audioUrl);
        try { window.localStorage.setItem(`xpenzy-voice-cache:${cacheKey}`, result.audio); } catch { /* storage full: skip */ }
        return new Audio(audioUrl);
      } catch {
        return null;
      }
    };

    // Server voice first: speaks Tamil/Hindi/Telugu correctly on any device.
    // Offline it can never answer, so skip straight to the device voice
    // below — the Review card must still be spoken with no internet.
    try {
      if (!getOnline()) throw new Error('offline: device voice');
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (accessToken && isCurrent()) {
        let nextAudio = fetchServerVoice(chunks[0], accessToken);
        let playedAny = false;
        for (let index = 0; index < chunks.length; index += 1) {
          const audio = await nextAudio;
          if (!isCurrent()) return;
          if (!audio) break;
          if (index + 1 < chunks.length) nextAudio = fetchServerVoice(chunks[index + 1], accessToken);
          const rateByVoice: Record<string, number> = { leader: 0.94, butler: 1, 'young-male': 1.05 };
          audio.playbackRate = rateByVoice[voiceNameRef.current] ?? 1;
          (audio as HTMLAudioElement & { preservesPitch?: boolean; webkitPreservesPitch?: boolean }).preservesPitch = false;
          (audio as HTMLAudioElement & { webkitPreservesPitch?: boolean }).webkitPreservesPitch = false;
          speakingAudioRef.current = audio;
          setIsSpeaking(true);
          const finished = new Promise<void>((resolve) => {
            audio.onended = () => resolve();
            audio.onerror = () => resolve();
            audio.onpause = () => resolve();
          });
          await audio.play();
          playedAny = true;
          await finished;
          if (!isCurrent()) return;
        }
        if (playedAny) {
          setIsSpeaking(false);
          speakingAudioRef.current = null;
          if (conversationModeRef.current) window.setTimeout(() => { void startListeningRef.current(); }, 350);
          return;
        }
      }
    } catch { /* Fall back to device voice below. */ }
    if (options?.test && getOnline()) {
      toast.error('Server voice failed, so the test did not use your device voice. Check the note in voice settings.');
      setShowVoiceSettings(true);
      return;
    }
    if (!isCurrent() || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(clean);
    const speechLang = { en: 'en-IN', hi: 'hi-IN', ta: 'ta-IN', te: 'te-IN' }[chatLanguageRef.current];
    utterance.lang = speechLang;
    const voices = window.speechSynthesis.getVoices();
    const matchingVoice = voices.find((voice) => voice.lang.toLowerCase() === speechLang.toLowerCase())
      ?? voices.find((voice) => voice.lang.toLowerCase().startsWith(speechLang.slice(0, 2)));
    if (matchingVoice) {
      utterance.voice = matchingVoice;
    } else if (chatLanguageRef.current !== 'en') {
      toast.error('This device has no voice for the selected language, so the reply may sound wrong. Install the language voice in your device settings, or use Chrome on Android.');
    }
    utterance.rate = 1;
    utterance.onstart = () => setIsSpeaking(true);
    utterance.onend = () => {
      setIsSpeaking(false);
      if (conversationModeRef.current) window.setTimeout(() => { void startListeningRef.current(); }, 350);
    };
    utterance.onerror = () => {
      setIsSpeaking(false);
      if (conversationModeRef.current) window.setTimeout(() => { void startListeningRef.current(); }, 350);
    };
    window.speechSynthesis.resume();
    window.speechSynthesis.speak(utterance);
  };

  useEffect(() => {
    voiceReplyRef.current = voiceReply;
    try { window.localStorage.setItem('xpenzy-ai-voice-reply', voiceReply ? 'on' : 'off'); } catch { /* Session only. */ }
    if (!voiceReply) stopSpeaking();
  }, [voiceReply]);

  useEffect(() => {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
      window.speechSynthesis.onvoiceschanged = () => window.speechSynthesis.getVoices();
    }
  }, []);

  useEffect(() => {
    conversationModeRef.current = conversationMode;
    if (conversationMode) {
      setVoiceReply(true);
      void startListeningRef.current();
    } else {
      stopSpeaking();
      if (recorderRef.current) void stopRecordingRef.current(false);
    }
  }, [conversationMode]);

  useEffect(() => {
    const onOpenAi = () => setIsOpen(true);
    window.addEventListener('xpenzy:open-ai', onOpenAi);
    return () => window.removeEventListener('xpenzy:open-ai', onOpenAi);
  }, []);

  useEffect(() => {
    const onAppLanguage = (e: Event) => {
      const l = (e as CustomEvent).detail as ChatLanguage;
      if (chatLanguages.some((o) => o.value === l)) setChatLanguage(l);
    };
    window.addEventListener('xpenzy-app-language-change', onAppLanguage);
    return () => window.removeEventListener('xpenzy-app-language-change', onAppLanguage);
  }, []);

  useEffect(() => {
    chatLanguageRef.current = chatLanguage;
    try { window.localStorage.setItem('xpenzy-ai-chat-language', chatLanguage); } catch { /* Preference still applies for this session. */ }
    setMessages((previous) => previous.length === 1 && previous[0].id === '1'
      ? [makeWelcomeMessage(chatLanguage)]
      : previous);
  }, [chatLanguage]);

  useEffect(() => {
    if (authLoading) return;

    let cancelled = false;
    const loadHistory = async () => {
      setIsHistoryLoading(true);
      setMessages([makeWelcomeMessage(chatLanguageRef.current)]);
      if (!userId) {
        setIsHistoryLoading(false);
        return;
      }

      try {
        // A hung history query must not disable Send forever: race it
        // against a timeout and always clear the loading flag in finally.
        const query = supabase
          .from('ai_chat_messages')
          .select('id, role, content, created_at')
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(MAX_HISTORY_MESSAGES);
        const { data, error } = await Promise.race([
          query,
          new Promise<never>((_resolve, reject) => {
            window.setTimeout(() => reject(new Error('history timeout')), 10_000);
          }),
        ]);

        if (cancelled) return;
        if (error) {
          toast.error(getChatHistoryError('load', error).message);
          // Keep anything sent while history was loading; never wipe it.
          setMessages((previous) => previous.some((message) => message.id !== '1')
            ? previous
            : [makeWelcomeMessage(chatLanguageRef.current)]);
        } else {
          const history = [...(data || [])]
            .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))
              || (a.role === b.role ? 0 : a.role === 'user' ? -1 : 1))
            .map((message) => ({
              id: message.id,
              role: message.role,
              content: message.content,
            }));
          // Merge, don't overwrite: a local expense sent while history was
          // still loading must survive the history arriving afterwards.
          setMessages((previous) => {
            const extra = previous.filter((message) => message.id !== '1'
              && !history.some((item) => item.id === message.id));
            const merged = [...history, ...extra].slice(-MAX_HISTORY_MESSAGES);
            return merged.length > 0 ? merged : [makeWelcomeMessage(chatLanguageRef.current)];
          });
          // Recover a stuck last message: an expense text ("Zepto 254",
          // "Curd 10 rs") saved to history with no AI reply and no card.
          // Recreate its Review card so it can be confirmed or cancelled
          // instead of sitting unanswered forever.
          const lastMessage = history[history.length - 1];
          if (lastMessage?.role === 'user' && !pendingRecordChangeRef.current && !isSourceHandled(lastMessage.content)) {
            const recovered = parseLocalExpenseStatement(lastMessage.content) ?? parseLocalIncomeStatement(lastMessage.content);
            if (recovered) {
              const change = applyLearnedDefaults(recovered, lastMessage.content);
              const pendingChange: PendingRecordChange = {
                ...change,
                sourceText: lastMessage.content,
                accountId: change.accountId ?? getDefaultAccountId(financialData.accounts),
              };
              originalPendingRef.current = recovered;
              setPendingRecordChange(pendingChange);
              pendingRecordChangeRef.current = pendingChange;
              setMessages((previous) => [...previous, {
                id: crypto.randomUUID(),
                role: 'assistant' as const,
                content: 'This entry was waiting without a reply. Review it below — nothing is saved until you confirm.',
              }].slice(-MAX_HISTORY_MESSAGES));
            }
          }
        }
      } catch (error) {
        console.error('[Xpenzy AI] Chat history load/recovery failed:', error);
        if (!cancelled) {
          setMessages((previous) => previous.some((message) => message.id !== '1')
            ? previous
            : [makeWelcomeMessage(chatLanguageRef.current)]);
        }
      } finally {
        if (!cancelled) setIsHistoryLoading(false);
      }
    };

    void loadHistory();
    return () => { cancelled = true; };
  }, [authLoading, userId]);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void (async () => {
      const { data } = await supabase.from('ai_user_memories').select('memory')
        .eq('user_id', userId).like('memory', 'LEARNED %').limit(50);
      if (cancelled || !data) return;
      const learned = getLearned();
      for (const row of data) {
        const payment = row.memory.match(/^LEARNED payment: (.+) = (.+)$/);
        const account = row.memory.match(/^LEARNED account: (.+) = (.+)$/);
        const category = row.memory.match(/^LEARNED category: (.+) -> (.+)$/);
        if (payment) learned.payment[payment[1].trim().toLowerCase()] = payment[2].trim();
        if (account) learned.account[account[1].trim().toLowerCase()] = account[2].trim();
        if (category) learned.category[category[1].trim().toLowerCase()] = category[2].trim();
      }
      saveLearnedCache();
    })().catch(() => undefined);
    return () => { cancelled = true; };
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      setTokenUsage({ used: 0, limit: null });
      return;
    }

    let cancelled = false;
    const refreshTokenUsage = async () => {
      const { startIso: monthStart, endIso: monthEnd } = istMonthRange();
      const [{ data: rows }, { data: subscription }, { data: override }, { data: isAdmin }] = await Promise.all([
        supabase.from('ai_token_usage').select('total_tokens').eq('user_id', userId).gte('created_at', monthStart).lt('created_at', monthEnd),
        supabase.from('user_subscriptions').select('plan,plan_expires_at').eq('user_id', userId).maybeSingle(),
        supabase.from('user_feature_overrides').select('is_enabled,monthly_limit,is_unlimited')
          .eq('user_id', userId).eq('feature_key', 'ai-insights').maybeSingle(),
        supabase.rpc('is_admin'),
      ]);
      const plan = subscription?.plan_expires_at && new Date(subscription.plan_expires_at).getTime() <= Date.now() ? 'free' : (subscription?.plan || 'free');
      const { data: feature } = await supabase.from('subscription_plan_features')
        .select('is_enabled,is_included,counting_method,monthly_limit,is_unlimited')
        .eq('plan', plan).eq('feature_key', 'ai-insights').maybeSingle();
      if (cancelled) return;
      const used = (rows || []).reduce((sum, row) => sum + Math.max(0, row.total_tokens || 0), 0);
      // Per-user override first (owner/admin is unlimited), then plan limit:
      // Free 50,000 / Standard 100,000 / Premium 500,000 tokens per month.
      const unlimited = Boolean(isAdmin) || (override?.is_unlimited ?? feature?.is_unlimited ?? false);
      // Fail closed: missing/disabled config still enforces the plan
      // default (Free 50k). Owner/admin unlimited override stays null.
      const limit = unlimited ? null
        : override?.monthly_limit ?? feature?.monthly_limit
          ?? ({ free: 50000, standard: 100000, premium: 500000 } as Record<string, number>)[plan] ?? 50000;
      setTokenUsage({ used, limit: limit ?? null });
    };
    void refreshTokenUsage();
    const channel = supabase.channel(`ai-token-usage-${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'ai_token_usage', filter: `user_id=eq.${userId}` }, () => { void refreshTokenUsage(); })
      .subscribe();
    window.addEventListener('focus', refreshTokenUsage);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', refreshTokenUsage);
      void supabase.removeChannel(channel);
    };
  }, [userId]);

  useEffect(() => {
    if (!isOpen) return;
    // Reopening remounts the scroll area at the top and messages may not
    // change, so scroll on open too (next frame + after history/card
    // render) — the latest message/review card must be visible.
    const scrollToBottom = () => {
      if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    };
    scrollToBottom();
    const frame = window.requestAnimationFrame(scrollToBottom);
    const timer = window.setTimeout(scrollToBottom, 120);
    return () => { window.cancelAnimationFrame(frame); window.clearTimeout(timer); };
  }, [messages, isLoading, isOpen]);

  // The Review card renders after the message that announces it; scroll
  // again once it exists so Confirm is never hidden below the fold.
  useEffect(() => {
    if (!pendingRecordChange && !transactionDraft) return;
    const timer = window.setTimeout(() => {
      if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }, 80);
    return () => window.clearTimeout(timer);
  }, [pendingRecordChange, transactionDraft]);

  const persistMessage = async (message: Message, userId: string) => {
    const { error: insertError } = await supabase.from('ai_chat_messages').insert({
      id: message.id,
      user_id: userId,
      role: message.role,
      content: message.content,
    });
    if (insertError) throw getChatHistoryError('save', insertError);
    // Prune old history in the background; it must not delay the AI reply.
    void (async () => {
      const { data: expiredMessages } = await supabase
        .from('ai_chat_messages')
        .select('id')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .range(MAX_HISTORY_MESSAGES, MAX_HISTORY_MESSAGES + 999);
      if (expiredMessages && expiredMessages.length > 0) {
        await supabase.from('ai_chat_messages').delete()
          .eq('user_id', userId)
          .in('id', expiredMessages.map((expiredMessage) => expiredMessage.id));
      }
    })().catch(() => undefined);
  };

  const persistWithNotice = async (message: Message, userId: string) => {
    if (!getOnline()) return; // chat history sync needs internet; finance save already queued
    try {
      await persistMessage(message, userId);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save chat history.');
    }
  };

  const appendExpenseLimitMessage = async (limit: number, userId: string) => {
    const message: Message = {
      id: crypto.randomUUID(),
      role: 'assistant',
      content: `Your monthly expense limit of ${limit} ${limit === 1 ? 'expense' : 'expenses'} has been reached. Upgrade in Subscription for higher limits, or wait until it resets on ${nextIstMonthStartLabel()} (IST). Your existing data is safe.`,
    };
    setMessages((previous) => [...previous, message].slice(-MAX_HISTORY_MESSAGES));
    void persistWithNotice(message, userId);
  };

  const appendSavingsGoalLimitMessage = async (limit: number, userId: string) => {
    const message: Message = {
      id: crypto.randomUUID(),
      role: 'assistant',
      content: `Your plan allows ${limit} active savings ${limit === 1 ? 'goal' : 'goals'}. Close an active goal before creating another.`,
    };
    setMessages((previous) => [...previous, message].slice(-MAX_HISTORY_MESSAGES));
    void persistWithNotice(message, userId);
  };

  const selectImage = async (file: File) => {
    const isImage = file.type.startsWith('image/') || /\.(heic|heif)$/i.test(file.name);
    if (!isImage) {
      toast.error('Choose a screenshot image (JPEG, PNG, WebP, or HEIC).');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      toast.error('That image is too large. Choose a screenshot under 15 MB.');
      return;
    }

    try {
      let dataUrl: string;
      try {
        dataUrl = await compressReceiptImage(file);
      } catch {
        // Browser could not decode it (e.g. HEIC on some devices): fall back to
        // the original only when the AI service accepts that type and size.
        if (!RECEIPT_IMAGE_TYPES.includes(file.type) || file.size > MAX_RECEIPT_IMAGE_BYTES) {
          throw new Error('This image could not be opened. Please take a screenshot and choose that instead.');
        }
        dataUrl = await readFileAsDataUrl(file);
      }
      setImageDataUrl(dataUrl);
      setTransactionDraft(null);
      setSelectedTargetId('');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not read the selected image.');
    }
  };

  const extractImageTransaction = async () => {
    if (!imageDataUrl) return;
    if (!user) { toast.error('Please sign in to use AI assistant.'); return; }
    if (isLoading) {
      toast.error('AI is still working on the previous request. Wait a second and tap again.');
      return;
    }
    // History loading must not block reading a screenshot.
    if (isHistoryLoading) setIsHistoryLoading(false);

    const prompt = inputValue.trim();
    const userMessage: Message = {
      id: crypto.randomUUID(),
      role: 'user',
      content: `🖼️ ${prompt || 'Please read this payment screenshot and prepare a transaction draft.'}`,
    };
    setMessages((previous) => [...previous.filter((message) => message.id !== '1'), userMessage].slice(-MAX_HISTORY_MESSAGES));
    setIsLoading(true);
    setTransactionDraft(null);
    const [imageHeader, imageData] = imageDataUrl.split(',', 2);
    const mimeType = imageHeader.match(/^data:(image\/(?:jpeg|png|webp));base64$/)?.[1];
    if (!mimeType || !imageData) {
      setIsLoading(false);
      toast.error('The selected image could not be prepared. Please choose it again.');
      return;
    }

    try {
      await persistWithNotice(userMessage, user.id);
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (!accessToken) throw new Error('Please sign in to use AI assistant');

      const requestExtraction = async () => {
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 60_000);
        try {
          const response = await fetch(CHAT_URL, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              apikey: SUPABASE_PUBLISHABLE_KEY,
              Authorization: `Bearer ${accessToken}`,
            },
            body: JSON.stringify({
              action: 'extract_transaction',
              image: { mimeType, data: imageData },
              input: prompt,
            }),
            signal: controller.signal,
          });
          const text = await response.text();
          let result: any = null;
          try { result = text ? JSON.parse(text) : null; } catch { result = null; }
          if (!response.ok) {
            const failure = new Error(result?.error || 'AI could not read the screenshot right now. Please try again.') as Error & { status?: number };
            failure.status = response.status;
            throw failure;
          }
          if (!result) throw new Error('AI sent an empty reply. Please try again.');
          return result;
        } finally {
          window.clearTimeout(timer);
        }
      };
      let result: any;
      try {
        result = await requestExtraction();
      } catch (firstError) {
        const status = (firstError as { status?: number })?.status;
        const retryable = status === undefined || status >= 502;
        if (!retryable) throw firstError;
        await new Promise((resolve) => window.setTimeout(resolve, 1200));
        result = await requestExtraction();
      }

      const extracted = result.draft;
      if (!extracted || typeof extracted !== 'object') throw new Error('AI returned no transaction draft.');
      const recognizedType = ['expense', 'income', 'savings', 'investment', 'unknown'].includes(extracted.transactionType)
        ? extracted.transactionType as TransactionType
        : 'unknown';
      const recognizedMode = [...PAYMENT_MODES, 'Unknown'].includes(extracted.paymentMode)
        ? extracted.paymentMode as PaymentMode
        : 'Unknown';
      const recognizedDate = typeof extracted.date === 'string'
        && /^\d{4}-\d{2}-\d{2}$/.test(extracted.date)
        && !Number.isNaN(Date.parse(`${extracted.date}T00:00:00Z`))
        && new Date(`${extracted.date}T00:00:00Z`).toISOString().slice(0, 10) === extracted.date
        ? extracted.date
        : '';
      const effectiveDraftAccountId = draftAccountId ?? getDefaultAccountId(financialData.accounts);
      if (!draftAccountId && effectiveDraftAccountId) setDraftAccountId(effectiveDraftAccountId);
      setTransactionDraft({
        transactionType: recognizedType,
        amount: typeof extracted.amount === 'number' && Number.isFinite(extracted.amount) ? extracted.amount : 0,
        date: recognizedDate,
        description: typeof extracted.description === 'string' ? extracted.description.slice(0, 500) : '',
        category: typeof extracted.category === 'string' ? extracted.category.slice(0, 100) : '',
        paymentMode: recognizedMode,
      });
      setSelectedTargetId('');
      setImageDataUrl(null);
      setInputValue('');

      const typeLabel = recognizedType === 'unknown'
        ? 'Not recognized — choose the correct section below'
        : recognizedType[0].toUpperCase() + recognizedType.slice(1);
      const extractedDetails = [
        `- **Section:** ${typeLabel}`,
        `- **Amount:** ${typeof extracted.amount === 'number' && Number.isFinite(extracted.amount) && extracted.amount > 0 ? `₹${extracted.amount.toLocaleString('en-IN')}` : 'Could not read — enter it below'}`,
        `- **Date:** ${recognizedDate ? new Date(`${recognizedDate}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Not detected — select it below'}`,
        `- **Description:** ${typeof extracted.description === 'string' && extracted.description.trim() ? extracted.description.trim().slice(0, 500) : 'Not detected'}`,
        ...(recognizedType === 'expense' || recognizedType === 'income'
          ? [
            `- **Category:** ${typeof extracted.category === 'string' && extracted.category.trim() ? extracted.category.trim() : 'Not detected — enter it below'}`,
            `- **Payment method:** ${recognizedMode}`,
          ]
          : []),
        `- **Account:** ${reviewAccountLabelFor(effectiveDraftAccountId)}`,
      ].join('\n');
      const assistantMessage: Message = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: `I read the screenshot. Please compare these details with the image:\n\n${extractedDetails}\n\nEdit anything that is incorrect in the draft below. **Nothing is saved until you confirm.**`,
      };
      setMessages((previous) => [...previous, assistantMessage].slice(-MAX_HISTORY_MESSAGES));
      await persistWithNotice(assistantMessage, user.id);
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : '';
      const isNetworkFailure = error instanceof TypeError
        || (error instanceof Error && error.name === 'AbortError')
        || /load failed|failed to fetch|network/i.test(rawMessage);
      const message = isNetworkFailure
        ? 'Connection dropped while reading the screenshot. Your screenshot is still attached — check your internet and tap the ✨ button to retry.'
        : rawMessage || 'Could not read the screenshot. Your screenshot is still attached — tap the ✨ button to retry.';
      toast.error(message);
      const assistantMessage: Message = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: `I couldn't read that screenshot: ${message}`,
      };
      setMessages((previous) => [...previous, assistantMessage].slice(-MAX_HISTORY_MESSAGES));
      await persistWithNotice(assistantMessage, user.id);
    } finally {
      setIsLoading(false);
    }
  };


  const stopRecording = async (send: boolean) => {
    const recorder = recorderRef.current;
    if (!recorder) return;
    recorderRef.current = null;
    window.clearInterval(recorder.timer);
    recorder.processor.disconnect();
    recorder.stream.getTracks().forEach((track) => track.stop());
    const sampleRate = recorder.context.sampleRate;
    await recorder.context.close().catch(() => undefined);
    setIsRecording(false);
    setRecordSeconds(0);
    if (!send) return;
    if (!recorder.chunks.length) { toast.error('No voice was recorded. Please try again.'); return; }
    setIsTranscribing(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (!accessToken) throw new Error('Please sign in to use AI assistant');
      const response = await fetch(CHAT_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_PUBLISHABLE_KEY,
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          action: 'transcribe_voice',
          audio: { mimeType: 'audio/wav', data: encodeWavBase64(recorder.chunks, sampleRate) },
          language: chatLanguageRef.current,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Voice could not be converted to text.');
      const transcript = typeof result.transcript === 'string' ? result.transcript.trim() : '';
      if (!transcript) { toast.error('I could not hear that clearly. Please speak again.'); return; }
      const spokenWords = new Set(lastSpokenRef.current.text.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean));
      const heardWords = transcript.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean);
      const isEcho = heardWords.length > 6 && Date.now() - lastSpokenRef.current.at < 30000
        && heardWords.filter((word) => spokenWords.has(word)).length / heardWords.length >= 0.7;
      if (isEcho) {
        if (conversationModeRef.current) window.setTimeout(() => { void startListeningRef.current(); }, 350);
        return;
      }
      if (conversationModeRef.current || pendingRecordChangeRef.current) {
        setInputValue('');
        window.setTimeout(() => { void handleSendMessage(transcript); }, 50);
      } else {
        setInputValue((previous) => (previous.trim() ? `${previous.trim()} ${transcript}` : transcript));
        toast.success('Voice added. Check the text, then tap Send.');
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Voice could not be converted to text.');
    } finally {
      setIsTranscribing(false);
    }
  };

  const toggleRecording = async () => {
    if (isRecording) { await stopRecording(true); return; }
    if (!getOnline()) {
      toast.error('Voice needs internet to convert speech to text. Type the entry instead — it will be shown for review before saving.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      toast.error('Voice recording is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const context = new AudioContext();
      const source = context.createMediaStreamSource(stream);
      const processor = context.createScriptProcessor(4096, 1, 1);
      const chunks: Float32Array[] = [];
      let hasSpoken = false;
      let silenceMs = 0;
      let autoStopped = false;
      const recordingStartedAt = Date.now();
      processor.onaudioprocess = (event) => {
        const data = event.inputBuffer.getChannelData(0);
        chunks.push(new Float32Array(data));
        if (!conversationModeRef.current || autoStopped) return;
        let sum = 0;
        for (let i = 0; i < data.length; i += 4) sum += data[i] * data[i];
        const rms = Math.sqrt(sum / Math.max(1, data.length / 4));
        const frameMs = (data.length / context.sampleRate) * 1000;
        if (rms > 0.025) { hasSpoken = true; silenceMs = 0; }
        else if (hasSpoken) silenceMs += frameMs;
        const elapsed = Date.now() - recordingStartedAt;
        if (hasSpoken && silenceMs >= 1100 && elapsed >= 800) {
          autoStopped = true;
          void stopRecording(true);
        } else if (!hasSpoken && elapsed >= 12000) {
          autoStopped = true;
          void stopRecording(false).then(() => {
            if (conversationModeRef.current) window.setTimeout(() => { void startListeningRef.current(); }, 350);
          });
        }
      };
      source.connect(processor);
      processor.connect(context.destination);
      const startedAt = Date.now();
      const timer = window.setInterval(() => {
        const seconds = Math.floor((Date.now() - startedAt) / 1000);
        setRecordSeconds(seconds);
        if (seconds >= 60) void stopRecording(true);
      }, 250);
      recorderRef.current = { stream, context, processor, chunks, timer };
      setRecordSeconds(0);
      setIsRecording(true);
    } catch {
      toast.error('Microphone permission was not given. Allow microphone access to use voice.');
    }
  };

  stopRecordingRef.current = stopRecording;
  startListeningRef.current = async () => {
    if (!getOnline()) return;
    if (!conversationModeRef.current || isRecording || isTranscribing || isLoading) return;
    await toggleRecording();
  };

  const clearMemories = async () => {
    if (!user || isClearingMemories) return;
    if (!window.confirm('Clear the preferences and non-sensitive details Xpenzy AI remembers? Your chat history and financial records will not be deleted.')) return;

    setIsClearingMemories(true);
    const { error } = await supabase.from('ai_user_memories').delete().eq('user_id', user.id);
    learnedRef.current = { payment: {}, account: {}, category: {} };
    saveLearnedCache();
    setIsClearingMemories(false);
    if (error) {
      toast.error(`Could not clear AI memories: ${error.message}`);
    } else {
      toast.success('AI memories cleared. Your chat history and financial records were kept.');
    }
  };



  const saveLearnedCache = () => {
    if (!userId) return;
    try { window.localStorage.setItem(aiLearnedKey(userId), JSON.stringify(getLearned())); } catch { /* Session only. */ }
  };

  const learnFromConfirmed = (change: PendingRecordChange) => {
    if (!user || !['create_expense', 'create_income'].includes(change.mode)) return;
    const category = change.category.trim();
    if (!category) return;
    const key = category.toLowerCase();
    const learned = getLearned();
    const entries: string[] = [];
    if (change.paymentMode) {
      learned.payment[key] = change.paymentMode;
      entries.push(`LEARNED payment: ${category} = ${change.paymentMode}`);
    }
    if (change.accountId) {
      learned.account[key] = change.accountId;
      entries.push(`LEARNED account: ${category} = ${change.accountId}`);
    }
    const original = originalPendingRef.current;
    if (original && original.category.trim() && original.category.trim().toLowerCase() !== key) {
      learned.category[original.category.trim().toLowerCase()] = category;
      entries.push(`LEARNED category: ${original.category.trim()} -> ${category}`);
    }
    saveLearnedCache();
    if (!getOnline()) return; // local cache kept; account sync needs internet
    // Sync to the account so learning follows the user across devices.
    void (async () => {
      for (const entry of entries) {
        const prefix = entry.slice(0, entry.indexOf('=') > 0 ? entry.indexOf('=') : entry.indexOf('->'));
        await supabase.from('ai_user_memories').delete().eq('user_id', user.id).like('memory', `${prefix.trim()}%`);
        await supabase.from('ai_user_memories').insert({ user_id: user.id, memory: entry.slice(0, 200) });
      }
    })().catch(() => undefined);
  };

  const applyLearnedDefaults = (change: PendingRecordChange, userText: string): PendingRecordChange => {
    const learned = getLearned();
    const correctedCategory = learned.category[change.category.trim().toLowerCase()];
    // Generic AI category (Transport/Food) + specific words (bus ticket,
    // dinner, tea) -> specific subcategory, shown on the review card.
    const category = change.mode.includes('expense')
      ? mapAiExpenseCategory(correctedCategory || change.category, `${change.notes} ${userText}`)
      : (correctedCategory || change.category);
    const key = category.trim().toLowerCase();
    const userMentionedPayment = /(cash|upi|gpay|google pay|phonepe|bhim|paytm|card|bank transfer|net banking|neft|imps|rtgs)/i.test(userText);
    const lowerText = userText.toLowerCase();
    const endingDigits = userText.match(/(?:ending|ends with|last digits?|x{2,}|\*{2,}|•{2,})\s*(\d{2,4})\b/i)?.[1];
    const mentionedAccounts = financialData.accounts.filter((account) => {
      if (account.isActive === false) return false;
      const nameMatch = [account.name, account.bankName]
        .filter(Boolean)
        .some((name) => lowerText.includes(name.toLowerCase()));
      const digitsMatch = Boolean(endingDigits && account.lastFour
        && (account.lastFour.endsWith(endingDigits) || endingDigits.endsWith(account.lastFour)));
      return nameMatch || digitsMatch;
    });
    const mentionedAccountId = mentionedAccounts.length === 1 ? mentionedAccounts[0].id : undefined;
    return {
      ...change,
      category,
      paymentMode: !userMentionedPayment && learned.payment[key] ? learned.payment[key] : change.paymentMode,
      accountId: mentionedAccountId
        || (change.mode === 'create_expense' && learned.account[key] ? learned.account[key] : change.accountId),
    };
  };

  const buildConfirmationSpeech = (change: PendingRecordChange, updated = false) => {
    const language = chatLanguageRef.current;
    const labels: Record<ChatLanguage, Record<string, string>> = {
      en: { expense: 'expense', income: 'income', budget: 'budget', savings: 'savings', investment: 'investment', entry: 'entry' },
      ta: { expense: 'செலவு', income: 'வருமானம்', budget: 'பட்ஜெட்', savings: 'சேமிப்பு', investment: 'முதலீடு', entry: 'பதிவு' },
      hi: { expense: 'खर्च', income: 'आय', budget: 'बजट', savings: 'बचत', investment: 'निवेश', entry: 'एंट्री' },
      te: { expense: 'ఖర్చు', income: 'ఆదాయం', budget: 'బడ్జెట్', savings: 'పొదుపు', investment: 'పెట్టుబడి', entry: 'ఎంట్రీ' },
    };
    const kind = change.mode.includes('expense') ? 'expense'
      : change.mode.includes('income') ? 'income'
      : change.mode.includes('budget') ? 'budget'
      : change.mode.includes('savings') ? 'savings'
      : change.mode.includes('investment') ? 'investment' : 'entry';
    const name = change.category || change.name || change.targetName || '';
    const amount = Number(change.amount || change.target || 0);
    const localIso = (offsetDays: number) => {
      const date = new Date();
      date.setDate(date.getDate() + offsetDays);
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    };
    const dayWords: Record<ChatLanguage, [string, string, string]> = {
      en: ['today', 'yesterday', 'tomorrow'],
      ta: ['இன்று', 'நேற்று', 'நாளை'],
      hi: ['आज', 'कल', 'कल'],
      te: ['ఈరోజు', 'నిన్న', 'రేపు'],
    };
    let dateText = '';
    if (change.date) {
      const [todayWord, yesterdayWord, tomorrowWord] = dayWords[language];
      const readable = new Date(`${change.date}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
      dateText = change.date === localIso(0) ? `${todayWord}, ${readable}`
        : change.date === localIso(-1) ? `${yesterdayWord}, ${readable}`
        : change.date === localIso(1) ? `${tomorrowWord}, ${readable}` : readable;
    }
    const accountName = accountNameFor(change.accountId);
    const parts: string[] = [];
    const updatedWord = { en: 'Updated.', ta: 'மாற்றப்பட்டது.', hi: 'बदल दिया।', te: 'మార్చాను.' }[language];
    if (updated) parts.push(updatedWord);
    parts.push(`${name} ${labels[language][kind]}.`.trim());
    if (amount > 0) {
      parts.push({ en: `Amount ${amount.toLocaleString('en-IN')} rupees.`, ta: `தொகை ${amount.toLocaleString('en-IN')} ரூபாய்.`, hi: `राशि ${amount.toLocaleString('en-IN')} रुपये।`, te: `మొత్తం ${amount.toLocaleString('en-IN')} రూపాయలు.` }[language]);
    }
    if (change.mode.includes('budget') && change.budgetPeriod) parts.push(`${change.budgetPeriod} budget.`);
    if (dateText) parts.push({ en: `Date ${dateText}.`, ta: `தேதி ${dateText}.`, hi: `तारीख ${dateText}।`, te: `తేదీ ${dateText}.` }[language]);
    if (change.paymentMode && ['create_expense', 'create_income', 'edit_expense', 'edit_income'].includes(change.mode)) {
      parts.push({ en: `Payment ${change.paymentMode}.`, ta: `பணம் செலுத்தும் முறை ${change.paymentMode}.`, hi: `भुगतान ${change.paymentMode}।`, te: `చెల్లింపు ${change.paymentMode}.` }[language]);
    }
    if (ACCOUNT_MODES.includes(change.mode)) {
      parts.push(accountName
        ? { en: `Account ${accountName}.`, ta: `கணக்கு ${accountName}.`, hi: `खाता ${accountName}।`, te: `ఖాతా ${accountName}.` }[language]
        : { en: 'Account not specified.', ta: 'கணக்கு குறிப்பிடப்படவில்லை.', hi: 'खाता नहीं चुना गया।', te: 'ఖాతా ఎంచుకోలేదు.' }[language]);
    }
    if (change.targetName && !name.includes(change.targetName)) parts.push(`To ${change.targetName}.`);
    if (change.notes?.trim()) parts.push({ en: `Notes ${change.notes.trim()}.`, ta: `குறிப்பு ${change.notes.trim()}.`, hi: `नोट ${change.notes.trim()}।`, te: `గమనిక ${change.notes.trim()}.` }[language]);
    parts.push({
      en: 'Say confirm to save, modify to change, or cancel.',
      ta: 'சேமிக்க confirm என்று சொல்லுங்கள். மாற்ற modify என்று சொல்லுங்கள். அல்லது cancel சொல்லுங்கள்.',
      hi: 'सेव करने के लिए confirm कहें, बदलने के लिए modify कहें, या cancel कहें।',
      te: 'సేవ్ చేయడానికి confirm అని చెప్పండి, మార్చడానికి modify అని చెప్పండి, లేదా cancel అని చెప్పండి.',
    }[language]);
    return parts.join(' ');
  };

  const parseVoiceModify = (text: string, change: PendingRecordChange): PendingRecordChange | 'unparsed' | null => {
    const lower = text.toLowerCase().trim();
    const hasModifyWord = /(change|modify|edit|update|make it|set it|மாற்ற|बदल|మార్చ)/.test(lower);
    const updated: PendingRecordChange = { ...change };
    let changed = false;
    const localIso = (offsetDays: number) => {
      const date = new Date();
      date.setDate(date.getDate() + offsetDays);
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    };
    // Date first, so its numbers are not read as an amount.
    const isoDate = lower.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
    const monthNames = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
    const dayMonth = lower.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${monthNames.join('|')})\\b`))
      || lower.match(new RegExp(`\\b(${monthNames.join('|')})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`));
    if (/(date|today|yesterday|tomorrow|இன்று|நேற்று|நாளை|आज|ఈరోజు|నిన్న|రేపు)/.test(lower) || isoDate || dayMonth) {
      if (isoDate) { updated.date = isoDate[0]; changed = true; }
      else if (dayMonth) {
        const day = Number(dayMonth[1].length <= 2 && !monthNames.includes(dayMonth[1]) ? dayMonth[1] : dayMonth[2]);
        const monthName = monthNames.includes(dayMonth[1]) ? dayMonth[1] : dayMonth[2];
        const month = monthNames.indexOf(monthName) + 1;
        if (day >= 1 && day <= 31) {
          updated.date = `${new Date().getFullYear()}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          changed = true;
        }
      }
      else if (/(yesterday|நேற்று|నిన్న)/.test(lower)) { updated.date = localIso(-1); changed = true; }
      else if (/(tomorrow|நாளை|రేపు)/.test(lower)) { updated.date = localIso(1); changed = true; }
      else if (/(today|இன்று|आज|ఈరోజు)/.test(lower)) { updated.date = localIso(0); changed = true; }
    }
    const amountMatch = lower.match(/(?:amount|price|make it|change(?: it)? to|set(?: it)? to|தொகை|राशि|మొత్తం)[^0-9]{0,12}(\d[\d,]*(?:\.\d+)?)/)
      || (hasModifyWord && !changed ? lower.match(/\b(\d[\d,]*(?:\.\d+)?)\s*(?:rupees|rs\b|₹|ரூபாய்|रुपये|रुपया|రూపాయలు|ஆக\s*மாற்ற)/) : null);
    if (amountMatch) {
      const amount = Number(amountMatch[1].replace(/,/g, ''));
      if (amount > 0) {
        updated.amount = amount;
        if (updated.mode === 'create_savings_goal') updated.target = amount;
        changed = true;
      }
    }
    const paymentMatch = lower.match(/\b(cash|upi|card|bank transfer|net banking)\b/);
    if (paymentMatch && (/(payment|paid|pay|mode|change|modify|make)/.test(lower) || lower.split(/\s+/).length <= 2)) {
      updated.paymentMode = paymentMatch[1] === 'upi' ? 'UPI'
        : paymentMatch[1].replace(/\b\w/g, (letter) => letter.toUpperCase());
      changed = true;
    }
    const categoryMatch = lower.match(/(?:category|name)(?:\s+to|\s+is)?\s+([a-z][a-z ]{1,30})/);
    if (categoryMatch) {
      const category = categoryMatch[1].split(/\b(?:and|amount|date|payment|note|notes)\b/)[0].replace(/\b(please|now|today)\b/g, '').trim();
      if (category) { updated.category = category.replace(/\b\w/g, (letter) => letter.toUpperCase()); changed = true; }
    }
    const notesMatch = text.match(/(?:note|notes)(?:\s+to|\s+is)?\s+(.+)/i);
    if (notesMatch && hasModifyWord) { updated.notes = notesMatch[1].trim().slice(0, 500); changed = true; }
    const account = (financialData.accounts as Array<{ id: string; name?: string }>)
      .find((item) => item.name && lower.includes(item.name.toLowerCase()));
    if (account && hasModifyWord) { updated.accountId = account.id; changed = true; }
    if (changed) return updated;
    return hasModifyWord ? 'unparsed' : null;
  };

  useEffect(() => { if (transactionDraft && !draftAccountId) setDraftAccountId(getDefaultAccountId(financialData.accounts)); }, [transactionDraft, draftAccountId, financialData]);

  const handleSendMessageInner = async (textOverride?: string, alreadyShown = false) => {
    if (imageDataUrl) {
      await extractImageTransaction();
      return;
    }
    const outgoingText = (textOverride ?? inputValue).trim();
    if (!outgoingText) return;
    if (!user) {
      toast.error('Please sign in to use AI assistant.');
      return;
    }
    // A clear text expense must never be blocked by a stuck loading/history
    // state from an earlier AI call; it is handled locally below.
    const localChange = parseLocalExpenseStatement(outgoingText) ?? parseLocalIncomeStatement(outgoingText);
    // The sent message must ALWAYS appear in the chat first — typed or
    // spoken. Previously every guard below returned before the message was
    // appended, so a second "spent ..." after a save looked like it was
    // never sent and nothing was loading.
    const userMsg: Message = { id: crypto.randomUUID(), role: 'user', content: outgoingText };
    const currentMessages = [...messagesRef.current.filter((message) => message.id !== '1'), ...(alreadyShown ? [] : [userMsg])]
      .slice(-MAX_HISTORY_MESSAGES);
    let userMsgShown = alreadyShown;
    const showUserMsg = () => {
      if (userMsgShown) return;
      userMsgShown = true;
      setMessages((previous) => (previous.some((message) => message.id === userMsg.id)
        ? previous
        : [...previous.filter((message) => message.id !== '1'), userMsg].slice(-MAX_HISTORY_MESSAGES)));
      setInputValue('');
    };
    const showBlockedReply = (content: string) => {
      showUserMsg();
      setMessages((previous) => [...previous,
        { id: crypto.randomUUID(), role: 'assistant' as const, content }].slice(-MAX_HISTORY_MESSAGES));
      // Put the text back so one tap on Send retries it.
      setInputValue(outgoingText);
    };
    if ((isLoading || isHistoryLoading) && !localChange && !pendingRecordChangeRef.current) {
      showBlockedReply(isHistoryLoading
        ? 'Chat history is still loading. Your message is above — wait a second and tap Send again.'
        : 'AI is still replying to the previous message. Your message is above — wait a second and tap Send again.');
      return;
    }
    if (localChange && (isLoading || isHistoryLoading)) {
      setIsLoading(false);
      setIsHistoryLoading(false);
    }
    const phraseWords = outgoingText.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean);
    const phrase = phraseWords.join(' ');
    const isQuestion = outgoingText.includes('?') || /^(how|what|why|when|which|where|who|did|do|does|is|are|was|were|can|could|show|list|tell|give|check)\b/i.test(outgoingText);
    const isCancelPhrase = !isQuestion && phraseWords.length <= 5
      && /^(cancel|don t|do not|stop|வேண்டாம்|नहीं|వద్దు)( please)?$/.test(phrase);
    // Exact confirm only: "Where already saved?" must never confirm a card
    // (the old substring match on "save" inside "saved" did exactly that).
    const isConfirmPhrase = !isQuestion
      && /^(confirm|confirm and save|confirmed|save|save it|yes|yeah|okay|ok|ஆம்|சரி|हाँ|हां|అవును|సరే)( please)?$/.test(phrase);
    const appendAssistant = (content: string) => {
      showUserMsg();
      setMessages((previous) => [...previous,
        { id: crypto.randomUUID(), role: 'assistant' as const, content }].slice(-MAX_HISTORY_MESSAGES));
    };
    // Questions NEVER confirm or modify a waiting card. Saved-location
    // questions are answered from tracked session/history saves (plus a
    // financial-data fallback), even while another card is waiting.
    if (isSavedLocationQuestion(outgoingText)) {
      const tracked = dedupeSavedAiEntries([
        ...extractSavedAiEntries(messagesRef.current),
        ...savedAiEntriesRef.current,
      ]);
      const mentioned = outgoingText.toLowerCase();
      const fromData: SavedAiEntry[] = [
        ...financialData.expenses
          .filter((expense) => {
            const haystack = `${expense.notes || ''} ${expense.category || ''} ${(expense as any).subcategory || ''}`.toLowerCase();
            return ['bus', 'dinner', 'tea', 'groceries', 'restaurant'].some((term) => mentioned.includes(term) && haystack.includes(term));
          })
          .map((expense) => ({
            label: expense.notes || expense.category,
            category: expense.category,
            amount: expense.amount,
            date: expense.date,
            account: accountLabelFor((expense as any).accountId),
            location: 'Expenses',
          })),
      ];
      const answer = answerSavedAiEntries(outgoingText, tracked.length ? tracked : fromData);
      appendAssistant(pendingRecordChangeRef.current
        ? `${answer}\n\nThe entry below is still waiting for Confirm or Cancel — your question did not change it.`
        : answer);
      if (voiceReplyRef.current || conversationModeRef.current) void speakReply(answer.replace(/[*#]/g, ''));
      return;
    }
    if (isQuestion && pendingRecordChangeRef.current && !localChange) {
      const waiting = pendingRecordChangeRef.current;
      appendAssistant(`That question did not confirm or change anything. The entry below is still waiting: ${waiting.category || waiting.name || 'entry'} ₹${Number(waiting.amount || waiting.target || 0).toLocaleString('en-IN')}${waiting.date ? ` on ${waiting.date}` : ''}${ACCOUNT_MODES.includes(waiting.mode) ? `, account ${accountLabelFor(waiting.accountId)}` : ''}. Tap Confirm to save it, say “change …” to modify it, or Cancel.`);
      return;
    }
    if (pendingRecordChangeRef.current) {
      if (isCancelPhrase) { showUserMsg(); void cancelPendingRecordChange(); return; }
      // A clear new expense/income is a NEW entry, never a modification of
      // the waiting card. ("Spent 80 Dinner yesterday" used to only change
      // the previous card's date to yesterday, with no new card shown.)
      if (localChange) {
        if (confirmSavingRef.current) {
          queuedSendRef.current = outgoingText;
          appendAssistant('Saving the previous entry first. This one will open for review right after — nothing is lost.');
          return;
        }
        markSourceHandled(pendingRecordChangeRef.current.sourceText);
        setPendingRecordChange(null);
        pendingRecordChangeRef.current = null;
        toast.success('Previous unconfirmed entry replaced with the new one.');
      } else if (isConfirmPhrase) {
        showUserMsg(); void confirmPendingRecordChange(); return;
      } else {
        const explicitModify = /\b(change|modify|edit|update|make it|set it)\b/i.test(outgoingText)
          || /^(date|amount|category|payment|account|note|notes|today|yesterday|tomorrow|cash|upi|card)\b/i.test(outgoingText.trim());
        const modified = explicitModify ? parseVoiceModify(outgoingText, pendingRecordChangeRef.current) : null;
        if (modified === 'unparsed') {
          appendAssistant('I could not understand that change. Try: change amount to 300, or change date to yesterday. The entry below is still waiting for Confirm or Cancel.');
          if (voiceReplyRef.current || conversationModeRef.current) {
            void speakReply('I could not understand that change. Say, for example, change amount to 300, or change date to yesterday.');
          }
          return;
        }
        if (modified) {
          appendAssistant('Updated the entry below. Please review and confirm.');
          setPendingRecordChange(modified);
          pendingRecordChangeRef.current = modified;
          if (voiceReplyRef.current || conversationModeRef.current) void speakReply(buildConfirmationSpeech(modified, true));
          return;
        }
        showBlockedReply(confirmSavingRef.current
          ? 'Saving the previous entry. Your message is above — wait a second and tap Send again.'
          : 'Please confirm, modify, or cancel the entry below first. Your message is above — tap Send again after that.');
        if (voiceReplyRef.current || conversationModeRef.current) {
          void speakReply(buildConfirmationSpeech(pendingRecordChangeRef.current));
        }
        window.setTimeout(() => {
          scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
        }, 50);
        return;
      }
    }
    const lastAssistantText = [...messagesRef.current].reverse().find((message) => message.role === 'assistant')?.content || '';
    if (isConfirmPhrase && /^(Saved|Recorded|Created|Updated)\b/.test(lastAssistantText)) {
      appendAssistant('Already saved. Send the next expense, for example “Spent 80 Dinner yesterday”.');
      if (voiceReplyRef.current || conversationModeRef.current) void speakReply('Already saved.');
      return;
    }

    // Instant local confirmation card for clear text expenses/income
    // ("Zepto 254", "Curd 10 rs", "Received 5000 salary"): shown
    // synchronously, BEFORE any await/network — no
    // monthly-limit check, history persist, session, or AI call may delay
    // or block it. The limit is re-checked at confirm/save time, and chat
    // history is persisted fire-and-forget.
    if (localChange) {
      originalPendingRef.current = localChange;
      const change = applyLearnedDefaults(localChange, outgoingText);
      const pendingChange: PendingRecordChange = {
        ...change,
        sourceText: outgoingText,
        accountId: change.accountId ?? getDefaultAccountId(financialData.accounts),
      };
      const assistantMsg: Message = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: `Review this ${pendingChange.mode === 'create_income' ? 'income' : 'expense'} entry below. Nothing has been saved yet; confirm to add it.`,
      };
      showUserMsg();
      setMessages((previous) => [...previous, assistantMsg].slice(-MAX_HISTORY_MESSAGES));
      setPendingRecordChange(pendingChange);
      pendingRecordChangeRef.current = pendingChange;
      void persistWithNotice(userMsg, user.id);
      void persistWithNotice(assistantMsg, user.id);
      if (voiceReplyRef.current || conversationModeRef.current) {
        void speakReply(buildConfirmationSpeech(pendingChange));
      }
      return;
    }

    showUserMsg();
    setIsLoading(true);


    // Basic offline AI: local rules + saved data, no internet needed.
    // Clear expense/income text never reaches here — it already showed
    // the same Review card as online above, and only Confirm saves it
    // (via the offline queue). This branch must NEVER save directly:
    // the old code saved here with the first number in the text, a UTC
    // date, and a silently chosen account, breaking the consent promise
    // that every AI record is confirmed before saving.
    if (!getOnline()) {
      const text = outgoingText.toLowerCase();
      const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
      // Local calendar date (IST on the user's phone), never UTC.
      const todayIso = localIsoDate();
      const month = todayIso.slice(0, 7);
      let reply = '';
      const monthExpenses = financialData.expenses.filter((e) => e.date.startsWith(month));
      const monthIncome = financialData.income.filter((e) => e.date.startsWith(month));
      const looksLikeEntry = /\d/.test(text)
        && /(spent|spend|paid|pay|bought|buy|expense|received|salary|income|credited|earned)/.test(text);
      if (looksLikeEntry) {
        // The proper parser could not read this confidently, so ask for
        // a clearer line instead of guessing an amount and saving it.
        reply = 'I could not read that entry clearly, so nothing was saved. Try a short line like “Zepto 254”, “Spent 250 groceries”, or “Received 5000 salary” — you will review it before saving.';
      } else if (/(spent|spend|expense)/.test(text)) {
        const list = /today/.test(text) ? financialData.expenses.filter((e) => e.date === todayIso) : monthExpenses;
        reply = `You spent ${inr(list.reduce((a, e) => a + e.amount, 0))} ${/today/.test(text) ? 'today' : 'this month'} (${list.length} entries, from saved offline data).`;
      } else if (/income|salary|earned/.test(text)) {
        reply = `Income this month: ${inr(monthIncome.reduce((a, e) => a + e.amount, 0))} (saved offline data).`;
      } else if (/budget/.test(text)) {
        const total = financialData.budgets.reduce((a, b) => a + (b.amount || 0), 0);
        const used = monthExpenses.reduce((a, e) => a + e.amount, 0);
        reply = total ? `Budget ${inr(total)}, spent ${inr(used)}, remaining ${inr(Math.max(total - used, 0))} this month.` : 'No budget found in saved offline data.';
      } else if (/balance|account/.test(text)) {
        const balances = getAccountBalances(financialData);
        const rows = financialData.accounts.filter((a) => a.isActive !== false).map((a) => `${a.name}: ${inr(balances.get(a.id) || 0)}`);
        reply = rows.length ? `Account balances (offline): ${rows.join(', ')}.` : 'No accounts in saved offline data.';
      } else if (/saving/.test(text)) {
        reply = `Savings total: ${inr(financialData.savings.reduce((a, g) => a + (g.currentAmount || 0), 0))} (offline).`;
      } else if (/investment/.test(text)) {
        reply = `Investments current value: ${inr(financialData.investments.reduce((a, i) => a + (i.currentValue || 0), 0))} (offline).`;
      } else {
        reply = 'You are offline. Basic AI can help: “Spent 250 groceries”, “Received 5000 salary”, “How much spent this month?”, “Budget remaining?”, “Account balance?” Entries are always shown for review before saving.';
      }
      setMessages((previous) => [...previous, { id: crypto.randomUUID(), role: 'assistant' as const, content: reply }].slice(-MAX_HISTORY_MESSAGES));
      setIsLoading(false);
      if (voiceReplyRef.current || conversationModeRef.current) void speakReply(reply);
      return;
    }

    let assistantContent = '';
    let pendingChangeForSpeech: PendingRecordChange | null = null;
    const assistantId = crypto.randomUUID();
    let clearChatTimeout: (() => void) | null = null;
    // Empty/error/timeout reply to a short expense statement still shows the
    // Review card from a local parse instead of "couldn't generate".
    const showLocalExpenseCard = (): boolean => {
      if (pendingChangeForSpeech) return false;
      const localChange = parseLocalExpenseStatement(outgoingText);
      if (!localChange) return false;
      originalPendingRef.current = localChange;
      const change = applyLearnedDefaults(localChange, outgoingText);
      pendingChangeForSpeech = {
        ...change,
        sourceText: outgoingText,
        accountId: change.accountId ?? getDefaultAccountId(financialData.accounts),
      };
      setPendingRecordChange(pendingChangeForSpeech);
      pendingRecordChangeRef.current = pendingChangeForSpeech;
      assistantContent = 'Review this expense entry below. Nothing has been saved yet; confirm to add it.';
      setMessages((prev) => (prev.some((message) => message.id === assistantId)
        ? prev.map((message) => message.id === assistantId ? { ...message, content: assistantContent } : message)
        : [...prev, { id: assistantId, role: 'assistant' as const, content: assistantContent }].slice(-MAX_HISTORY_MESSAGES)));
      return true;
    };

    try {
      void persistWithNotice(userMsg, user.id);
      const expenseLimit = isExplicitExpenseCreationRequest(userMsg.content)
        ? await getMonthlyExpenseLimitReached()
        : null;
      if (expenseLimit !== null) {
        void appendExpenseLimitMessage(expenseLimit, user.id);
        return;
      }
      // Clear text expense formats do not depend on the AI response format:
      // show the confirmation card immediately. This also avoids token use,
      // empty replies, plain-text confirmations, and timeouts for entries
      // such as "Zepto 254" or "Paid 254 to Zeptonow via GPay".
      if (tokenUsage.limit !== null && tokenUsage.used >= tokenUsage.limit) {
        throw new Error(`Monthly AI token limit reached: ${tokenUsage.used.toLocaleString()} of ${tokenUsage.limit.toLocaleString()} tokens used this month (IST). Upgrade in Subscription for more AI tokens, or AI replies start again on ${nextIstMonthStartLabel()}.`);
      }
      if (showLocalExpenseCard()) {
        if (voiceReplyRef.current || conversationModeRef.current) {
          void speakReply(buildConfirmationSpeech(pendingChangeForSpeech as PendingRecordChange));
        }
        void persistWithNotice({ id: assistantId, role: 'assistant', content: assistantContent }, user.id);
        return;
      }
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (!accessToken) throw new Error('Please sign in to use AI assistant');

      // 30s timeout so a hung AI call cannot spin forever; one retry on a
      // network drop / gateway 5xx (short expense statements skip the retry
      // and fall back to the local Review card in the catch below).
      const fetchChat = async () => {
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 30_000);
        clearChatTimeout = () => window.clearTimeout(timer);
        try {
          return await fetch(CHAT_URL, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              apikey: SUPABASE_PUBLISHABLE_KEY,
              Authorization: `Bearer ${accessToken}`,
            },
            body: JSON.stringify({
              action: 'chat',
              voice: voiceReplyRef.current || conversationModeRef.current,
              language: chatLanguage,
              messages: limitContext(currentMessages).map(({ role, content }) => ({ role, content })),
              timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            }),
            signal: controller.signal,
          });
        } catch (fetchError) {
          window.clearTimeout(timer);
          throw fetchError;
        }
      };
      let resp: Response;
      try {
        resp = await fetchChat();
        if ([502, 503, 504].includes(resp.status) && !parseLocalExpenseStatement(outgoingText)) {
          await resp.body?.cancel().catch(() => undefined);
          clearChatTimeout?.();
          await new Promise((resolve) => setTimeout(resolve, 1000));
          resp = await fetchChat();
        }
      } catch (fetchError) {
        if (parseLocalExpenseStatement(outgoingText)) throw fetchError;
        await new Promise((resolve) => setTimeout(resolve, 1000));
        resp = await fetchChat();
      }

      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        if (resp.status === 402 || String(err.error || '').includes('LOVABLE_API_KEY')) {
          throw new Error('AI is temporarily unavailable. You can still use Xpenzy without AI.');
        }
        if (resp.status === 429) {
          const message = String(err.error || '');
          if (/monthly.{0,40}limit|ai tokens?|tokens? remain/i.test(message)) throw new Error(message);
          throw new Error('AI is busy right now. Please try again in a few minutes.');
        }
        const serviceError = String(err.error || err.message || '');
        if (resp.status === 503 && /name resolution failed|failed to connect|could not connect/i.test(serviceError)) {
          throw new Error('AI is temporarily unavailable. Please try again later.');
        }
        console.error('AI service error:', serviceError);
        throw new Error('AI could not reply. Please try again.');
      }

      const reader = resp.body?.getReader();
      if (!reader) throw new Error('No stream');

      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let newlineIndex: number;
        while ((newlineIndex = buffer.indexOf('\n')) !== -1) {
          let line = buffer.slice(0, newlineIndex);
          buffer = buffer.slice(newlineIndex + 1);
          if (line.endsWith('\r')) line = line.slice(0, -1);
          if (!line.startsWith('data: ')) continue;
          const jsonStr = line.slice(6).trim();
          if (jsonStr === '[DONE]') break;
          try {
            const parsed = JSON.parse(jsonStr);
            const delta = parsed.choices?.[0]?.delta;
            const content = delta?.content;
            if (delta?.budgetChanged) {
              await refreshBudgets();
            }
            if (delta?.expenseChanged) {
              await refreshExpenses();
            }
            if (delta?.incomeChanged) {
              await refreshIncome();
            }
            if (delta?.savingsChanged) {
              await refreshSavings();
            }
            if (delta?.pendingRecordChange && typeof delta.pendingRecordChange === 'object') {
              const rawChange = delta.pendingRecordChange as PendingRecordChange;
              originalPendingRef.current = rawChange;
              const change = applyLearnedDefaults(rawChange, outgoingText);
              const statedDate = findTextDate(outgoingText)?.date;
              pendingChangeForSpeech = {
                ...change,
                sourceText: outgoingText,
                ...(statedDate ? { date: statedDate } : {}),
                ...(ACCOUNT_MODES.includes(change.mode) ? { accountId: change.accountId ?? getDefaultAccountId(financialData.accounts) } : {}),
              };
              setPendingRecordChange(pendingChangeForSpeech);
              pendingRecordChangeRef.current = pendingChangeForSpeech;
            }
            if (content) {
              assistantContent += content;
              setMessages(prev => {
                const last = prev[prev.length - 1];
                if (last?.role === 'assistant' && last.id === assistantId) {
                  return prev.map((message, index) => index === prev.length - 1
                    ? { ...message, content: assistantContent }
                    : message);
                }
                return [...prev, { id: assistantId, role: 'assistant' as const, content: assistantContent }]
                  .slice(-MAX_HISTORY_MESSAGES);
              });
            }
          } catch { buffer = line + '\n' + buffer; break; }
        }
      }

      if (assistantContent && !pendingChangeForSpeech) {
        const parsedChange = parsePlainTextConfirmation(assistantContent, outgoingText);
        if (parsedChange) {
          originalPendingRef.current = parsedChange;
          const change = applyLearnedDefaults(parsedChange, outgoingText);
          pendingChangeForSpeech = {
            ...change,
            sourceText: outgoingText,
            accountId: change.accountId ?? getDefaultAccountId(financialData.accounts),
          };
          setPendingRecordChange(pendingChangeForSpeech);
          pendingRecordChangeRef.current = pendingChangeForSpeech;
          assistantContent = pendingChangeForSpeech.mode === 'create_income'
            ? 'Review this income entry below. Nothing has been saved yet; confirm to add it.'
            : 'Review this expense entry below. Nothing has been saved yet; confirm to add it.';
          setMessages((prev) => prev.map((message) => message.id === assistantId
            ? { ...message, content: assistantContent }
            : message));
        }
      }

      // Forced tool sometimes returns empty content with no tool call, which
      // the server reports as "I couldn't generate a response".
      if (!pendingChangeForSpeech
        && (!assistantContent.trim() || /couldn'?t generate a response/i.test(assistantContent))) {
        showLocalExpenseCard();
      }

      if (!assistantContent.trim()) {
        // Never leave a sent message without a visible reply.
        assistantContent = pendingChangeForSpeech
          ? 'Review this entry below. Nothing has been saved yet; confirm to add it.'
          : 'I could not reply to that. Nothing was saved. Please send again, or send a short expense like “Spent 80 Dinner yesterday”.';
        setMessages((prev) => (prev.some((message) => message.id === assistantId)
          ? prev.map((message) => message.id === assistantId ? { ...message, content: assistantContent } : message)
          : [...prev, { id: assistantId, role: 'assistant' as const, content: assistantContent }].slice(-MAX_HISTORY_MESSAGES)));
      }
      if (assistantContent) {
        if (voiceReplyRef.current || conversationModeRef.current) {
          if (pendingChangeForSpeech) {
            void speakReply(buildConfirmationSpeech(pendingChangeForSpeech));
          } else {
            void speakReply(assistantContent);
          }
        }
        void persistWithNotice({ id: assistantId, role: 'assistant', content: assistantContent }, user.id);
      }
    } catch (e) {
      const errorMessage = e instanceof Error ? e.message : 'Unknown error';
      const isTokenLimit = /monthly.{0,40}limit|ai tokens?|tokens? remain/i.test(errorMessage);
      // Timeout / network / service error on a short expense statement:
      // show the local Review card instead of an error message.
      if (!isTokenLimit && showLocalExpenseCard()) {
        if (voiceReplyRef.current || conversationModeRef.current) {
          void speakReply(buildConfirmationSpeech(pendingChangeForSpeech as PendingRecordChange));
        }
        void persistWithNotice({ id: assistantId, role: 'assistant', content: assistantContent }, user.id);
        return;
      }
      const errorMessageEntry: Message = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: isTokenLimit
          ? `⚠️ ${errorMessage}`
          : errorMessage === 'Failed to fetch'
          ? 'Sorry, I could not reach the AI service. The ai-assistant Supabase function may not be deployed. Please try again after deployment.'
          : /abort/i.test(errorMessage)
          ? 'AI took too long to reply. Please try again.'
          : `Sorry, I encountered an error: ${errorMessage}. Please try again.`,
      };
      setMessages(prev => [...prev, errorMessageEntry].slice(-MAX_HISTORY_MESSAGES));
      void persistWithNotice(errorMessageEntry, user.id);
    } finally {
      clearChatTimeout?.();
      setIsLoading(false);
    }
  };

  // Send must NEVER fail silently. Any unexpected throw in the send path
  // (parser, learned defaults, account lookup…) is logged and shown as a
  // toast, and busy flags are cleared so the next tap works. Previously a
  // throw here became an unhandled rejection: text stuck in the box, no
  // message, no card, no error — Send looked dead.
  const handleSendMessage = async (textOverride?: string, alreadyShown = false) => {
    try {
      await handleSendMessageInner(textOverride, alreadyShown);
    } catch (error) {
      console.error('[Xpenzy AI] Send failed:', error);
      setIsLoading(false);
      setIsHistoryLoading(false);
      toast.error(error instanceof Error && error.message
        ? `Could not send: ${error.message}. Please tap Send again.`
        : 'Could not send. Please tap Send again.');
    }
  };

  const confirmPendingRecordChange = async () => {
    // isLoading must not block confirming a ready card: a stuck busy flag
    // from an earlier AI call would make Confirm/Cancel look dead. The
    // confirmSaving lock below is the real double-save guard.
    if (!pendingRecordChangeRef.current || !user || confirmSavingRef.current) return;
    stopSpeaking();
    const change = pendingRecordChangeRef.current;
    const supportedModes: PendingRecordChange['mode'][] = ['create_income', 'create_expense', 'edit_income', 'edit_expense', 'create_savings_goal', 'create_savings_contribution', 'create_investment_holding', 'create_investment_contribution', 'create_budget', 'edit_budget'];
    if (!supportedModes.includes(change.mode)) {
      toast.error('This change request is invalid. No record was changed.');
      markSourceHandled(change.sourceText); pendingRecordChangeRef.current = null; setPendingRecordChange(null);
      return;
    }
    const transactionModes = ['create_income', 'create_expense', 'edit_income', 'edit_expense'];
    const validDate = /^\d{4}-\d{2}-\d{2}$/.test(change.date)
      && !Number.isNaN(Date.parse(`${change.date}T00:00:00Z`))
      && new Date(`${change.date}T00:00:00Z`).toISOString().slice(0, 10) === change.date;
    if (transactionModes.includes(change.mode) && (!Number.isFinite(change.amount) || change.amount <= 0 || change.amount > 1_000_000_000
      || !change.category.trim() || change.category.length > 100 || !validDate
      || !PAYMENT_MODES.includes(change.paymentMode as (typeof PAYMENT_MODES)[number]) || change.notes.length > 500)) {
      toast.error('Review the amount, category, date, payment method, and notes before confirming.');
      return;
    }
    if (change.mode === 'create_savings_goal' && (!change.name?.trim() || change.name.length > 100
      || !Number.isFinite(change.target) || Number(change.target) <= 0
      || !validDate || change.notes.length > 500)) {
      toast.error('Review the goal name, target, date, and notes before confirming.');
      return;
    }
    if (['create_savings_contribution', 'create_investment_contribution'].includes(change.mode)
      && (!change.targetId || !Number.isFinite(change.amount) || change.amount <= 0 || change.amount > 1_000_000_000 || !validDate || change.notes.length > 500)) {
      toast.error('Review the selected goal or investment, amount, date, and notes before confirming.');
      return;
    }
    if (change.mode === 'create_investment_holding' && (!change.name?.trim() || change.name.length > 100
      || !['Mutual Fund', 'Stocks', 'FD', 'Crypto', 'Gold', 'Real Estate', 'Custom'].includes(change.investmentType || '')
      || (change.investmentType === 'Custom' && !change.customType?.trim()) || !validDate || change.notes.length > 500)) {
      toast.error('Review the investment name, type, date, and notes before confirming.');
      return;
    }
    if (['create_budget', 'edit_budget'].includes(change.mode)
      && (!Number.isFinite(change.amount) || change.amount <= 0 || change.amount > 1_000_000_000
        || !change.category.trim() || change.category.length > 100
        || !['expenses', 'savings', 'investment'].includes(change.budgetType || '')
        || !['weekly', 'monthly', 'yearly'].includes(change.budgetPeriod || '')
        || (change.budgetType !== 'expenses' && !change.targetId)
        || (change.mode === 'edit_budget' && !change.id))) {
      toast.error('Review the budget type, linked investment, period, category, and amount before confirming.');
      return;
    }

    const accountRequiredModes = ['create_income', 'create_expense', 'edit_income', 'edit_expense', 'create_investment_contribution'];
    const savingsKeptId = change.mode === 'create_savings_contribution'
      ? financialData.savings.find((goal) => goal.id === change.targetId)?.kept_account_id ?? change.accountId : null;
    if ((accountRequiredModes.includes(change.mode) && !change.accountId)
      || (change.mode === 'create_savings_contribution' && !savingsKeptId)) {
      toast.error('Select an account on the review card. Add a bank, cash or wallet account first if needed.');
      return;
    }
    // Lock instantly (synchronously, before any await) so double-taps and
    // voice/typed confirms during the save are ignored.
    if (!beginConfirmSave()) return;
    setIsLoading(true);
    // Confirming offline saves through the offline queue in
    // FinancialContext; the success wording must say so plainly.
    const savedOffline = !getOnline();
    try {
      if (change.mode === 'create_expense' && getOnline()) {
        const expenseLimit = await getMonthlyExpenseLimitReached();
        if (expenseLimit !== null) {
          markSourceHandled(change.sourceText); pendingRecordChangeRef.current = null; setPendingRecordChange(null);
          await appendExpenseLimitMessage(expenseLimit, user.id);
          return;
        }
      }
      if (change.mode === 'create_savings_goal' && getOnline()) {
        const savingsGoalLimit = await getActiveSavingsGoalLimitReached();
        if (savingsGoalLimit !== null) {
          markSourceHandled(change.sourceText); pendingRecordChangeRef.current = null; setPendingRecordChange(null);
          await appendSavingsGoalLimitMessage(savingsGoalLimit, user.id);
          return;
        }
      }

      if (change.mode === 'create_budget' || change.mode === 'edit_budget') {
        const budgetValues = {
          category: change.category.trim(), limit_amount: change.amount,
          period: change.budgetPeriod!, icon: change.budgetType === 'investment' ? '📈' : change.budgetType === 'savings' ? '🎯' : '💰',
          linked_type: change.budgetType!, linked_id: change.budgetType === 'expenses' ? null : change.targetId!,
          year: change.year, month: change.month, week: change.week, current: 0,
        };
        if (change.mode === 'edit_budget') {
          if (!(await updateBudget(change.id!, budgetValues as any))) throw new Error('Could not update that budget.');
        } else if (!(await addBudget(budgetValues as any))) {
          throw new Error('Could not create that budget.');
        }
      } else if (change.mode === 'create_income') {
        const category = change.category.trim();
        const saved = await addIncome({
          amount: change.amount, category: category as any,
          customCategory: INCOME_CATEGORIES.includes(category as (typeof INCOME_CATEGORIES)[number]) ? undefined : category,
          date: change.date, paymentMode: change.paymentMode as any,
          notes: change.notes.trim(), accountId: change.accountId ?? null,
        });
        if (!saved) throw new Error('Could not save that income.');
      } else if (change.mode === 'create_expense') {
        const saved = await addExpense({
          amount: change.amount,
          category: resolveCategory(mapAiExpenseCategory(change.category, `${change.notes} ${change.sourceText || ''}`)).value,
          subcategory: resolveCategory(mapAiExpenseCategory(change.category, `${change.notes} ${change.sourceText || ''}`)).sub,
          date: change.date,
          paymentMode: change.paymentMode,
          notes: change.notes.trim(),
          accountId: change.accountId ?? null,
        });
        if (!saved) {
          if (getOnline()) {
            const expenseLimit = await getMonthlyExpenseLimitReached();
            if (expenseLimit !== null) {
              markSourceHandled(change.sourceText); pendingRecordChangeRef.current = null; setPendingRecordChange(null);
              await appendExpenseLimitMessage(expenseLimit, user.id);
              return;
            }
          }
          toast.error('Could not save that expense. Nothing was saved — please confirm again.');
          return;
        }
      } else if (change.mode === 'create_savings_goal') {
        const saved = await addSavingsGoal({
          name: change.name!.trim(), target: change.target!, current: 0, date: change.date,
          notes: change.notes.trim(), user_id: user.id,
        });
        if (!saved) {
          // The database trigger is authoritative if another request used the
          // final slot after the pre-check. Re-read the limit so AI can explain it.
          const savingsGoalLimit = await getActiveSavingsGoalLimitReached();
          if (savingsGoalLimit !== null) {
            markSourceHandled(change.sourceText); pendingRecordChangeRef.current = null; setPendingRecordChange(null);
            await appendSavingsGoalLimitMessage(savingsGoalLimit, user.id);
          }
          return;
        }
      } else if (change.mode === 'create_savings_contribution') {
        const aiGoal = financialData.savings.find((goal) => goal.id === change.targetId);
        const aiKeptId = aiGoal?.kept_account_id ?? change.accountId ?? null;
        const saved = await addSavingsTransaction({
          savings_goal_id: change.targetId!, amount: change.amount, date: change.date,
          notes: change.notes.trim(), account_id: aiKeptId,
          destination_account_id: aiKeptId,
          from_account_id: aiGoal?.kept_account_id && change.accountId && change.accountId !== aiGoal.kept_account_id
            ? change.accountId : null,
          user_id: user.id,
        } as any);
        if (!saved) return;
      } else if (change.mode === 'create_investment_holding') {
        const customType = change.investmentType === 'Custom' ? change.customType!.trim() : undefined;
        const saved = await addInvestment({
          type: (customType || change.investmentType!) as any, name: change.name!.trim(),
          initial_invested: 0, invested: 0, current: 0, date: change.date,
          notes: change.notes.trim(), customType,
        });
        if (!saved) throw new Error('Could not create that investment holding.');
      } else if (change.mode === 'create_investment_contribution') {
        await addInvestmentTransaction({
          investment_id: change.targetId!, amount: change.amount, date: change.date,
          notes: change.notes.trim(), account_id: change.accountId ?? null, profit_loss: 0,
        } as any);
      } else if (!change.id) {
        throw new Error('The record to edit could not be identified. No changes were saved.');
      } else if (change.mode === 'edit_income') {
        const category = change.category.trim();
        const updated = await updateIncome(change.id, {
          amount: change.amount, category: category as any,
          customCategory: INCOME_CATEGORIES.includes(category as (typeof INCOME_CATEGORIES)[number]) ? undefined : category,
          date: change.date, paymentMode: change.paymentMode as any,
          notes: change.notes.trim(), accountId: change.accountId ?? null,
        });
        if (!updated) throw new Error('Could not update that income record.');
      } else {
        const updated = await updateExpense(change.id, {
          amount: change.amount, category: resolveCategory(mapAiExpenseCategory(change.category, `${change.notes} ${change.sourceText || ''}`)).value, subcategory: resolveCategory(mapAiExpenseCategory(change.category, `${change.notes} ${change.sourceText || ''}`)).sub,
          date: change.date, paymentMode: change.paymentMode as any,
          notes: change.notes.trim(), accountId: change.accountId ?? null,
        });
        if (!updated) throw new Error('Could not update that expense record.');
      }

      const successText = change.mode === 'create_income'
        ? `Recorded ${change.category} income of ₹${change.amount.toLocaleString('en-IN')} on ${change.date}.`
        : `Updated the ${change.mode === 'edit_income' ? 'income' : 'expense'} record to ₹${change.amount.toLocaleString('en-IN')} on ${change.date}.`;
      const changeLabels: Record<PendingRecordChange['mode'], string> = {
        create_income: 'income', create_expense: 'expense', edit_income: 'income', edit_expense: 'expense',
        create_savings_goal: 'savings goal', create_savings_contribution: 'savings deposit',
        create_investment_holding: 'investment holding', create_investment_contribution: 'investment contribution',
        create_budget: 'budget', edit_budget: 'budget',
      };
      const savedAccountSuffix = ACCOUNT_MODES.includes(change.mode)
        ? ` Account: ${accountLabelFor(change.accountId)}.`
        : '';
      const finalSuccessText = (change.mode === 'create_budget' || change.mode === 'edit_budget'
        ? `${change.mode === 'edit_budget' ? 'Updated' : 'Created'} your ${change.budgetPeriod} ${change.budgetType === 'investment' ? 'investment' : change.budgetType === 'savings' ? 'savings' : 'expense'} budget for ${change.category} to INR ${change.amount.toLocaleString('en-IN')}.`
        : change.mode === 'create_income' || change.mode.startsWith('edit_')
        ? successText
        : change.mode === 'create_savings_goal'
          ? `Created the ${change.name} savings goal with a target of INR ${Number(change.target).toLocaleString('en-IN')}.`
          : change.mode === 'create_investment_holding'
            ? `Created the ${change.investmentType === 'Custom' ? change.customType : change.investmentType} investment holding ${change.name}.`
            : `Saved ${changeLabels[change.mode]}${change.category ? ` (${change.category})` : change.targetName ? ` for ${change.targetName}` : ''} of INR ${change.amount.toLocaleString('en-IN')} on ${change.date}.`) + savedAccountSuffix
        + (savedOffline && transactionModes.includes(change.mode) ? ' Saved in phone · will sync when internet returns.' : '');
      rememberSavedAiEntry({
        label: (parseExpenseTextStatement(change.sourceText || '')?.notes
          || parseIncomeTextStatement(change.sourceText || '')?.notes
          || change.notes?.trim() || change.category || change.name || change.targetName || changeLabels[change.mode]),
        category: change.category || undefined,
        amount: Number(change.amount || change.target || 0) || undefined,
        date: change.date || undefined,
        account: ACCOUNT_MODES.includes(change.mode) ? accountLabelFor(change.accountId) : undefined,
        location: change.mode.includes('income') ? 'Income'
          : change.mode.includes('budget') ? 'Budgets'
          : change.mode.includes('savings') ? 'Savings'
          : change.mode.includes('investment') ? 'Investments' : 'Expenses',
        sourceText: change.sourceText,
      });
      const confirmation: Message = { id: crypto.randomUUID(), role: 'assistant', content: finalSuccessText };
      learnFromConfirmed(change);
      markSourceHandled(change.sourceText);
      if (pendingRecordChangeRef.current?.sourceText === change.sourceText) {
        pendingRecordChangeRef.current = null;
        setPendingRecordChange(null);
      }
      setMessages((previous) => [...previous, confirmation].slice(-MAX_HISTORY_MESSAGES));
      if (voiceReplyRef.current || conversationModeRef.current) {
        const spokenAccountName = ACCOUNT_MODES.includes(change.mode) ? accountNameFor(change.accountId) : undefined;
        const spokenAccount: Record<ChatLanguage, string> = !ACCOUNT_MODES.includes(change.mode)
          ? { en: '', ta: '', hi: '', te: '' }
          : spokenAccountName
            ? { en: ` Account ${spokenAccountName}.`, ta: ` கணக்கு ${spokenAccountName}.`, hi: ` खाता ${spokenAccountName}।`, te: ` ఖాతా ${spokenAccountName}.` }
            : { en: ' Account not specified.', ta: ' கணக்கு குறிப்பிடப்படவில்லை.', hi: ' खाता नहीं चुना गया।', te: ' ఖాతా ఎంచుకోలేదు.' };
        const spokenByLanguage: Record<ChatLanguage, string> = {
          en: `Saved. ${change.category || change.name || changeLabels[change.mode]} ${Number(change.amount || change.target || 0).toLocaleString('en-IN')} rupees.${spokenAccount.en}`,
          ta: `சேமிக்கப்பட்டது. ${change.category || change.name || ''} ${Number(change.amount || change.target || 0).toLocaleString('en-IN')} ரூபாய்.${spokenAccount.ta}`,
          hi: `सेव हो गया। ${change.category || change.name || ''} ${Number(change.amount || change.target || 0).toLocaleString('en-IN')} रुपये।${spokenAccount.hi}`,
          te: `సేవ్ అయింది. ${change.category || change.name || ''} ${Number(change.amount || change.target || 0).toLocaleString('en-IN')} రూపాయలు.${spokenAccount.te}`,
        };
        const offlineSpoken: Record<ChatLanguage, string> = savedOffline && transactionModes.includes(change.mode)
          ? { en: ' Saved in phone. It will sync when internet returns.', ta: ' போனில் சேமிக்கப்பட்டது. இணையம் வந்ததும் sync ஆகும்.', hi: ' फोन में सेव हो गया। इंटरनेट आने पर sync होगा।', te: ' ఫోన్‌లో సేవ్ అయింది. ఇంటర్నెట్ వచ్చినప్పుడు sync అవుతుంది.' }
          : { en: '', ta: '', hi: '', te: '' };
        void speakReply(spokenByLanguage[chatLanguageRef.current] + offlineSpoken[chatLanguageRef.current]);
      }
      void persistWithNotice(confirmation, user.id);
      toast.success(change.mode.startsWith('edit_') ? 'Record updated' : `${changeLabels[change.mode]} saved`,
        ACCOUNT_MODES.includes(change.mode)
          ? { description: `Account: ${accountLabelFor(change.accountId)}${savedOffline && transactionModes.includes(change.mode) ? ' · Saved in phone · will sync' : ''}` }
          : undefined);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save the change.');
    } finally {
      endConfirmSave();
      setIsLoading(false);
      const queued = queuedSendRef.current;
      if (queued) {
        queuedSendRef.current = null;
        window.setTimeout(() => { void handleSendMessage(queued, true); }, 50);
      }
    }
  };

  const cancelPendingRecordChange = async () => {
    if (!pendingRecordChangeRef.current || !user || confirmSavingRef.current) return;
    stopSpeaking();
    markSourceHandled(pendingRecordChangeRef.current.sourceText);
    pendingRecordChangeRef.current = null;
    setPendingRecordChange(null);
    const message: Message = { id: crypto.randomUUID(), role: 'assistant', content: 'Canceled. No record changes were made.' };
    setMessages((previous) => [...previous, message].slice(-MAX_HISTORY_MESSAGES));
    if (voiceReplyRef.current || conversationModeRef.current) {
      const canceledByLanguage: Record<ChatLanguage, string> = {
        en: 'Canceled. Nothing was saved.',
        ta: 'ரத்து செய்யப்பட்டது. எதுவும் சேமிக்கப்படவில்லை.',
        hi: 'रद्द कर दिया। कुछ भी सेव नहीं हुआ।',
        te: 'రద్దు చేశాను. ఏదీ సేవ్ కాలేదు.',
      };
      void speakReply(canceledByLanguage[chatLanguageRef.current]);
    }
    void persistWithNotice(message, user.id);
  };

  const saveTransactionDraft = async () => {
    if (!transactionDraft || !user || confirmSavingRef.current) return;
    const { transactionType, amount, date, category, paymentMode, description } = transactionDraft;
    if (transactionType === 'unknown') {
      toast.error('Choose the correct section before saving.');
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000) {
      toast.error('Enter a valid transaction amount.');
      return;
    }
    if (!date || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
      toast.error('Choose a valid transaction date.');
      return;
    }
    if ((transactionType === 'expense' || transactionType === 'income') && !PAYMENT_MODES.includes(paymentMode as (typeof PAYMENT_MODES)[number])) {
      toast.error('Choose the payment method shown in the screenshot.');
      return;
    }
    if ((transactionType === 'expense' || transactionType === 'income') && !category.trim()) {
      toast.error('Enter a category before saving.');
      return;
    }
    if (description.length > 500) {
      toast.error('Description must be 500 characters or fewer.');
      return;
    }
    if (!draftAccountId) {
      toast.error('Select an account. Add a bank, cash or wallet account first if needed.');
      return;
    }

    // Lock instantly (synchronously, before any await) so a double-tap on
    // Confirm cannot insert the screenshot transaction twice.
    if (!beginConfirmSave()) return;
    try {
      if (transactionType === 'expense') {
        const saved = await addExpense({
          amount,
          date,
          category: resolveCategory(mapAiExpenseCategory(category, description)).value,
          subcategory: resolveCategory(mapAiExpenseCategory(category, description)).sub,
          paymentMode,
          notes: description.trim(),
          accountId: draftAccountId,
        });
        if (!saved) {
          const expenseLimit = await getMonthlyExpenseLimitReached();
          if (expenseLimit !== null) await appendExpenseLimitMessage(expenseLimit, user.id);
          return;
        }
      } else if (transactionType === 'income') {
        const saved = await addIncome({
          amount, date, category: category.trim() as any,
          customCategory: INCOME_CATEGORIES.includes(category.trim() as (typeof INCOME_CATEGORIES)[number]) ? undefined : category.trim(),
          paymentMode: paymentMode as any, notes: description.trim(), accountId: draftAccountId,
        });
        if (!saved) throw new Error('Could not save that income.');
      } else if (transactionType === 'savings') {
        if (!selectedTargetId || !financialData.savings.some((goal) => goal.id === selectedTargetId && goal.status !== 'completed')) {
          toast.error('Choose an active savings goal for this deposit.');
          return;
        }
        const screenshotGoal = financialData.savings.find((goal) => goal.id === selectedTargetId);
        const screenshotKeptId = screenshotGoal?.kept_account_id ?? draftAccountId;
        const saved = await addSavingsTransaction({
          savings_goal_id: selectedTargetId, amount, date,
          notes: description.trim(), account_id: screenshotKeptId,
          destination_account_id: screenshotKeptId,
          from_account_id: screenshotGoal?.kept_account_id && draftAccountId && draftAccountId !== screenshotGoal.kept_account_id
            ? draftAccountId : null,
        } as any);
        if (!saved) throw new Error('Could not save that savings deposit.');
      } else {
        if (!selectedTargetId || !financialData.investments.some((investment) => investment.id === selectedTargetId)) {
          toast.error('Choose an investment holding for this contribution.');
          return;
        }
        await addInvestmentTransaction({
          investment_id: selectedTargetId, amount, date,
          notes: description.trim(), account_id: draftAccountId, profit_loss: 0,
        } as any);
      }

      const targetName = transactionType === 'savings'
        ? financialData.savings.find((goal) => goal.id === selectedTargetId)?.name
        : transactionType === 'investment'
          ? financialData.investments.find((investment) => investment.id === selectedTargetId)?.name
          : undefined;
      const savedDetails = [
        `**Saved ${transactionType} transaction**`,
        `- **Amount:** ₹${amount.toLocaleString('en-IN')}`,
        `- **Date:** ${new Date(`${date}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`,
        ...(category.trim() ? [`- **Category:** ${category.trim()}`] : []),
        ...(transactionType === 'expense' || transactionType === 'income' ? [`- **Payment method:** ${paymentMode}`] : []),
        `- **Account:** ${accountLabelFor(draftAccountId)}`,
        ...(targetName ? [`- **${transactionType === 'savings' ? 'Savings goal' : 'Investment'}:** ${targetName}`] : []),
        ...(description.trim() ? [`- **Description:** ${description.trim()}`] : []),
      ].join('\n');
      rememberSavedAiEntry({
        label: description.trim() || category.trim() || transactionType,
        category: category.trim() || undefined,
        amount,
        date,
        account: accountLabelFor(draftAccountId),
        location: transactionType === 'income' ? 'Income' : transactionType === 'savings' ? 'Savings' : transactionType === 'investment' ? 'Investments' : 'Expenses',
      });
      const assistantMessage: Message = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: savedDetails,
      };
      setMessages((previous) => [...previous, assistantMessage].slice(-MAX_HISTORY_MESSAGES));
      if (voiceReplyRef.current || conversationModeRef.current) {
        const spokenAccountName = accountNameFor(draftAccountId);
        const spokenByLanguage: Record<ChatLanguage, string> = {
          en: `Saved. ${category.trim() || transactionType} ${amount.toLocaleString('en-IN')} rupees.${spokenAccountName ? ` Account ${spokenAccountName}.` : ' Account not specified.'}`,
          ta: `சேமிக்கப்பட்டது. ${category.trim()} ${amount.toLocaleString('en-IN')} ரூபாய்.${spokenAccountName ? ` கணக்கு ${spokenAccountName}.` : ' கணக்கு குறிப்பிடப்படவில்லை.'}`,
          hi: `सेव हो गया। ${category.trim()} ${amount.toLocaleString('en-IN')} रुपये।${spokenAccountName ? ` खाता ${spokenAccountName}।` : ' खाता नहीं चुना गया।'}`,
          te: `సేవ్ అయింది. ${category.trim()} ${amount.toLocaleString('en-IN')} రూపాయలు.${spokenAccountName ? ` ఖాతా ${spokenAccountName}.` : ' ఖాతా ఎంచుకోలేదు.'}`,
        };
        void speakReply(spokenByLanguage[chatLanguageRef.current]);
      }
      await persistWithNotice(assistantMessage, user.id);
      toast.success(`${transactionType[0].toUpperCase()}${transactionType.slice(1)} transaction saved.`, { description: `Account: ${accountLabelFor(draftAccountId)}` });
      setTransactionDraft(null);
      setSelectedTargetId('');
    } catch (error) {
      console.error('Could not save AI transaction draft:', error);
      toast.error(error instanceof Error ? `Could not save transaction: ${error.message}` : 'Could not save transaction.');
    } finally {
      endConfirmSave();
    }
  };

  return (
    <>
      {/* Hide the launcher while the keyboard is open so it never floats
          over the chart/content; the open chat card itself stays. */}
      {!isOpen && !keyboardOpen && !hideLauncher && (
        <Button
          onClick={() => setIsOpen(true)}
          data-tour="ai"
          aria-label="Open Xpenzy AI assistant"
          // Labelled pill (not icon-only) with a 48px touch target. Sits
          // clear of the bottom nav + safe area; AppLayout reserves
          // matching bottom padding so page content scrolls out from
          // under it instead of being covered.
          className="group fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom))] right-[max(1rem,env(safe-area-inset-right))] z-40 flex h-11 min-w-11 items-center gap-2 rounded-2xl border border-white/50 bg-gradient-to-br from-emerald-600 via-teal-600 to-emerald-800 py-1 pl-1 pr-3.5 text-[13px] font-bold text-white shadow-xl shadow-emerald-700/35 ring-1 ring-amber-300/70 backdrop-blur transition-all duration-200 hover:-translate-y-0.5 hover:shadow-2xl hover:shadow-emerald-700/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:scale-95 lg:bottom-6 lg:right-6"
        >
          <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/15 shadow-inner ring-1 ring-white/35">
            <Sparkles className="h-[18px] w-[18px] shrink-0 text-amber-200 transition-transform duration-200 group-hover:rotate-12 group-hover:scale-110" strokeWidth={2.3} aria-hidden />
            <span aria-hidden className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-amber-300 shadow-[0_0_8px_rgba(252,211,77,0.95)]" />
          </span>
          <span className="leading-none">Ask AI</span>
        </Button>
      )}

      {isOpen && (
        <Card
          style={viewportBox && viewportBox.height < window.innerHeight - 80
            ? { top: viewportBox.offsetTop + 8, height: Math.max(320, viewportBox.height - 16), bottom: 'auto' }
            : undefined}
          className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] right-[max(0.75rem,env(safe-area-inset-right))] z-[60] flex h-[min(560px,calc(100dvh-6.5rem))] w-[calc(100vw-1.5rem)] max-w-[380px] animate-slide-up flex-col overflow-hidden rounded-[1.75rem] border-emerald-900/10 bg-white shadow-2xl shadow-emerald-950/25 ring-1 ring-emerald-900/5 dark:border-white/10 dark:bg-stone-950">
          <CardHeader className="shrink-0 space-y-0 bg-gradient-to-br from-emerald-700 via-teal-700 to-emerald-900 p-2.5 pb-2 text-white shadow-md">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base font-semibold flex items-center gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15 shadow-inner ring-1 ring-white/30">
                  <Sparkles className="h-[18px] w-[18px] text-amber-200" strokeWidth={2.3} aria-hidden />
                </div>
                Xpenzy AI
                {user && (
                  <span className={cn('text-[11px] font-normal tabular-nums text-white/70', tokenUsage.limit !== null && tokenUsage.used >= tokenUsage.limit && 'text-destructive')} title="AI token usage this month">
                    {tokenUsage.used.toLocaleString()}{tokenUsage.limit !== null ? ` / ${tokenUsage.limit.toLocaleString()}` : ' used'}
                  </span>
                )}
              </CardTitle>
              <div className="flex items-center gap-1">
                {user && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Clear AI memories"
                    title="Clear AI memories"
                    onClick={() => { void clearMemories(); }}
                    disabled={isClearingMemories || isLoading}
                    className="h-9 w-9 rounded-full text-white hover:bg-white/10 hover:text-white"
                  >
                    {isClearingMemories ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                  </Button>
                )}
                <Button variant="ghost" size="icon" aria-label="Close Xpenzy AI assistant" onClick={() => setIsOpen(false)} className="h-9 w-9 shrink-0 rounded-full text-white hover:bg-white/10 hover:text-white">
                  <X className="h-5 w-5" />
                </Button>
              </div>
            </div>
            {user && tokenUsage.limit !== null && (
              <Progress className={cn('mt-1.5 h-1.5 bg-white/20 [&>div]:bg-amber-300', tokenUsage.used >= tokenUsage.limit && '[&>div]:bg-destructive')} value={tokenUsage.limit > 0 ? Math.min(100, tokenUsage.used / tokenUsage.limit * 100) : 100} aria-label="Monthly AI token usage" />
            )}
            <div className="mt-2 flex items-center gap-2">
              <button
                type="button"
                aria-pressed={voiceReply}
                onClick={() => { if ('speechSynthesis' in window) { const unlock = new SpeechSynthesisUtterance(' '); unlock.volume = 0; window.speechSynthesis.speak(unlock); window.speechSynthesis.resume(); } setVoiceReply((value) => !value); }}
                className={`flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors ${voiceReply ? 'border-amber-300 bg-amber-300 text-emerald-950' : 'border-white/25 bg-white/10 text-white'}`}
              >
                {voiceReply ? <Volume2 className="h-4 w-4" aria-hidden /> : <VolumeX className="h-4 w-4" aria-hidden />}
                {isSpeaking ? 'Speaking…' : 'Voice'}
              </button>
              <button
                type="button"
                aria-pressed={conversationMode}
                onClick={() => { if ('speechSynthesis' in window) { const unlock = new SpeechSynthesisUtterance(' '); unlock.volume = 0; window.speechSynthesis.speak(unlock); window.speechSynthesis.resume(); } setConversationMode((value) => !value); }}
                className={`flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors ${conversationMode ? 'border-amber-300 bg-amber-300 text-emerald-950' : 'border-white/25 bg-white/10 text-white'}`}
              >
                <Mic className="h-4 w-4" aria-hidden />
                {conversationMode ? (isRecording ? 'Listening…' : isSpeaking ? 'Speaking…' : 'Talking') : 'Talk'}
              </button>
              <Select value={chatLanguage} onValueChange={(value) => setChatLanguage(value as ChatLanguage)} disabled={isLoading}>
                <SelectTrigger className="ml-auto h-8 w-24 shrink-0 rounded-full border-white/25 bg-white/10 text-xs text-white [&>svg]:text-white" aria-label={chatLanguageLabel[chatLanguage]}><SelectValue /></SelectTrigger>
                <SelectContent>{chatLanguages.map((language) => <SelectItem key={language.value} value={language.value}>{language.label}</SelectItem>)}</SelectContent>
              </Select>
              <button
                type="button"
                aria-label="Voice type settings"
                aria-expanded={showVoiceSettings}
                onClick={() => setShowVoiceSettings((value) => !value)}
                className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-colors ${showVoiceSettings ? 'border-amber-300 bg-amber-300 text-emerald-950' : 'border-white/25 bg-white/10 text-white'}`}
              >
                <SlidersHorizontal className="h-4 w-4" aria-hidden />
                {voiceServerOutdated && <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-amber-500" aria-hidden />}
              </button>
            </div>
            {voiceStatus && /limit|failed/i.test(voiceStatus) && (
              <p role="status" className="mt-1.5 rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-[11px] leading-snug text-amber-700 dark:text-amber-300">{voiceStatus}</p>
            )}
            {showVoiceSettings && (
              <div className="mt-2 rounded-xl bg-white/10 p-2 ring-1 ring-white/15">
                <div className="flex items-center gap-2">
                  <Select value={voiceName} onValueChange={(value) => {
                    setVoiceName(value as VoiceName);
                    voiceNameRef.current = value as VoiceName;
                    try { window.localStorage.setItem('xpenzy-ai-voice-name', value); } catch { /* Session only. */ }
                    void (async () => {
                      if (recorderRef.current) await stopRecordingRef.current(false);
                      await speakReply({
                        en: 'Hello, I am Xpenzy AI.',
                        ta: 'வணக்கம், நான் Xpenzy AI.',
                        hi: 'नमस्ते, मैं Xpenzy AI हूँ।',
                        te: 'నమస్తే, నేను Xpenzy AI.',
                      }[chatLanguage], { test: true });
                    })();
                  }}>
                    <SelectTrigger className="h-8 min-w-0 flex-1 rounded-full bg-background text-xs" aria-label="Voice type"><SelectValue /></SelectTrigger>
                    <SelectContent>{voiceTypes.map((voice) => <SelectItem key={voice.value} value={voice.value}>{voice.label}</SelectItem>)}</SelectContent>
                  </Select>
                  <button
                    type="button"
                    onClick={() => void (async () => {
                      if (recorderRef.current) await stopRecordingRef.current(false);
                      await speakReply({
                        en: 'Hello, I am Xpenzy AI.',
                        ta: 'வணக்கம், நான் Xpenzy AI.',
                        hi: 'नमस्ते, मैं Xpenzy AI हूँ।',
                        te: 'నమస్తే, నేను Xpenzy AI.',
                      }[chatLanguage], { test: true });
                    })()}
                    className="flex h-8 shrink-0 items-center rounded-full bg-primary px-3 text-xs font-medium text-primary-foreground"
                  >
                    Test voice
                  </button>
                </div>
                {voiceServerOutdated ? (
                  <p className="mt-1.5 text-[11px] leading-snug text-amber-600 dark:text-amber-400">
                    Voice change needs the server update. In your project terminal run: npx supabase functions deploy ai-assistant
                  </p>
                ) : (
                  <p className="mt-1.5 text-[11px] leading-snug text-white/75">Pick a voice and tap Test voice — no need to start Talk.</p>
                )}
                {voiceStatus && <p className="mt-1 text-[11px] leading-snug text-white/75">{voiceStatus}</p>}
              </div>
            )}
          </CardHeader>
          
          <>
            {!hasAcceptedDataUse && (
              <div className="min-h-0 flex-1 touch-pan-y space-y-3 overflow-y-auto overscroll-contain scroll-smooth border-b border-border bg-muted p-3 [-webkit-overflow-scrolling:touch]">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <Sparkles className="h-4 w-4 text-primary" aria-hidden />
                  Allow AI chat and screenshot reading
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  When you ask a question, Xpenzy sends your question, up to 20 recent chat messages (capped at an estimated 6,000 tokens), current-month financial summaries, and up to 40 recent income and expense records to the configured Gemini API. If you attach a payment screenshot or record a voice message, it is sent to Gemini to read/transcribe and is not stored by Xpenzy; extracted transaction details are only saved after you review and confirm them. Your chat history is saved to your Xpenzy account in Supabase. Xpenzy may also remember stable, non-sensitive preferences and facts you mention to personalize future answers; it does not train Gemini on your chats. Use the trash icon to clear these memories. Every AI-created income, expense, savings, investment, and budget record, plus edits to income or expense records, requires your confirmation before it is saved.
                </p>
                <Button type="button" size="sm" onClick={() => { setHasAcceptedDataUse(true); grantAiDataUseConsent(userId); }}>Continue to AI</Button>
              </div>
            )}
              {hasAcceptedDataUse && <div className="min-h-0 flex-1 touch-pan-y space-y-3 overflow-y-auto overscroll-contain scroll-smooth bg-gradient-to-b from-emerald-50 via-white to-amber-50 p-3.5 [-webkit-overflow-scrolling:touch] dark:from-emerald-950 dark:via-stone-950 dark:to-stone-950" ref={scrollRef} aria-live="polite">
                {messages.map((message) => (
                  <div key={message.id} className={cn("flex items-end gap-2", message.role === 'user' ? "justify-end" : "justify-start")}>
                    {message.role === 'assistant' && (
                      <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-600 to-teal-700 shadow-sm ring-1 ring-amber-300/60">
                        <Sparkles className="h-3.5 w-3.5 text-amber-200" strokeWidth={2.3} />
                      </span>
                    )}
                    <div className={cn(
                      "max-w-[82%] rounded-[1.25rem] px-3.5 py-2.5 text-sm leading-relaxed shadow-sm",
                      message.role === 'user'
                        ? "bg-gradient-to-br from-emerald-600 to-teal-700 text-white shadow-emerald-600/20 rounded-br-md"
                        : "border border-emerald-900/5 bg-white text-foreground rounded-bl-md dark:border-white/10 dark:bg-white/5"
                    )}>
                      {message.role === 'assistant' ? (
                        <div className="prose prose-sm dark:prose-invert max-w-none [&>p]:my-1 [&>ul]:my-1 [&>ol]:my-1">
                          <ReactMarkdown>{message.content}</ReactMarkdown>
                        </div>
                      ) : message.content}
                    </div>
                  </div>
                ))}
                {pendingRecordChange && (
                  <section className={cn('space-y-1.5 rounded-xl border border-amber-500/40 bg-background p-2 sm:space-y-2.5 sm:p-2.5', isConfirmSaving && 'pointer-events-none opacity-80')} aria-label="Confirm financial record change" aria-busy={isConfirmSaving}>
                    <div>
                      <h3 className="text-sm font-semibold leading-5">{{ en: 'Review before saving', ta: 'சேமிப்பதற்கு முன் சரிபார்க்கவும்', hi: 'सेव करने से पहले देखें', te: 'సేవ్ చేయడానికి ముందు చూడండి' }[chatLanguage]}</h3>
                      <p className="mt-0.5 text-xs leading-4 text-muted-foreground">
                        {pendingRecordChange.mode === 'create_expense' || pendingRecordChange.mode === 'create_income'
                          ? { en: 'Nothing is saved until you confirm.', ta: 'நீங்கள் உறுதி செய்யும் வரை எதுவும் சேமிக்கப்படாது.', hi: 'आपके कन्फर्म करने तक कुछ भी सेव नहीं होगा।', te: 'మీరు కన్ఫర్మ్ చేసే వరకు ఏదీ సేవ్ కాదు.' }[chatLanguage]
                          : pendingRecordChange.mode === 'edit_budget'
                          ? 'Proposed budget update. Nothing will change until you confirm.'
                          : pendingRecordChange.mode.startsWith('edit_')
                          ? `Proposed ${pendingRecordChange.mode === 'edit_income' ? 'income' : 'expense'} edit. Nothing will change until you confirm.`
                          : `Review this ${pendingRecordChange.mode.replaceAll('_', ' ')}. Nothing will be saved until you confirm.`}
                      </p>
                    </div>
                    {pendingRecordChange.beforeBudget && (
                      <div className="rounded-md bg-muted/60 p-2 text-xs text-muted-foreground">
                        Current budget: {pendingRecordChange.beforeBudget.budgetType === 'investment' ? 'Investment' : pendingRecordChange.beforeBudget.budgetType === 'savings' ? 'Savings' : 'Expense'} · {pendingRecordChange.beforeBudget.period} · {pendingRecordChange.beforeBudget.category} · ₹{pendingRecordChange.beforeBudget.amount.toLocaleString('en-IN')}
                      </div>
                    )}
                    {['create_budget', 'edit_budget'].includes(pendingRecordChange.mode) && (
                      <div className="rounded-md border border-primary/20 bg-primary/5 p-2 text-xs">
                        Proposed: {pendingRecordChange.budgetType === 'investment' ? 'Investment' : pendingRecordChange.budgetType === 'savings' ? 'Savings' : 'Expense'} budget · {pendingRecordChange.category} · {pendingRecordChange.budgetPeriod} · ₹{pendingRecordChange.amount.toLocaleString('en-IN')}
                      </div>
                    )}
                    {pendingRecordChange.before && (
                      <div className="rounded-md bg-muted/60 p-2 text-xs text-muted-foreground">
                        Current: ₹{pendingRecordChange.before.amount.toLocaleString('en-IN')} · {pendingRecordChange.before.category} · {pendingRecordChange.before.date}
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      <label className="space-y-1 text-xs font-medium text-muted-foreground">
                        {['create_budget', 'edit_budget'].includes(pendingRecordChange.mode) ? 'Budget limit (₹)' : { en: 'Amount (₹)', ta: 'தொகை (₹)', hi: 'राशि (₹)', te: 'మొత్తం (₹)' }[chatLanguage]}
                        <Input type="number" min="0.01" max="1000000000" step="0.01" value={pendingRecordChange.amount}
                          onChange={(event) => setPendingRecordChange((current) => current ? { ...current, amount: Number(event.target.value), ...(current.mode === 'create_savings_goal' ? { target: Number(event.target.value) } : {}) } : current)} className="h-11 text-base font-semibold" />
                      </label>
                      {!['create_budget', 'edit_budget'].includes(pendingRecordChange.mode) && (
                      <label className="space-y-1 text-xs font-medium text-muted-foreground">
                        {{ en: 'Date', ta: 'தேதி', hi: 'तारीख', te: 'తేదీ' }[chatLanguage]}
                        <Input type="date" value={pendingRecordChange.date}
                          onChange={(event) => setPendingRecordChange((current) => current ? { ...current, date: event.target.value } : current)} className="h-9" />
                      </label>
                      )}
                    </div>
                    <div className={cn(['create_expense','create_income','edit_expense','edit_income','create_savings_contribution','create_investment_contribution'].includes(pendingRecordChange.mode) && financialData.accounts.length > 0 ? 'grid grid-cols-2 items-end gap-2' : 'space-y-1.5')}>
                      <label className="block min-w-0 space-y-1 text-xs font-medium text-muted-foreground">
                        {pendingRecordChange.mode === 'create_savings_goal' ? 'Goal name' : pendingRecordChange.mode === 'create_investment_holding' ? 'Investment name' : { en: 'Category', ta: 'வகை', hi: 'श्रेणी', te: 'వర్గం' }[chatLanguage]}
                        <Input value={pendingRecordChange.category} maxLength={100}
                          disabled={['create_budget', 'edit_budget'].includes(pendingRecordChange.mode)}
                          onChange={(event) => setPendingRecordChange((current) => current ? {
                            ...current,
                            category: event.target.value,
                            ...(current.mode === 'create_savings_goal' || current.mode === 'create_investment_holding' ? { name: event.target.value } : {}),
                          } : current)} className="h-9 min-w-0 text-sm" />
                      </label>
                      {['create_expense','create_income','edit_expense','edit_income','create_savings_contribution','create_investment_contribution'].includes(pendingRecordChange.mode) && (
                        <AccountPicker
                          id="ai-entry-account"
                          accounts={financialData.accounts}
                          value={pendingRecordChange.accountId}
                          onChange={(accountId) => {
                            const next = pendingRecordChangeRef.current ? { ...pendingRecordChangeRef.current, accountId } : null;
                            pendingRecordChangeRef.current = next;
                            setPendingRecordChange(next);
                          }}
                          compact
                        />
                      )}
                    </div>
                    {['create_budget', 'edit_budget'].includes(pendingRecordChange.mode) && (
                      <div className="grid grid-cols-2 gap-2">
                        <label className="space-y-1 text-xs font-medium text-muted-foreground">Budget type
                          <select value={pendingRecordChange.budgetType || 'expenses'}
                            onChange={(event) => setPendingRecordChange((current) => current ? { ...current, budgetType: event.target.value as 'expenses' | 'savings' | 'investment' } : current)}
                            className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground">
                            <option value="expenses">Expense</option><option value="savings">Savings</option><option value="investment">Investment</option>
                          </select>
                        </label>
                        <label className="space-y-1 text-xs font-medium text-muted-foreground">Period
                          <select value={pendingRecordChange.budgetPeriod || 'monthly'}
                            onChange={(event) => setPendingRecordChange((current) => current ? { ...current, budgetPeriod: event.target.value as 'weekly' | 'monthly' | 'yearly' } : current)}
                            className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground">
                            <option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="yearly">Yearly</option>
                          </select>
                        </label>
                        {pendingRecordChange.budgetType === 'investment' && (
                          <label className="col-span-2 space-y-1 text-xs font-medium text-muted-foreground">Investment holding
                            <select value={pendingRecordChange.targetId || ''} onChange={(event) => {
                              const selected = financialData.investments.find((item) => item.id === event.target.value);
                              setPendingRecordChange((current) => current && selected ? { ...current, targetId: selected.id, category: selected.name } : current);
                            }} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground">
                              {financialData.investments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                            </select>
                          </label>
                        )}
                        {pendingRecordChange.budgetType === 'savings' && (
                          <label className="col-span-2 space-y-1 text-xs font-medium text-muted-foreground">Savings goal
                            <select value={pendingRecordChange.targetId || ''} onChange={(event) => {
                              const selected = financialData.savings.find((item) => item.id === event.target.value);
                              setPendingRecordChange((current) => current && selected ? { ...current, targetId: selected.id, category: selected.name } : current);
                            }} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground">
                              {financialData.savings.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                            </select>
                          </label>
                        )}
                      </div>
                    )}
                    {['create_savings_contribution', 'create_investment_contribution'].includes(pendingRecordChange.mode) && (
                      <p className="rounded-md bg-muted/60 p-2 text-xs">To: {pendingRecordChange.targetName}</p>
                    )}
                    {pendingRecordChange.mode === 'create_investment_holding' && (
                      <label className="block space-y-1 text-xs font-medium text-muted-foreground">Investment type
                        <select value={pendingRecordChange.investmentType || 'Mutual Fund'}
                          onChange={(event) => setPendingRecordChange((current) => current ? { ...current, investmentType: event.target.value } : current)}
                          className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground">
                          {['Mutual Fund', 'Stocks', 'FD', 'Crypto', 'Gold', 'Real Estate', 'Custom'].map((type) => <option key={type} value={type}>{type}</option>)}
                        </select>
                      </label>
                    )}
                    {pendingRecordChange.mode === 'create_investment_holding' && pendingRecordChange.investmentType === 'Custom' && (
                      <label className="block space-y-1 text-xs font-medium text-muted-foreground">Custom type
                        <Input value={pendingRecordChange.customType || ''} maxLength={100}
                          onChange={(event) => setPendingRecordChange((current) => current ? { ...current, customType: event.target.value } : current)} className="h-9" />
                      </label>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      {['create_income', 'create_expense', 'edit_income', 'edit_expense'].includes(pendingRecordChange.mode) && (
                      <label className="space-y-1 text-xs font-medium text-muted-foreground">
                        {{ en: 'Payment method', ta: 'பணம் செலுத்தும் முறை', hi: 'भुगतान का तरीका', te: 'చెల్లింపు విధానం' }[chatLanguage]}
                        <select value={pendingRecordChange.paymentMode}
                          onChange={(event) => setPendingRecordChange((current) => current ? { ...current, paymentMode: event.target.value } : current)}
                          className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground">
                          {PAYMENT_MODES.map((mode) => <option key={mode} value={mode}>{mode}</option>)}
                        </select>
                      </label>
                      )}
                      {!['create_budget', 'edit_budget'].includes(pendingRecordChange.mode) && (
                      <label className="space-y-1 text-xs font-medium text-muted-foreground">
                        {{ en: 'Notes', ta: 'குறிப்பு', hi: 'नोट', te: 'గమనిక' }[chatLanguage]}
                        <Input value={pendingRecordChange.notes} maxLength={500}
                          onChange={(event) => setPendingRecordChange((current) => current ? { ...current, notes: event.target.value } : current)} className="h-9" />
                      </label>
                      )}
                    </div>
                    {ACCOUNT_MODES.includes(pendingRecordChange.mode) && (
                      <button
                        type="button"
                        disabled={financialData.accounts.length === 0}
                        onClick={() => document.getElementById('ai-entry-account')?.focus()}
                        className="w-full rounded-md bg-muted/60 p-2 text-left text-xs disabled:cursor-default"
                        aria-label={financialData.accounts.length ? 'Account — tap to select or change' : undefined}
                      >
                        <span className="font-semibold">{{ en: 'Account:', ta: 'கணக்கு:', hi: 'खाता:', te: 'ఖాతా:' }[chatLanguage]}</span>{' '}
                        {reviewAccountLabelFor(pendingRecordChange.accountId)}
                      </button>
                    )}
                    <div className="flex gap-2">
                      <Button type="button" variant="outline" className="h-9 flex-1 text-sm" onClick={() => { void cancelPendingRecordChange(); }} disabled={isConfirmSaving}>{{ en: 'Cancel', ta: 'ரத்து', hi: 'रद्द करें', te: 'రద్దు' }[chatLanguage]}</Button>
                      <Button type="button" className="h-9 flex-1 text-sm" onClick={() => { void confirmPendingRecordChange(); }} disabled={isConfirmSaving} aria-busy={isConfirmSaving}>
                        {isConfirmSaving
                          ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{{ en: 'Saving…', ta: 'சேமிக்கிறது…', hi: 'सेव हो रहा है…', te: 'సేవ్ అవుతోంది…' }[chatLanguage]}</>
                          : <>{isLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}{{ en: 'Confirm and save', ta: 'உறுதி செய்து சேமி', hi: 'कन्फर्म करके सेव करें', te: 'కన్ఫర్మ్ చేసి సేవ్ చేయండి' }[chatLanguage]}</>}
                      </Button>
                    </div>
                  </section>
                )}
                {transactionDraft && (
                  <section className={cn('rounded-xl border border-primary/25 bg-background p-3', isConfirmSaving && 'pointer-events-none opacity-80')} aria-label="Review transaction draft" aria-busy={isConfirmSaving}>
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold">Review transaction</h3>
                      <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => { if (!confirmSavingRef.current) { setTransactionDraft(null); setSelectedTargetId(''); } }} disabled={isConfirmSaving}>Discard</Button>
                    </div>
                    <div className="space-y-2.5">
                      <label className="block space-y-1 text-xs font-medium text-muted-foreground">
                        Save to section
                        <select
                          value={transactionDraft.transactionType}
                          onChange={(event) => {
                            setTransactionDraft((draft) => draft ? { ...draft, transactionType: event.target.value as TransactionType } : draft);
                            setSelectedTargetId('');
                          }}
                          className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"
                        >
                          <option value="unknown">Choose a section</option>
                          <option value="expense">Expense</option>
                          <option value="income">Income</option>
                          <option value="savings">Savings deposit</option>
                          <option value="investment">Investment contribution</option>
                        </select>
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="block space-y-1 text-xs font-medium text-muted-foreground">
                          Amount (₹)
                          <Input
                            type="number"
                            min="0.01"
                            max="1000000000"
                            step="0.01"
                            value={transactionDraft.amount || ''}
                            onChange={(event) => setTransactionDraft((draft) => draft ? { ...draft, amount: Number(event.target.value) } : draft)}
                            aria-label="Transaction amount"
                            className="h-9"
                          />
                        </label>
                        <label className="block space-y-1 text-xs font-medium text-muted-foreground">
                          Date
                          <Input
                            type="date"
                            value={transactionDraft.date}
                            onChange={(event) => setTransactionDraft((draft) => draft ? { ...draft, date: event.target.value } : draft)}
                            aria-label="Transaction date"
                            className="h-9"
                          />
                        </label>
                      </div>
                      {(transactionDraft.transactionType === 'expense' || transactionDraft.transactionType === 'income') && (
                        <>
                          <label className="block space-y-1 text-xs font-medium text-muted-foreground">
                            {transactionDraft.transactionType === 'expense' ? 'Expense category' : 'Income category'}
                            <Input
                              value={transactionDraft.category}
                              maxLength={100}
                              onChange={(event) => setTransactionDraft((draft) => draft ? { ...draft, category: event.target.value } : draft)}
                              placeholder={transactionDraft.transactionType === 'expense' ? 'e.g. Food, Travel' : INCOME_CATEGORIES.join(', ')}
                              aria-label="Transaction category"
                              className="h-9"
                            />
                          </label>
                          <label className="block space-y-1 text-xs font-medium text-muted-foreground">
                            Payment method
                            <select
                              value={transactionDraft.paymentMode}
                              onChange={(event) => setTransactionDraft((draft) => draft ? { ...draft, paymentMode: event.target.value as PaymentMode } : draft)}
                              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"
                            >
                              <option value="Unknown">Choose payment method</option>
                              {PAYMENT_MODES.map((mode) => <option key={mode} value={mode}>{mode}</option>)}
                            </select>
                          </label>
                        </>
                      )}
                      <AccountPicker
                        id="ai-draft-account"
                        accounts={financialData.accounts}
                        value={draftAccountId}
                        onChange={setDraftAccountId}
                      />
                      {(transactionDraft.transactionType === 'savings' || transactionDraft.transactionType === 'investment') && (
                        <label className="block space-y-1 text-xs font-medium text-muted-foreground">
                          {transactionDraft.transactionType === 'savings' ? 'Savings goal' : 'Investment holding'}
                          <select
                            value={selectedTargetId}
                            onChange={(event) => setSelectedTargetId(event.target.value)}
                            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"
                          >
                            <option value="">Choose {transactionDraft.transactionType === 'savings' ? 'a savings goal' : 'an investment'}</option>
                            {transactionDraft.transactionType === 'savings'
                              ? financialData.savings.filter((goal) => goal.status !== 'completed').map((goal) => (
                                <option key={goal.id} value={goal.id}>{goal.name}</option>
                              ))
                              : financialData.investments.map((investment) => (
                                <option key={investment.id} value={investment.id}>{investment.name}</option>
                              ))}
                          </select>
                          {transactionDraft.transactionType === 'savings' && !financialData.savings.some((goal) => goal.status !== 'completed') && (
                            <span className="block text-[11px] font-normal">Create a savings goal before adding a deposit.</span>
                          )}
                          {transactionDraft.transactionType === 'investment' && financialData.investments.length === 0 && (
                            <span className="block text-[11px] font-normal">Create an investment holding before adding a contribution.</span>
                          )}
                        </label>
                      )}
                      <label className="block space-y-1 text-xs font-medium text-muted-foreground">
                        Description
                        <Input
                          value={transactionDraft.description}
                          maxLength={500}
                          onChange={(event) => setTransactionDraft((draft) => draft ? { ...draft, description: event.target.value } : draft)}
                          placeholder="Merchant or transaction details"
                          aria-label="Transaction description"
                          className="h-9"
                        />
                      </label>
                      <button
                        type="button"
                        disabled={financialData.accounts.length === 0}
                        onClick={() => document.getElementById('ai-draft-account')?.focus()}
                        className="w-full rounded-md bg-muted/60 p-2 text-left text-xs disabled:cursor-default"
                        aria-label={financialData.accounts.length ? 'Account — tap to select or change' : undefined}
                      >
                        <span className="font-semibold">Account:</span> {reviewAccountLabelFor(draftAccountId)}
                      </button>
                      <Button type="button" className="w-full" onClick={() => { void saveTransactionDraft(); }} disabled={isConfirmSaving || transactionDraft.transactionType === 'unknown'} aria-busy={isConfirmSaving}>
                        {isConfirmSaving ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Saving…</> : 'Confirm and save'}
                      </Button>
                      <p className="text-[11px] leading-relaxed text-muted-foreground">Check the amount, section, and date. Savings and investment deposits require an existing goal or holding.</p>
                    </div>
                  </section>
                )}
                {isLoading && messages[messages.length - 1]?.role === 'user' && (
                  <div className="flex justify-start">
                    <div className="rounded-[1.25rem] rounded-bl-md border border-emerald-900/5 bg-white px-4 py-3 shadow-sm dark:border-white/10 dark:bg-white/5">
                      <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
                    </div>
                  </div>
                )}
                {messages.length === 1 && (
                  <div className="flex flex-wrap gap-2" aria-label="Suggested questions">
                    {[
                      'How much did I spend on food this month?',
                      'Summarize my spending this week',
                      'Suggest a monthly budget from my spending',
                    ].map((prompt) => (
                      <Button key={prompt} type="button" size="sm" variant="outline" className="h-9 rounded-full border-emerald-600/25 bg-white/80 text-xs shadow-sm dark:bg-white/5" onClick={() => setInputValue(prompt)}>
                        {prompt}
                      </Button>
                    ))}
                  </div>
                )}
              </div>}

              {hasAcceptedDataUse && <div className="shrink-0 border-t border-emerald-900/5 bg-white p-2 dark:border-white/10 dark:bg-stone-950">
                {imageDataUrl && (
                  <div className="mb-2 flex items-center gap-2 rounded-lg border border-border p-2">
                    <img src={imageDataUrl} alt="Selected payment screenshot preview" className="h-12 w-12 rounded object-cover" />
                    <span className="min-w-0 flex-1 text-xs text-muted-foreground">Screenshot ready for AI to read</span>
                    <Button type="button" variant="ghost" size="icon" aria-label="Remove screenshot" className="h-11 w-11 shrink-0 rounded-full" onClick={() => setImageDataUrl(null)}>
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                )}
                {isRecording && (
                  <div className="mb-2 flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-2" role="status">
                    <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-destructive" aria-hidden />
                    <span className="flex-1 text-xs font-medium text-foreground">Listening… {recordSeconds}s — tap the square to finish</span>
                  </div>
                )}
                <div className="flex items-center gap-1 rounded-[1.6rem] border border-emerald-900/10 bg-background p-1 shadow-inner dark:border-white/10">
                  <Input
                    placeholder={isTranscribing ? 'Converting…' : pendingRecordChange ? 'Type confirm…' : imageDataUrl ? 'About this payment…' : 'Ask anything…'}
                    aria-label="Ask Xpenzy AI about your finances"
                    value={inputValue}
                    onChange={(e) => setInputValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleSendMessage();
                      }
                    }}
                    onPaste={(event) => {
                      const imageItem = Array.from(event.clipboardData.items).find((item) => item.type.startsWith('image/'));
                      const file = imageItem?.getAsFile();
                      if (file) {
                        event.preventDefault();
                        void selectImage(file);
                      }
                    }}
                    className="h-10 min-w-0 flex-1 truncate border-0 bg-transparent px-2 text-base leading-10 shadow-none placeholder:text-sm focus-visible:ring-0 focus-visible:ring-offset-0"
                    disabled={!hasAcceptedDataUse}
                  />
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,.heic,.heif"
                    className="hidden"
                    aria-label="Upload payment screenshot"
                    disabled={!hasAcceptedDataUse || isLoading || isHistoryLoading || Boolean(pendingRecordChange)}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) void selectImage(file);
                      event.target.value = '';
                    }}
                  />
                  <Button
                    type="button"
                    variant={isRecording ? 'destructive' : 'outline'}
                    size="icon"
                    aria-label={isRecording ? 'Stop recording and convert voice to text' : 'Speak your question'}
                    title={isRecording ? 'Stop recording' : 'Speak instead of typing'}
                    onClick={() => void toggleRecording()}
                    className="h-10 w-10 shrink-0 rounded-full"
                    disabled={!hasAcceptedDataUse || isLoading || isHistoryLoading || isTranscribing}
                  >
                    {isTranscribing ? <Loader2 className="h-4 w-4 animate-spin" /> : isRecording ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Upload payment screenshot"
                    title="Upload or paste a payment screenshot"
                    onClick={() => fileInputRef.current?.click()}
                    className="h-10 w-10 shrink-0 rounded-full"
                    disabled={!hasAcceptedDataUse || isLoading || isHistoryLoading || Boolean(pendingRecordChange)}
                  >
                    <ImagePlus className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    onClick={() => { void handleSendMessage(); }}
                    size="icon"
                    aria-label={imageDataUrl ? 'Read screenshot' : 'Send question'}
                    className="h-10 w-10 shrink-0 rounded-full bg-gradient-to-br from-emerald-600 to-teal-700 text-white shadow-md shadow-emerald-600/25 ring-1 ring-amber-300/60 hover:brightness-110"
                    disabled={!hasAcceptedDataUse || (!inputValue.trim() && !imageDataUrl)}
                  >
                    {isLoading && !inputValue.trim() ? <Loader2 className="w-4 h-4 animate-spin" /> : imageDataUrl && !inputValue.trim() ? <Sparkles className="w-4 h-4" /> : <Send className="w-4 h-4" />}
                  </Button>
                </div>
                {!hasAcceptedDataUse && (
                  <p className="mt-2 text-[11px] text-muted-foreground">Continue to AI above to enable messaging.</p>
                )}
              </div>}
          </>
        </Card>
      )}
    </>
  );
};
