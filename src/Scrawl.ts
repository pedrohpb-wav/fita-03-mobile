/**
 * Letra à mão "de terror", desenhada no canvas letra por letra.
 *
 * Não depende de fonte instalada: pega uma fonte manuscrita do Google Fonts quando
 * tem internet (Rock Salt pra parede, Reenie Beanie pros bilhetes) e cai pra
 * cursiva do sistema quando não tem. Em cima disso, cada letra treme, inclina,
 * muda de tamanho e é repassada 2–3 vezes com pouca tinta (lápis/caneta falhando).
 * O parâmetro `panic` (0..1) deixa a letra cada vez mais descontrolada.
 */

export const WALL_FONT = '"Rock Salt", "Permanent Marker", "Segoe Print", "Bradley Hand", "Comic Sans MS", cursive';
export const NOTE_FONT = '"Reenie Beanie", "Nothing You Could Do", "Segoe Print", "Bradley Hand", "Comic Sans MS", cursive';

let ready = false;
const waiting: (() => void)[] = [];

/** Espera as fontes (no máximo ~2.5 s) e avisa quem quer redesenhar. */
export function loadHandFonts(): void {
  const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
  const done = () => {
    if (ready) return;
    ready = true;
    waiting.splice(0).forEach((fn) => fn());
  };
  if (!fonts) return done();
  Promise.all([fonts.load('40px "Rock Salt"'), fonts.load('40px "Reenie Beanie"')])
    .then(done, done);
  setTimeout(done, 2500);
}

/** Roda agora e de novo quando as fontes chegarem (pra texturas já criadas). */
export function onHandFonts(fn: () => void): void {
  fn();
  if (!ready) waiting.push(fn);
}

/** Gerador pseudo-aleatório com semente: a mesma frase sai sempre igual. */
export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

export function hashStr(t: string): number {
  let h = 2166136261;
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619);
  return h >>> 0;
}

export interface ScrawlOpts {
  font: string;
  size: number;
  color: string;
  /** 0 = caprichado, 1 = escrevendo correndo no escuro */
  panic?: number;
  lineHeight?: number;
  maxWidth?: number;
  /** tinta escorrendo (parede) */
  drips?: boolean;
  /** quantas passadas por letra (lápis = 2–3, pincel = 1) */
  passes?: number;
  seed?: number;
}

/** Quebra o texto em linhas que caibam em maxWidth (medido com a fonte base). */
export function wrap(g: CanvasRenderingContext2D, text: string, o: ScrawlOpts): string[] {
  g.font = `${o.size}px ${o.font}`;
  const out: string[] = [];
  for (const para of text.split('\n')) {
    if (!o.maxWidth) { out.push(para); continue; }
    let line = '';
    for (const w of para.split(' ')) {
      const t = line ? line + ' ' + w : w;
      if (g.measureText(t).width * 1.08 > o.maxWidth && line) {
        out.push(line);
        line = w;
      } else line = t;
    }
    out.push(line);
  }
  return out;
}

/** Desenha o texto à mão a partir de (x, y = topo). Devolve a altura usada. */
export function drawScrawl(g: CanvasRenderingContext2D, text: string, x: number, y: number, o: ScrawlOpts): number {
  const r = rng(o.seed ?? hashStr(text));
  const panic = o.panic ?? 0.3;
  const lh = o.lineHeight ?? o.size * 1.25;
  const passes = o.passes ?? 2;
  const lines = wrap(g, text, o);
  g.save();
  g.textBaseline = 'alphabetic';
  g.fillStyle = o.color;
  g.strokeStyle = o.color;
  lines.forEach((ln, li) => {
    // a linha inteira desce/sobe um pouco e entorta (sem pauta mental)
    const slope = (r() - 0.5) * 0.04 * (1 + panic * 2);
    let cx = x + (r() - 0.5) * 6 * panic;
    const base = y + li * lh + o.size;
    const caps = ln.length > 3 && ln === ln.toUpperCase() && /[A-ZÁ-Ú]/.test(ln);
    for (let i = 0; i < ln.length; i++) {
      const ch = ln[i];
      const shout = caps || (ch >= 'A' && ch <= 'Z' && ln[i + 1] >= 'A' && ln[i + 1] <= 'Z');
      const fs = o.size * (1 + (r() - 0.5) * (0.12 + panic * 0.35)) * (shout ? 1.12 : 1);
      g.font = `${fs}px ${o.font}`;
      const adv = g.measureText(ch).width;
      if (ch !== ' ') {
        const wob = Math.sin(i * 0.7 + li) * panic * 2.5;
        const by = base + (cx - x) * slope + (r() - 0.5) * (1.5 + panic * 5) + wob;
        const rot = (r() - 0.5) * (0.08 + panic * 0.35);
        const skew = -0.12 + (r() - 0.5) * 0.15 * panic;
        for (let p = 0; p < passes; p++) {
          g.save();
          g.translate(cx + (r() - 0.5) * 1.1, by + (r() - 0.5) * 1.1);
          g.rotate(rot);
          g.transform(1, 0, skew, 1, 0, 0);
          g.globalAlpha = (passes > 1 ? 0.5 : 0.85) + r() * 0.3 * (shout ? 1.4 : 1);
          g.fillText(ch, 0, 0);
          if (shout && p === 0) { g.lineWidth = fs * 0.025; g.strokeText(ch, 0.4, 0); } // apertou a caneta
          g.restore();
        }
        if (o.drips && r() < 0.16) {
          // escorrido: fino, afinando pra baixo, com gotinha na ponta
          const len = fs * (0.25 + r() * 0.9);
          const dx = cx + adv * (0.2 + r() * 0.6);
          const wd = 1.6 + r() * 2.2;
          g.globalAlpha = 0.75;
          g.beginPath();
          g.moveTo(dx - wd / 2, by - fs * 0.1);
          g.lineTo(dx + wd / 2, by - fs * 0.1);
          g.lineTo(dx + wd * 0.2, by + len);
          g.lineTo(dx - wd * 0.2, by + len);
          g.fill();
          g.beginPath();
          g.arc(dx, by + len, wd * 0.6, 0, Math.PI * 2);
          g.fill();
        }
        if (o.drips) {   // borda de pincel seco: fantasma borrado
          g.save();
          g.globalAlpha = 0.18;
          g.translate(cx + 1.5, by + 1);
          g.rotate(rot);
          g.fillText(ch, 0, 0);
          g.restore();
        }
        if (panic > 0.5 && r() < 0.04 * panic) {  // risco de caneta escapando
          g.globalAlpha = 0.6;
          g.lineWidth = 1;
          g.beginPath();
          g.moveTo(cx, by - fs * 0.3);
          g.lineTo(cx + adv * (1 + r() * 2), by - fs * (0.3 + r() * 0.5));
          g.stroke();
        }
      }
      cx += adv * (0.92 + panic * 0.18 + (r() - 0.5) * 0.12);
    }
  });
  g.restore();
  return lines.length * lh;
}

/**
 * Folha de caderno velha: amarelada, fibras, pauta azul apagada, margem vermelha,
 * dobras, mancha de café/umidade, dedada de sujeira e bordas escurecidas.
 */
export function paintPaper(g: CanvasRenderingContext2D, w: number, h: number, seed: number, ruleGap = 0): void {
  const r = rng(seed);
  g.save();
  g.fillStyle = '#d8ceb2';
  g.fillRect(0, 0, w, h);
  // manchas grandes de amarelado
  for (let i = 0; i < 9; i++) {
    const gx = r() * w, gy = r() * h, rad = (0.15 + r() * 0.35) * Math.max(w, h);
    const gr = g.createRadialGradient(gx, gy, 0, gx, gy, rad);
    gr.addColorStop(0, `rgba(${150 + r() * 40},${120 + r() * 30},${60 + r() * 30},${0.08 + r() * 0.1})`);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  }
  // grão
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * 22;
    d[i] += n; d[i + 1] += n; d[i + 2] += n * 0.9;
  }
  g.putImageData(img, 0, 0);
  // fibras
  g.globalAlpha = 0.07;
  g.strokeStyle = '#5a4a30';
  g.lineWidth = 0.6;
  for (let i = 0; i < w * h * 0.0009; i++) {
    const x = r() * w, y = r() * h, a = r() * Math.PI;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * (3 + r() * 9), y + Math.sin(a) * (3 + r() * 9));
    g.stroke();
  }
  g.globalAlpha = 1;
  // pauta + margem
  if (ruleGap > 0) {
    g.strokeStyle = 'rgba(70,100,150,0.28)';
    g.lineWidth = 1;
    for (let y = ruleGap * 2.2; y < h - 6; y += ruleGap) {
      g.beginPath();
      g.moveTo(0, y + (r() - 0.5));
      g.lineTo(w, y + (r() - 0.5));
      g.stroke();
    }
    g.strokeStyle = 'rgba(170,40,40,0.3)';
    g.beginPath();
    g.moveTo(w * 0.1, 0);
    g.lineTo(w * 0.1, h);
    g.stroke();
  }
  // dobras (uma vertical, uma horizontal): linha clara + sombra
  const folds: [number, number, number, number][] = [
    [w * (0.45 + r() * 0.1), 0, w * (0.47 + r() * 0.1), h],
    [0, h * (0.48 + r() * 0.08), w, h * (0.47 + r() * 0.08)],
  ];
  for (const [x0, y0, x1, y1] of folds) {
    g.lineWidth = 2;
    g.strokeStyle = 'rgba(60,40,20,0.16)';
    g.beginPath(); g.moveTo(x0 + 1, y0 + 1); g.lineTo(x1 + 1, y1 + 1); g.stroke();
    g.strokeStyle = 'rgba(255,250,230,0.28)';
    g.lineWidth = 1;
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
  }
  // anel de caneca / umidade
  const cx = w * (0.55 + r() * 0.35), cy = h * (0.6 + r() * 0.3), rr = Math.min(w, h) * (0.12 + r() * 0.06);
  g.strokeStyle = 'rgba(110,70,30,0.22)';
  g.lineWidth = 3;
  g.beginPath(); g.arc(cx, cy, rr, r() * 6, r() * 6 + 5.3); g.stroke();
  g.fillStyle = 'rgba(120,80,40,0.06)';
  g.beginPath(); g.arc(cx, cy, rr, 0, 7); g.fill();
  // digital suja num canto
  g.fillStyle = 'rgba(40,30,25,0.10)';
  const fx = r() < 0.5 ? w * 0.08 : w * 0.88, fy = h * (0.82 + r() * 0.1);
  for (let k = 0; k < 6; k++) {
    g.beginPath();
    g.ellipse(fx, fy, 10 - k * 1.4, 14 - k * 1.8, 0.4, 0, 7);
    g.lineWidth = 1.2;
    g.strokeStyle = 'rgba(40,30,25,0.13)';
    g.stroke();
  }
  // bordas escuras/gastas
  const v = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(70,45,15,0.45)');
  g.fillStyle = v;
  g.fillRect(0, 0, w, h);
  g.restore();
}

/** Página manuscrita inteira (canvas) pronta pra mostrar na tela. */
export function notePage(text: string, panic: number, w = 560, h = 760): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  const seed = hashStr(text);
  // acha o maior tamanho de letra (e pauta) que cabe na folha
  const mg = document.createElement('canvas').getContext('2d')!;
  let size = 32;
  let gap = 36;
  while (size > 15) {
    gap = Math.max(22, Math.round(size * 1.12));
    const rows = Math.floor((h - gap * 3) / gap);
    if (wrap(mg, text, { font: NOTE_FONT, size, color: '', maxWidth: w * 0.82 }).length <= rows) break;
    size -= 2;
  }
  paintPaper(g, w, h, seed, gap);
  // rasgado no topo (arrancada do caderno)
  const r = rng(seed ^ 0x55);
  g.save();
  g.globalCompositeOperation = 'destination-out';
  g.beginPath();
  g.moveTo(0, 0);
  for (let x = 0; x <= w; x += 6) g.lineTo(x, 3 + r() * 7);
  g.lineTo(w, 0);
  g.closePath();
  g.fill();
  g.restore();
  // letra: caneta azul-escura, vai ficando pior com o pânico
  drawScrawl(g, text, w * 0.13, gap * 2.2 - size * 0.95, {
    font: NOTE_FONT, size, color: '#1b1c3c', panic, lineHeight: gap, maxWidth: w * 0.82, passes: 2, seed,
  });
  return c;
}
