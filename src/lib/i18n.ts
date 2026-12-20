import { create } from 'zustand';
import { translationsEn } from './translationsEn';

export type Lang = 'bn' | 'en';

interface I18nStore {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

// The storefront is English-only, so only English strings ship in the initial
// bundle. Bangla strings live in translationsBn.ts and are lazy-loaded if
// Bangla is ever selected — shoppers never download them today.
let translationsBn: Record<string, string> | null = null;

function stringsFor(lang: Lang): Record<string, string> {
  return lang === 'bn' && translationsBn ? translationsBn : translationsEn;
}

// The storefront is English-only; an old saved 'bn' choice is ignored.
function readLang(): Lang {
  return 'en';
}

function applyDocumentLang(lang: Lang) {
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
}

const initialLang = readLang();
applyDocumentLang(initialLang);

export const useI18n = create<I18nStore>((set, get) => ({
  lang: initialLang,
  setLang: (lang: Lang) => {
    try { localStorage.setItem('app_lang', lang); } catch { /* storage unavailable */ }
    applyDocumentLang(lang);
    if (lang === 'bn' && !translationsBn) {
      void import('./translationsBn').then((m) => {
        translationsBn = m.translationsBn;
        set({ lang });
      });
    }
    set({ lang });
  },
  t: (key: string, vars?: Record<string, string | number>) => {
    const { lang } = get();
    const strings = stringsFor(lang);
    const count = vars?.count;
    const singular = lang === 'en' && count !== undefined && Number(count) === 1 ? strings[`${key}_one`] : undefined;
    let text = singular || strings[key] || translationsEn[key] || key;
    if (vars) {
      Object.entries(vars).forEach(([k, v]) => {
        text = text.split(`{{${k}}}`).join(String(v));
      });
    }
    return text;
  },
}));
