// Opções do jogador, salvas no navegador (localStorage).

export interface Settings {
  sensitivity: number; // multiplicador do mouse (0.3 a 3)
  volume: number; // volume geral (0 a 1)
  ambience: number; // volume da ambiência (0 a 1)
  brightness: number; // brilho/gama (0.7 a 1.6)
  fov: number; // campo de visão (60 a 95)
  vhs: number; // intensidade do efeito de fita (0 a 1)
  ps1: boolean; // dithering + vértices tremendo estilo PS1
  calibrated: boolean; // já passou pela tela de calibração de brilho
}

const KEY = 'fita03-settings';

const DEFAULTS: Settings = {
  sensitivity: 1,
  volume: 0.85,
  ambience: 0.8,
  brightness: 1,
  fov: 72,
  vhs: 1,
  ps1: true,
  calibrated: false,
};

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch { /* sem storage: usa o padrão */ }
  return { ...DEFAULTS };
}

export const settings: Settings = load();

const listeners: (() => void)[] = [];

/** Chama `fn` agora e toda vez que uma opção mudar. */
export function onSettings(fn: () => void): void {
  listeners.push(fn);
  fn();
}

export function saveSettings(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch { /* ok */ }
  for (const fn of listeners) fn();
}

// --- Progresso salvo (checkpoint) ------------------------------------------------

const SAVE_KEY = 'fita03-save';

export function loadProgress<T>(): T | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

/** Capítulos liberados (sobrevive a "nova fita"). */
export function unlockChapter(n: number): void {
  try { localStorage.setItem('fita03-cap', String(Math.max(n, chapterUnlocked()))); } catch { /* ok */ }
}
export function chapterUnlocked(): number {
  try { return Number(localStorage.getItem('fita03-cap') ?? '1') || 1; } catch { return 1; }
}

export function saveProgress(data: unknown): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(data));
  } catch { /* ok */ }
}

export function clearProgress(): void {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch { /* ok */ }
}

/** Marca pra, depois de recarregar a página, ir direto pra "continuar". */
export function setAutoContinue(on: boolean): void {
  try {
    if (on) sessionStorage.setItem('fita03-auto', '1');
    else sessionStorage.removeItem('fita03-auto');
  } catch { /* ok */ }
}

export function takeAutoContinue(): boolean {
  try {
    const v = sessionStorage.getItem('fita03-auto') === '1';
    sessionStorage.removeItem('fita03-auto');
    return v;
  } catch {
    return false;
  }
}
