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
    // One competition in two tabs, see TabGate.tsx. "Karta" is what browsers call it.
    tabOpening: 'Otevírám soutěž…',
    tabElsewhereTitle: 'Soutěž už máte otevřenou na jiné kartě',
    tabElsewhereBody: 'Je otevřená ve stejném nástroji na jiné kartě nebo v jiném okně. Ze dvou míst najednou by si změny navzájem přepsala.',
    tabElsewhereHint: 'Druhá karta nejdřív uloží rozdělanou práci. Když ji zavřete, soutěž se tady otevře sama.',
    tabContinueHere: 'Pokračovat zde',
    tabAsking: 'Čekám na druhou kartu…',
    tabSaving: 'Druhá karta ukládá rozdělanou práci…',
    tabSlow: 'Druhá karta ještě ukládá, třeba hodně nových fotek. Můžete počkat. Když budete pokračovat hned, neuložené změny z ní se ztratí.',
    tabSilent: 'Druhá karta neodpovídá. Můžete se na ni přepnout, tím se probudí. Když budete pokračovat zde, změny, které neuložila, se ztratí.',
    tabForce: 'Pokračovat bez čekání',
    tabRefused: 'Na druhé kartě se nepodařilo uložit všechny změny, proto soutěž zůstala tam. Přepněte se na ni, uložte změny a zkuste to znovu.',
    tabHandingOver: 'Ukládám a předávám soutěž jiné kartě…',
    tabMovedTitle: 'Soutěž pokračuje na jiné kartě',
    tabMovedBody: 'Vše z této karty je uložené. Aby se změny nepřepisovaly, tady už se nic neukládá.',
    tabMovedUnsaved: 'Tato karta neodpovídala, a tak soutěž převzala jiná. Zkontrolujte tam své poslední změny, nemusely se uložit.',
    tabReopen: 'Načíst znovu a pokračovat zde',
    tabDeletedTitle: 'Soutěž jste dali smazat',
    tabDeletedBody: 'Mazání jste potvrdili na úvodní stránce, proto se soutěž tady zavřela.',
    tabHome: 'Na úvodní stránku',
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
    tabOpening: 'Opening the competition…',
    tabElsewhereTitle: 'This competition is already open in another tab',
    tabElsewhereBody: 'It is open in the same tool in another tab or window. Changed in two places at once, it would overwrite its own changes.',
    tabElsewhereHint: 'The other tab saves its work first. When you close it, the competition opens here by itself.',
    tabContinueHere: 'Continue here',
    tabAsking: 'Waiting for the other tab…',
    tabSaving: 'The other tab is saving its work…',
    tabSlow: 'The other tab is still saving, perhaps many new photos. You can wait. If you continue now, its unsaved changes are lost.',
    tabSilent: 'The other tab does not answer. Switching to it may wake it up. If you continue here, the changes it has not saved are lost.',
    tabForce: 'Continue without waiting',
    tabRefused: 'The other tab could not save all changes, so the competition stayed there. Switch to it, save the changes and try again.',
    tabHandingOver: 'Saving and handing the competition over to another tab…',
    tabMovedTitle: 'The competition continues in another tab',
    tabMovedBody: 'Everything from this tab is saved. So that changes do not overwrite each other, nothing is saved here any more.',
    tabMovedUnsaved: 'This tab did not answer, so another one took the competition over. Check your last changes there, they may not have been saved.',
    tabReopen: 'Load again and continue here',
    tabDeletedTitle: 'You had this competition deleted',
    tabDeletedBody: 'You confirmed it on the start page, so the competition was closed here.',
    tabHome: 'To the start page',
  },
} as const satisfies Record<ShellLocale, Record<string, string>>;

export type ShellTextKey = keyof (typeof TEXTS)['cz'];

/** Text of the shared frame in the given language. */
export const shellText = (locale: ShellLocale, key: ShellTextKey): string => TEXTS[locale][key];

/** `progressText` for driver.js, whose default is the English "1 of 11". */
export const tourProgressText = (locale: ShellLocale): string => TEXTS[locale].tourProgress;
