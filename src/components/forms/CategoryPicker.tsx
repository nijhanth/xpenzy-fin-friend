import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/AuthContext';
import {
  CATEGORY_ICONS, CATEGORY_TAXONOMY, COMMON_CATEGORY_VALUES, categoryValue, resolveCategory,
  type CategoryMain, type CategorySelection,
} from '@/lib/categoryTaxonomy';

const ICON_CHOICES = ['Home','ShoppingBasket','Utensils','Car','ShoppingBag','HeartPulse','GraduationCap','Baby','Users','PawPrint','Clapperboard','Plane','Gift','Briefcase','Smartphone','Landmark','ShieldCheck','ReceiptText','Sprout','Wrench','Sparkles','CircleEllipsis'];
const COLOR_CHOICES = ['#059669','#0284c7','#db2777','#f59e0b','#7c3aed','#dc2626','#0f766e','#64748b'];

export function CategoryIcon({ icon, color, className = 'h-10 w-10' }: { icon: string; color: string; className?: string }) {
  const Icon = CATEGORY_ICONS[icon] || CATEGORY_ICONS.CircleEllipsis;
  return <span className={`flex shrink-0 items-center justify-center rounded-xl ${className}`} style={{ backgroundColor: `${color}1f`, color }} aria-hidden><Icon className="h-5 w-5" /></span>;
}

interface Props {
  value?: string;
  subcategory?: string;
  onChange: (selection: CategorySelection) => void;
  recentValues?: Array<string | null | undefined>;
  placeholder?: string;
}

export const CategoryPicker: React.FC<Props> = ({ value, subcategory, onChange, recentValues = [], placeholder = 'Select category' }) => {
  const { user } = useAuth();
  const storageKey = `xpenzy-custom-categories:${user?.id || 'guest'}`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [custom, setCustom] = useState<CategoryMain[]>([]);
  const [selectedMain, setSelectedMain] = useState('');
  const [creating, setCreating] = useState<'sub' | 'main' | null>(null);
  const [editingCustom, setEditingCustom] = useState<CategorySelection | null>(null);
  const [customName, setCustomName] = useState(query);
  const [customIcon, setCustomIcon] = useState('Sparkles');
  const [customColor, setCustomColor] = useState(COLOR_CHOICES[0]);
  const searchRef = useRef<HTMLInputElement>(null);
  const customNameRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open && !creating) searchRef.current?.focus(); }, [open, creating]);
  useEffect(() => { if (creating) customNameRef.current?.focus(); }, [creating]);

  useEffect(() => {
    try { setCustom(JSON.parse(localStorage.getItem(storageKey) || '[]')); } catch { setCustom([]); }
  }, [storageKey]);

  const all = useMemo(() => {
    const merged = CATEGORY_TAXONOMY.map((main) => {
      const extra = custom.find((item) => item.name.toLowerCase() === main.name.toLowerCase());
      return extra ? { ...main, subs: [...main.subs, ...extra.subs.filter((s) => !main.subs.some((x) => x.name.toLowerCase() === s.name.toLowerCase()))] } : main;
    });
    return [...merged, ...custom.filter((item) => !CATEGORY_TAXONOMY.some((m) => m.name.toLowerCase() === item.name.toLowerCase()))];
  }, [custom]);

  const selected = value ? resolveCategory(value, subcategory, custom) : null;
  const activeMain = all.find((main) => main.name === selectedMain) || all.find((main) => main.name === selected?.main) || all[0];

  const recent = useMemo(() => {
    const seen = new Set<string>();
    return [...recentValues, ...COMMON_CATEGORY_VALUES]
      .map((item) => item ? resolveCategory(item, undefined, custom) : null)
      .filter((item): item is CategorySelection => !!item && !seen.has(item.value) && !!seen.add(item.value))
      .slice(0, 8);
  }, [recentValues, custom]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return all.flatMap((main) => main.subs
      .filter((sub) => `${main.name} ${sub.name}`.toLowerCase().includes(q))
      .map((sub) => ({ main: main.name, sub: sub.name, value: categoryValue(main.name, sub.name), icon: sub.icon, color: sub.color, custom: !!(main.custom || sub.custom) })))
      .slice(0, 40);
  }, [query, all]);

  const choose = (selection: CategorySelection) => {
    onChange(selection);
    setSelectedMain(selection.main);
    setOpen(false);
    setQuery('');
    setCreating(null);
  };

  const saveCustom = () => {
    const name = customName.trim();
    if (!name) return;
    let next = [...custom];
    if (editingCustom) {
      // Rename/merge: old picker entry is replaced, not duplicated.
      // Existing records keep their saved name and still resolve.
      next = next.map((main) => {
        if (main.name.toLowerCase() !== editingCustom.main.toLowerCase()) return main;
        if (main.custom && editingCustom.sub === 'General') return null;
        return { ...main, subs: main.subs.filter((s) => s.name.toLowerCase() !== editingCustom.sub.toLowerCase()) };
      }).filter((main): main is CategoryMain => !!main && (main.custom || main.subs.length > 0));
    }
    let selection: CategorySelection;
    if (creating === 'main') {
      const main: CategoryMain = { name, icon: customIcon, color: customColor, custom: true, subs: [{ name: 'General', icon: customIcon, color: customColor, custom: true }] };
      next = [...next.filter((item) => item.name.toLowerCase() !== name.toLowerCase()), main];
      selection = { main: name, sub: 'General', value: categoryValue(name, 'General'), icon: customIcon, color: customColor, custom: true };
    } else {
      const mainName = activeMain.name;
      const existing = next.find((item) => item.name.toLowerCase() === mainName.toLowerCase());
      const sub = { name, icon: customIcon, color: customColor, custom: true };
      if (existing) {
        next = next.map((item) => item === existing ? { ...item, subs: [...item.subs.filter((s) => s.name.toLowerCase() !== name.toLowerCase()), sub] } : item);
      } else {
        next = [...next, { name: mainName, icon: activeMain.icon, color: activeMain.color, subs: [sub] }];
      }
      selection = { main: mainName, sub: name, value: categoryValue(mainName, name), icon: customIcon, color: customColor, custom: true };
    }
    setCustom(next); setEditingCustom(null);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* selection still saves in record */ }
    choose(selection);
  };

  const persistCustom = (next: CategoryMain[]) => {
    setCustom(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* ignore */ }
  };
  const deleteCustom = (item: CategorySelection) => {
    if (!window.confirm(`Delete custom category “${item.sub}”? Existing budgets and expenses using it will stay; only the picker shortcut is removed.`)) return;
    const next = custom.map((main) => {
      if (main.name.toLowerCase() !== item.main.toLowerCase()) return main;
      if (main.custom && item.sub === 'General') return null;
      return { ...main, subs: main.subs.filter((sub) => sub.name.toLowerCase() !== item.sub.toLowerCase()) };
    }).filter((main): main is CategoryMain => !!main && (main.custom || main.subs.length > 0));
    persistCustom(next);
  };
  const editCustom = (item: CategorySelection) => {
    setEditingCustom(item);
    setSelectedMain(item.main);
    setCreating(item.sub === 'General' ? 'main' : 'sub');
    setCustomName(item.sub === 'General' ? item.main : item.sub);
    setCustomIcon(item.icon);
    setCustomColor(item.color);
  };

  const row = (item: CategorySelection) => (
    <div key={item.value} className="flex min-h-12 w-full min-w-0 items-center rounded-xl hover:bg-muted">
      <button type="button" onClick={() => choose(item)} className="flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <CategoryIcon icon={item.icon} color={item.color} />
        <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{item.sub}</span><span className="block truncate text-xs text-muted-foreground">{item.main}</span></span>
        {selected?.value === item.value && <Check className="h-5 w-5 shrink-0 text-primary" />}
      </button>
      {item.custom && (
        <>
          <button type="button" aria-label={`Edit custom category ${item.sub}`} title="Edit icon/colour" onClick={() => editCustom(item)} className="flex h-10 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-background"><Pencil className="h-4 w-4" /></button>
          <button type="button" aria-label={`Delete custom category ${item.sub}`} title="Delete custom category" onClick={() => deleteCustom(item)} className="mr-1 flex h-10 w-9 shrink-0 items-center justify-center rounded-full text-destructive hover:bg-background"><Trash2 className="h-4 w-4" /></button>
        </>
      )}
    </div>
  );

  return (
    <div className="w-full min-w-0">
      <button type="button" aria-expanded={open} onClick={() => { setOpen(!open); if (selected) setSelectedMain(selected.main); }} className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-input bg-background px-3 py-2 text-left shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {selected ? <CategoryIcon icon={selected.icon} color={selected.color} /> : <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-muted text-muted-foreground"><Search className="h-5 w-5" /></span>}
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-sm font-semibold ${selected ? '' : 'text-muted-foreground'}`}>{selected?.sub || placeholder}</span>
          {selected && <span className="block truncate text-xs text-muted-foreground">{selected.main}</span>}
        </span>
        <ChevronDown className={`h-5 w-5 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="mt-2 overflow-hidden rounded-2xl border bg-background shadow-lg">
          <div className="sticky top-0 z-10 border-b bg-background p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === " ") e.stopPropagation(); }} placeholder="Search rent, milk, petrol…" className="h-11 pl-9 pr-10" />
              {query && <button type="button" aria-label="Clear search" onClick={() => setQuery('')} className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full"><X className="h-4 w-4" /></button>}
            </div>
          </div>

          <div className="max-h-[min(52dvh,430px)] overflow-y-auto overscroll-contain p-2">
            {query.trim() ? (
              results.length ? results.map(row) : <p className="px-2 py-5 text-center text-sm text-muted-foreground">No category found</p>
            ) : (
              <>
                <p className="px-2 pb-1 pt-1 text-xs font-bold uppercase tracking-wide text-muted-foreground">Recent & common</p>
                <div className="grid grid-cols-1 sm:grid-cols-2">{recent.map(row)}</div>
                <p className="px-2 pb-2 pt-4 text-xs font-bold uppercase tracking-wide text-muted-foreground">Main categories</p>
                <div className="grid grid-cols-3 gap-2">
                  {all.map((main) => (
                    <button key={main.name} type="button" onClick={() => setSelectedMain(main.name)} aria-pressed={activeMain.name === main.name} className={`flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-2xl border px-1 py-2 text-center ${activeMain.name === main.name ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'border-border'}`}>
                      <CategoryIcon icon={main.icon} color={main.color} className="h-9 w-9" />
                      <span className="line-clamp-2 text-[11px] font-semibold leading-tight">{main.name}</span>
                    </button>
                  ))}
                </div>
                <p className="px-2 pb-1 pt-4 text-xs font-bold uppercase tracking-wide text-muted-foreground">{activeMain.name}</p>
                <div>{activeMain.subs.map((sub) => row({ main: activeMain.name, sub: sub.name, value: categoryValue(activeMain.name, sub.name), icon: sub.icon, color: sub.color, custom: !!(activeMain.custom || sub.custom) }))}</div>
              </>
            )}
          </div>

          <div className="border-t bg-background p-2">
            {!creating ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Button type="button" variant="outline" className="h-11 min-w-0 whitespace-normal" onClick={() => { setCreating('sub'); setCustomName(query.trim()); }}>
                  <Plus className="mr-1 h-4 w-4 shrink-0" /><span>Custom in {activeMain.name}</span>
                </Button>
                <Button type="button" variant="outline" className="h-11 whitespace-normal" onClick={() => { setCreating('main'); setCustomName(''); }}>
                  <Plus className="mr-1 h-4 w-4" />Custom main
                </Button>
              </div>
            ) : (
              <div className="space-y-2">
                <Input ref={customNameRef} value={customName} onChange={(e) => setCustomName(e.target.value)} onKeyDown={(e) => { if (e.key === " ") e.stopPropagation(); }} placeholder={creating === 'main' ? 'Main category name' : `Subcategory in ${activeMain.name}`} className="h-11" />
                <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-8" aria-label="Choose icon">
                  {ICON_CHOICES.map((icon) => <button key={icon} type="button" aria-label={`Icon ${icon}`} aria-pressed={customIcon === icon} onClick={() => setCustomIcon(icon)} className={`flex h-11 w-full shrink-0 items-center justify-center rounded-xl ${customIcon === icon ? 'ring-2 ring-primary' : ''}`}><CategoryIcon icon={icon} color={customColor} className="h-9 w-9" /></button>)}
                </div>
                <div className="flex flex-wrap items-center gap-2" aria-label="Choose colour">
                  {COLOR_CHOICES.map((color) => <button key={color} type="button" aria-label={`Colour ${color}`} aria-pressed={customColor === color} onClick={() => setCustomColor(color)} className={`h-8 w-8 rounded-full ${customColor === color ? 'ring-2 ring-foreground ring-offset-2' : ''}`} style={{ backgroundColor: color }} />)}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Button type="button" variant="outline" className="h-11" onClick={() => setCreating(null)}>Cancel</Button>
                  <Button type="button" className="h-11" disabled={!customName.trim()} onClick={saveCustom}>Save category</Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
