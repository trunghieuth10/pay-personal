/**
 * Accent-insensitive Vietnamese text normalization and multi-token search matching.
 * Handles combining diacritics and the Vietnamese letter đ/Đ.
 */
export function normalizeVietnameseText(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return '';
  return String(raw)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Returns true if every whitespace-separated token in `query` matches somewhere in `fields`
 * after Vietnamese accent-insensitive normalization.
 */
export function matchesVietnameseSearch(
  fields: ReadonlyArray<string | number | null | undefined>,
  query: string,
): boolean {
  const normQuery = normalizeVietnameseText(query);
  if (!normQuery) return true;
  const tokens = normQuery.split(' ').filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack = normalizeVietnameseText(fields.filter((f) => f !== null && f !== undefined && f !== '').join(' '));
  return tokens.every((tok) => haystack.includes(tok));
}
