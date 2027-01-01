import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Lightbulb } from 'lucide-react';
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import { Card, CardContent } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useFinancial } from '@/contexts/FinancialContext';
import { currentInvestmentsValue, currentSavingsInGoals, moneyForRange } from '@/lib/moneySelectors';
import { averageMonthlyAdd, portfolioExpectedValue, portfolioPeriodLabel, portfolioPeriodPoints, type PortfolioPeriod } from '@/lib/portfolioChart';

const formatCurrency = (amount: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(amount);
const toDateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
type Language = 'en' | 'hi' | 'ta' | 'te';
type RecordTip =
  | { kind: 'income_surplus'; amount: number }
  | { kind: 'expenses_over_income'; amount: number }
  | { kind: 'cash_flow_missing' }
  | { kind: 'savings_goal'; name: string; saved: number; target: number }
  | { kind: 'portfolio'; savings: number; investments: number }
  | { kind: 'expected_contribution'; amount: number }
  | { kind: 'no_records' };
const languages: Array<{ code: Language; label: string }> = [
  { code: 'en', label: 'English' }, { code: 'hi', label: 'हिन्दी' }, { code: 'ta', label: 'தமிழ்' }, { code: 'te', label: 'తెలుగు' },
];
const localCopy = {
  en: {
    tipsTitle: 'Finance tips from your records', translate: 'Translate to', latest: 'Latest India economy headline (original): ', noHeadline: 'No recent headlines were returned.',
    disclaimer: 'Headlines come from a public RSS feed. Tips are calculated from your recorded entries; this is not AI generated financial advice.', loading: 'Loading India economy headlines…',
    error: 'RSS headlines could not be loaded. The income-based estimate still works.', averageIncome: 'Average monthly income recorded:', averageSurplus: 'Average monthly surplus after expenses:',
    tips: {
      income_surplus: (v: RecordTip) => `Your recorded income is ${formatCurrency((v as Extract<RecordTip, { kind: 'income_surplus' }>).amount)} higher than expenses so far this year. Consider how to allocate the difference.`,
      expenses_over_income: (v: RecordTip) => `Your recorded expenses exceed income by ${formatCurrency((v as Extract<RecordTip, { kind: 'expenses_over_income' }>).amount)} so far this year. Review recurring or flexible costs before increasing contributions.`,
      cash_flow_missing: () => 'Add income entries as well as expenses to get a useful cash-flow comparison.',
      savings_goal: (v: RecordTip) => { const t = v as Extract<RecordTip, { kind: 'savings_goal' }>; return `Your “${t.name}” goal has ${formatCurrency(t.saved)} saved of ${formatCurrency(t.target)}. Choose contributions that fit your cash flow.`; },
      portfolio: (v: RecordTip) => { const t = v as Extract<RecordTip, { kind: 'portfolio' }>; return `Your tracked portfolio includes ${formatCurrency(t.savings)} in savings and ${formatCurrency(t.investments)} in investments.`; },
      expected_contribution: (v: RecordTip) => `Based on savings and investments you actually added, the expected line adds about ${formatCurrency((v as Extract<RecordTip, { kind: 'expected_contribution' }>).amount)} per month to savings and investments.`,
      no_records: () => 'Add income, expense, savings, and investment records to see observations based on your activity.',
    },
  },
  hi: {
    tipsTitle: 'आपके रिकॉर्ड के आधार पर सुझाव', translate: 'भाषा चुनें', latest: 'भारत की ताज़ा आर्थिक खबर (मूल शीर्षक): ', noHeadline: 'हाल की कोई खबर उपलब्ध नहीं है।',
    disclaimer: 'खबरें सार्वजनिक RSS फ़ीड से हैं। सुझाव आपके दर्ज किए गए लेन-देन से निकाले जाते हैं; यह AI से बना वित्तीय परामर्श नहीं है।', loading: 'भारत की आर्थिक खबरें लोड हो रही हैं…',
    error: 'खबरें लोड नहीं हो सकीं। आय पर आधारित अनुमान फिर भी उपलब्ध है।', averageIncome: 'दर्ज औसत मासिक आय:', averageSurplus: 'खर्चों के बाद औसत मासिक बचत योग्य राशि:',
    tips: {
      income_surplus: (v: RecordTip) => `इस साल आपकी दर्ज आय, खर्च से ${formatCurrency((v as Extract<RecordTip, { kind: 'income_surplus' }>).amount)} अधिक है। इस अंतर को अपने लक्ष्यों के अनुसार बाँटने पर विचार करें।`,
      expenses_over_income: (v: RecordTip) => `इस साल दर्ज खर्च, आय से ${formatCurrency((v as Extract<RecordTip, { kind: 'expenses_over_income' }>).amount)} अधिक है। निवेश बढ़ाने से पहले नियमित या वैकल्पिक खर्च देखें।`,
      cash_flow_missing: () => 'आय और खर्च दोनों दर्ज करें, ताकि नकदी प्रवाह की तुलना हो सके।',
      savings_goal: (v: RecordTip) => { const t = v as Extract<RecordTip, { kind: 'savings_goal' }>; return `“${t.name}” लक्ष्य में ${formatCurrency(t.saved)} जमा हैं; लक्ष्य ${formatCurrency(t.target)} है। नकदी प्रवाह के अनुसार योगदान तय करें।`; },
      portfolio: (v: RecordTip) => { const t = v as Extract<RecordTip, { kind: 'portfolio' }>; return `आपके पोर्टफोलियो में ${formatCurrency(t.savings)} की बचत और ${formatCurrency(t.investments)} का निवेश शामिल है।`; },
      expected_contribution: (v: RecordTip) => `आपकी वास्तविक बचत और निवेश के आधार पर, अनुमान में हर महीने लगभग ${formatCurrency((v as Extract<RecordTip, { kind: 'expected_contribution' }>).amount)} जोड़े जाते हैं।`,
      no_records: () => 'अपनी गतिविधि पर सुझाव देखने के लिए आय, खर्च, बचत और निवेश दर्ज करें।',
    },
  },
  ta: {
    tipsTitle: 'உங்கள் பதிவுகளின் அடிப்படையிலான குறிப்புகள்', translate: 'மொழியைத் தேர்ந்தெடுக்கவும்', latest: 'இந்தியப் பொருளாதாரத்தின் சமீபத்திய செய்தி (அசல் தலைப்பு): ', noHeadline: 'சமீபத்திய செய்திகள் இல்லை.',
    disclaimer: 'செய்திகள் பொதுவான RSS ஊட்டத்திலிருந்து பெறப்படுகின்றன. குறிப்புகள் உங்கள் பதிவுகளிலிருந்து கணக்கிடப்படுகின்றன; இது AI உருவாக்கிய நிதி ஆலோசனை அல்ல.', loading: 'இந்தியப் பொருளாதாரச் செய்திகள் ஏற்றப்படுகின்றன…',
    error: 'செய்திகளை ஏற்ற முடியவில்லை. வருமான அடிப்படையிலான கணிப்பு தொடர்ந்து கிடைக்கும்.', averageIncome: 'பதிவான சராசரி மாத வருமானம்:', averageSurplus: 'செலவுகளுக்குப் பிந்தைய சராசரி மாத மீதித்தொகை:',
    tips: {
      income_surplus: (v: RecordTip) => `இந்த ஆண்டு பதிவான உங்கள் வருமானம், செலவுகளை விட ${formatCurrency((v as Extract<RecordTip, { kind: 'income_surplus' }>).amount)} அதிகம். இந்தத் தொகையை உங்கள் முன்னுரிமைகளுக்கு ஒதுக்கலாம்.`,
      expenses_over_income: (v: RecordTip) => `இந்த ஆண்டு பதிவான செலவுகள், வருமானத்தை விட ${formatCurrency((v as Extract<RecordTip, { kind: 'expenses_over_income' }>).amount)} அதிகம். முதலீட்டை அதிகரிக்கும் முன் தொடர் அல்லது விருப்பச் செலவுகளைப் பாருங்கள்.`,
      cash_flow_missing: () => 'வரவு செலவு ஒப்பீட்டிற்கு வருமானத்தையும் செலவுகளையும் பதிவு செய்யுங்கள்.',
      savings_goal: (v: RecordTip) => { const t = v as Extract<RecordTip, { kind: 'savings_goal' }>; return `“${t.name}” இலக்கில் ${formatCurrency(t.saved)} சேமிக்கப்பட்டுள்ளது; இலக்கு ${formatCurrency(t.target)}. உங்கள் பணப்புழக்கத்திற்கு ஏற்ற தொகையைச் செலுத்துங்கள்.`; },
      portfolio: (v: RecordTip) => { const t = v as Extract<RecordTip, { kind: 'portfolio' }>; return `உங்கள் போர்ட்ஃபோலியோவில் ${formatCurrency(t.savings)} சேமிப்பும் ${formatCurrency(t.investments)} முதலீடும் உள்ளன.`; },
      expected_contribution: (v: RecordTip) => `நீங்கள் உண்மையில் சேர்த்த சேமிப்பு மற்றும் முதலீடுகளின் அடிப்படையில், மாதத்திற்கு சுமார் ${formatCurrency((v as Extract<RecordTip, { kind: 'expected_contribution' }>).amount)} சேர்க்கப்படும்.`,
      no_records: () => 'உங்கள் செயல்பாட்டின் அடிப்படையில் குறிப்புகள் பெற வருமானம், செலவு, சேமிப்பு, முதலீடுகளைப் பதிவு செய்யுங்கள்.',
    },
  },
  te: {
    tipsTitle: 'మీ రికార్డుల ఆధారంగా సూచనలు', translate: 'భాషను ఎంచుకోండి', latest: 'తాజా భారత ఆర్థిక వార్త (అసలు శీర్షిక): ', noHeadline: 'ఇటీవలి వార్తలు లేవు.',
    disclaimer: 'వార్తలు పబ్లిక్ RSS ఫీడ్ నుంచి వస్తాయి. సూచనలు మీ రికార్డుల ఆధారంగా లెక్కించబడతాయి; ఇవి AI రూపొందించిన ఆర్థిక సలహాలు కావు.', loading: 'భారత ఆర్థిక వార్తలు లోడ్ అవుతున్నాయి…',
    error: 'వార్తలను లోడ్ చేయలేకపోయాం. ఆదాయ ఆధారిత అంచనా అందుబాటులో ఉంటుంది.', averageIncome: 'నమోదైన సగటు నెలవారీ ఆదాయం:', averageSurplus: 'ఖర్చుల తర్వాత సగటు నెలవారీ మిగులు:',
    tips: {
      income_surplus: (v: RecordTip) => `ఈ సంవత్సరం మీ నమోదైన ఆదాయం ఖర్చుల కంటే ${formatCurrency((v as Extract<RecordTip, { kind: 'income_surplus' }>).amount)} ఎక్కువ. ఈ మొత్తాన్ని మీ ప్రాధాన్యతలకు కేటాయించండి.`,
      expenses_over_income: (v: RecordTip) => `ఈ సంవత్సరం నమోదైన ఖర్చులు ఆదాయం కంటే ${formatCurrency((v as Extract<RecordTip, { kind: 'expenses_over_income' }>).amount)} ఎక్కువ. పెట్టుబడులు పెంచే ముందు పునరావృత లేదా ఐచ్ఛిక ఖర్చులను పరిశీలించండి.`,
      cash_flow_missing: () => 'నగదు ప్రవాహాన్ని పోల్చడానికి ఆదాయం, ఖర్చులు రెండింటినీ నమోదు చేయండి.',
      savings_goal: (v: RecordTip) => { const t = v as Extract<RecordTip, { kind: 'savings_goal' }>; return `“${t.name}” లక్ష్యానికి ${formatCurrency(t.saved)} ఆదా చేశారు; లక్ష్యం ${formatCurrency(t.target)}. మీ నగదు ప్రవాహానికి సరిపోయే మొత్తాన్ని జమ చేయండి.`; },
      portfolio: (v: RecordTip) => { const t = v as Extract<RecordTip, { kind: 'portfolio' }>; return `మీ పోర్ట్‌ఫోలియోలో ${formatCurrency(t.savings)} పొదుపు, ${formatCurrency(t.investments)} పెట్టుబడులు ఉన్నాయి.`; },
      expected_contribution: (v: RecordTip) => `మీరు నిజంగా జోడించిన పొదుపు, పెట్టుబడుల ఆధారంగా నెలకు సుమారు ${formatCurrency((v as Extract<RecordTip, { kind: 'expected_contribution' }>).amount)} జోడించబడుతుంది.`,
      no_records: () => 'మీ కార్యకలాపాల ఆధారంగా సూచనలు పొందడానికి ఆదాయం, ఖర్చు, పొదుపు, పెట్టుబడులను నమోదు చేయండి.',
    },
  },
} as const;

export const HomeFinancialOutlook = ({ isFinancialLoading: _isFinancialLoading = false }: { isFinancialLoading?: boolean }) => {
  const { data } = useFinancial();
  const now = new Date();
  const year = now.getFullYear();
  const currentMonth = now.getMonth();
  const todayKey = toDateKey(now);
  const [language, setLanguage] = useState<Language>('en');
  const [chartInView, setChartInView] = useState(false);
  const [chartRun, setChartRun] = useState(0);
  const chartRef = useRef<HTMLDivElement>(null);
  const copy = localCopy[language];
  const [expandedTip, setExpandedTip] = useState<number | null>(0);
  const [portfolioPeriod, setPortfolioPeriod] = useState<PortfolioPeriod>('month');

  const incomeProjection = useMemo(() => {
    const months = Array.from({ length: currentMonth + 1 }, (_, index) => `${year}-${String(index + 1).padStart(2, '0')}`);
    const sumMonth = (entries: Array<{ date?: string; amount: number | string }>, month: string) => entries
      .filter(entry => entry.date?.startsWith(month) && entry.date <= todayKey)
      .reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
    const monthTotals = months.map(month => ({
      income: sumMonth(data.income, month),
      expenses: sumMonth(data.expenses, month),
    }));
    const activeMonths = monthTotals.filter(item => item.income || item.expenses).length || 1;
    const income = monthTotals.reduce((sum, item) => sum + item.income, 0);
    const expenses = monthTotals.reduce((sum, item) => sum + item.expenses, 0);
    const averageMonthlySurplus = (income - expenses) / activeMonths;
    return {
      activeMonths,
      totalIncome: income,
      totalExpenses: expenses,
      averageMonthlySurplus,
      expectedMonthlyContribution: averageMonthlySurplus,
    };
  }, [data.income, data.expenses, year, currentMonth, todayKey]);

  // Expected growth uses money actually added to savings + investments
  // (e.g. Dec ₹7,000 + ₹3,000 = ₹10,000/month), never income surplus.
  const expectedMonthlyAdd = useMemo(() => {
    const monthlyAdds = Array.from({ length: 3 }, (_, index) => {
      const offset = 2 - index;
      const start = new Date(year, currentMonth - offset, 1);
      const end = offset === 0 ? now : new Date(year, currentMonth - offset + 1, 0);
      return moneyForRange(data, toDateKey(start), toDateKey(end)).setAside;
    });
    return averageMonthlyAdd(monthlyAdds);
  }, [data, year, currentMonth, todayKey]);

  const portfolioData = useMemo(() => {
    // Goal date is the target date (often next year), not start date.
    const currentSavingsValue = currentSavingsInGoals(data.savings, data.expenses);
    const currentInvestmentValue = currentInvestmentsValue(data.investments);
    const currentPortfolioValue = currentSavingsValue + currentInvestmentValue;
    const valueAt = (end: string): number | null => {
      const investmentStarted = data.investments.some(item => item.date <= end) || data.investmentTransactions.some(item => item.date <= end);
      const savingsStarted = data.savingsTransactions.some(item => item.date <= end) || (end >= todayKey && currentSavingsValue > 0);
      if (!investmentStarted && !savingsStarted) return null;
      const investmentValue = investmentStarted ? data.investments.reduce((total, investment) => {
        if (investment.date > end) return total;
        const transactions = data.investmentTransactions.filter(item => item.investment_id === investment.id && item.date <= end);
        const invested = Number(investment.initial_invested || 0) + transactions.reduce((sum, item) => sum + Number(item.amount || 0), 0);
        const gainLoss = transactions.reduce((sum, item) => sum + Number(item.profit_loss || 0), 0);
        return total + invested + gainLoss;
      }, 0) : 0;
      const savingsValue = savingsStarted ? data.savings.reduce((total, goal) => {
        const transactions = data.savingsTransactions.filter(item => item.savings_goal_id === goal.id);
        const transactionsAfterPoint = transactions
          .filter(item => item.date > end && item.date <= todayKey)
          .reduce((sum, item) => sum + Number(item.amount || 0), 0);
        const expensesAfterPoint = data.expenses
          .filter(item => item.goalId === goal.id && item.date > end && item.date <= todayKey)
          .reduce((sum, item) => sum + Number(item.amount || 0), 0);
        const currentGoalBalance = Math.max(0, Number(goal.current || 0) - Number(goal.used_amount || 0));
        return total + Math.max(0, currentGoalBalance - transactionsAfterPoint + expensesAfterPoint);
      }, 0) : 0;
      return investmentValue + savingsValue;
    };
    return portfolioPeriodPoints(portfolioPeriod, now).map(point => {
      const actual = point.dateKey > todayKey
        ? null
        : point.dateKey === todayKey
          ? currentPortfolioValue
          : valueAt(point.dateKey);
      const expected = portfolioExpectedValue({
        period: portfolioPeriod,
        pointDateKey: point.dateKey,
        today: now,
        actualToday: currentPortfolioValue,
        actualAtPoint: actual,
        monthlyContribution: expectedMonthlyAdd,
      });
      return { ...point, month: point.label, actual, expected };
    });
  }, [data.savings, data.savingsTransactions, data.expenses, data.investments, data.investmentTransactions, todayKey, expectedMonthlyAdd, portfolioPeriod]);

  // December expected stays the headline figure in every filter.
  const expectedDecember = useMemo(() => {
    const currentPortfolioValue = currentSavingsInGoals(data.savings, data.expenses) + currentInvestmentsValue(data.investments);
    return portfolioExpectedValue({
      period: 'year',
      pointDateKey: `${year}-12-31`,
      today: now,
      actualToday: currentPortfolioValue,
      actualAtPoint: null,
      monthlyContribution: expectedMonthlyAdd,
    }) ?? currentPortfolioValue;
  }, [data.savings, data.expenses, data.investments, year, todayKey, expectedMonthlyAdd]);

  const actualValue = [...portfolioData].reverse().find(item => item.actual != null)?.actual ?? 0;
  const reachedPercent = expectedDecember > 0 ? Math.min(100, Math.max(0, Math.round((actualValue / expectedDecember) * 100))) : 0;
  const monthlyContribution = expectedMonthlyAdd;
  const trackBadge = actualValue <= 0 && monthlyContribution <= 0
    ? { label: '● Add records', className: 'bg-muted text-muted-foreground' }
    : monthlyContribution > 0
      ? { label: '▲ On track', className: 'bg-green-100 text-green-800 dark:bg-green-500/15 dark:text-green-300' }
      : monthlyContribution < 0
        ? { label: '▼ Needs attention', className: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300' }
        : { label: '● Steady', className: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300' };

  useEffect(() => {
    const node = chartRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') { setChartInView(true); return; }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setChartInView(true);
        setChartRun(run => run + 1);
      } else {
        setChartInView(false);
      }
    }, { threshold: 0.35 });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const recordTips = useMemo(() => {
    const income = incomeProjection.totalIncome;
    const expenses = incomeProjection.totalExpenses;
    const suggestions: RecordTip[] = [];
    if (income > 0 || expenses > 0) {
      if (expenses > income) suggestions.push({ kind: 'expenses_over_income', amount: expenses - income });
      else if (income > expenses) suggestions.push({ kind: 'income_surplus', amount: income - expenses });
      else suggestions.push({ kind: 'cash_flow_missing' });
    }
    const incompleteGoal = data.savings.find(goal => Number(goal.target || 0) > Number(goal.current || 0));
    if (incompleteGoal) suggestions.push({ kind: 'savings_goal', name: incompleteGoal.name, saved: Number(incompleteGoal.current || 0), target: Number(incompleteGoal.target || 0) });
    if (data.investments.length || data.savings.length) {
      const savings = currentSavingsInGoals(data.savings, data.expenses);
      const investments = currentInvestmentsValue(data.investments);
      suggestions.push({ kind: 'portfolio', savings, investments });
    }
    if (expectedMonthlyAdd > 0) {
      suggestions.push({ kind: 'expected_contribution', amount: expectedMonthlyAdd });
    }
    if (!suggestions.length) suggestions.push({ kind: 'no_records' });
    return suggestions.slice(0, 3);
  }, [incomeProjection, expectedMonthlyAdd, data.savings, data.investments, data.expenses]);

  const translateRecordTip = (tip: RecordTip) =>
    (copy.tips[tip.kind] as (value: RecordTip) => string)(tip);

  const tipTitle = (tip: RecordTip) => {
    const titles: Record<Language, Record<RecordTip['kind'], string>> = {
      en: { income_surplus: '💚 Good surplus', expenses_over_income: '⚠️ Watch spending', cash_flow_missing: '➕ Add income', savings_goal: '🎯 Goal progress', portfolio: '📈 Your portfolio', expected_contribution: '🌱 Monthly growth', no_records: '✨ Start tracking' },
      hi: { income_surplus: '💚 अच्छी बचत', expenses_over_income: '⚠️ खर्च पर ध्यान दें', cash_flow_missing: '➕ आय जोड़ें', savings_goal: '🎯 लक्ष्य प्रगति', portfolio: '📈 आपका पोर्टफोलियो', expected_contribution: '🌱 मासिक वृद्धि', no_records: '✨ रिकॉर्ड शुरू करें' },
      ta: { income_surplus: '💚 நல்ல மீதி', expenses_over_income: '⚠️ செலவைக் கவனியுங்கள்', cash_flow_missing: '➕ வருமானம் சேர்க்கவும்', savings_goal: '🎯 இலக்கு முன்னேற்றம்', portfolio: '📈 உங்கள் போர்ட்ஃபோலியோ', expected_contribution: '🌱 மாத வளர்ச்சி', no_records: '✨ பதிவு தொடங்குங்கள்' },
      te: { income_surplus: '💚 మంచి మిగులు', expenses_over_income: '⚠️ ఖర్చు గమనించండి', cash_flow_missing: '➕ ఆదాయం జోడించండి', savings_goal: '🎯 లక్ష్య పురోగతి', portfolio: '📈 మీ పోర్ట్‌ఫోలియో', expected_contribution: '🌱 నెలవారీ వృద్ధి', no_records: '✨ నమోదు ప్రారంభించండి' },
    };
    return tip.kind === 'savings_goal' ? `🎯 ${tip.name}` : titles[language][tip.kind];
  };
  const tipBorder = ['border-l-green-500', 'border-l-[#d4af37]', 'border-l-sky-500'];


  return <Card className="overflow-hidden rounded-[24px] border border-[#e3e8e3] bg-[radial-gradient(circle_at_top_right,rgba(212,175,55,0.28),transparent_45%),linear-gradient(145deg,#ffffff,#f4f7f4)] shadow-[0_18px_40px_rgba(0,0,0,0.14)] dark:border-[rgba(212,175,55,0.5)] dark:bg-[radial-gradient(circle_at_top_right,rgba(212,175,55,0.30),transparent_45%),linear-gradient(145deg,#171717,#050505)] dark:shadow-[0_18px_40px_rgba(0,0,0,0.5)]">
    <CardContent className="p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-[0.25em] text-[#b8860b] dark:text-[#d4af37]">Portfolio</p>
          <h2 className="mt-0.5 text-[20px] font-black text-foreground">Savings + Investments</h2>
        </div>
        <span className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold ${trackBadge.className}`}>{trackBadge.label}</span>
      </div>
      <p className="mt-3 text-[34px] font-black leading-none text-foreground">{formatCurrency(actualValue)}</p>
      <p className="mt-2 text-xs text-muted-foreground">Expected by Dec {year}: {formatCurrency(expectedDecember)} · {reachedPercent}% reached</p>
      <div className="mt-3 h-3 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={reachedPercent} aria-valuemin={0} aria-valuemax={100} aria-label="Portfolio progress to expected December value">
        <div className="h-full rounded-full bg-gradient-to-r from-green-600 to-[#f5d76e] transition-[width] duration-1000 ease-out" style={{ width: chartInView ? `${reachedPercent}%` : '0%' }} />
      </div>
      <div className="mt-3 grid grid-cols-4 gap-1 rounded-full bg-muted/60 p-1" role="group" aria-label="Portfolio period">
        {([
          { value: 'month', label: 'This month' },
          { value: '3m', label: '3M' },
          { value: '6m', label: '6M' },
          { value: 'year', label: 'This year' },
        ] as Array<{ value: PortfolioPeriod; label: string }>).map(option => (
          <button
            key={option.value}
            type="button"
            aria-pressed={portfolioPeriod === option.value}
            onClick={() => setPortfolioPeriod(option.value)}
            className={`h-9 rounded-full text-[11px] font-bold transition sm:text-xs ${portfolioPeriod === option.value ? 'bg-gradient-to-r from-green-700 to-green-600 text-white shadow ring-1 ring-[#d4af37]/70' : 'text-muted-foreground hover:text-foreground'}`}
          >
            {option.label}
          </button>
        ))}
      </div>
      <p className="mt-1.5 text-center text-[11px] font-semibold text-muted-foreground">{portfolioPeriodLabel(portfolioPeriod, now)}</p>
      <div ref={chartRef} className="mt-1 h-44 min-w-0" role="img" aria-label={`Portfolio ${portfolioPeriodLabel(portfolioPeriod, now)}, actual ${formatCurrency(actualValue)}, expected by December ${formatCurrency(expectedDecember)}`}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart key={`${chartRun}-${portfolioPeriod}`} data={portfolioData} margin={{ top: 10, right: 16, left: 24, bottom: 0 }}>
            <defs>
              <linearGradient id="portfolioActualFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#22c55e" stopOpacity={0.35} />
                <stop offset="100%" stopColor="#22c55e" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="hsl(var(--border))" strokeOpacity={0.35} vertical={false} />
            <XAxis dataKey="month" interval={0} minTickGap={0} axisLine={false} tickLine={false} tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: portfolioPeriod === 'year' ? 9.5 : 11 }} />
            <Tooltip
              allowEscapeViewBox={{ x: false, y: false }}
              wrapperStyle={{ maxWidth: 'calc(100% - 8px)' }}
              contentStyle={{ maxWidth: 180, padding: '8px 10px', whiteSpace: 'normal', overflowWrap: 'anywhere', background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 10, fontSize: 12 }}
              labelStyle={{ marginBottom: 4, fontWeight: 600 }}
              labelFormatter={(_label, payload) => payload?.[0]?.payload?.tooltipLabel ?? _label}
              formatter={(value, name) => [value == null ? 'No data' : formatCurrency(Number(value)), name === 'actual' ? 'Actual' : 'Expected']}
            />
            <Area type="monotone" dataKey="actual" name="actual" stroke="#16a34a" strokeWidth={3.5} fill="url(#portfolioActualFill)" connectNulls={false} dot={portfolioPeriod === 'year' ? false : { r: 3, fill: '#16a34a', strokeWidth: 0 }} activeDot={{ r: 6 }} isAnimationActive={chartInView} animationDuration={1200} animationEasing="ease-out" />
            <Line type="monotone" dataKey="expected" name="expected" stroke="#d4af37" strokeWidth={2.5} strokeDasharray="6 6" connectNulls={false} dot={portfolioPeriod === 'year' ? false : { r: 3, fill: '#d4af37', strokeWidth: 0 }} activeDot={{ r: 5 }} isAnimationActive={chartInView} animationDuration={1200} animationEasing="ease-out" />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-green-50 px-3.5 py-2.5 text-xs dark:bg-white/5">
        <span>🟢 Actual <strong>{formatCurrency(actualValue)}</strong></span>
        <span>🟡 Expected {portfolioPeriod === 'year' ? 'Dec' : portfolioData[portfolioData.length - 1]?.tooltipLabel.replace(/\s\d{4}$/, '')} <strong>{formatCurrency(portfolioData[portfolioData.length - 1]?.expected ?? expectedDecember)}</strong></span>
      </div>
      {monthlyContribution !== 0
        ? <p className="mt-2 text-center text-[11px] text-muted-foreground">Expected adds about {formatCurrency(monthlyContribution)}/month — average savings + investments you added in months you added (last 3 months), not market growth (0% return assumed).</p>
        : actualValue > 0 && <p className="mt-2 text-center text-[11px] text-muted-foreground">Add savings or investments to see expected growth.</p>}
      <div className="mt-5 border-t border-border/70 pt-4">
        <p className="text-[11px] font-extrabold uppercase tracking-[0.25em] text-[#b8860b] dark:text-[#d4af37]">Smart Tips</p>
        <h3 className="mt-0.5 flex items-center gap-2 text-[20px] font-black text-foreground"><Lightbulb className="h-5 w-5 text-[#b8860b] dark:text-[#d4af37]" /> For you</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">{copy.tipsTitle}</p>
        <div className="mt-3 space-y-2.5">
          {recordTips.slice(0, 3).map((tip, index) => {
            const expanded = expandedTip === index;
            return (
              <button key={index} type="button" onClick={() => setExpandedTip(expanded ? null : index)} aria-expanded={expanded} className={`w-full rounded-2xl border border-border/60 border-l-4 ${tipBorder[index % 3]} bg-white/70 px-3.5 py-3 text-left shadow-sm transition hover:bg-white dark:bg-white/5 dark:hover:bg-white/10`}>
                <span className="flex items-start justify-between gap-3">
                  <span className="text-sm font-bold text-foreground">{tipTitle(tip)}</span>
                  <ChevronDown className={`mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform ${expanded ? 'rotate-180' : ''}`} />
                </span>
                <span className={`mt-0.5 block text-[13px] leading-relaxed text-muted-foreground ${expanded ? '' : 'line-clamp-2'}`}>{translateRecordTip(tip)}</span>
                <span className="mt-1.5 block text-xs font-bold text-green-700 dark:text-green-300">{expanded ? 'Show less' : 'Read more'}</span>
              </button>
            );
          })}
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-muted/50 px-3.5 py-2.5">
          <p className="text-[11px] text-muted-foreground">{copy.averageIncome} {formatCurrency(incomeProjection.totalIncome / incomeProjection.activeMonths)} · {incomeProjection.activeMonths} mo. {copy.averageSurplus} {formatCurrency(incomeProjection.averageMonthlySurplus)} · {incomeProjection.activeMonths} mo.</p>
          <div className="flex items-center gap-2">
            <label htmlFor="finance-tip-language" className="text-xs font-medium text-muted-foreground">{copy.translate}</label>
            <Select value={language} onValueChange={value => setLanguage(value as Language)}>
              <SelectTrigger id="finance-tip-language" className="h-9 w-32"><SelectValue /></SelectTrigger>
              <SelectContent>{languages.map(option => <SelectItem key={option.code} value={option.code}>{option.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </div>
      </div>
    </CardContent>
  </Card>;
};
