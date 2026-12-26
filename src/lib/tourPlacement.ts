export interface TourRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface TourPlacement {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  side: 'below' | 'above' | 'left' | 'right' | 'overlay';
}

/** Spotlight hole around the target, clamped inside the viewport with a
 *  small inset so the ring border is never clipped at a screen edge. */
export function spotlightHole(rect: TourRect, vw: number, vh: number, pad = 8, inset = 6): TourRect {
  const left = Math.max(inset, rect.left - pad);
  const top = Math.max(inset, rect.top - pad);
  const right = Math.min(vw - inset, rect.left + rect.width + pad);
  const bottom = Math.min(vh - inset, rect.top + rect.height + pad);
  return {
    top,
    left,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), Math.max(min, max));

/**
 * Place the tour card so it never overlaps the spotlight hole.
 * Tries below / above / right / left of the target using the card's real
 * measured height; if no side fits the full card, picks the side with the
 * most room and caps maxHeight there (card scrolls internally).
 */
export function placeTourCard(
  hole: TourRect | null,
  vw: number,
  vh: number,
  cardHeight: number,
  cardWidth = Math.min(420, vw - 24),
): TourPlacement {
  const margin = 12;
  const gap = 16;
  const centeredLeft = clamp((vw - cardWidth) / 2, margin, vw - margin - cardWidth);

  if (!hole) {
    const maxHeight = vh - margin * 2;
    return {
      top: clamp(vh - margin - Math.min(cardHeight, maxHeight), margin, vh - margin),
      left: centeredLeft,
      width: cardWidth,
      maxHeight,
      side: 'overlay',
    };
  }

  const holeBottom = hole.top + hole.height;
  const holeRight = hole.left + hole.width;

  interface Candidate extends TourPlacement {
    fits: boolean;
    visibleHeight: number;
    preference: number;
  }
  const candidates: Candidate[] = [];

  // A wide target (e.g. a full-width filter toolbar) has no usable
  // side space: side placement would sit over its centre. Wide targets
  // only ever get the card above or below them, and a smaller minimum
  // height is accepted there (internal scroll) rather than overlapping.
  const wide = hole.width > vw * 0.6;
  const minVertical = wide ? 72 : 120;

  const addVertical = (side: 'below' | 'above', availHeight: number, preference: number) => {
    if (availHeight < minVertical) return;
    const used = Math.min(cardHeight, availHeight);
    candidates.push({
      side,
      top: side === 'below' ? holeBottom + gap : hole.top - gap - used,
      left: centeredLeft,
      width: cardWidth,
      maxHeight: availHeight,
      fits: cardHeight <= availHeight,
      visibleHeight: used,
      preference,
    });
  };

  const addHorizontal = (side: 'right' | 'left', availWidth: number, preference: number) => {
    if (availWidth < 300) return;
    const width = Math.min(cardWidth, availWidth);
    const availHeight = vh - margin * 2;
    const used = Math.min(cardHeight, availHeight);
    candidates.push({
      side,
      top: clamp(hole.top + hole.height / 2 - used / 2, margin, vh - margin - used),
      left: side === 'right' ? holeRight + gap : hole.left - gap - width,
      width,
      maxHeight: availHeight,
      fits: cardHeight <= availHeight && cardWidth <= availWidth,
      visibleHeight: used,
      preference,
    });
  };

  // Prefer below when the target sits in the upper part (e.g. Budget's
  // Add button near the header), above when it sits low (bottom + / AI).
  const targetCentreY = hole.top + hole.height / 2;
  const belowFirst = targetCentreY < vh * 0.55;
  addVertical('below', vh - margin - (holeBottom + gap), belowFirst ? 4 : 2);
  addVertical('above', hole.top - gap - margin, belowFirst ? 2 : 4);
  if (!wide) {
    addHorizontal('right', vw - margin - (holeRight + gap), 1);
    addHorizontal('left', hole.left - gap - margin, 1);
  }

  if (candidates.length === 0) {
    // No side has comfortable room. Still never overlay the target:
    // take whichever of above/below has more room and cap the card
    // height to it (the tour scrolls the target near the top first,
    // so this is only a last resort for very short screens).
    const belowAvail = vh - margin - (holeBottom + gap);
    const aboveAvail = hole.top - gap - margin;
    if (Math.max(belowAvail, aboveAvail) > 0) {
      const below = belowAvail >= aboveAvail;
      const avail = below ? belowAvail : aboveAvail;
      const used = Math.min(cardHeight, avail);
      return {
        top: below ? holeBottom + gap : hole.top - gap - used,
        left: centeredLeft,
        width: cardWidth,
        maxHeight: avail,
        side: below ? 'below' : 'above',
      };
    }
    // Target fills the whole screen height: overlay is unavoidable.
    const maxHeight = Math.min(cardHeight, vh * 0.6);
    return {
      top: vh - margin - maxHeight,
      left: centeredLeft,
      width: cardWidth,
      maxHeight,
      side: 'overlay',
    };
  }

  // Prefer below/above the target (consistent, e.g. card under Budget's
  // Add button) even with a slight shrink+scroll, before side placement.
  const tier = (c: Candidate) => {
    const vertical = c.side === 'below' || c.side === 'above';
    if (vertical && c.fits) return 0;
    if (vertical && c.visibleHeight >= cardHeight * 0.72) return 1;
    if (!vertical && c.fits) return 2;
    return 3;
  };
  candidates.sort((a, b) => {
    if (tier(a) !== tier(b)) return tier(a) - tier(b);
    if (tier(a) === 0) return b.preference - a.preference;
    if (b.visibleHeight !== a.visibleHeight) return b.visibleHeight - a.visibleHeight;
    return b.preference - a.preference;
  });

  const best = candidates[0];
  return {
    top: clamp(best.top, margin, vh - margin),
    left: clamp(best.left, margin, vw - margin - best.width),
    width: best.width,
    maxHeight: best.maxHeight,
    side: best.side,
  };
}
