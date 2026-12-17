import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, ArrowUpDown, Filter, X } from 'lucide-react';

export type SortDir = 'asc' | 'desc';

export interface SortState<K extends string = string> {
  key: K;
  dir: SortDir;
}

export interface HeaderFilterOption {
  value: string;
  label: string;
}

export interface SortableFilterHeaderProps<K extends string = string> {
  label: string;
  sortKey?: K;
  sort?: SortState<K> | null;
  onSort?: (key: K) => void;
  align?: 'left' | 'right';
  filterValue?: string;
  filterOptions?: HeaderFilterOption[];
  filterPlaceholder?: string;
  onFilterChange?: (next: string) => void;
}

export function toggleSortState<K extends string>(
  prev: SortState<K> | null,
  key: K,
  defaultDir: SortDir = 'desc',
): SortState<K> | null {
  if (!prev || prev.key !== key) return { key, dir: defaultDir };
  if (prev.dir === defaultDir) return { key, dir: defaultDir === 'desc' ? 'asc' : 'desc' };
  return null;
}

export function SortableFilterHeader<K extends string>({
  label,
  sortKey,
  sort,
  onSort,
  align = 'left',
  filterValue = '',
  filterOptions,
  filterPlaceholder = 'Lọc nhanh...',
  onFilterChange,
}: SortableFilterHeaderProps<K>) {
  const [open, setOpen] = useState(false);
  const [popPos, setPopPos] = useState<{ top: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);

  const isSorted = Boolean(sortKey && sort && sort.key === sortKey);
  const isFiltered = Boolean(filterValue.trim());
  const hasFilter = Boolean(onFilterChange);

  useEffect(() => {
    if (!open) return;
    const updatePos = () => {
      if (!btnRef.current) return;
      const rect = btnRef.current.getBoundingClientRect();
      const vw = window.innerWidth;
      const popW = 228;
      const left = Math.max(8, Math.min(vw - popW - 8, align === 'right' ? rect.right - popW : rect.left));
      setPopPos({ top: rect.bottom + 6, left });
    };
    updatePos();

    const handleDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (popRef.current?.contains(target) || btnRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', handleDown);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('scroll', updatePos, true);
    window.addEventListener('resize', updatePos);
    return () => {
      document.removeEventListener('pointerdown', handleDown);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('scroll', updatePos, true);
      window.removeEventListener('resize', updatePos);
    };
  }, [open, align]);

  return (
    <th className={align === 'right' ? 'align-right' : undefined}>
      <div className={`pp-th-inner${align === 'right' ? ' is-right' : ''}`}>
        {sortKey && onSort ? (
          <button
            type="button"
            className={`pp-th-sort-btn${isSorted ? ' is-active' : ''}`}
            onClick={() => onSort(sortKey)}
            title={`Sắp xếp theo ${label}`}
          >
            <span>{label}</span>
            {isSorted ? (
              sort!.dir === 'asc' ? (
                <ArrowUp size={13} aria-hidden="true" />
              ) : (
                <ArrowDown size={13} aria-hidden="true" />
              )
            ) : (
              <ArrowUpDown size={12} className="pp-th-sort-idle" aria-hidden="true" />
            )}
          </button>
        ) : (
          <span>{label}</span>
        )}

        {hasFilter && (
          <button
            ref={btnRef}
            type="button"
            className={`pp-th-filter-btn${isFiltered || open ? ' is-active' : ''}`}
            onClick={() => setOpen((v) => !v)}
            title={`Lọc theo ${label}`}
            aria-label={`Lọc theo ${label}`}
            aria-expanded={open}
          >
            <Filter size={12} aria-hidden="true" />
          </button>
        )}
      </div>

      {open &&
        popPos &&
        hasFilter &&
        createPortal(
          <div
            ref={popRef}
            className="pp-th-popover"
            style={{ top: popPos.top, left: popPos.left }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="pp-th-popover-head">
              <span>Lọc: {label}</span>
              {isFiltered && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ padding: '2px 6px', fontSize: '11px', minHeight: 22 }}
                  onClick={() => {
                    onFilterChange?.('');
                    setOpen(false);
                  }}
                >
                  <X size={11} aria-hidden="true" />
                  <span>Xoá</span>
                </button>
              )}
            </div>

            {filterOptions && filterOptions.length > 0 ? (
              <div className="pp-th-popover-options">
                <button
                  type="button"
                  className={`pp-th-opt${!filterValue ? ' is-selected' : ''}`}
                  onClick={() => {
                    onFilterChange?.('');
                    setOpen(false);
                  }}
                >
                  Tất cả
                </button>
                {filterOptions.map((opt) => {
                  const selected = filterValue === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      className={`pp-th-opt${selected ? ' is-selected' : ''}`}
                      onClick={() => {
                        onFilterChange?.(selected ? '' : opt.value);
                        setOpen(false);
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <input
                  type="text"
                  className="input"
                  autoFocus
                  value={filterValue}
                  placeholder={filterPlaceholder}
                  style={{ minHeight: 32, padding: '4px 8px', fontSize: '12.5px' }}
                  onChange={(e) => onFilterChange?.(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') setOpen(false);
                  }}
                />
              </div>
            )}
          </div>,
          document.body,
        )}
    </th>
  );
}

export interface MobileSortOption<K extends string = string> {
  key: K;
  label: string;
}

interface MobileTableSortBarProps<K extends string = string> {
  options: MobileSortOption<K>[];
  sort: SortState<K> | null;
  onSort: (key: K) => void;
  activeFilterCount?: number;
  onClearFilters?: () => void;
}

export function MobileTableSortBar<K extends string>({
  options,
  sort,
  onSort,
  activeFilterCount = 0,
  onClearFilters,
}: MobileTableSortBarProps<K>) {
  return (
    <div className="pp-mobile-sort-bar mobile-only-flex">
      <div className="pp-mobile-sort-pills">
        {options.map((opt) => {
          const active = sort?.key === opt.key;
          return (
            <button
              key={opt.key}
              type="button"
              className={`pp-mobile-sort-pill${active ? ' is-active' : ''}`}
              onClick={() => onSort(opt.key)}
            >
              <span>{opt.label}</span>
              {active &&
                (sort!.dir === 'asc' ? (
                  <ArrowUp size={12} aria-hidden="true" />
                ) : (
                  <ArrowDown size={12} aria-hidden="true" />
                ))}
            </button>
          );
        })}
      </div>
      {activeFilterCount > 0 && onClearFilters && (
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          onClick={onClearFilters}
          style={{ flexShrink: 0, fontSize: '11.5px', padding: '4px 8px' }}
        >
          <X size={12} aria-hidden="true" />
          <span>Xoá lọc ({activeFilterCount})</span>
        </button>
      )}
    </div>
  );
}
