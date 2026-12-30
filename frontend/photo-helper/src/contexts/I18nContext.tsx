import { createI18n } from '@airq/shared-shell/i18n';
import { locales } from '../locales';

/** The language of Photo Editor. */
export const { I18nProvider, useI18n } = createI18n(locales, { firstRender: 'default' });
