import type { Category } from '../types/chunk';

export interface CategoryStyle {
  label: string;
  /** Sealing-wax colour used beside the label. */
  wax: string;
}

export const CATEGORY_STYLES: Record<Category, CategoryStyle> = {
  personal: { label: 'Personal', wax: '#1f9d8f' },
  about: { label: 'About', wax: '#5b9b3a' },
  project: { label: 'Project', wax: '#d98a1c' },
  experience: { label: 'Experience', wax: '#d6577a' },
  contact: { label: 'Contact', wax: '#2f7fb8' },
  milestone: { label: 'Milestone', wax: '#d8473f' },
};

export function categoryStyle(c: Category): CategoryStyle {
  return CATEGORY_STYLES[c] ?? CATEGORY_STYLES.about;
}
