const $ = (id: string) => document.getElementById(id) as HTMLElement;

// Data falsa do sistema de câmeras (o relógio parou nessa noite)
const FAKE_START = new Date(1998, 9, 31, 3, 12, 0).getTime();
const p2 = (n: number) => String(Math.floor(n)).padStart(2, '0');

export class Hud {
  readonly overlay = $('overlay');
  private ammo = $('ammo');
  private status = $('status');
  private crosshair = $('crosshair');
  private hitmarker = $('hitmarker');
  private timecode = $('timecode');
  private objective = $('objective');
  private subtitle = $('subtitle');
  private prompt = $('prompt');
  private cine = $('cine');
  private cineTextEl = $('cine-text');
  private cineHintEl = $('skip');
  private fadeEl = $('fade');
  private cctv = $('cctv');
  private cctvName = $('cctv-name');
  private cctvDate = $('cctv-date');
  private damage = $('damage');
  private end = $('end');
  private toastEl = $('toast');
  private batteryEl = $('battery');
  private smsEl = $('phone-sms');
  private smsT = 0;
  private toastT = 0;
  private gameplayEls = [$('ammo'), $('status'), $('crosshair'), $('hint'), $('objective'), $('battery'), $('vhs'), $('timecode')];

  private hitT = 0;
  private subT = 0;
  private typing = '';
  private typed = 0;
  private time = 0;
  private dmgBase = 0;
  private dmgFlash = 0;

  setAmmo(mag: number, reserve: number): void {
    this.ammo.textContent = `${mag} / ${reserve}`;
    this.ammo.classList.toggle('low', mag <= 2);
  }

  setStatus(text: string): void { this.status.textContent = text; }

  setBattery(pct: number, flashlight: boolean): void {
    this.batteryEl.textContent = `▮ CELULAR ${Math.ceil(pct)}%${flashlight ? ' · LANTERNA' : ''}`;
    this.batteryEl.classList.toggle('low', pct <= 20);
  }

  /** SMS de número desconhecido (também aparece na tela do celular). */
  sms(text: string): void {
    this.smsEl.textContent = '';
    const b = document.createElement('b');
    b.textContent = 'número desconhecido';
    this.smsEl.append(b, document.createElement('br'), text);
    this.smsT = 7;
  }

  /** Aviso rápido no canto (ex: checkpoint salvo). */
  toast(text: string): void {
    this.toastEl.textContent = text;
    this.toastT = 2.5;
  }
  setAiming(aiming: boolean): void { this.crosshair.classList.toggle('aim', aiming); }
  hit(): void { this.hitT = 0.15; }
  setPaused(paused: boolean): void { this.overlay.style.display = paused ? 'flex' : 'none'; }

  /** Mostra/esconde munição, mira, objetivo (esconde durante cutscene). */
  setGameplay(visible: boolean): void {
    for (const el of this.gameplayEls) el.style.visibility = visible ? 'visible' : 'hidden';
  }

  setObjective(text: string): void {
    this.objective.textContent = text ? `▸ ${text}` : '';
    this.objective.classList.remove('new');
    void this.objective.offsetWidth; // reinicia a animação
    this.objective.classList.add('new');
  }

  /** Sem arma (posto / antes do revólver): some o contador de balas. */
  setGun(has: boolean): void {
    this.ammo.style.display = has ? '' : 'none';
    this.crosshair.style.display = has ? '' : 'none';
  }

  /** Letreiro de data/local no topo (cenas de cinema e flashbacks). */
  caption(text: string | null): void {
    const el = $('caption');
    if (text) el.textContent = text;
    el.style.opacity = text ? '1' : '0';
  }

  /** Legenda desce pra dentro da faixa preta nas cenas de cinema. */
  setFilm(on: boolean): void {
    document.body.classList.toggle('film', on);
  }

  say(text: string, seconds = 3.5): void {
    this.subtitle.textContent = text;
    this.subtitle.style.opacity = '1';
    // nunca some antes de dar tempo de ler (~13 letras por segundo)
    this.subT = Math.max(seconds, text.length / 13 + 1.5);
  }

  setPrompt(text: string | null): void {
    this.prompt.textContent = text ?? '';
    this.prompt.style.opacity = text ? '1' : '0';
  }

  // --- Cinema ---
  showCine(on: boolean): void { this.cine.style.opacity = on ? '1' : '0'; }
  get cineVisible(): boolean { return this.cine.style.opacity === '1'; }
  setCineHint(text: string): void { this.cineHintEl.textContent = text; }

  /** Ainda está datilografando o texto? */
  isTyping(): boolean { return this.typed < this.typing.length; }
  finishTyping(): void { this.typed = this.typing.length; }

  /** Texto datilografado na tela preta. */
  cineText(text: string, title = false): void {
    this.typing = text;
    this.typed = title ? text.length : 0;
    this.cineTextEl.classList.toggle('title', title);
    this.cineTextEl.textContent = title ? text : '';
  }

  fade(to: number, seconds: number): void {
    this.fadeEl.style.transition = `opacity ${seconds}s linear`;
    this.fadeEl.style.opacity = String(to);
  }

  showCctv(name: string | null): void {
    this.cctv.style.display = name ? 'block' : 'none';
    if (name) this.cctvName.textContent = name;
  }

  /** health de 0 a 1 (1 = inteiro) */
  setHealth(health: number): void { this.dmgBase = (1 - health) * 0.6; }
  hurt(): void { this.dmgFlash = 1; }

  showEnd(title: string, subtitle: string, onClick: () => void): void {
    this.end.style.display = 'flex';
    (this.end.querySelector('h1') as HTMLElement).textContent = title;
    (this.end.querySelector('p') as HTMLElement).textContent = subtitle;
    this.end.onclick = onClick;
  }

  update(dt: number, time: number): void {
    this.time += dt;
    this.hitT = Math.max(0, this.hitT - dt);
    this.toastT = Math.max(0, this.toastT - dt);
    this.smsT = Math.max(0, this.smsT - dt);
    this.smsEl.style.opacity = String(Math.min(1, this.smsT));
    this.toastEl.style.opacity = String(Math.min(1, this.toastT));
    this.hitmarker.style.opacity = String(this.hitT / 0.15);

    if (this.subT > 0) {
      this.subT -= dt;
      if (this.subT <= 0) this.subtitle.style.opacity = '0';
    }

    if (this.typed < this.typing.length) {
      this.typed = Math.min(this.typing.length, this.typed + dt * 26);
      this.cineTextEl.textContent = this.typing.slice(0, Math.floor(this.typed)) + '█';
    } else if (this.typing && !this.cineTextEl.classList.contains('title')) {
      this.cineTextEl.textContent = this.typing + (Math.floor(this.time * 2) % 2 ? '█' : ' ');
    }

    this.dmgFlash = Math.max(0, this.dmgFlash - dt * 1.5);
    this.damage.style.opacity = String(Math.min(1, this.dmgBase + this.dmgFlash));

    this.timecode.textContent = `${p2(time / 3600)}:${p2((time / 60) % 60)}:${p2(time % 60)}:${p2((time * 30) % 30)}`;

    const d = new Date(FAKE_START + time * 1000);
    this.cctvDate.textContent =
      `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}  ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
  }
}
