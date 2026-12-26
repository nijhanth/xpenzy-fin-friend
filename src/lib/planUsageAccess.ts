// Effective-limit labelling for "Your usage".
//
// Usage must show the limit that is actually enforced for this
// account: a per-user override first (owner/admin unlimited, or a
// grandfathered higher limit kept from before plan limits), then the
// plan's configured limit. When an override gives this account more
// than its plan normally allows, the row must say so ("Unlimited for
// you") — otherwise an owner on the Free plan record reads
// "Free plan … Unlimited" next to a Free card showing 3 accounts /
// 50,000 AI tokens / ads, which looks like the page disagrees
// with itself. Normal plan limits keep their plain labels.

export interface PlanAssignmentLike {
  is_enabled?: boolean | null;
  is_included?: boolean | null;
  counting_method?: string | null;
  monthly_limit?: number | null;
  record_limit?: number | null;
  is_unlimited?: boolean | null;
}

export interface FeatureOverrideLike {
  is_enabled?: boolean | null;
  monthly_limit?: number | null;
  record_limit?: number | null;
  is_unlimited?: boolean | null;
}

/** True when the override gives this account more than the plan row. */
export const hasExtraAccess = (
  assignment: PlanAssignmentLike | undefined,
  override: FeatureOverrideLike | undefined,
): boolean => {
  if (!override) return false;
  const planIncluded = Boolean(assignment?.is_enabled ?? assignment?.is_included);
  // Paid-only feature switched on for this account (e.g. owner No ads
  // while the plan record is Free).
  if (override.is_enabled && !planIncluded) return true;
  if (!planIncluded) return false;
  // Unlimited for this account where the plan itself is capped.
  if (override.is_unlimited && !assignment?.is_unlimited) return true;
  // Grandfathered higher numeric limit kept from before plan limits.
  const counting = assignment?.counting_method ?? 'none';
  if (counting === 'none' || assignment?.is_unlimited) return false;
  const planLimit = counting === 'monthly' ? assignment?.monthly_limit : assignment?.record_limit;
  const overrideLimit = counting === 'monthly' ? override.monthly_limit : override.record_limit;
  return overrideLimit != null && planLimit != null && overrideLimit > planLimit;
};
