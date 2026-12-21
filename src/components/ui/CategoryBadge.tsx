import { categoryStyle } from '../../data/categories';
import { formatDate } from '../../data/loadChunks';
import type { Category } from '../../types/chunk';

/** What kind of letter this is: a sealing-wax square in the category's colour, its name, and the date if given. */
export function CategoryBadge({ category, date }: { category: Category; date?: string }) {
  const s = categoryStyle(category);
  return (
    <p className="kind">
      <i style={{ background: s.wax }} aria-hidden="true" />
      {s.label}
      {date && <time dateTime={date}>{formatDate(date)}</time>}
    </p>
  );
}
