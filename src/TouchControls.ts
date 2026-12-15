import type { Input } from './Input';

/**
 * Controles na tela pro celular (paisagem).
 *
 *  ┌──────────────────────────────────────────────────────────────┐
 *  │ ⏸                                           INV   🔦 T  📱 F │
 *  │                                                              │
 *  │   (metade esquerda: analógico     (metade direita: arrastar  │
 *  │    aparece onde o dedo encostar;   o dedo pra olhar; toque   │
 *  │    empurrou até o fim = correr)    curto avança as falas)    │
 *  │                                      CAM Q   MOV ␣    R      │
 *  │                                        E    🎯 MIRAR  ATIRAR │
 *  └──────────────────────────────────────────────────────────────┘
 *
 * Tudo vira tecla/mouse "de mentira" no Input, então o resto do jogo não muda nada.
 */

type Mode = 'hidden' | 'play' | 'scene';

const CSS = `
#touch { position: fixed; inset: 0; z-index: 40; pointer-events: none; display: none; touch-action: none; }
#touch.on { display: block; }
#touch .zone { position: absolute; top: 0; bottom: 0; pointer-events: auto; touch-action: none; }
#touch .zone.left { left: 0; width: 42%; }
#touch .zone.right { right: 0; width: 58%; }
#touch.scene .zone { pointer-events: none; }
#touch .stick { position: absolute; width: 120px; height: 120px; margin: -60px 0 0 -60px; border-radius: 50%;
  border: 2px solid rgba(255,255,255,.22); background: rgba(255,255,255,.04); display: none; pointer-events: none; }
#touch .stick i { position: absolute; left: 50%; top: 50%; width: 48px; height: 48px; margin: -24px 0 0 -24px; border-radius: 50%;
  background: rgba(255,255,255,.28); }
#touch .stick.run { border-color: rgba(255,90,90,.6); }
#touch .btn { position: absolute; pointer-events: auto; touch-action: none; display: flex; align-items: center; justify-content: center;
  border-radius: 50%; border: 2px solid rgba(255,255,255,.28); background: rgba(10,10,10,.35); color: rgba(255,255,255,.85);
  font: bold 13px "Courier New", monospace; letter-spacing: 1px; text-align: center; line-height: 1.05; user-select: none; -webkit-user-select: none; }
#touch .btn.on { background: rgba(255,255,255,.28); color: #000; }
#touch .btn.big { width: 86px; height: 86px; font-size: 14px; }
#touch .btn.mid { width: 64px; height: 64px; }
#touch .btn.small { width: 50px; height: 50px; font-size: 12px; }
#touch.scene .btn.play { display: none; }
#touch.play .btn.scene { display: none; }
body.touch #hint { display: none; }
body.touch #vhs { font-size: 15px; top: 12px; left: 64px; }
body.touch #timecode { font-size: 13px; bottom: 10px; left: 20px; }
body.touch #ammo { font-size: 20px; bottom: auto; top: 96px; right: 26px; }
body.touch #objective { font-size: 12px !important; }
body.touch #subtitle { font-size: 15px !important; bottom: 120px; }
body.touch #prompt { font-size: 15px !important; }
`;

export class TouchControls {
  private root = document.createElement('div');
  private stick = document.createElement('div');
  private knob = document.createElement('i');
  private stickId: number | null = null;
  private stickOrigin = { x: 0, y: 0 };
  private lookId: number | null = null;
  private lookLast = { x: 0, y: 0 };
  private keys = new Set<string>();
  private aimToggle = false;
  private mode: Mode = 'hidden';
  /** sensibilidade do arrastar pra olhar */
  lookGain = 1.5;

  constructor(private input: Input) {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    document.body.classList.add('touch');
    this.root.id = 'touch';
    this.stick.className = 'stick';
    this.stick.appendChild(this.knob);

    const left = this.zone('left');
    const right = this.zone('right');
    this.root.append(left, right, this.stick);
    this.bindStick(left);
    this.bindLook(right);

    // botões (posição em px a partir dos cantos)
    const b = (label: string, cls: string, pos: Partial<Record<'left' | 'right' | 'top' | 'bottom', number>>, down: () => void, up?: () => void) => {
      const el = document.createElement('div');
      el.className = `btn ${cls}`;
      el.innerHTML = label;
      for (const [k, v] of Object.entries(pos)) (el.style as unknown as Record<string, string>)[k] = `${v}px`;
      el.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); el.classList.add('on'); down(); }, { passive: false });
      const end = (e: Event) => { e.preventDefault(); el.classList.remove('on'); up?.(); };
      el.addEventListener('touchend', end, { passive: false });
      el.addEventListener('touchcancel', end, { passive: false });
      this.root.appendChild(el);
      return el;
    };
    const hold = (code: string) => [() => this.input.press(code), () => this.input.release(code)] as const;
    const tap = (code: string) => () => { this.input.press(code); setTimeout(() => this.input.release(code), 80); };

    // jogo
    b('ATIRAR', 'big play', { right: 22, bottom: 24 }, () => this.input.mousePress(0), () => this.input.mouseRelease(0));
    const aim = b('🎯<br>MIRAR', 'mid play', { right: 122, bottom: 30 }, () => {
      this.aimToggle = !this.aimToggle;
      if (this.aimToggle) this.input.mousePress(2); else this.input.mouseRelease(2);
      aim.style.borderColor = this.aimToggle ? 'rgba(255,90,90,.8)' : '';
    });
    b('E', 'mid play', { right: 200, bottom: 30 }, ...hold('KeyE'));
    b('R', 'small play', { right: 34, bottom: 124 }, tap('KeyR'));
    b('MOV<br>␣', 'small play', { right: 98, bottom: 112 }, tap('Space'));
    b('CAM<br>Q', 'small play', { right: 162, bottom: 106 }, tap('KeyQ'));
    b('📱<br>F', 'mid play', { right: 22, top: 16 }, tap('KeyF'));
    b('🔦<br>T', 'small play', { right: 100, top: 22 }, tap('KeyT'));
    b('INV', 'small play', { right: 164, top: 22 }, tap('Tab'));
    b('⏸', 'small play', { left: 12, top: 12 }, () => this.input.releaseLock());
    // cena / inventário / bilhete
    b('AVANÇAR<br>␣', 'big scene', { right: 22, bottom: 24 }, tap('Space'));
    b('E', 'mid scene', { right: 122, bottom: 30 }, tap('KeyE'));
    b('TAB', 'small scene', { right: 34, bottom: 124 }, tap('Tab'));
    b('PULAR', 'small scene', { right: 22, top: 16 }, tap('Enter'));
    b('▲', 'small scene', { left: 70, bottom: 110 }, tap('KeyW'));
    b('◀', 'small scene', { left: 16, bottom: 60 }, tap('KeyA'));
    b('▶', 'small scene', { left: 124, bottom: 60 }, tap('KeyD'));
    b('▼', 'small scene', { left: 70, bottom: 12 }, tap('KeyS'));

    document.body.appendChild(this.root);
    this.setMode('hidden');
  }

  /** 'play' = andando; 'scene' = cutscene/inventário/bilhete; 'hidden' = menus. */
  setMode(m: Mode): void {
    if (m === this.mode) return;
    this.mode = m;
    this.root.classList.toggle('on', m !== 'hidden');
    this.root.classList.toggle('play', m === 'play');
    this.root.classList.toggle('scene', m === 'scene');
    if (m !== 'play') this.releaseAll();
  }

  private releaseAll(): void {
    for (const k of this.keys) this.input.release(k);
    this.keys.clear();
    this.stickId = null;
    this.lookId = null;
    this.stick.style.display = 'none';
    this.input.mouseRelease(0);
    if (this.aimToggle) { this.aimToggle = false; this.input.mouseRelease(2); }
  }

  private zone(side: 'left' | 'right'): HTMLDivElement {
    const z = document.createElement('div');
    z.className = `zone ${side}`;
    return z;
  }

  // --- analógico (metade esquerda) -------------------------------------------------
  private bindStick(z: HTMLElement): void {
    z.addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (this.stickId !== null) return;
      const t = e.changedTouches[0];
      this.stickId = t.identifier;
      this.stickOrigin = { x: t.clientX, y: t.clientY };
      this.stick.style.left = `${t.clientX}px`;
      this.stick.style.top = `${t.clientY}px`;
      this.stick.style.display = 'block';
      this.knob.style.transform = '';
    }, { passive: false });
    z.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier !== this.stickId) continue;
        let dx = t.clientX - this.stickOrigin.x, dy = t.clientY - this.stickOrigin.y;
        const len = Math.hypot(dx, dy), max = 55;
        if (len > max) { dx = (dx / len) * max; dy = (dy / len) * max; }
        this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
        const nx = dx / max, ny = dy / max;
        this.set('KeyW', ny < -0.35);
        this.set('KeyS', ny > 0.35);
        this.set('KeyA', nx < -0.35);
        this.set('KeyD', nx > 0.35);
        const run = len > max * 0.98 && ny < -0.6;
        this.set('ShiftLeft', run);
        this.stick.classList.toggle('run', run);
      }
    }, { passive: false });
    const end = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier !== this.stickId) continue;
        this.stickId = null;
        this.stick.style.display = 'none';
        for (const k of ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ShiftLeft']) this.set(k, false);
      }
    };
    z.addEventListener('touchend', end);
    z.addEventListener('touchcancel', end);
  }

  private set(code: string, on: boolean): void {
    if (on && !this.keys.has(code)) { this.keys.add(code); this.input.press(code); }
    if (!on && this.keys.has(code)) { this.keys.delete(code); this.input.release(code); }
  }

  // --- olhar (metade direita) ---------------------------------------------------------
  private bindLook(z: HTMLElement): void {
    z.addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (this.lookId !== null) return;
      const t = e.changedTouches[0];
      this.lookId = t.identifier;
      this.lookLast = { x: t.clientX, y: t.clientY };
    }, { passive: false });
    z.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier !== this.lookId) continue;
        this.input.addLook((t.clientX - this.lookLast.x) * this.lookGain, (t.clientY - this.lookLast.y) * this.lookGain);
        this.lookLast = { x: t.clientX, y: t.clientY };
      }
    }, { passive: false });
    const end = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier !== this.lookId) continue;
        this.lookId = null;
      }
    };
    z.addEventListener('touchend', end);
    z.addEventListener('touchcancel', end);
  }
}
