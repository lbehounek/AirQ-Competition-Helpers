// Translations
const translations = {
  cs: {
    title: 'Nástroje pro navigační soutěže',
    subtitle: 'Vyberte soutěž a aplikaci',
    'corridors.title': 'Umístění fotek',
    'corridors.desc': 'Určení polohy soutěžních fotek na trati',
    'helper.title': 'Foto editor',
    'helper.desc': 'Organizace a označování soutěžních fotek',
    'tour.next': 'Další',
    'tour.prev': 'Zpět',
    'tour.done': 'Rozumím',
    'tour.welcome.title': 'Vítejte',
    'tour.welcome.body': 'Krátká prohlídka rozcestníku. Spustit ji můžete kdykoli tlačítkem ? vpravo nahoře.',
    'tour.competition.title': '1. Vyberte soutěž',
    'tour.competition.body': 'Vyberte existující soutěž, nebo vytvořte novou tlačítkem „+ Nová soutěž“. Každá soutěž má vlastní fotky, trať a nastavení.',
    'tour.discipline.title': '2. Zvolte disciplínu',
    'tour.discipline.body': 'Přepněte mezi Rally a Přesným létáním. Disciplína určuje, kolik odpovědních listů se použije.',
    'tour.tools.title': '3. Otevřete nástroj',
    'tour.tools.body': 'Začněte v aplikaci Umístění fotek (trať a mapa), pak pokračujte do Foto editoru. Data se mezi nimi předávají automaticky.',
    'tour.help.button': 'Zobrazit prohlídku',
    'competition.label': 'Soutěž',
    'competition.new': '+ Nová soutěž',
    'competition.loading': 'Načítání...',
    'competition.empty': 'Žádné soutěže – vytvořte novou',
    'competition.promptName': 'Název nové soutěže:',
    'competition.defaultName': 'Soutěž',
    'competition.selectFirst': 'Nejdříve vyberte soutěž',
    'competition.deleteBtn': 'Smazat',
    'competition.renameBtn': 'Přejmenovat',
    'competition.renameTitle': 'Přejmenovat soutěž',
    'competition.renamePrompt': 'Nový název soutěže:',
    'competition.renameConfirm': 'Uložit',
    'competition.renameFailed': 'Přejmenování soutěže selhalo: {error}',
    'competition.confirmDelete': 'Smazat',
    'competition.cancelDelete': 'Zrušit',
    'competition.deleteConfirmText': 'Opravdu smazat "{name}"? Toto nelze vrátit.',
    'competition.cleanupAction': 'Vyčistit',
    'competition.cleanupDismiss': 'Skrýt',
    'competition.cleanupMsg': 'Soutěže beze změny déle než 30 dní: {count}. Můžete je projít a smazat.',
    'competition.cleanupMixed': 'Soutěže k vyčištění: {count}. Beze změny déle než 30 dní: {old}, nad limit 10: {excess}. Můžete je projít a smazat.',
    'competition.cleanupReasonAge': 'Beze změny {days} dní',
    'competition.cleanupReasonExcess': 'Nad limit 10 soutěží',
    'competition.cleanupExcess': 'Máte {count} soutěží (max 10). Zvažte smazání starších.',
    'competition.cleanupTitle': 'Smazat staré soutěže?',
    'competition.cleanupWarning': 'Tyto soutěže budou trvale smazány včetně všech fotek. Akci nelze vrátit zpět.',
    'competition.cleanupDetail': 'Poslední změna: {date} · Fotek: {photos}',
    'competition.cleanupConfirm': 'Trvale smazat ({count})',
    'competition.cleanupProgress': 'Mažu {current} z {total}: {name}',
    'competition.cleanupPartial': 'Nepodařilo se smazat: {names}. Zkuste to znovu.',
    'competition.cleanupSpared': 'Ponecháno: {names}. Soutěž je otevřená, od zobrazení seznamu se změnila, nebo už není nad limitem.',
    'competition.cleanupDone': 'Vyčištění dokončeno',
    'competition.cleanupClose': 'Zavřít',
    'discipline.precision': 'Precision',
    'discipline.rally': 'Rally',
    'competition.createTitle': 'Nová soutěž',
    'competition.folderLabel': 'Složka:',
    'competition.folderHint': '(vybere se po stisku Enter)',
    'competition.changeFolder': 'Změnit',
    'competition.createConfirm': 'Vytvořit a vybrat složku',
    'competition.createConfirmReady': 'Vytvořit',
    'competition.createConfirmNoFolder': 'Vytvořit bez složky',
    'competition.pickFolder': 'Vybrat složku',
    'competition.noFolder': '(žádná složka)',
    'competition.folderSet': '{path}',
    'competition.folderRejected': 'Složku se nepodařilo nastavit. Síťové cesty (\\\\server\\sdílené) ani systémové cesty (\\\\?\\…) nejsou podporovány — vyberte prosím lokální složku.',
    'competition.folderPickFailed': 'Otevření dialogu se nezdařilo: {error}',
    'competition.createFailed': 'Vytvoření soutěže selhalo: {error}',
    'competition.loadFailed': 'Seznam soutěží se nepodařilo načíst. Uložená data zůstala beze změny. Zkuste to znovu; pokud to nepomůže, restartujte aplikaci.',
    'competition.unavailable': 'Seznam není k dispozici',
    'competition.retry': 'Zkusit znovu',
    'competition.retrying': 'Načítám…',
    'competition.actionFailed': 'Změnu se nepodařilo uložit: {error}',
    'recovery.dismiss': 'Zavřít upozornění',
    'recovery.damaged': 'Seznam soutěží byl poškozený, proto jsme ho sestavili znovu ze složek soutěží. Počet nalezených soutěží: {count}. Poškozený soubor jsme uložili jako {file}.',
    'recovery.missing': 'Seznam soutěží chyběl, proto jsme ho sestavili znovu ze složek soutěží. Počet nalezených soutěží: {count}.',
    'recovery.none': 'Seznam soutěží byl poškozený a na disku jsme nenašli žádnou soutěž. Poškozený soubor jsme uložili jako {file}.',
    'recovery.checkDiscipline': 'U těchto soutěží neznáme disciplínu a zobrazují se jako Rally. Než je otevřete, zkontrolujte ji: {names}',
    'recovery.configRestored': 'Soubor s nastavením byl poškozený. Obnovili jsme naposledy uložené nastavení včetně mapových klíčů.',
    'recovery.configLost': 'Soubor s nastavením byl poškozený a nešel obnovit. Mapové klíče prosím zadejte znovu v menu Nastavení. Poškozený soubor jsme uložili jako {file}.',
    'competition.workingDirDropped': 'Soutěž byla vytvořena, ale vybranou složku se nepodařilo uložit (neplatná cesta). Použijte nabídku „Pracovní složka" pro nový pokus.'
  },
  en: {
    title: 'Navigation Flying Tools',
    subtitle: 'Select a competition and application',
    'corridors.title': 'Photo Placement',
    'corridors.desc': 'Locate competition photos on the track',
    'helper.title': 'Photo Editor',
    'helper.desc': 'Organize and label competition photos',
    'tour.next': 'Next',
    'tour.prev': 'Back',
    'tour.done': 'Got it',
    'tour.welcome.title': 'Welcome',
    'tour.welcome.body': 'A quick tour of this launcher. You can replay it anytime from the ? button at the top right.',
    'tour.competition.title': '1. Pick a competition',
    'tour.competition.body': 'Select an existing competition or create one with "+ New Competition". Each competition keeps its own photos, route and settings.',
    'tour.discipline.title': '2. Choose the discipline',
    'tour.discipline.body': 'Switch between Rally and Precision. The discipline decides how many answer sheets are used.',
    'tour.tools.title': '3. Open a tool',
    'tour.tools.body': 'Start in Photo Placement (route & map), then move to the Photo Editor. Data passes between them automatically.',
    'tour.help.button': 'Show the tour',
    'competition.label': 'Competition',
    'competition.new': '+ New Competition',
    'competition.loading': 'Loading...',
    'competition.empty': 'No competitions \u2013 create one',
    'competition.promptName': 'New competition name:',
    'competition.defaultName': 'Competition',
    'competition.selectFirst': 'Select a competition first',
    'competition.deleteBtn': 'Delete',
    'competition.renameBtn': 'Rename',
    'competition.renameTitle': 'Rename competition',
    'competition.renamePrompt': 'New competition name:',
    'competition.renameConfirm': 'Save',
    'competition.renameFailed': 'Failed to rename competition: {error}',
    'competition.confirmDelete': 'Delete',
    'competition.cancelDelete': 'Cancel',
    'competition.deleteConfirmText': 'Delete "{name}"? This cannot be undone.',
    'competition.cleanupAction': 'Clean up',
    'competition.cleanupDismiss': 'Dismiss',
    'competition.cleanupMsg': 'Competitions not changed for over 30 days: {count}. You can review and delete them.',
    'competition.cleanupMixed': 'Competitions to clean up: {count}. Not changed for over 30 days: {old}, over the limit of 10: {excess}. You can review and delete them.',
    'competition.cleanupReasonAge': 'Not changed for {days} days',
    'competition.cleanupReasonExcess': 'Over the limit of 10 competitions',
    'competition.cleanupExcess': 'You have {count} competitions (max 10). Consider deleting older ones.',
    'competition.cleanupTitle': 'Delete old competitions?',
    'competition.cleanupWarning': 'These competitions will be permanently deleted with all their photos. This cannot be undone.',
    'competition.cleanupDetail': 'Last change: {date} · Photos: {photos}',
    'competition.cleanupConfirm': 'Delete permanently ({count})',
    'competition.cleanupProgress': 'Deleting {current} of {total}: {name}',
    'competition.cleanupPartial': 'Could not delete: {names}. Please try again.',
    'competition.cleanupSpared': 'Kept: {names}. It is open, has changed since this list was shown, or is no longer over the limit.',
    'competition.cleanupDone': 'Clean-up finished',
    'competition.cleanupClose': 'Close',
    'discipline.precision': 'Precision',
    'discipline.rally': 'Rally',
    'competition.createTitle': 'New competition',
    'competition.folderLabel': 'Folder:',
    'competition.folderHint': '(chosen after pressing Enter)',
    'competition.changeFolder': 'Change',
    'competition.createConfirm': 'Create & pick folder',
    'competition.createConfirmReady': 'Create',
    'competition.createConfirmNoFolder': 'Create without folder',
    'competition.pickFolder': 'Pick folder',
    'competition.noFolder': '(no folder)',
    'competition.folderSet': '{path}',
    'competition.folderRejected': 'That folder could not be used. Network paths (\\\\server\\share) and device paths (\\\\?\\…) are not supported — please pick a local folder.',
    'competition.folderPickFailed': 'Folder picker failed: {error}',
    'competition.createFailed': 'Failed to create competition: {error}',
    'competition.loadFailed': 'The list of competitions could not be loaded. Your saved data was not changed. Try again; if that does not help, restart the app.',
    'competition.unavailable': 'List not available',
    'competition.retry': 'Try again',
    'competition.retrying': 'Loading…',
    'competition.actionFailed': 'The change could not be saved: {error}',
    'recovery.dismiss': 'Dismiss this notice',
    'recovery.damaged': 'The list of competitions was damaged, so we rebuilt it from the competition folders. Competitions found: {count}. The damaged file was kept as {file}.',
    'recovery.missing': 'The list of competitions was missing, so we rebuilt it from the competition folders. Competitions found: {count}.',
    'recovery.none': 'The list of competitions was damaged and no competitions were found on the disk. The damaged file was kept as {file}.',
    'recovery.checkDiscipline': 'We do not know the discipline of these competitions, so they are shown as Rally. Check it before you open them: {names}',
    'recovery.configRestored': 'The settings file was damaged. We restored the last saved settings, including the map keys.',
    'recovery.configLost': 'The settings file was damaged and could not be restored. Please enter the map keys again in the Settings menu. The damaged file was kept as {file}.',
    'competition.workingDirDropped': 'Competition was created, but the chosen folder could not be saved (invalid path). Use the "Working folder" menu to try again.'
  }
};

// Language handling - uses Electron config in desktop, localStorage in browser
const LOCALE_KEY = 'app-locale';

async function getLocale() {
  // In Electron, use config storage (shared across all app:// origins)
  if (window.electronAPI?.getConfig) {
    const saved = await window.electronAPI.getConfig('locale');
    if (saved === 'cz') return 'cs';
    if (saved === 'cs' || saved === 'en') return saved;
  } else {
    // Browser fallback
    const saved = localStorage.getItem(LOCALE_KEY);
    if (saved === 'cz') return 'cs';
    if (saved === 'cs' || saved === 'en') return saved;
  }
  return 'cs'; // default
}

async function setLocale(locale) {
  // Store as 'cz' for React apps compatibility (they expect 'cz' not 'cs')
  const storageValue = locale === 'cs' ? 'cz' : locale;

  // In Electron, use config storage
  if (window.electronAPI?.setConfig) {
    await window.electronAPI.setConfig('locale', storageValue);
  } else {
    localStorage.setItem(LOCALE_KEY, storageValue);
  }

  currentLocale = locale;
  applyTranslations(locale);
  updateLangButtons(locale);
  renderCleanupBanner(); // its text carries a count, so `data-i18n` cannot redraw it
  renderRecoveryNotices();
  document.documentElement.lang = locale;

  // Update Electron menu language
  if (window.electronAPI?.setMenuLocale) {
    window.electronAPI.setMenuLocale(storageValue);
  }
}

let currentLocale = 'cs';

function t(key) {
  const dict = translations[currentLocale] || translations.cs;
  return dict[key] || key;
}

/** Translate `key` and fill in its `{name}` placeholders. */
function tf(key, vars = {}) {
  // Function replacement: names are user text, and `$&` in a replacement STRING
  // has a special meaning.
  return Object.entries(vars).reduce((msg, [k, v]) => msg.replace(`{${k}}`, () => String(v)), t(key));
}

function applyTranslations(locale) {
  const dict = translations[locale] || translations.cs;
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.dataset.i18n;
    if (dict[key]) {
      el.textContent = dict[key];
    }
  });
  document.querySelectorAll('[data-i18n-title]').forEach(el => {
    const key = el.dataset.i18nTitle;
    if (dict[key]) {
      el.title = dict[key];
    }
  });
}

function updateLangButtons(locale) {
  document.querySelectorAll('.lang-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.lang === locale);
  });
}

// ============================================================================
// Competition Management
// ============================================================================

let activeCompetitionId = null;
let competitionsList = [];

const selectEl = document.getElementById('competition-select');
const newBtn = document.getElementById('competition-new');

const loadErrorBanner = document.getElementById('load-error-banner');
const loadRetryBtn = document.getElementById('load-retry');

/**
 * Switch the launcher between "list loaded" and "list unavailable".
 *
 * While it is unavailable nothing can be created or opened: the launcher used to
 * stay on "Loading..." forever with the New button live, and an empty-looking
 * list next to that button invites the user to start over (STO-03).
 */
function setListUnavailable(unavailable) {
  loadErrorBanner.classList.toggle('hidden', !unavailable);
  newBtn.disabled = unavailable;
  if (!unavailable) return;
  const opt = document.createElement('option');
  opt.value = '';
  opt.dataset.i18n = 'competition.unavailable'; // follows a language switch
  opt.textContent = t('competition.unavailable');
  selectEl.replaceChildren(opt);
  selectEl.disabled = true;
  activeCompetitionId = null;
  competitionsList = [];
  updateCardsState();
  updateDisciplineToggle();
}

loadRetryBtn.addEventListener('click', async () => {
  loadRetryBtn.disabled = true;
  loadRetryBtn.textContent = t('competition.retrying');
  await loadCompetitions(); // never rejects; it shows its own failure
  loadRetryBtn.disabled = false;
  loadRetryBtn.textContent = t('competition.retry');
});

// ----------------------------------------------------------------------------
// Recovery notices: what the main process had to repair (see main.js
// `recoveryNotices`). Shown until the user dismisses them.
// ----------------------------------------------------------------------------

let recoveryNotices = {};

/** Text of the notice about the rebuilt list of competitions. */
function indexRecoveryText({ cause, competitionCount, damagedCopy, unknownDiscipline }) {
  const key = competitionCount === 0
    ? 'recovery.none'
    : cause === 'damaged' ? 'recovery.damaged' : 'recovery.missing';
  const text = tf(key, { count: competitionCount, file: damagedCopy });
  return unknownDiscipline.length > 0
    ? `${text} ${tf('recovery.checkDiscipline', { names: unknownDiscipline.join(', ') })}`
    : text;
}

/** Text of the notice about the repaired settings file. */
function configRecoveryText({ restored, damagedCopy }) {
  return tf(restored ? 'recovery.configRestored' : 'recovery.configLost', { file: damagedCopy });
}

/** Show the pending notices in the current language and hide the rest. */
function renderRecoveryNotices() {
  for (const [kind, toText] of [['index', indexRecoveryText], ['config', configRecoveryText]]) {
    const notice = recoveryNotices[kind];
    document.getElementById(`${kind}-recovery-banner`).classList.toggle('hidden', !notice);
    if (notice) document.getElementById(`${kind}-recovery-text`).textContent = toText(notice);
  }
}

/** Fetch the notices; called after every load, which is what may repair the list. */
async function refreshRecoveryNotices() {
  if (!window.electronAPI?.recovery) return;
  try {
    recoveryNotices = await window.electronAPI.recovery.get();
    renderRecoveryNotices();
  } catch (err) {
    console.error('Failed to read recovery notices:', err);
  }
}

for (const kind of ['index', 'config']) {
  document.getElementById(`${kind}-recovery-dismiss`).addEventListener('click', async () => {
    delete recoveryNotices[kind];
    renderRecoveryNotices();
    try {
      await window.electronAPI.recovery.dismiss(kind);
    } catch (err) {
      console.error('Failed to dismiss a recovery notice:', err);
    }
  });
}

async function loadCompetitions() {
  if (!window.electronAPI?.competitions) {
    // Web fallback — no competition management available
    selectEl.disabled = true;
    return;
  }

  try {
    const index = await window.electronAPI.competitions.list();
    const competitions = index.competitions || [];
    setListUnavailable(false);

    selectEl.innerHTML = '';

    competitionsList = competitions;

    if (competitions.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = t('competition.empty');
      selectEl.appendChild(opt);
      selectEl.disabled = true;
      activeCompetitionId = null;
      updateCardsState();
      updateDisciplineToggle();
      await refreshCleanup();
      return;
    }

    // Sort by lastModified descending
    const sorted = [...competitions].sort((a, b) =>
      new Date(b.lastModified).getTime() - new Date(a.lastModified).getTime()
    );

    sorted.forEach(comp => {
      const opt = document.createElement('option');
      opt.value = comp.id;
      const date = new Date(comp.createdAt).toLocaleDateString();
      opt.textContent = comp.name + ' (' + date + ')';
      selectEl.appendChild(opt);
    });

    selectEl.disabled = false;

    // Select active competition
    if (index.activeCompetitionId && sorted.find(c => c.id === index.activeCompetitionId)) {
      selectEl.value = index.activeCompetitionId;
      activeCompetitionId = index.activeCompetitionId;
    } else {
      // Default to first
      selectEl.value = sorted[0].id;
      activeCompetitionId = sorted[0].id;
      await window.electronAPI.competitions.setActive(activeCompetitionId);
    }

    updateCardsState();
    updateDisciplineToggle();
    await refreshCleanup();
  } catch (err) {
    console.error('Failed to load competitions:', err);
    setListUnavailable(true);
  } finally {
    await refreshRecoveryNotices(); // never rejects
  }
}

// Discipline toggle
function updateDisciplineToggle() {
  const toggle = document.getElementById('discipline-toggle');
  if (!activeCompetitionId) {
    toggle.style.opacity = '0.4';
    toggle.style.pointerEvents = 'none';
    return;
  }
  toggle.style.opacity = '1';
  toggle.style.pointerEvents = 'auto';
  const comp = competitionsList.find(c => c.id === activeCompetitionId);
  const discipline = (comp && comp.discipline) || 'rally';
  toggle.querySelectorAll('.discipline-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.discipline === discipline);
  });
}

document.querySelectorAll('.discipline-btn').forEach(btn => {
  btn.addEventListener('click', async () => {
    if (!activeCompetitionId || !window.electronAPI?.competitions) return;
    const discipline = btn.dataset.discipline;
    try {
      await window.electronAPI.competitions.setDiscipline(activeCompetitionId, discipline);
      const comp = competitionsList.find(c => c.id === activeCompetitionId);
      if (comp) comp.discipline = discipline;
      updateDisciplineToggle();
    } catch (err) {
      console.error('Failed to set discipline:', err);
      showError('competition.actionFailed', { error: err instanceof Error ? err.message : String(err) });
    }
  });
});

function updateCardsState() {
  const hasComp = Boolean(activeCompetitionId);
  document.querySelectorAll('.card').forEach(card => {
    card.classList.toggle('disabled', !hasComp);
  });
  const delBtn = document.getElementById('competition-delete');
  if (delBtn) delBtn.disabled = !hasComp;
  const renBtn = document.getElementById('competition-rename');
  if (renBtn) renBtn.disabled = !hasComp;
}

// Competition change handler
selectEl.addEventListener('change', async () => {
  const id = selectEl.value;
  if (!id || id === activeCompetitionId) return;

  try {
    await window.electronAPI.competitions.setActive(id);
    activeCompetitionId = id;
    updateCardsState();
    updateDisciplineToggle();
    // The newly active competition may no longer be offered for deletion, and
    // the one left behind may qualify now.
    await refreshCleanup();
  } catch (err) {
    console.error('Failed to set active competition:', err);
    // Nothing changed, so show the competition that is still the active one.
    selectEl.value = activeCompetitionId ?? '';
    showError('competition.actionFailed', { error: err instanceof Error ? err.message : String(err) });
  }
});

// New competition — inline form
const barSelect = document.getElementById('competition-bar-select');
const barCreate = document.getElementById('competition-bar-create');
const nameInput = document.getElementById('competition-name-input');
const confirmBtn = document.getElementById('competition-create-confirm');
const cancelBtn = document.getElementById('competition-create-cancel');
const pickFolderBtn = document.getElementById('competition-pick-folder');
const folderText = document.getElementById('competition-folder-text');

// Folder picked for the next-created competition. Persists only across
// the create form's lifetime — reset on every showCreateForm() so a
// stale pick from a previous "+ New" doesn't silently apply later.
let pendingWorkingDir = null;
// Tracks whether the auto-open picker has already been attempted for
// this create session. After a cancel, the OK button flips to
// "Vytvořit bez složky" so the user has a single deliberate path to
// commit without a folder — without it, repeatedly hitting Enter just
// re-opens the cancelled dialog (feedback 2026-05-03 follow-up: user
// shouldn't have to click an explicit "pick folder" button).
let attemptedAutoPick = false;
// Guard against re-entering the OK handler while the native folder
// dialog is open (Enter held down, double-click on OK).
let confirmInFlight = false;

function updateFolderDisplay() {
  if (pendingWorkingDir) {
    folderText.textContent = t('competition.folderSet').replace('{path}', pendingWorkingDir);
    folderText.title = pendingWorkingDir;
    folderText.classList.add('has-folder');
  } else {
    folderText.textContent = t('competition.folderHint');
    folderText.removeAttribute('title');
    folderText.classList.remove('has-folder');
  }
  // Mirror the OK button label so the user always knows what their next
  // click does:
  //   • folder picked          → "Vytvořit"               (creates with folder)
  //   • no folder, no attempt  → "Vytvořit a vybrat složku" (auto-opens picker)
  //   • no folder, picker cancelled → "Vytvořit bez složky" (commits w/o folder)
  if (confirmBtn) {
    if (pendingWorkingDir) {
      confirmBtn.textContent = t('competition.createConfirmReady');
    } else if (attemptedAutoPick) {
      confirmBtn.textContent = t('competition.createConfirmNoFolder');
    } else {
      confirmBtn.textContent = t('competition.createConfirm');
    }
  }
}

function showCreateForm() {
  barSelect.classList.add('hidden');
  barCreate.classList.remove('hidden');
  nameInput.value = t('competition.defaultName');
  nameInput.focus();
  nameInput.select();
  pendingWorkingDir = null;
  attemptedAutoPick = false;
  updateFolderDisplay();
}

function hideCreateForm() {
  barCreate.classList.add('hidden');
  barSelect.classList.remove('hidden');
  pendingWorkingDir = null;
  attemptedAutoPick = false;
}

// Discriminated result so callers can tell cancel apart from real failure
// and from validation rejection (UNC / device path):
//   • { ok: true, path: '<abs>' }   — user picked and main.js validated
//   • { ok: true, path: null }      — user clicked Cancel (genuine cancel)
//   • { ok: false, reason, message? } — real error or validation rejection;
//     `reason` is one of 'unavailable' | 'invalid-path' | 'error'.
//
// Round-5 fix: the previous shape returned `null` for cancel AND validation
// rejection AND real failures, and the caller treated all three as "user
// cancelled". A UNC pick (a normal corporate-network choice) silently
// flipped the OK button to "Vytvořit bez složky" with no explanation.
async function pickFolder(opts = {}) {
  if (!window.electronAPI?.pickDirectory) return { ok: false, reason: 'unavailable' };
  const dialogTitle = opts.title || (currentLocale === 'cs'
    ? `Vyberte složku pro soutěž "${nameInput.value.trim() || ''}"`.trim()
    : `Pick folder for competition "${nameInput.value.trim() || ''}"`.trim());
  let picked;
  try {
    picked = await window.electronAPI.pickDirectory(pendingWorkingDir, dialogTitle);
  } catch (err) {
    console.error('Folder pick failed:', err);
    return { ok: false, reason: 'error', message: err instanceof Error ? err.message : String(err) };
  }
  // Backward-compat: old main.js returned a bare string|null. New main.js
  // returns the discriminated object. Accept either so a stale Electron
  // build paired with new renderer doesn't hard-crash.
  if (typeof picked === 'string' && picked) {
    pendingWorkingDir = picked;
    updateFolderDisplay();
    return { ok: true, path: picked };
  }
  if (picked === null || picked === undefined) {
    return { ok: true, path: null };
  }
  if (picked.canceled === true) {
    return { ok: true, path: null };
  }
  if (picked.canceled === false && picked.error === 'invalid-path') {
    return { ok: false, reason: 'invalid-path', raw: picked.raw };
  }
  if (picked.canceled === false && typeof picked.path === 'string' && picked.path) {
    pendingWorkingDir = picked.path;
    updateFolderDisplay();
    return { ok: true, path: picked.path };
  }
  // Unknown shape — treat as failure rather than silent no-op so a future
  // protocol drift surfaces instead of producing a stuck launcher.
  return { ok: false, reason: 'error', message: 'unexpected pick-directory response' };
}

// Show a localized error to the user when an IPC operation fails. We use
// a plain alert() rather than a toast widget because the launcher renderer
// is intentionally framework-free (vanilla JS) and adding a notification
// system here just for two error paths would be disproportionate. The
// messages live in the translation tables so the user sees them in the
// language they picked, not console-only English.
function showError(key, vars = {}) {
  alert(tf(key, vars));
}

async function confirmCreate() {
  if (confirmInFlight) return;
  const name = nameInput.value.trim();
  if (!name) return;
  if (!window.electronAPI?.competitions) return;

  confirmInFlight = true;
  try {
    // Auto-open the folder dialog the FIRST time OK / Enter fires. If
    // the user cancels, `attemptedAutoPick` flips and the next OK
    // commits without a folder (the button label flips too — see
    // updateFolderDisplay). The dedicated "Změnit" button remains
    // available for users who change their mind during the create
    // session. Feedback 2026-05-03: "the folder dialog should open
    // automatically, with appropriate title".
    if (!pendingWorkingDir && !attemptedAutoPick) {
      attemptedAutoPick = true;
      const picked = await pickFolder();
      if (!picked.ok) {
        // Real failure (IPC threw, validation rejected). Surface a
        // localized message so the user knows their pick wasn't lost
        // to a silent cancel — round-5 follow-up to feedback 2026-05-03.
        if (picked.reason === 'invalid-path') {
          showError('competition.folderRejected');
        } else if (picked.reason !== 'unavailable') {
          showError('competition.folderPickFailed', { error: picked.message || picked.reason });
        }
        // Reset so the next OK click re-opens the picker rather than
        // committing without a folder; the user has signalled they want
        // a folder by triggering this branch.
        attemptedAutoPick = false;
        updateFolderDisplay();
        return;
      }
      if (picked.path === null) {
        // Genuine cancel — leave the form open so the user can re-pick
        // ("Změnit") or click OK again to commit without a folder.
        // The button label now reads "Vytvořit bez složky", so the next
        // click is intentional, not a continuation of the same action.
        updateFolderDisplay();
        return;
      }
    }
    // Pass workingDir if user picked one — main.js validates it again
    // (UNC, length, on-disk) before persisting.
    const metadata = await window.electronAPI.competitions.create(name, pendingWorkingDir || undefined);
    hideCreateForm();
    await loadCompetitions();
    selectEl.value = metadata.id;
    activeCompetitionId = metadata.id;
    updateCardsState();
    // Surface workingDirRejected (main.js sets this when validateUserDir
    // refuses the pick at create time — e.g. the folder vanished between
    // pick and create). Without this, the user's pick disappears silently.
    if (metadata && metadata.workingDirRejected) {
      showError('competition.workingDirDropped');
    }
  } catch (err) {
    console.error('Failed to create competition:', err);
    showError('competition.createFailed', { error: err instanceof Error ? err.message : String(err) });
  } finally {
    confirmInFlight = false;
  }
}

newBtn.addEventListener('click', showCreateForm);
cancelBtn.addEventListener('click', hideCreateForm);
confirmBtn.addEventListener('click', confirmCreate);
if (pickFolderBtn) pickFolderBtn.addEventListener('click', async () => {
  const r = await pickFolder();
  if (!r.ok) {
    if (r.reason === 'invalid-path') showError('competition.folderRejected');
    else if (r.reason !== 'unavailable') showError('competition.folderPickFailed', { error: r.message || r.reason });
  }
});
nameInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') confirmCreate();
  if (e.key === 'Escape') hideCreateForm();
});

// Delete competition — inline confirmation
const deleteBtn = document.getElementById('competition-delete');
const barDelete = document.getElementById('competition-bar-delete');
const deleteConfirmText = document.getElementById('delete-confirm-text');
const deleteConfirmBtn = document.getElementById('competition-delete-confirm');
const deleteCancelBtn = document.getElementById('competition-delete-cancel');

function showDeleteConfirm() {
  if (!activeCompetitionId) return;
  const opt = selectEl.options[selectEl.selectedIndex];
  const name = opt ? opt.textContent : activeCompetitionId;
  const msg = t('competition.deleteConfirmText').replace('{name}', name);
  deleteConfirmText.textContent = msg;
  barSelect.classList.add('hidden');
  barDelete.classList.remove('hidden');
}

function hideDeleteConfirm() {
  barDelete.classList.add('hidden');
  barSelect.classList.remove('hidden');
}

async function confirmDelete() {
  if (!activeCompetitionId || !window.electronAPI?.competitions) return;
  try {
    const result = await window.electronAPI.competitions.delete(activeCompetitionId);
    hideDeleteConfirm();
    activeCompetitionId = result.activeCompetitionId;
    await loadCompetitions();
    updateCardsState();
  } catch (err) {
    console.error('Failed to delete competition:', err);
    showError('competition.actionFailed', { error: err instanceof Error ? err.message : String(err) });
  }
}

deleteBtn.addEventListener('click', showDeleteConfirm);
deleteCancelBtn.addEventListener('click', hideDeleteConfirm);
deleteConfirmBtn.addEventListener('click', confirmDelete);

// ============================================================================
// Rename competition — inline form (feedback 2026-05-30)
// ============================================================================

const renameBtn = document.getElementById('competition-rename');
const barRename = document.getElementById('competition-bar-rename');
const renameInput = document.getElementById('competition-rename-input');
const renameConfirmBtn = document.getElementById('competition-rename-confirm');
const renameCancelBtn = document.getElementById('competition-rename-cancel');
let renameInFlight = false;

function showRenameForm() {
  if (!activeCompetitionId) return;
  const comp = competitionsList.find(c => c.id === activeCompetitionId);
  barSelect.classList.add('hidden');
  barRename.classList.remove('hidden');
  // Prefill with the current name (not the "name (date)" select label) so the
  // user edits the real value, not the decorated dropdown text.
  renameInput.value = (comp && comp.name) || '';
  renameInput.focus();
  renameInput.select();
}

function hideRenameForm() {
  barRename.classList.add('hidden');
  barSelect.classList.remove('hidden');
}

async function confirmRename() {
  if (renameInFlight) return;
  if (!activeCompetitionId || !window.electronAPI?.competitions) return;
  const name = renameInput.value.trim();
  if (!name) return;
  renameInFlight = true;
  try {
    await window.electronAPI.competitions.rename(activeCompetitionId, name);
    hideRenameForm();
    // Reload so the dropdown label + lastModified sort order reflect the
    // new name; loadCompetitions re-selects the active competition.
    await loadCompetitions();
  } catch (err) {
    console.error('Failed to rename competition:', err);
    showError('competition.renameFailed', { error: err instanceof Error ? err.message : String(err) });
  } finally {
    renameInFlight = false;
  }
}

renameBtn.addEventListener('click', showRenameForm);
renameCancelBtn.addEventListener('click', hideRenameForm);
renameConfirmBtn.addEventListener('click', confirmRename);
renameInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') confirmRename();
  if (e.key === 'Escape') hideRenameForm();
});

// ============================================================================
// Cleanup suggestions
// ============================================================================

// Which competitions qualify is decided by the main process
// (lib/cleanupCandidates.js): not changed for over 30 days, or over the limit
// of 10, and never the active one.

const cleanupBanner = document.getElementById('cleanup-banner');
const cleanupText = document.getElementById('cleanup-text');
const cleanupActionBtn = document.getElementById('cleanup-action');
const cleanupDismissBtn = document.getElementById('cleanup-dismiss');
const cleanupDialog = document.getElementById('cleanup-dialog');
const cleanupTitle = document.getElementById('cleanup-title');
const cleanupWarning = document.getElementById('cleanup-warning');
const cleanupList = document.getElementById('cleanup-list');
const cleanupStatus = document.getElementById('cleanup-status');
const cleanupError = document.getElementById('cleanup-error');
const cleanupSpared = document.getElementById('cleanup-spared');
const cleanupCancelBtn = document.getElementById('cleanup-cancel');
const cleanupCancelLabel = document.getElementById('cleanup-cancel-label');
const cleanupConfirmBtn = document.getElementById('cleanup-confirm');
const cleanupConfirmLabel = document.getElementById('cleanup-confirm-label');

let cleanupCandidates = [];
// What the open dialog shows. Kept apart from `cleanupCandidates`, which a
// refresh may replace meanwhile: only competitions the user has read are deleted.
let cleanupListed = [];
// Hidden by the user for this visit; without it every reload of the list would
// bring the banner straight back.
let cleanupDismissed = false;
// While a delete runs the dialog can be neither closed nor confirmed again.
let cleanupInFlight = false;

/** Translate `key` and fill its `{placeholders}`; names may contain "$&". */
function tf(key, vars) {
  return Object.entries(vars).reduce((msg, [k, v]) => msg.replace(`{${k}}`, () => String(v)), t(key));
}

/** Ask the main process for the current candidates and redraw the banner. */
async function refreshCleanup() {
  let found = [];
  try {
    found = await window.electronAPI.competitions.cleanupCandidates();
  } catch (err) {
    // Only a suggestion is lost; the competitions themselves are listed.
    console.error('Failed to look for old competitions:', err);
  }
  // The active competition may have been switched while the answer was on its way.
  cleanupCandidates = found.filter(c => c.competition.id !== activeCompetitionId);
  renderCleanupBanner();
}

/** Banner text; the count it announces must match what the dialog will list. */
function cleanupBannerText() {
  const count = cleanupCandidates.length;
  const old = cleanupCandidates.filter(c => c.reason === 'age').length;
  if (old === 0) return tf('competition.cleanupExcess', { count: competitionsList.length });
  if (old === count) return tf('competition.cleanupMsg', { count });
  return tf('competition.cleanupMixed', { count, old, excess: count - old });
}

function renderCleanupBanner() {
  cleanupText.textContent = cleanupBannerText();
  cleanupBanner.classList.toggle('hidden', cleanupDismissed || cleanupCandidates.length === 0);
}

/** Set a message line of the dialog; an empty text hides it. */
function setCleanupLine(el, text) {
  el.textContent = text;
  el.classList.toggle('hidden', !text);
}

/** Show another translation in `el`, one that survives a switch of the language. */
function setI18nText(el, key) {
  el.dataset.i18n = key;
  el.textContent = t(key);
}

/** Comma-separated names for the messages of the dialog. */
const namesOf = (candidates) => candidates.map(c => c.competition.name).join(', ');

/**
 * List exactly what "Delete" will remove: name, reason, last change, photo
 * count. With nothing left to delete the dialog is open only to say what was
 * spared, so it offers just "Close".
 */
function renderCleanupDialog() {
  const finished = cleanupListed.length === 0;
  setI18nText(cleanupTitle, finished ? 'competition.cleanupDone' : 'competition.cleanupTitle');
  setI18nText(cleanupCancelLabel, finished ? 'competition.cleanupClose' : 'competition.cancelDelete');
  for (const el of [cleanupWarning, cleanupList, cleanupConfirmBtn]) el.classList.toggle('hidden', finished);
  cleanupList.replaceChildren(...cleanupListed.map(({ competition, changedAt, reason, daysOld }) => {
    const row = document.createElement('li');
    const name = document.createElement('strong');
    name.textContent = competition.name;
    const detail = document.createElement('span');
    const why = reason === 'age'
      ? tf('competition.cleanupReasonAge', { days: daysOld })
      : t('competition.cleanupReasonExcess');
    const facts = tf('competition.cleanupDetail', {
      // The date the rule decided by; `lastModified` itself may be unreadable.
      date: new Date(changedAt).toLocaleDateString(currentLocale),
      photos: competition.photoCount || 0,
    });
    detail.textContent = `${why} · ${facts}`;
    row.append(name, detail);
    return row;
  }));
  cleanupConfirmLabel.textContent = tf('competition.cleanupConfirm', { count: cleanupListed.length });
  cleanupConfirmBtn.disabled = cleanupInFlight;
  cleanupCancelBtn.disabled = cleanupInFlight;
}

function showCleanupDialog() {
  if (cleanupCandidates.length === 0) return;
  cleanupListed = cleanupCandidates;
  setCleanupLine(cleanupStatus, '');
  setCleanupLine(cleanupError, '');
  setCleanupLine(cleanupSpared, '');
  renderCleanupDialog();
  cleanupDialog.showModal();
}

/**
 * What to do with a listed competition, asked right before deleting it: the
 * user confirmed what the dialog showed, and it may have been opened, edited or
 * deleted since (a switch still in flight, a second running copy of the app).
 * Same condition as `isStillCandidate` in frontend/competitions/src/cleanup.ts.
 *
 * @returns {Promise<'delete'|'spare'|'gone'>}
 */
async function recheckCleanupCandidate(listed) {
  const { id } = listed.competition;
  const current = (await window.electronAPI.competitions.cleanupCandidates())
    .find(c => c.competition.id === id);
  if (current) return current.changedAt <= listed.changedAt ? 'delete' : 'spare';
  // No longer a candidate: either it is in use again, or it does not exist.
  const { competitions } = await window.electronAPI.competitions.list();
  return competitions.some(c => c.id === id) ? 'spare' : 'gone';
}

/**
 * Delete the given candidates one by one; a failure does not stop the others.
 * Counterpart of `deleteCandidates` in frontend/competitions/src/cleanup.ts.
 *
 * @returns {Promise<{failed: object[], spared: object[]}>} what was NOT
 *   deleted: a retry makes sense for `failed`, but would be refused every time
 *   for `spared`, because it compares with the same old list. One already
 *   deleted elsewhere is in neither: the user has what they asked for.
 */
async function deleteCleanupCandidates(candidates) {
  const outcome = { failed: [], spared: [] };
  for (const [i, candidate] of candidates.entries()) {
    const { id, name } = candidate.competition;
    setCleanupLine(cleanupStatus, tf('competition.cleanupProgress', { current: i + 1, total: candidates.length, name }));
    try {
      const verdict = await recheckCleanupCandidate(candidate);
      if (verdict === 'spare') outcome.spared.push(candidate);
      if (verdict === 'delete') await window.electronAPI.competitions.delete(id);
    } catch (err) {
      console.error('Failed to clean up competition', id, err);
      outcome.failed.push(candidate);
    }
  }
  return outcome;
}

/**
 * Delete everything listed, then close, or say what is left and why. Only what
 * could not be deleted stays listed, so the same button retries exactly that.
 */
async function confirmCleanup() {
  if (cleanupInFlight) return;
  cleanupInFlight = true;
  setCleanupLine(cleanupError, '');
  setCleanupLine(cleanupSpared, '');
  renderCleanupDialog();
  const { failed, spared } = await deleteCleanupCandidates(cleanupListed);
  await loadCompetitions();
  cleanupInFlight = false;
  setCleanupLine(cleanupStatus, '');
  if (failed.length === 0 && spared.length === 0) {
    cleanupDialog.close();
    return;
  }
  cleanupListed = failed;
  setCleanupLine(cleanupError, failed.length > 0 ? tf('competition.cleanupPartial', { names: namesOf(failed) }) : '');
  setCleanupLine(cleanupSpared, spared.length > 0 ? tf('competition.cleanupSpared', { names: namesOf(spared) }) : '');
  renderCleanupDialog();
  // The outcome must be seen even if the browser closed the dialog after all.
  if (!cleanupDialog.open) cleanupDialog.showModal();
}

cleanupDismissBtn.addEventListener('click', () => {
  cleanupDismissed = true;
  renderCleanupBanner();
});
cleanupActionBtn.addEventListener('click', showCleanupDialog);
cleanupCancelBtn.addEventListener('click', () => cleanupDialog.close());
cleanupConfirmBtn.addEventListener('click', confirmCleanup);
// Hiding a running delete would look like it was stopped. Escape fires
// `cancel`, but Chromium honours a prevented `cancel` only once and closes the
// dialog on the second press, so the key itself is swallowed as well.
cleanupDialog.addEventListener('cancel', (e) => {
  if (cleanupInFlight) e.preventDefault();
});
document.addEventListener('keydown', (e) => {
  if (cleanupInFlight && e.key === 'Escape') e.preventDefault();
});

// ============================================================================
// Card navigation
// ============================================================================

document.querySelectorAll('.card').forEach(card => {
  const navigate = () => {
    if (!activeCompetitionId) return;
    const appName = card.dataset.app;
    if (window.electronAPI) {
      window.electronAPI.navigateToApp(appName, activeCompetitionId);
    } else {
      // Fallback for testing in browser
      window.location.href = `../${appName}/index.html?competitionId=${encodeURIComponent(activeCompetitionId)}`;
    }
  };

  card.addEventListener('click', navigate);
  card.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      navigate();
    }
  });
});

// ============================================================================
// Language switcher
// ============================================================================

document.querySelectorAll('.lang-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    if (!btn.dataset.lang) return; // skip the help-tour button (shares the style)
    setLocale(btn.dataset.lang);
  });
});

// ============================================================================
// Onboarding tour (driver.js, vendored — global `window.driver.js.driver`)
// ============================================================================

const LAUNCHER_TOUR_KEY = 'airq.launcher.onboarding.v1';

function startLauncherTour() {
  const driverFn = window.driver && window.driver.js && window.driver.js.driver;
  if (typeof driverFn !== 'function') return;
  const d = driverFn({
    showProgress: true,
    allowClose: true,
    overlayOpacity: 0.6,
    nextBtnText: t('tour.next'),
    prevBtnText: t('tour.prev'),
    doneBtnText: t('tour.done'),
    steps: [
      { popover: { title: t('tour.welcome.title'), description: t('tour.welcome.body') } },
      { element: '#competition-bar-select', popover: { title: t('tour.competition.title'), description: t('tour.competition.body'), side: 'bottom', align: 'start' } },
      { element: '#discipline-toggle', popover: { title: t('tour.discipline.title'), description: t('tour.discipline.body'), side: 'bottom', align: 'start' } },
      { element: '[data-app="map-corridors"]', popover: { title: t('tour.tools.title'), description: t('tour.tools.body'), side: 'top', align: 'start' } },
      { element: '#help-tour-btn', popover: { title: t('tour.help.button'), description: t('tour.welcome.body'), side: 'left', align: 'start' } },
    ],
  });
  d.drive();
}

function markLauncherTourSeen() {
  try { localStorage.setItem(LAUNCHER_TOUR_KEY, new Date().toISOString()); } catch { /* best-effort */ }
}

const helpTourBtn = document.getElementById('help-tour-btn');
if (helpTourBtn) {
  helpTourBtn.addEventListener('click', () => {
    markLauncherTourSeen();
    startLauncherTour();
  });
}

// ============================================================================
// Initialize
// ============================================================================

(async () => {
  const locale = await getLocale();
  currentLocale = locale;
  applyTranslations(locale);
  updateLangButtons(locale);
  document.documentElement.lang = locale;
  // Set initial menu language
  if (window.electronAPI?.setMenuLocale) {
    const storageValue = locale === 'cs' ? 'cz' : locale;
    window.electronAPI.setMenuLocale(storageValue);
  }
  // Load competitions
  await loadCompetitions();
  // First-run onboarding tour (once; replayable from the ? button). Mark "seen"
  // only when it actually fires, so closing the window in the 500ms window
  // doesn't permanently suppress onboarding without ever showing it.
  let tourSeen = false;
  try { tourSeen = localStorage.getItem(LAUNCHER_TOUR_KEY) !== null; } catch { tourSeen = true; }
  if (!tourSeen) {
    setTimeout(() => { markLauncherTourSeen(); startLauncherTour(); }, 500);
  }
})();
