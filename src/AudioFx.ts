import type * as THREE from 'three';

/**
 * Todo o som do jogo, sintetizado na hora (sem arquivos).
 *
 * Mixagem:  [sons] → sfx ─┐
 *           [ambiência] → amb ─┼→ master → filtro do medo → saída
 *           (envio) → reverb ──┘
 * Sons com posição passam por um PannerNode HRTF: com fone dá pra saber de que lado vem.
 */
type V3 = { x: number; y: number; z: number };

interface Loop {
  gain: GainNode;
  panner?: PannerNode;
  stop: () => void;
}

export class AudioFx {
  private ctx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private master: GainNode | null = null;
  private fearFilter: BiquadFilterNode | null = null;
  private sfx: GainNode | null = null;
  private amb: GainNode | null = null;
  private ambDuck: GainNode | null = null;
  private reverbIn: GainNode | null = null;
  private dreadGain: GainNode | null = null;
  private loops = new Map<string, Loop>();
  private volume = 0.85;
  private ambience = 0.8;

  get ready(): boolean { return !!this.ctx; }

  /** Precisa ser chamado num clique/tecla do usuário (regra dos navegadores). */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const c = new AudioContext();
    this.ctx = c;

    this.fearFilter = c.createBiquadFilter();
    this.fearFilter.type = 'lowpass';
    this.fearFilter.frequency.value = 18000;
    this.fearFilter.connect(c.destination);

    this.master = c.createGain();
    this.master.connect(this.fearFilter);
    this.sfx = c.createGain();
    this.sfx.connect(this.master);
    this.ambDuck = c.createGain();
    this.ambDuck.connect(this.master);
    this.amb = c.createGain();
    this.amb.connect(this.ambDuck);

    // Reverb de casa vazia: impulso de ruído decaindo
    const len = Math.floor(c.sampleRate * 1.8);
    const ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    const conv = c.createConvolver();
    conv.buffer = ir;
    this.reverbIn = c.createGain();
    const rvOut = c.createGain();
    rvOut.gain.value = 0.35;
    this.reverbIn.connect(conv).connect(rvOut).connect(this.master);

    const nlen = c.sampleRate * 2;
    const nb = c.createBuffer(1, nlen, c.sampleRate);
    const nd = nb.getChannelData(0);
    for (let i = 0; i < nlen; i++) nd[i] = Math.random() * 2 - 1;
    this.noiseBuf = nb;

    this.applyVolumes();
    this.startAmbience();
  }

  setVolumes(volume: number, ambience: number): void {
    this.volume = volume;
    this.ambience = ambience;
    this.applyVolumes();
  }

  private applyVolumes(): void {
    if (!this.master || !this.amb) return;
    this.master.gain.value = this.volume;
    this.amb.gain.value = this.ambience;
  }

  /** O ouvido acompanha a câmera do jogador. */
  updateListener(cam: THREE.Camera): void {
    const c = this.ctx;
    if (!c) return;
    const m = cam.matrixWorld.elements;
    const l = c.listener;
    const t = c.currentTime;
    if (l.positionX) {
      l.positionX.setTargetAtTime(m[12], t, 0.02);
      l.positionY.setTargetAtTime(m[13], t, 0.02);
      l.positionZ.setTargetAtTime(m[14], t, 0.02);
      l.forwardX.setTargetAtTime(-m[8], t, 0.02);
      l.forwardY.setTargetAtTime(-m[9], t, 0.02);
      l.forwardZ.setTargetAtTime(-m[10], t, 0.02);
      l.upX.setTargetAtTime(m[4], t, 0.02);
      l.upY.setTargetAtTime(m[5], t, 0.02);
      l.upZ.setTargetAtTime(m[6], t, 0.02);
    } else {
      l.setPosition(m[12], m[13], m[14]);
      l.setOrientation(-m[8], -m[9], -m[10], m[4], m[5], m[6]);
    }
  }

  /** 0..1: quanto mais medo, mais o som abafa e o chiado agudo sobe. */
  setFear(v: number): void {
    const c = this.ctx;
    if (!c || !this.fearFilter) return;
    this.fearFilter.frequency.setTargetAtTime(18000 - 15500 * Math.pow(v, 1.4), c.currentTime, 0.2);
    this.setDread(v);
  }

  setDread(v: number): void {
    if (!this.ctx || !this.dreadGain) return;
    this.dreadGain.gain.setTargetAtTime(v * v * 0.06, this.ctx.currentTime, 0.1);
  }

  /** Abaixa a ambiência por um tempo (silêncio antes de um susto). */
  duck(seconds: number, to = 0.08): void {
    const c = this.ctx;
    if (!c || !this.ambDuck) return;
    const g = this.ambDuck.gain;
    const t = c.currentTime;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(to, t, 0.3);
    g.setTargetAtTime(1, t + seconds, 1.2);
  }

  // ===========================================================================
  //  Roteamento
  // ===========================================================================

  private panner(pos: V3): PannerNode {
    const c = this.ctx!;
    const p = c.createPanner();
    p.panningModel = 'HRTF';
    p.distanceModel = 'inverse';
    p.refDistance = 1;
    p.rolloffFactor = 1.3;
    p.maxDistance = 40;
    this.place(p, pos);
    return p;
  }

  private place(p: PannerNode, pos: V3): void {
    if (p.positionX) {
      p.positionX.value = pos.x;
      p.positionY.value = pos.y;
      p.positionZ.value = pos.z;
    } else {
      p.setPosition(pos.x, pos.y, pos.z);
    }
  }

  /** Onde ligar um som: com posição vai pro panner; sempre manda um pouco pro reverb. */
  private dest(pos?: V3, bus: 'sfx' | 'amb' = 'sfx', reverb = 0.3): AudioNode {
    const c = this.ctx!;
    const g = c.createGain();
    const out = bus === 'sfx' ? this.sfx! : this.amb!;
    if (pos) {
      const p = this.panner(pos);
      g.connect(p);
      p.connect(out);
    } else {
      g.connect(out);
    }
    if (reverb > 0) {
      const s = c.createGain();
      s.gain.value = reverb;
      g.connect(s).connect(this.reverbIn!);
    }
    return g;
  }

  private noise(t: number, dur: number, vol: number, filter: AudioNode, to: AudioNode, decay = true): void {
    const c = this.ctx!;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    if (decay) g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    else g.gain.setValueAtTime(0, t + dur);
    src.connect(filter).connect(g).connect(to);
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.02);
  }

  private tone(t: number, type: OscillatorType, f0: number, f1: number, dur: number, vol: number, to: AudioNode): void {
    const c = this.ctx!;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(to);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private filter(type: BiquadFilterType, freq: number, q = 1): BiquadFilterNode {
    const f = this.ctx!.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    return f;
  }

  // ===========================================================================
  //  Sons do jogador / interface
  // ===========================================================================

  shot(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const to = this.dest(undefined, 'sfx', 0.8);
    const f = this.filter('lowpass', 5000);
    f.frequency.setValueAtTime(5000, t);
    f.frequency.exponentialRampToValueAtTime(250, t + 0.3);
    this.noise(t, 0.45, 1.0, f, to);
    this.tone(t, 'sine', 150, 38, 0.22, 0.9, to);
  }

  click(pitch = 1): void {
    if (!this.ctx) return;
    this.tone(this.ctx.currentTime, 'square', 1700 * pitch, 1700 * pitch, 0.04, 0.12, this.dest(undefined, 'sfx', 0));
  }

  step(): void {
    if (!this.ctx) return;
    this.noise(this.ctx.currentTime, 0.09, 0.3, this.filter('lowpass', 380), this.dest(undefined, 'sfx', 0.25));
  }

  staticBurst(duration = 0.35): void {
    if (!this.ctx) return;
    this.noise(this.ctx.currentTime, duration, 0.22, this.filter('bandpass', 3200, 0.6), this.dest(undefined, 'sfx', 0), false);
  }

  sting(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const to = this.dest(undefined, 'sfx', 0.6);
    this.noise(t, 1.2, 0.6, this.filter('highpass', 600), to);
    this.tone(t, 'sawtooth', 420, 55, 1.4, 0.35, to);
    this.tone(t, 'sawtooth', 433, 61, 1.4, 0.35, to);
  }

  /** Porta rangendo (com posição, se der). */
  creak(pos?: V3, vol = 0.5): void {
    if (!this.ctx) return;
    const c = this.ctx;
    const t = c.currentTime;
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(70, t);
    for (let i = 1; i < 10; i++) o.frequency.linearRampToValueAtTime(70 + Math.random() * 90, t + i * 0.12);
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.1);
    g.gain.linearRampToValueAtTime(0, t + 1.2);
    o.connect(this.filter('bandpass', 900, 4)).connect(g).connect(this.dest(pos));
    o.start(t);
    o.stop(t + 1.25);
  }

  pickup(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const to = this.dest(undefined, 'sfx', 0.2);
    this.tone(t, 'triangle', 660, 660, 0.25, 0.15, to);
    this.tone(t + 0.09, 'triangle', 990, 990, 0.25, 0.15, to);
  }

  hurt(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const to = this.dest(undefined, 'sfx', 0.3);
    this.noise(t, 0.3, 0.8, this.filter('lowpass', 900), to);
    this.tone(t, 'sine', 70, 35, 0.18, 1, to);
  }

  /** Pancada seca (armário, porta batendo). */
  bang(pos?: V3): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const to = this.dest(pos, 'sfx', 0.7);
    this.noise(t, 0.25, 1.0, this.filter('lowpass', 1400), to);
    this.tone(t, 'sine', 90, 45, 0.18, 1.2, to);
  }

  heartbeat(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const to = this.dest(undefined, 'sfx', 0);
    this.tone(t, 'sine', 55, 27, 0.18, 0.7, to);
    this.tone(t + 0.18, 'sine', 50, 25, 0.18, 0.5, to);
  }

  /** Celular vibrando (mensagem chegando). */
  vibrate(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const to = this.dest(undefined, 'sfx', 0);
    for (const dt of [0, 0.35]) {
      this.tone(t + dt, 'square', 155, 150, 0.22, 0.06, to);
      this.tone(t + dt, 'sine', 310, 300, 0.22, 0.05, to);
    }
  }

  lowBattery(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const to = this.dest(undefined, 'sfx', 0);
    this.tone(t, 'square', 880, 880, 0.08, 0.06, to);
    this.tone(t + 0.15, 'square', 660, 660, 0.12, 0.06, to);
  }

  // ===========================================================================
  //  Sons do mundo (com posição)
  // ===========================================================================

  /** Madeira estalando em algum lugar da casa. */
  houseCreak(pos: V3): void {
    if (!this.ctx) return;
    const c = this.ctx;
    const t = c.currentTime;
    const o = c.createOscillator();
    o.type = 'sawtooth';
    const f0 = 40 + Math.random() * 40;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.linearRampToValueAtTime(f0 * (1.3 + Math.random()), t + 0.4 + Math.random() * 0.5);
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.25, t + 0.05);
    g.gain.linearRampToValueAtTime(0, t + 0.9);
    o.connect(this.filter('bandpass', 500 + Math.random() * 600, 6)).connect(g).connect(this.dest(pos, 'amb', 0.6));
    o.start(t);
    o.stop(t + 1);
  }

  /** Batidas (na parede, numa porta). */
  knock(pos: V3, count = 3): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const to = this.dest(pos, 'sfx', 0.7);
    for (let i = 0; i < count; i++) {
      const ti = t + i * (0.22 + Math.random() * 0.08);
      this.noise(ti, 0.08, 0.7, this.filter('lowpass', 700), to);
      this.tone(ti, 'sine', 120, 60, 0.1, 0.6, to);
    }
  }

  /** Passo pesado do Inquilino. */
  heavyStep(pos: V3, vol = 1): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const to = this.dest(pos, 'sfx', 0.5);
    this.tone(t, 'sine', 48, 26, 0.3, 1.1 * vol, to);
    this.noise(t, 0.16, 0.5 * vol, this.filter('lowpass', 320), to);
  }

  /** Plástico rangendo: um manequim se mexeu. */
  plasticCreak(pos: V3): void {
    if (!this.ctx) return;
    const c = this.ctx;
    const t = c.currentTime;
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(260 + Math.random() * 200, t);
    o.frequency.linearRampToValueAtTime(380 + Math.random() * 300, t + 0.18);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0, t);
    g.gain.linearRampToValueAtTime(0.3, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    o.connect(this.filter('bandpass', 1800, 8)).connect(g).connect(this.dest(pos, 'sfx', 0.4));
    o.start(t);
    o.stop(t + 0.3);
  }

  /**
   * Voz de fita velha (secretária eletrônica, rádio): sílabas sem sentido, com formantes,
   * abafada e com "wow" de fita. As legendas dizem o texto.
   */
  voice(pos: V3 | undefined, seconds: number, pitch = 1): void {
    if (!this.ctx) return;
    const c = this.ctx;
    const t = c.currentTime;
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = 118 * pitch;
    const wow = c.createOscillator();
    wow.frequency.value = 0.7;
    const wowG = c.createGain();
    wowG.gain.value = 4 * pitch;
    wow.connect(wowG).connect(o.frequency);
    const f1 = this.filter('bandpass', 500, 5);
    const f2 = this.filter('bandpass', 1500, 6);
    const gate = c.createGain();
    gate.gain.value = 0;
    const mix = c.createGain();
    mix.gain.value = 0.9;
    o.connect(f1).connect(gate);
    o.connect(f2).connect(gate);
    const tele = this.filter('bandpass', 1400, 0.7); // som de telefone
    gate.connect(tele).connect(mix).connect(this.dest(pos, 'sfx', 0.3));
    let ti = t;
    while (ti < t + seconds) {
      const syl = 0.09 + Math.random() * 0.14;
      const pause = Math.random() < 0.18 ? 0.25 + Math.random() * 0.3 : 0.02;
      f1.frequency.setValueAtTime([320, 450, 650, 750][Math.floor(Math.random() * 4)], ti);
      f2.frequency.setValueAtTime([900, 1200, 1700, 2300][Math.floor(Math.random() * 4)], ti);
      o.frequency.setValueAtTime(118 * pitch * (0.9 + Math.random() * 0.25), ti);
      gate.gain.setValueAtTime(0, ti);
      gate.gain.linearRampToValueAtTime(0.5, ti + 0.02);
      gate.gain.linearRampToValueAtTime(0, ti + syl);
      ti += syl + pause;
    }
    // chiado da fita por baixo
    this.noise(t, seconds, 0.04, this.filter('highpass', 3000), this.dest(pos, 'sfx', 0), false);
    o.start(t);
    wow.start(t);
    o.stop(t + seconds + 0.1);
    wow.stop(t + seconds + 0.1);
  }

  // ===========================================================================
  //  Loops (ambiência fixa, respiração, rádio)
  // ===========================================================================

  private startLoop(name: string, pos: V3 | undefined, bus: 'sfx' | 'amb', build: (to: AudioNode) => (() => void)): void {
    if (!this.ctx || this.loops.has(name)) return;
    const c = this.ctx;
    const gain = c.createGain();
    let panner: PannerNode | undefined;
    if (pos) {
      panner = this.panner(pos);
      gain.connect(panner);
      panner.connect(bus === 'sfx' ? this.sfx! : this.amb!);
    } else {
      gain.connect(bus === 'sfx' ? this.sfx! : this.amb!);
    }
    const rv = c.createGain();
    rv.gain.value = 0.25;
    gain.connect(rv).connect(this.reverbIn!);
    const stop = build(gain);
    this.loops.set(name, { gain, panner, stop });
  }

  private stopLoop(name: string): void {
    const l = this.loops.get(name);
    if (!l || !this.ctx) return;
    l.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2);
    setTimeout(() => l.stop(), 1500);
    this.loops.delete(name);
  }

  private loopNoise(to: AudioNode, filter: BiquadFilterNode, vol: number): () => void {
    const c = this.ctx!;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const g = c.createGain();
    g.gain.value = vol;
    src.connect(filter).connect(g).connect(to);
    src.start();
    return () => src.stop();
  }

  /** Respiração do Inquilino: segue a posição dele; gain 0..1 pela distância. */
  setEntityBreath(pos: V3 | null, gain: number): void {
    if (!this.ctx) return;
    if (!pos) {
      if (this.loops.has('entityBreath')) this.stopLoop('entityBreath');
      return;
    }
    if (!this.loops.has('entityBreath')) {
      this.startLoop('entityBreath', pos, 'sfx', (to) => {
        const c = this.ctx!;
        const lfo = c.createOscillator();
        lfo.frequency.value = 0.32;
        const lfoG = c.createGain();
        lfoG.gain.value = 0.5;
        const amp = c.createGain();
        amp.gain.value = 0.5;
        lfo.connect(lfoG).connect(amp.gain);
        const stopN = this.loopNoise(amp, this.filter('bandpass', 420, 2.5), 0.9);
        const growl = c.createOscillator();
        growl.type = 'sawtooth';
        growl.frequency.value = 52;
        const growlG = c.createGain();
        growlG.gain.value = 0.12;
        growl.connect(this.filter('lowpass', 160)).connect(growlG).connect(amp);
        amp.connect(to);
        lfo.start();
        growl.start();
        return () => { stopN(); lfo.stop(); growl.stop(); };
      });
    }
    const l = this.loops.get('entityBreath')!;
    if (l.panner) this.place(l.panner, pos);
    l.gain.gain.setTargetAtTime(gain, this.ctx.currentTime, 0.15);
  }

  /** Respiração do Davi (cansado ou ferido): 0 = some. */
  setPlayerBreath(intensity: number): void {
    if (!this.ctx) return;
    if (!this.loops.has('playerBreath')) {
      this.startLoop('playerBreath', undefined, 'sfx', (to) => {
        const c = this.ctx!;
        const lfo = c.createOscillator();
        lfo.frequency.value = 0.85;
        const lfoG = c.createGain();
        lfoG.gain.value = 0.5;
        const amp = c.createGain();
        amp.gain.value = 0.5;
        lfo.connect(lfoG).connect(amp.gain);
        const stopN = this.loopNoise(amp, this.filter('bandpass', 1100, 1.5), 0.5);
        amp.connect(to);
        lfo.start();
        return () => { stopN(); lfo.stop(); };
      });
    }
    this.loops.get('playerBreath')!.gain.gain.setTargetAtTime(intensity * 0.5, this.ctx.currentTime, 0.4);
  }

  /** Rádio velho ligando sozinho: estática + uma musiquinha desafinada. */
  radio(pos: V3, on: boolean): void {
    if (!this.ctx) return;
    if (!on) {
      this.stopLoop('radio');
      return;
    }
    this.startLoop('radio', pos, 'sfx', (to) => {
      const c = this.ctx!;
      const stopN = this.loopNoise(to, this.filter('bandpass', 2400, 0.8), 0.18);
      const notes = [220, 261.6, 246.9, 196, 220, 174.6, 164.8, 196];
      const o = c.createOscillator();
      o.type = 'triangle';
      const g = c.createGain();
      g.gain.value = 0.08;
      const wow = c.createOscillator();
      wow.frequency.value = 0.5;
      const wowG = c.createGain();
      wowG.gain.value = 3;
      wow.connect(wowG).connect(o.frequency);
      o.connect(this.filter('bandpass', 900, 0.8)).connect(g).connect(to);
      const t = c.currentTime;
      for (let i = 0; i < 64; i++) o.frequency.setValueAtTime(notes[i % notes.length] * 0.97, t + i * 0.55);
      o.start();
      wow.start();
      return () => { stopN(); o.stop(); wow.stop(); };
    });
  }

  /** Chuva (loop). inside = abafada pelo telhado. */
  rain(on: boolean, inside = false): void {
    if (!this.ctx) return;
    if (!on) { this.stopLoop('rain'); return; }
    if (!this.loops.has('rain')) {
      this.startLoop('rain', undefined, 'amb', (to) => {
        const hp = this.filter('highpass', 900, 0.4);
        const lp = this.filter('lowpass', 6000, 0.3);
        hp.connect(lp).connect(to);
        this.rainLp = lp;
        const a = this.loopNoise(hp, this.filter('allpass', 1000, 0.5), 0.22);
        const b = this.loopNoise(to, this.filter('lowpass', 300, 0.7), 0.08); // ronco da chuva no telhado
        return () => { a(); b(); };
      });
    }
    if (this.rainLp) this.rainLp.frequency.setTargetAtTime(inside ? 900 : 6000, this.ctx.currentTime, 0.4);
  }
  private rainLp: BiquadFilterNode | null = null;

  /** Bipe de "mensagem nova" da secretária eletrônica. */
  beep(pos?: V3): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const d = this.dest(pos, 'sfx', 0.08);
    this.tone(t, 'square', 1320, 1320, 0.09, 0.05, d);
    this.tone(t + 0.16, 'square', 1320, 1320, 0.09, 0.05, d);
  }

  /** Motor do carro (loop). pos = onde o carro está; null desliga. */
  engine(pos: V3 | null, rpm = 1): void {
    if (!this.ctx) return;
    if (!pos) { this.stopLoop('engine'); return; }
    const cur = this.loops.get('engine');
    if (cur) { if (cur.panner) this.place(cur.panner, pos); return; }
    this.startLoop('engine', pos, 'sfx', (to) => {
      const c = this.ctx!;
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = 38 * rpm;
      const o2 = c.createOscillator();
      o2.type = 'square';
      o2.frequency.value = 19.3 * rpm;
      const g = c.createGain();
      g.gain.value = 0.16;
      const lp = this.filter('lowpass', 320, 2);
      o.connect(lp); o2.connect(lp);
      lp.connect(g).connect(to);
      const stopN = this.loopNoise(to, this.filter('lowpass', 500, 0.5), 0.05);
      o.start(); o2.start();
      return () => { o.stop(); o2.stop(); stopN(); };
    });
  }

  /** Motor de arranque engasgando; ok = pega no fim. */
  ignition(ok: boolean, pos?: V3): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const d = this.dest(pos, 'sfx', 0.15);
    for (let i = 0; i < 6; i++) this.noise(t + i * 0.13, 0.1, 0.35, this.filter('bandpass', 260 + Math.random() * 60, 2), d);
    this.tone(t, 'sawtooth', 70, 55, 0.8, 0.12, d);
    if (ok) this.tone(t + 0.8, 'sawtooth', 50, 110, 0.6, 0.2, d);
  }

  carDoor(pos?: V3): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const d = this.dest(pos, 'sfx', 0.2);
    this.noise(t, 0.12, 0.6, this.filter('lowpass', 900, 0.8), d);
    this.tone(t, 'sine', 120, 70, 0.18, 0.4, d);
  }

  /** Bomba de gasolina correndo (alguns segundos). */
  fuel(seconds: number, pos?: V3): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const d = this.dest(pos, 'sfx', 0.1);
    this.noise(t, seconds, 0.12, this.filter('bandpass', 700, 1.5), d, false);
    this.tone(t, 'triangle', 180, 182, seconds, 0.05, d);
  }

  /** Ambiência fixa da casa: relógio da sala, geladeira, TVs do porão. */
  placeAmbience(spots: { clock?: V3; fridge?: V3; tv?: V3 }): void {
    if (!this.ctx) return;
    const c = this.ctx;
    if (spots.clock) {
      this.startLoop('clock', spots.clock, 'amb', (to) => {
        const sr = c.sampleRate;
        const buf = c.createBuffer(1, sr, sr);
        const d = buf.getChannelData(0);
        for (const [start, amp] of [[0, 1], [0.5, 0.6]] as [number, number][]) {
          const s0 = Math.floor(start * sr);
          for (let i = 0; i < 600; i++) d[s0 + i] = (Math.random() * 2 - 1) * amp * Math.exp(-i / 90);
        }
        const src = c.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        const g = c.createGain();
        g.gain.value = 0.25;
        src.connect(this.filter('highpass', 1500)).connect(g).connect(to);
        src.start();
        return () => src.stop();
      });
    }
    if (spots.fridge) {
      this.startLoop('fridge', spots.fridge, 'amb', (to) => {
        const os = [60, 120, 180.5].map((f, i) => {
          const o = c.createOscillator();
          o.frequency.value = f;
          const g = c.createGain();
          g.gain.value = [0.05, 0.03, 0.015][i];
          o.connect(g).connect(to);
          o.start();
          return o;
        });
        return () => os.forEach((o) => o.stop());
      });
    }
    if (spots.tv) {
      this.startLoop('tv', spots.tv, 'amb', (to) => this.loopNoise(to, this.filter('bandpass', 5000, 0.7), 0.05));
    }
  }

  /** Zumbido grave contínuo, vento lá fora e a camada de "medo". */
  private startAmbience(): void {
    const c = this.ctx!;
    const hum = this.filter('lowpass', 180);
    const hg = c.createGain();
    hg.gain.value = 0.045;
    for (const freq of [55, 55.6, 110.3]) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = freq;
      o.connect(hum);
      o.start();
    }
    hum.connect(hg).connect(this.amb!);

    // vento: ruído grave com volume ondulando devagar
    const wind = c.createBufferSource();
    wind.buffer = this.noiseBuf;
    wind.loop = true;
    const wf = this.filter('lowpass', 380);
    const wg = c.createGain();
    wg.gain.value = 0.05;
    const lfo = c.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoG = c.createGain();
    lfoG.gain.value = 0.04;
    lfo.connect(lfoG).connect(wg.gain);
    wind.connect(wf).connect(wg).connect(this.amb!);
    wind.start();
    lfo.start();

    this.dreadGain = c.createGain();
    this.dreadGain.gain.value = 0;
    for (const freq of [1180, 1187, 2365]) {
      const o = c.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq;
      o.connect(this.dreadGain);
      o.start();
    }
    this.dreadGain.connect(this.master!);
  }
}
