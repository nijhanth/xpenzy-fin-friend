import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/AuthContext';
import {
  CATEGORY_ICONS, CATEGORY_TAXONOMY, categoryValue, resolveCategory,
  type CategoryMain, type CategorySelection,
} from '@/lib/categoryTaxonomy';
import { categoryEmoji, fluentEmojiFastUrl, fluentEmojiUrl, preloadCategoryIcons } from '@/lib/categoryEmoji';

const ICON_CHOICES = ['Home','ShoppingBasket','Utensils','Car','ShoppingBag','HeartPulse','GraduationCap','Baby','Users','PawPrint','Clapperboard','Plane','Gift','Briefcase','Smartphone','Landmark','ShieldCheck','ReceiptText','Sprout','Wrench','Sparkles','CircleEllipsis'];
const COLOR_CHOICES = ['#059669','#0284c7','#db2777','#f59e0b','#7c3aed','#dc2626','#0f766e','#64748b'];

/**
 * Real image-type 3D category icon (Fluent Emoji 3D PNG, lazy-loaded),
 * matching the approved preview: object image on a soft tinted tile.
 * Main and subcategories both get the real image; if it cannot load
 * (offline), the matching emoji glyph shows instead — never a flat tile.
 */
export const CategoryIcon = React.memo(function CategoryIcon({ icon, color, className = 'h-10 w-10', label }: { icon: string; color: string; className?: string; variant?: 'main' | 'sub'; label?: string }) {
  const emoji = categoryEmoji(icon, label);
  // 0 = fast 96px WebP, 1 = original PNG fallback, 2 = glyph only (offline).
  const [stage, setStage] = useState(0);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => { setStage(0); setLoaded(false); }, [emoji.name]);
  return (
    <span
      className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-[28%] ${className}`}
      style={{
        background: `linear-gradient(145deg, ${color}2e, ${color}14)`,
        boxShadow: `inset 0 1px 0 rgba(255,255,255,.6), inset 0 0 0 1px ${color}26, 0 4px 10px -4px ${color}66`,
      }}
      aria-hidden
    >
      {/* Glyph shows instantly underneath; the 3D image fades in over it,
          so the tile is never blank/buffering while the image loads. */}
      <span className="absolute leading-none" style={{ fontSize: `${Math.round((Number(className.match(/h-(\d+)/)?.[1] || 10) * 4) * 0.55)}px` }}>{emoji.glyph}</span>
      {stage < 2 && (
        <img
          src={stage === 0 ? fluentEmojiFastUrl(emoji.name) : fluentEmojiUrl(emoji.name)}
          alt=""
          loading="eager"
          decoding="async"
          draggable={false}
          onLoad={() => setLoaded(true)}
          onError={() => { setLoaded(false); setStage((s) => s + 1); }}
          className={`relative h-[86%] w-[86%] object-contain drop-shadow-[0_2px_2px_rgba(0,0,0,.25)] transition-opacity duration-150 ${loaded ? 'opacity-100' : 'opacity-0'}`}
        />
      )}
    </span>
  );
});
interface Props {
  value?: string;
  subcategory?: string;
  onChange: (selection: CategorySelection) => void;
  recentValues?: Array<string | null | undefined>;
  placeholder?: string;
}

export const CategoryPicker: React.FC<Props> = ({ value, subcategory, onChange, placeholder = 'Select category' }) => {
  const { user } = useAuth();
  const storageKey = `xpenzy-custom-categories:${user?.id || 'guest'}`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [custom, setCustom] = useState<CategoryMain[]>([]);
  const [expandedMain, setExpandedMain] = useState('');
  const [pending, setPending] = useState<CategorySelection | null>(null);
  const [creating, setCreating] = useState<'sub' | 'main' | null>(null);
  const [editingCustom, setEditingCustom] = useState<CategorySelection | null>(null);
  const [customName, setCustomName] = useState(query);
  const [customIcon, setCustomIcon] = useState('Sparkles');
  const [customColor, setCustomColor] = useState(COLOR_CHOICES[0]);
  const searchRef = useRef<HTMLInputElement>(null);
  const customNameRef = useRef<HTMLInputElement>(null);
  // Never auto-open the phone keypad. Search/custom fields focus only when tapped.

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
  const headerSelection = open && pending ? pending : selected;
  const activeMain = all.find((main) => main.name === expandedMain) || all.find((main) => main.name === pending?.main) || all.find((main) => main.name === selected?.main) || all[0];

  const results = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!q) return [];
    const compact = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, '');
    const tokens = q.split(' ').filter(Boolean);
    const scored = all.flatMap((main) => main.subs.map((sub) => {
      const subName = sub.name.toLowerCase();
      const mainName = main.name.toLowerCase();
      // Rank by subcategory match first. A main-category name match
      // alone ("groceries" inside "Food & Groceries") must not list
      // every subcategory of that main when a subcategory matches.
      let score = -1;
      if (subName === q) score = 0;
      else if (subName.startsWith(q)) score = 1;
      else if (subName.includes(q) || compact(subName).includes(compact(q))) score = 2;
      else if (tokens.every((t) => subName.includes(t))) score = 3;
      else if (mainName === q || mainName.includes(q) || tokens.every((t) => `${mainName} ${subName}`.includes(t))) score = 4;
      return {
        main: main.name, sub: sub.name, value: categoryValue(main.name, sub.name),
        icon: sub.icon, color: sub.color, custom: !!(main.custom || sub.custom), score,
      };
    })).filter((item) => item.score >= 0);
    const hasSubMatch = scored.some((item) => item.score <= 3);
    return scored
      .filter((item) => !hasSubMatch || item.score <= 3)
      .sort((a, b) => a.score - b.score || Number(b.custom) - Number(a.custom) || a.sub.localeCompare(b.sub))
      .slice(0, 40);
  }, [query, all]);

  // Exact subcategory already exists -> no "Create custom" for same name.
  const exactExists = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/\s+/g, ' ');
    return !!q && all.some((main) => main.subs.some((sub) => sub.name.toLowerCase() === q));
  }, [query, all]);

  // User's own custom categories, pinned at the top when picker opens.
  const customSelections = useMemo<CategorySelection[]>(() => custom.flatMap((main) =>
    main.subs.map((sub) => ({
      main: main.name, sub: sub.name, value: categoryValue(main.name, sub.name),
      icon: sub.icon, color: sub.color, custom: true,
    }))), [custom]);

  const choose = (selection: CategorySelection) => {
    setPending(selection);
    setExpandedMain(selection.main);
    setCreating(null);
    // Update the parent form preview immediately; Done only closes.
    onChange(selection);
  };
  const done = () => {
    if (!pending) return;
    (document.activeElement as HTMLElement | null)?.blur();
    onChange(pending);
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
    setQuery('');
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
    setExpandedMain(item.main);
    setCreating(item.sub === 'General' ? 'main' : 'sub');
    setCustomName(item.sub === 'General' ? item.main : item.sub);
    setCustomIcon(item.icon);
    setCustomColor(item.color);
  };

  const row = (item: CategorySelection, showPath = false) => (
    <div key={item.value} className={`flex min-h-[52px] w-full min-w-0 items-center rounded-xl ${pending?.value === item.value ? 'bg-primary/10 ring-1 ring-primary' : 'hover:bg-muted'}`}>
      <button type="button" onClick={() => choose(item)} className="flex min-h-[52px] min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <CategoryIcon icon={item.icon} color={item.color} variant="sub" label={item.value} className="h-10 w-10" />
        <span className="min-w-0 flex-1"><span className="block break-words text-sm font-semibold leading-snug">{showPath ? `${item.main} > ${item.sub}` : item.sub}</span>{!showPath && <span className="block break-words text-xs text-muted-foreground">{item.main}</span>}</span>
        {pending?.value === item.value && <Check className="h-5 w-5 shrink-0 text-primary" />}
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
      <button type="button" aria-expanded={open} onPointerDown={() => preloadCategoryIcons()} onClick={() => { const nextOpen = !open; if (nextOpen) { (document.activeElement as HTMLElement | null)?.blur(); setPending(selected); setExpandedMain(selected?.main || ''); setQuery(''); setCreating(null); } else if (pending) { onChange(pending); setQuery(''); setCreating(null); } setOpen(nextOpen); }} className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-input bg-background px-3 py-2 text-left shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {headerSelection ? <CategoryIcon icon={headerSelection.icon} color={headerSelection.color} label={headerSelection.value} /> : <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-muted text-muted-foreground"><Search className="h-5 w-5" /></span>}
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-sm font-semibold ${headerSelection ? '' : 'text-muted-foreground'}`}>{headerSelection?.sub || placeholder}</span>
          {headerSelection && <span className="block truncate text-xs text-muted-foreground">{headerSelection.main}</span>}
        </span>
        <ChevronDown className={`h-5 w-5 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="mt-2 overflow-hidden rounded-2xl border bg-background shadow-lg">
          <div className="sticky top-0 z-10 border-b bg-background p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input ref={searchRef} type="text" autoComplete="off" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === " ") e.stopPropagation(); }} placeholder="Search rent, milk, petrol…" className="h-11 pl-9 pr-10" />
              {query && <button type="button" aria-label="Clear search" onClick={() => setQuery('')} className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full"><X className="h-4 w-4" /></button>}
            </div>
            {query.trim() && !exactExists && (
              <Button type="button" variant="outline" className="mt-2 h-11 w-full whitespace-normal break-words" onClick={() => { setExpandedMain(activeMain.name); setCreating('sub'); setCustomName(query.trim().replace(/\s+/g, ' ')); }}>
                <Plus className="mr-1 h-4 w-4 shrink-0" /><span className="whitespace-pre-wrap">Create custom “{query.trim().replace(/\s+/g, ' ')}” in {activeMain.name}</span>
              </Button>
            )}
          </div>

          <div className="max-h-[min(42dvh,380px)] overflow-x-hidden overflow-y-auto overscroll-contain p-2">
            {query.trim() ? (
              results.length ? results.map((item) => row(item, true)) : <p className="px-2 py-5 text-center text-sm text-muted-foreground">No category found. Use Create custom above.</p>
            ) : (
              <div className="space-y-2">
                {customSelections.length > 0 && (
                  <section className="overflow-hidden rounded-2xl border border-primary/40 bg-primary/5 px-2 py-2">
                    <p className="px-1 pb-1 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Your custom categories</p>
                    {customSelections.map((item) => row(item, true))}
                  </section>
                )}
                {all.map((main) => {
                  const expanded = expandedMain === main.name;
                  return (
                    <section key={main.name} style={expanded ? undefined : { contentVisibility: 'auto', containIntrinsicSize: 'auto 64px' }} className={`overflow-hidden rounded-2xl border ${expanded ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'border-border bg-background'}`}>
                      <button type="button" aria-expanded={expanded} onClick={() => { if (!expanded) preloadCategoryIcons(main.subs.map((sub) => categoryEmoji(sub.icon, `${main.name} › ${sub.name}`).name)); setExpandedMain(expanded ? '' : main.name); }} className="flex min-h-[60px] w-full min-w-0 items-center gap-3 px-3 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        <CategoryIcon icon={main.icon} color={main.color} label={main.name} className="h-12 w-12" />
                        <span className="min-w-0 flex-1">
                          <span className="block break-words text-sm font-bold leading-snug">{main.name}</span>
                          <span className="block text-xs text-muted-foreground">{main.subs.length} subcategories</span>
                        </span>
                        <ChevronRight className={`h-5 w-5 shrink-0 transition-transform ${expanded ? 'rotate-90 text-primary' : 'text-muted-foreground'}`} />
                      </button>
                      {expanded && (
                        <div className="border-t border-primary/20 bg-background/80 px-2 py-2">
                          <div className="ml-3 border-l-2 border-primary/25 pl-2">
                            {main.subs.map((sub) => row({ main: main.name, sub: sub.name, value: categoryValue(main.name, sub.name), icon: sub.icon, color: sub.color, custom: !!(main.custom || sub.custom) }))}
                          </div>
                          <Button type="button" variant="outline" className="mt-2 h-12 w-full whitespace-normal break-words" onClick={() => { setCreating('sub'); setCustomName(''); }}>
                            <Plus className="mr-1 h-4 w-4 shrink-0" /><span>Create custom in {main.name}</span>
                          </Button>
                        </div>
                      )}
                    </section>
                  );
                })}
                <Button type="button" variant="ghost" className="h-12 w-full whitespace-normal" onClick={() => { setCreating('main'); setCustomName(''); }}>
                  <Plus className="mr-1 h-4 w-4" />Create custom main category
                </Button>
              </div>
            )}
          </div>

          <div className="sticky bottom-0 border-t bg-background p-2">
            {!creating ? (
              <div className="flex min-w-0 items-center gap-2">
                <div className="min-w-0 flex-1 px-1">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Selected</p>
                  <p className="break-words text-sm font-semibold leading-snug">{pending ? `${pending.main} > ${pending.sub}` : 'Open a main category and select a subcategory'}</p>
                </div>
                <Button type="button" className="h-12 shrink-0 px-6" disabled={!pending} onClick={done}>Done</Button>
              </div>
            ) : (
              <div className="space-y-2">
                <Input ref={customNameRef} type="text" autoComplete="off" value={customName} onChange={(e) => setCustomName(e.target.value)} onKeyDown={(e) => { if (e.key === " ") e.stopPropagation(); }} placeholder={creating === 'main' ? 'Main category name' : `Subcategory in ${activeMain.name}`} className="h-11" />
                {customName.trim() && <div className="flex items-center gap-2 rounded-xl bg-muted/50 px-2 py-1.5"><CategoryIcon icon={customIcon} color={customColor} variant="sub" label={customName.trim()} className="h-9 w-9" /><span className="text-xs text-muted-foreground">Auto icon for “{customName.trim()}” — or pick below</span></div>}
                <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-8" aria-label="Choose icon">
                  {ICON_CHOICES.map((icon) => <button key={icon} type="button" aria-label={`Icon ${icon}`} aria-pressed={customIcon === icon} onClick={() => setCustomIcon(icon)} className={`flex h-11 w-full shrink-0 items-center justify-center rounded-xl ${customIcon === icon ? 'ring-2 ring-primary' : ''}`}><CategoryIcon icon={icon} color={customColor} variant="sub" className="h-9 w-9" /></button>)}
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
