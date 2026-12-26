import { Star } from 'lucide-react';

/** Gold stars display; pass onChange to make them tappable (thumb-sized). */
export const StarRating = ({
  value,
  onChange,
  size = 'md',
}: {
  value: number;
  onChange?: (rating: number) => void;
  size?: 'sm' | 'md' | 'lg';
}) => {
  const cls = size === 'lg' ? 'h-9 w-9' : size === 'sm' ? 'h-4 w-4' : 'h-6 w-6';
  return (
    <div className="flex items-center gap-1" role={onChange ? 'radiogroup' : undefined}
      aria-label={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((star) => {
        const filled = star <= Math.round(value);
        const icon = (
          <Star
            className={`${cls} transition-all duration-200 ${
              filled
                ? 'fill-amber-400 text-amber-300 drop-shadow-[0_2px_6px_rgba(251,191,36,0.55)]'
                : 'fill-white/10 text-white/35'
            }`}
          />
        );
        return onChange ? (
          <button key={star} type="button" role="radio" aria-checked={value === star}
            aria-label={`${star} star${star > 1 ? 's' : ''}`}
            className="flex h-11 w-11 items-center justify-center rounded-full transition-transform hover:scale-110 hover:bg-amber-300/15 active:scale-90"
            onClick={() => onChange(star)}>
            {icon}
          </button>
        ) : (
          <span key={star}>{icon}</span>
        );
      })}
    </div>
  );
};
