export interface RealEstateDetails {
  propertyType?: string;
  location?: string;
  area?: number;
  areaUnit?: string;
}

const MARKER = '__xpenzy_real_estate__:';

export const AREA_UNIT_TO_SQFT: Record<string, number> = {
  'Sq.ft': 1,
  Cent: 435.6,
  Acre: 43560,
  'Sq.yard': 9,
  Ground: 2400,
  Hectare: 107639.1,
};

export function encodeRealEstateDetails(notes: string, details: RealEstateDetails): string {
  const cleanNotes = stripRealEstateDetails(notes).trim();
  const cleanDetails = Object.fromEntries(
    Object.entries(details).filter(([, value]) => value !== undefined && value !== '' && value !== null),
  );
  if (Object.keys(cleanDetails).length === 0) return cleanNotes;
  return [cleanNotes, `${MARKER}${JSON.stringify(cleanDetails)}`].filter(Boolean).join('\n');
}

export function stripRealEstateDetails(notes?: string | null): string {
  if (!notes) return '';
  return notes
    .split('\n')
    .filter(line => !line.startsWith(MARKER))
    .join('\n')
    .trim();
}

export function parseRealEstateDetails(notes?: string | null): RealEstateDetails {
  if (!notes) return {};
  const line = notes.split('\n').find(item => item.startsWith(MARKER));
  if (!line) return {};
  try {
    const parsed = JSON.parse(line.slice(MARKER.length)) as RealEstateDetails;
    return {
      propertyType: typeof parsed.propertyType === 'string' ? parsed.propertyType : undefined,
      location: typeof parsed.location === 'string' ? parsed.location : undefined,
      area: typeof parsed.area === 'number' && parsed.area > 0 ? parsed.area : undefined,
      areaUnit: typeof parsed.areaUnit === 'string' ? parsed.areaUnit : undefined,
    };
  } catch {
    return {};
  }
}

export const PROPERTY_SPENDING_MARKER = '__xpenzy_property_spending__:';
export const PROPERTY_RENT_MARKER = '__xpenzy_property_rent__:';

export function propertySpendingKind(notes?: string | null): 'improvement' | 'expense' | null {
  if (!notes?.includes(PROPERTY_SPENDING_MARKER)) return null;
  return notes.includes(`${PROPERTY_SPENDING_MARKER}improvement`) ? 'improvement' : 'expense';
}

export function propertySpendingLabel(notes?: string | null): string {
  const match = notes?.match(/__xpenzy_property_spending__:(?:improvement|expense):([^\n]+)/);
  return match?.[1]?.trim() || 'Amount spent';
}

export function stripPropertyMarkers(notes?: string | null): string {
  if (!notes) return '';
  return notes
    .split('\n')
    .filter(line => !line.startsWith(PROPERTY_SPENDING_MARKER) && !line.startsWith(PROPERTY_RENT_MARKER))
    .join('\n')
    .trim();
}
