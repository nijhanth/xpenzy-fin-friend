import { useState } from 'react';
import { brandIconUrl, findSubscriptionBrand, type SubscriptionBrand } from '@/lib/subscriptionBrands';

export const SubscriptionBrandIcon = ({ brand, title, size = 'md', className = '' }: { brand?: SubscriptionBrand; title?: string; size?: 'xs' | 'sm' | 'md' | 'lg'; className?: string }) => {
  const [failed, setFailed] = useState(false);
  const found = brand || findSubscriptionBrand(title);
  const box = size === 'lg'
    ? 'h-14 w-14 rounded-2xl'
    : size === 'sm'
      ? 'h-9 w-9 rounded-xl'
      : size === 'xs'
        ? 'h-[18px] w-[18px] rounded-[5px]'
        : 'h-12 w-12 rounded-2xl';
  if (!found) return null;
  return (
    <span className={`flex ${className || box} shrink-0 items-center justify-center overflow-hidden bg-white shadow-sm ring-1 ring-black/5`}>
      {failed
        ? <span className={`flex h-full w-full items-center justify-center font-black text-white ${size === 'xs' ? 'text-[10px]' : 'text-lg'}`} style={{ background: found.color }}>{found.name.charAt(0)}</span>
        : <img src={brandIconUrl(found)} alt={`${found.name} icon`} className={`h-full w-full object-contain ${size === 'xs' ? 'p-px' : 'p-1.5'}`} loading="lazy" onError={() => setFailed(true)} />}
    </span>
  );
};
