import { vi } from 'vitest';

/** Stub de `$app/navigation` para tests unitarios. */
export const goto = vi.fn();
export const invalidate = vi.fn();
export const invalidateAll = vi.fn();
export const prefetch = vi.fn();
export const beforeNavigate = vi.fn();
export const afterNavigate = vi.fn();
export const pushState = vi.fn();
export const replaceState = vi.fn();
