import { webcrypto } from 'node:crypto';
if (typeof globalThis.crypto === 'undefined') {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto });
}
import { describe, expect, it } from 'vitest';
import {
  AI_PROMPT_DEFINITIONS,
  MAX_AI_PROMPT_LEN,
  resolveAiPrompt,
  sanitizeAiPromptByKey,
} from '../src/shared/ai-prompts';
import { getSettings, invalidateSettingsCache, updateSettings } from '../src/worker/db';
import type { Env } from '../src/worker/env';

function createSettingsMockD1(): D1Database {
  const store = new Map<string, string>();
  const makeStmt = (sql: string, bound: unknown[] = []) => ({
    _isSelect: /^\s*SELECT\b/i.test(sql),
    bind: (...args: unknown[]) => makeStmt(sql, args),
    all: async () => {
      if (/SELECT\s+key,\s*value\s+FROM\s+settings/i.test(sql)) {
        return {
          results: Array.from(store.entries()).map(([key, value]) => ({ key, value })),
          success: true,
          meta: {},
        };
      }
      return { results: [], success: true, meta: {} };
    },
    first: async () => null,
    run: async () => {
      if (/INSERT\s+INTO\s+settings/i.test(sql) && bound.length >= 2) {
        store.set(String(bound[0]), String(bound[1]));
      }
      return { results: [], success: true, meta: {} };
    },
  });
  return {
    prepare: (sql: string) => makeStmt(sql),
    batch: async (stmts: Array<{ all: () => Promise<unknown>; run: () => Promise<unknown>; _isSelect?: boolean }>) =>
      Promise.all(stmts.map((s) => (s._isSelect ? s.all() : s.run()))),
  } as unknown as D1Database;
}

describe('Centralized AI prompts in Settings', () => {
  it('resolves defaults and sanitizes all AI prompts', () => {
    expect(AI_PROMPT_DEFINITIONS.length).toBe(21);
    for (const def of AI_PROMPT_DEFINITIONS) {
      expect(sanitizeAiPromptByKey(def.key, '')).toBe('');
      expect(sanitizeAiPromptByKey(def.key, def.defaultPrompt)).toBe('');
      expect(resolveAiPrompt(def.key, '')).toBe(def.defaultPrompt);
      expect(resolveAiPrompt(def.key, undefined)).toBe(def.defaultPrompt);

      const custom = `Custom prompt for ${def.key}\r\nLine 2\u0000`;
      expect(sanitizeAiPromptByKey(def.key, custom)).toBe(`Custom prompt for ${def.key}\nLine 2`);
      expect(resolveAiPrompt(def.key, custom)).toBe(`Custom prompt for ${def.key}\nLine 2`);

      const oversized = 'X'.repeat(Math.max(MAX_AI_PROMPT_LEN, def.maxLen) + 200);
      expect(sanitizeAiPromptByKey(def.key, oversized).length).toBe(def.maxLen);
    }
  });

  it('persists and resets all custom AI prompts in D1 settings', async () => {
    const db = createSettingsMockD1();
    invalidateSettingsCache(db);
    const env = { DB: db } as unknown as Env;

    const patch: Record<string, string> = {};
    for (const def of AI_PROMPT_DEFINITIONS) {
      patch[def.settingKey] = `Custom ${def.key} prompt`;
    }
    const updated = await updateSettings(db, patch, env);
    for (const def of AI_PROMPT_DEFINITIONS) {
      expect(updated[def.settingKey]).toBe(`Custom ${def.key} prompt`);
    }

    invalidateSettingsCache(db);
    const reloaded = await getSettings(db, env);
    for (const def of AI_PROMPT_DEFINITIONS) {
      expect(reloaded[def.settingKey]).toBe(`Custom ${def.key} prompt`);
    }

    const resetPatch: Record<string, string> = {};
    for (const def of AI_PROMPT_DEFINITIONS) {
      resetPatch[def.settingKey] = def.defaultPrompt;
    }
    const reset = await updateSettings(db, resetPatch, env);
    for (const def of AI_PROMPT_DEFINITIONS) {
      expect(reset[def.settingKey]).toBe('');
    }
  });
});
