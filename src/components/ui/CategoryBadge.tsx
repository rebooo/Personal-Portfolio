import type { Category } from '../../types/chunk';
import { categoryStyle } from '../../data/categories';

export function CategoryBadge({ category }: { category: Category }) {
  const s = categoryStyle(category);
  return (
    <span
      className={`inline-flex items-center rounded-sm border px-2 py-1 font-pixel text-[10px] uppercase leading-none tracking-wider ${s.badge}`}
    >
      {s.label}
    </span>
  );
}
