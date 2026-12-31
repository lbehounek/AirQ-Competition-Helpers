import en from './en.json';
import cs from './cs.json';

/** The texts by the codes the apps use; Czech is `cz` there, not the ISO `cs`. */
export const locales = { en, cz: cs } as const;
