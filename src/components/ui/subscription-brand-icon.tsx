import { useState } from 'react';
import { brandIconUrl, findSubscriptionBrand, type SubscriptionBrand } from '@/lib/subscriptionBrands';

export const SubscriptionBrandIcon = ({ brand, title, size = 'md' }: { brand?: SubscriptionBrand; title?: string; size?: 'sm' | 'md' | 'lg' }) => {
  const [failed, setFailed] = useState(false);
  const found = brand || findSubscriptionBrand(title);
  const box = size === 'lg' ? 'h-14 w-14 rounded-2xl' : size === 'sm' ? 'h-9 w-9 rounded-xl' : 'h-12 w-12 rounded-2xl';
  if (!found) return null;
  return (
    <span className={`flex ${box} shrink-0 items-center justify-center overflow-hidden bg-white shadow-sm ring-1 ring-black/5`}>
      {failed
        ? <span className="flex h-full w-full items-center justify-center text-lg font-black text-white" style={{ background: found.color }}>{found.name.charAt(0)}</span>
        : <img src={brandIconUrl(found)} alt={`${found.name} icon`} className="h-full w-full object-contain p-1.5" loading="lazy" onError={() => setFailed(true)} />}
    </span>
  );
};
