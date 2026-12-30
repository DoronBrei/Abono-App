import React, { useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';

export type SortDir = 'asc' | 'desc';

export function useTableSort<T extends string>(
  initialField: T,
  initialDir: SortDir = 'asc'
) {
  const [sortState, setSortState] = useState<{ field: T; dir: SortDir }>({
    field: initialField,
    dir: initialDir,
  });

  const handleSort = (nextField: T, defaultDir: SortDir = 'asc') => {
    setSortState((prev) =>
      prev.field === nextField
        ? { field: nextField, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
        : { field: nextField, dir: defaultDir }
    );
  };

  return {
    field: sortState.field,
    dir: sortState.dir,
    handleSort,
  };
}

export function compareSortValues(
  a: string | number | boolean | null | undefined,
  b: string | number | boolean | null | undefined,
  dir: SortDir
): number {
  const aEmpty = a === null || a === undefined || a === '';
  const bEmpty = b === null || b === undefined || b === '';
  if (aEmpty && bEmpty) return 0;
  if (aEmpty) return 1;
  if (bEmpty) return -1;

  const mult = dir === 'asc' ? 1 : -1;

  if (typeof a === 'number' && typeof b === 'number') {
    return (a - b) * mult;
  }
  if (typeof a === 'boolean' && typeof b === 'boolean') {
    return (Number(a) - Number(b)) * mult;
  }
  return String(a).localeCompare(String(b), 'pt-BR', { numeric: true, sensitivity: 'base' }) * mult;
}

interface SortableThProps<T extends string> {
  field: T;
  activeField: T;
  dir: SortDir;
  onSort: (field: T, defaultDir?: SortDir) => void;
  defaultDir?: SortDir;
  align?: 'left' | 'right';
  className?: string;
  children: React.ReactNode;
}

export function SortableTh<T extends string>({
  field,
  activeField,
  dir,
  onSort,
  defaultDir = 'asc',
  align = 'left',
  className = 'py-3 px-4',
  children,
}: SortableThProps<T>) {
  const active = activeField === field;
  const ariaSort = active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none';

  return (
    <th
      aria-sort={ariaSort}
      className={`${align === 'right' ? 'text-right ' : ''}${className}`}
    >
      <button
        type="button"
        onClick={() => onSort(field, defaultDir)}
        className={`inline-flex items-center gap-1 hover:text-slate-900 transition-colors whitespace-nowrap cursor-pointer ${
          align === 'right' ? 'ml-auto' : ''
        } ${active ? 'text-slate-900 font-semibold' : ''}`}
      >
        <span>{children}</span>
        {!active ? (
          <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        ) : dir === 'asc' ? (
          <ArrowUp className="w-3.5 h-3.5 text-ceara-700 shrink-0" />
        ) : (
          <ArrowDown className="w-3.5 h-3.5 text-ceara-700 shrink-0" />
        )}
      </button>
    </th>
  );
}
