import type { Category } from '../types/chunk';

export interface CategoryStyle {
  label: string;
  /** Tailwind classes for the pixel badge. */
  badge: string;
  /** Accent dot colour for timeline / cards. */
  dot: string;
}

export const CATEGORY_STYLES: Record<Category, CategoryStyle> = {
  personal: {
    label: 'Personal',
    badge: 'bg-teal-400/15 text-teal-200 border-teal-400/40',
    dot: 'bg-teal-400',
  },
  about: {
    label: 'About',
    badge: 'bg-emerald-400/15 text-emerald-300 border-emerald-400/40',
    dot: 'bg-emerald-400',
  },
  project: {
    label: 'Project',
    badge: 'bg-amber-400/15 text-amber-300 border-amber-400/40',
    dot: 'bg-amber-400',
  },
  experience: {
    label: 'Experience',
    badge: 'bg-sky-400/15 text-sky-300 border-sky-400/40',
    dot: 'bg-sky-400',
  },
  contact: {
    label: 'Contact',
    badge: 'bg-violet-400/15 text-violet-300 border-violet-400/40',
    dot: 'bg-violet-400',
  },
  milestone: {
    label: 'Milestone',
    badge: 'bg-orange-400/15 text-orange-300 border-orange-400/40',
    dot: 'bg-orange-400',
  },
};

export function categoryStyle(c: Category): CategoryStyle {
  return CATEGORY_STYLES[c] ?? CATEGORY_STYLES.about;
}
