import { describe, expect, it } from 'vitest';
import { getParseMethodBadge } from '../src/client/parse-method';

describe('getParseMethodBadge', () => {
  it('returns distinct badges for regex, rule, ai, json, and filter', () => {
    expect(getParseMethodBadge('regex')?.label).toContain('Regex');
    expect(getParseMethodBadge('rule')?.label).toContain('Rule/Filter');
    expect(getParseMethodBadge('ai')?.label).toContain('AI');
    expect(getParseMethodBadge('json')?.label).toContain('Webhook JSON');
    expect(getParseMethodBadge('filter')?.label).toContain('Bộ lọc');
  });

  it('hides manual badge by default and shows it when includeManual is true', () => {
    expect(getParseMethodBadge('manual')).toBeNull();
    expect(getParseMethodBadge('manual', { includeManual: true })?.label).toContain('Nhập tay');
  });

  it('returns null for empty or unknown values', () => {
    expect(getParseMethodBadge(null)).toBeNull();
    expect(getParseMethodBadge(undefined)).toBeNull();
    expect(getParseMethodBadge('')).toBeNull();
    expect(getParseMethodBadge('unknown_method')).toBeNull();
  });
});
