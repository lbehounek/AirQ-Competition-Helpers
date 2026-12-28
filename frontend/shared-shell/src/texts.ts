/** Locale codes as all three apps store them under `app-locale`. */
export type ShellLocale = 'cz' | 'en';

const TEXTS = {
  cz: {
    steps: 'Kroky přípravy soutěže',
    map: 'Umístění fotek',
    mapShort: 'Umístění',
    editor: 'Foto editor',
    editorShort: 'Editor',
    competition: 'Soutěž',
    newCompetition: 'Nová soutěž',
    needsCompetition: 'Nejdřív založte soutěž',
    saving: 'Ukládám…',
    saved: 'Uloženo',
    failed: 'Neuloženo',
    // Says what the click does, in the language the reader is looking for.
    switchLanguage: 'Switch to English',
    help: 'Prohlídka aplikace',
    offer: 'Jste tu poprvé? Ukážeme vám, jak to funguje.',
    offerStart: 'Spustit prohlídku',
    offerClose: 'Zavřít nabídku prohlídky',
    // driver.js fills in the numbers.
    tourProgress: '{{current}} z {{total}}',
  },
  en: {
    steps: 'Steps of preparing a competition',
    map: 'Photo Placement',
    mapShort: 'Placement',
    editor: 'Photo Editor',
    editorShort: 'Editor',
    competition: 'Competition',
    newCompetition: 'New competition',
    needsCompetition: 'Create a competition first',
    saving: 'Saving…',
    saved: 'Saved',
    failed: 'Not saved',
    switchLanguage: 'Přepnout do češtiny',
    help: 'Guided tour',
    offer: 'Here for the first time? We can show you how it works.',
    offerStart: 'Start the tour',
    offerClose: 'Close the tour offer',
    tourProgress: '{{current}} of {{total}}',
  },
} as const satisfies Record<ShellLocale, Record<string, string>>;

export type ShellTextKey = keyof (typeof TEXTS)['cz'];

/** Text of the shared frame in the given language. */
export const shellText = (locale: ShellLocale, key: ShellTextKey): string => TEXTS[locale][key];

/** `progressText` for driver.js, whose default is the English "1 of 11". */
export const tourProgressText = (locale: ShellLocale): string => TEXTS[locale].tourProgress;
