import type { NovaApi } from '@shared/api';

export const api: NovaApi = window.nova;

export function errorText(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}
