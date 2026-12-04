import type { Language } from '../core/types';
import { en } from './en';
import { sv, type Messages } from './sv';

const DICTIONARIES: Record<Language, Messages> = { sv, en };

/** Svenska är standard. */
export function messages(language: Language | undefined): Messages {
  return DICTIONARIES[language ?? 'sv'] ?? sv;
}

/** Ersätter {namn} i en mall. Värdena sätts in som ren text. */
export function fill(template: string, params: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) =>
    Object.prototype.hasOwnProperty.call(params, key) ? String(params[key]) : whole,
  );
}

export type { Messages };
