import { settings, saveSettings } from './Settings';

type Screen = 'boot' | 'calib' | 'main' | 'options' | 'credits' | 'pause' | 'resume';

export interface MenuHandlers {
  hasSave(): boolean;
  onContinue(): void;
  onNew(): void;
  /** capítulo 2 liberado? */
  hasChapter2(): boolean;
  onChapter2(): void;
  onResume(): void;
  onQuit(): void;
  /** primeiro toque do jogador (libera o áudio do navegador) */
  onFirstInput(): void;
  onSelect(): void;
  onMove(): void;
}

const $ = (sel: string) => document.querySelector(sel) as HTMLElement;

/** Menus no estilo OSD de videocassete: setas/mouse pra escolher, Enter/clique pra confirmar. */
export class Menu {
  screen: Screen | null = null;
  private back: Screen = 'main';
  private sel = 0;
  private items: HTMLElement[] = [];

  constructor(private h: MenuHandlers) {
    document.querySelectorAll<HTMLElement>('#menu [data-act]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        this.act(el.dataset.act!);
      });
      el.addEventListener('mouseenter', () => {
        const i = this.items.indexOf(el);
        if (i >= 0 && i !== this.sel) {
          this.sel = i;
          this.paint();
          this.h.onMove();
        }
      });
    });

    $('#m-boot').addEventListener('click', () => this.bootNext());
    addEventListener('keydown', (e) => this.key(e));

    this.bindOptions();
    this.bindCalibration();
  }

  get open(): boolean {
    return this.screen !== null;
  }

  show(s: Screen | null): void {
    document.querySelectorAll<HTMLElement>('#menu .screen').forEach((el) => el.classList.remove('on'));
    this.screen = s;
    if (!s) return;
    const root = $(`#m-${s}`);
    root.classList.add('on');
    if (s === 'main') {
      const cont = root.querySelector<HTMLElement>('[data-act="continue"]')!;
      cont.style.display = this.h.hasSave() ? '' : 'none';
      const c2 = root.querySelector<HTMLElement>('[data-act="cap2"]');
      if (c2) c2.style.display = this.h.hasChapter2() ? '' : 'none';
    }
    if (s === 'options') this.refreshOptions();
    this.items = [...root.querySelectorAll<HTMLElement>('li[data-act]')].filter((el) => el.style.display !== 'none');
    this.sel = 0;
    this.paint();
  }

  private paint(): void {
    this.items.forEach((el, i) => el.classList.toggle('sel', i === this.sel));
  }

  private bootNext(): void {
    if (this.screen !== 'boot') return;
    this.h.onFirstInput();
    this.h.onSelect();
    this.show(settings.calibrated ? 'main' : 'calib');
  }

  private key(e: KeyboardEvent): void {
    if (!this.screen) return;
    if (this.screen === 'boot') {
      this.bootNext();
      return;
    }
    if (e.code === 'ArrowDown' || e.code === 'KeyS') {
      this.sel = (this.sel + 1) % Math.max(1, this.items.length);
      this.paint();
      this.h.onMove();
    } else if (e.code === 'ArrowUp' || e.code === 'KeyW') {
      this.sel = (this.sel - 1 + this.items.length) % Math.max(1, this.items.length);
      this.paint();
      this.h.onMove();
    } else if (e.code === 'Enter' || e.code === 'Space') {
      e.preventDefault();
      const el = this.items[this.sel];
      if (el) this.act(el.dataset.act!);
    } else if (e.code === 'Backspace' && (this.screen === 'options' || this.screen === 'credits')) {
      this.act('back');
    }
  }

  private act(a: string): void {
    this.h.onSelect();
    switch (a) {
      case 'continue': this.h.onContinue(); break;
      case 'new': this.h.onNew(); break;
      case 'cap2': this.h.onChapter2(); break;
      case 'resume': this.h.onResume(); break;
      case 'quit': this.h.onQuit(); break;
      case 'options':
        this.back = this.screen === 'pause' ? 'pause' : 'main';
        this.show('options');
        break;
      case 'credits': this.show('credits'); break;
      case 'back': this.show(this.back); break;
      case 'calib-ok':
        settings.calibrated = true;
        saveSettings();
        this.show('main');
        break;
    }
  }

  // --- Opções ---------------------------------------------------------------

  private bindOptions(): void {
    document.querySelectorAll<HTMLInputElement>('#m-options input[data-opt]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const key = inp.dataset.opt as keyof typeof settings;
        if (inp.type === 'checkbox') (settings as unknown as Record<string, unknown>)[key] = inp.checked;
        else (settings as unknown as Record<string, unknown>)[key] = parseFloat(inp.value);
        saveSettings();
        this.refreshOptions(false);
      });
    });
  }

  private refreshOptions(setInputs = true): void {
    document.querySelectorAll<HTMLInputElement>('#m-options input[data-opt]').forEach((inp) => {
      const key = inp.dataset.opt as keyof typeof settings;
      const v = settings[key];
      if (setInputs) {
        if (inp.type === 'checkbox') inp.checked = !!v;
        else inp.value = String(v);
      }
      const out = inp.parentElement!.querySelector('output');
      if (out) {
        if (key === 'fov') out.textContent = `${Math.round(v as number)}°`;
        else if (key === 'volume' || key === 'ambience' || key === 'vhs') out.textContent = `${Math.round((v as number) * 100)}%`;
        else if (typeof v === 'number') out.textContent = (v as number).toFixed(2);
      }
    });
  }

  // --- Calibração de brilho ----------------------------------------------------

  private bindCalibration(): void {
    const range = $('#calib-range') as HTMLInputElement;
    const paint = () => {
      const b = settings.brightness;
      // mesmos tons escuros que o jogo usa; o da esquerda deve quase sumir
      const syms = document.querySelectorAll<HTMLElement>('.calib-sym');
      [0.0018, 0.006, 0.02].forEach((lin, i) => {
        const g = Math.pow(lin, 1 / b);
        const s = g <= 0.0031308 ? g * 12.92 : 1.055 * Math.pow(g, 1 / 2.4) - 0.055;
        const c = Math.round(Math.min(1, s) * 255);
        if (syms[i]) syms[i].style.background = `rgb(${c},${c},${c})`;
      });
    };
    range.value = String(settings.brightness);
    range.addEventListener('input', () => {
      settings.brightness = parseFloat(range.value);
      saveSettings();
      paint();
    });
    paint();
  }
}
