export class Input {
  mouseDX = 0;
  mouseDY = 0;
  /** +1 / -1 quando a rodinha gira neste frame */
  wheel = 0;
  locked = false;
  onLockChange?: (locked: boolean) => void;
  /** Celular/tablet: sem trava de ponteiro; os controles de toque (TouchControls) alimentam a entrada. */
  readonly touch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

  private down = new Set<string>();
  private pressed = new Set<string>();
  private mouseDownSet = new Set<number>();
  private mouseClickedSet = new Set<number>();

  constructor(private el: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (e.code === 'Tab' || e.code === 'Space') e.preventDefault();
      if (e.repeat) return;
      this.down.add(e.code);
      this.pressed.add(e.code);
    });
    addEventListener('keyup', (e) => this.down.delete(e.code));

    addEventListener('mousedown', (e) => {
      if (!this.locked || this.touch) return;
      this.mouseDownSet.add(e.button);
      this.mouseClickedSet.add(e.button);
    });
    addEventListener('mouseup', (e) => this.mouseDownSet.delete(e.button));
    addEventListener('contextmenu', (e) => e.preventDefault());

    addEventListener('mousemove', (e) => {
      if (!this.locked || this.touch) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });

    addEventListener('wheel', (e) => {
      if (this.locked) this.wheel = Math.sign(e.deltaY);
    }, { passive: true });

    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.el;
      if (!this.locked) this.clear();
      this.onLockChange?.(this.locked);
    });
    addEventListener('blur', () => this.clear());
  }

  requestLock(): void {
    if (this.touch) {
      // no celular "travar" = entrar no jogo (tela cheia, paisagem)
      this.locked = true;
      const d = document.documentElement as HTMLElement & { requestFullscreen?: () => Promise<void> };
      d.requestFullscreen?.().catch(() => {});
      const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
      o.lock?.('landscape').catch(() => {});
      this.onLockChange?.(true);
      return;
    }
    const result = this.el.requestPointerLock() as unknown;
    if (result instanceof Promise) result.catch(() => {});
  }

  /** Botão de pausa na tela (toque). */
  releaseLock(): void {
    if (!this.touch || !this.locked) return;
    this.locked = false;
    this.clear();
    this.onLockChange?.(false);
  }

  // --- entrada sintética (controles de toque) ---------------------------------
  press(code: string): void { if (!this.down.has(code)) this.pressed.add(code); this.down.add(code); }
  release(code: string): void { this.down.delete(code); }
  tap(code: string): void { this.pressed.add(code); }
  mousePress(b: number): void { this.mouseDownSet.add(b); this.mouseClickedSet.add(b); }
  mouseRelease(b: number): void { this.mouseDownSet.delete(b); }
  addLook(dx: number, dy: number): void { this.mouseDX += dx; this.mouseDY += dy; }
  wheelStep(n: number): void { this.wheel = n; }

  isDown(code: string): boolean { return this.down.has(code); }
  wasPressed(code: string): boolean { return this.pressed.has(code); }
  mouseDown(button: number): boolean { return this.mouseDownSet.has(button); }
  mouseClicked(button: number): boolean { return this.mouseClickedSet.has(button); }

  /** Chamar no fim de cada frame. */
  endFrame(): void {
    this.pressed.clear();
    this.mouseClickedSet.clear();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheel = 0;
  }

  private clear(): void {
    this.down.clear();
    this.mouseDownSet.clear();
  }
}
