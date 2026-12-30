import { createI18n } from '@airq/shared-shell/i18n'
import { locales } from '../locales'

/**
 * The language of the start page. Its first render waits for the stored one, instead of
 * a flash of the wrong language.
 */
export const { I18nProvider, useI18n } = createI18n(locales, { firstRender: 'stored' })
