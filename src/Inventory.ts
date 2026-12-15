import { notePage, paintPaper, rng } from './Scrawl';

/** Um item no inventário do Davi. */
export interface InvItem {
  id: string;
  name: string;
  desc: string;
  icon: 'note' | 'battery' | 'key' | 'keyOld' | 'keyGray' | 'tape' | 'ammo';
  count?: number;
  /** Ação ao apertar E (inspecionar/usar). Sem ação, E só mostra a descrição. */
  action?: { label: string; enabled: boolean; run: () => void };
}

export interface NoteDoc {
  title: string;
  text: string;
  comment: string;
  panic: number;
}

const $ = (id: string) => document.getElementById(id)!;
const COLS = 4;
const SLOTS = 12;

/**
 * Inventário estilo "caixa de sapato": grade de itens à esquerda, foto grande +
 * descrição à direita. Bilhetes abrem o leitor (papel manuscrito + transcrição).
 */
export class Inventory {
  isOpen = false;
  readerOpen = false;
  onSelectSound?: () => void;
  onMoveSound?: () => void;

  private items: InvItem[] = [];
  private sel = 0;
  private icons = new Map<string, string>();
  private pages = new Map<string, string>();

  open(items: InvItem[]): void {
    this.items = items;
    this.sel = Math.min(this.sel, Math.max(0, items.length - 1));
    this.isOpen = true;
    $('inv').style.display = 'flex';
    this.render();
  }

  /** Atualiza a lista sem fechar (depois de usar uma pilha, por exemplo). */
  refresh(items: InvItem[]): void {
    this.items = items;
    this.sel = Math.min(this.sel, Math.max(0, items.length - 1));
    if (this.isOpen) this.render();
  }

  close(): void {
    this.isOpen = false;
    $('inv').style.display = 'none';
  }

  move(dx: number, dy: number): void {
    if (!this.items.length) return;
    const n = Math.min(SLOTS, this.items.length);
    let i = this.sel + dx + dy * COLS;
    if (i < 0) i = 0;
    if (i >= n) i = dx > 0 || dy > 0 ? n - 1 : 0;
    if (i !== this.sel) {
      this.sel = i;
      this.onMoveSound?.();
      this.render();
    }
  }

  activate(): void {
    const it = this.items[this.sel];
    if (!it?.action || !it.action.enabled) return;
    this.onSelectSound?.();
    it.action.run();
  }

  showReader(doc: NoteDoc, footer: string): void {
    this.readerOpen = true;
    let url = this.pages.get(doc.text);
    if (!url) {
      url = notePage(doc.text, doc.panic).toDataURL('image/jpeg', 0.82);
      this.pages.set(doc.text, url);
    }
    ($('reader-page') as HTMLImageElement).src = url;
    $('reader-title').textContent = doc.title;
    $('reader-text').textContent = doc.text;
    $('reader-davi').textContent = doc.comment;
    $('reader-foot').textContent = footer;
    $('reader').style.display = 'flex';
  }

  hideReader(): void {
    this.readerOpen = false;
    $('reader').style.display = 'none';
  }

  /** Esquece as páginas desenhadas (quando a fonte manuscrita termina de carregar). */
  clearPages(): void {
    this.pages.clear();
  }

  private render(): void {
    const grid = $('inv-grid');
    grid.innerHTML = '';
    for (let i = 0; i < SLOTS; i++) {
      const it = this.items[i];
      const d = document.createElement('div');
      d.className = 'slot' + (it ? '' : ' empty') + (i === this.sel && it ? ' sel' : '');
      if (it) {
        const img = document.createElement('img');
        img.src = this.icon(it.icon);
        d.appendChild(img);
        if (it.count && it.count > 1) {
          const c = document.createElement('span');
          c.textContent = 'x' + it.count;
          d.appendChild(c);
        }
        d.onmouseenter = () => { this.sel = i; this.render(); };
        d.onclick = () => { this.sel = i; this.activate(); };
      }
      grid.appendChild(d);
    }
    const it = this.items[this.sel];
    ($('inv-photo') as HTMLImageElement).src = it ? this.icon(it.icon) : '';
    $('inv-photo').style.visibility = it ? 'visible' : 'hidden';
    $('inv-name').textContent = it ? it.name + (it.count && it.count > 1 ? `  (x${it.count})` : '') : 'vazio';
    $('inv-desc').textContent = it ? it.desc : 'Nada no bolso ainda.';
    const act = $('inv-act');
    act.textContent = it?.action ? `[E] ${it.action.label}` : '';
    act.className = it?.action && !it.action.enabled ? 'off' : '';
  }

  /** Ícone "foto de celular ruim" de cada tipo de item (desenhado uma vez). */
  private icon(kind: InvItem['icon']): string {
    const hit = this.icons.get(kind);
    if (hit) return hit;
    const S = 56;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d')!;
    const r = rng(kind.length * 977 + 3);
    // fundo: tampo de madeira escuro sob flash
    const bg = g.createRadialGradient(S * 0.45, S * 0.4, 2, S / 2, S / 2, S * 0.75);
    bg.addColorStop(0, '#4a3826');
    bg.addColorStop(1, '#100b07');
    g.fillStyle = bg;
    g.fillRect(0, 0, S, S);
    g.save();
    g.translate(S / 2, S / 2);
    g.rotate((r() - 0.5) * 0.5);
    g.shadowColor = 'rgba(0,0,0,.7)';
    g.shadowBlur = 4;
    g.shadowOffsetY = 2;
    if (kind === 'note') {
      const p = document.createElement('canvas');
      p.width = 30; p.height = 38;
      paintPaper(p.getContext('2d')!, 30, 38, 7, 4);
      g.drawImage(p, -15, -19);
      g.shadowColor = 'transparent';
      g.strokeStyle = 'rgba(25,25,60,.7)';
      g.lineWidth = 0.8;
      for (let y = -12; y < 15; y += 4) {
        g.beginPath();
        g.moveTo(-11, y);
        for (let x = -11; x < 10; x += 3) g.lineTo(x, y + (r() - 0.5) * 1.6);
        g.stroke();
      }
    } else if (kind === 'battery') {
      for (const ox of [-7, 7]) {
        g.fillStyle = '#1d1d1d';
        g.fillRect(ox - 5, -17, 10, 32);
        g.fillStyle = '#b8862b';
        g.fillRect(ox - 5, -17, 10, 9);
        g.fillStyle = '#999';
        g.fillRect(ox - 2, -20, 4, 3);
        g.fillStyle = 'rgba(120,160,90,.6)'; // oxidação
        g.fillRect(ox - 2, 12, 4, 3);
      }
    } else if (kind === 'key' || kind === 'keyOld' || kind === 'keyGray') {
      const col = kind === 'key' ? '#b89b45' : kind === 'keyOld' ? '#7a4f2a' : '#8d9095';
      g.fillStyle = col;
      g.strokeStyle = col;
      g.lineWidth = 4;
      g.beginPath(); g.arc(-10, 0, 7, 0, 7); g.stroke();
      g.fillRect(-4, -2, 22, 4);
      g.fillRect(12, 2, 3, 5);
      g.fillRect(16, 2, 2, 4);
      if (kind === 'key') { // etiqueta de fita crepe
        g.fillStyle = '#d9cfa8';
        g.fillRect(-20, 6, 14, 7);
      }
    } else if (kind === 'tape') {
      g.fillStyle = '#121212';
      g.fillRect(-22, -13, 44, 26);
      g.fillStyle = '#e8e2d0';
      g.fillRect(-17, -10, 34, 9);
      g.shadowColor = 'transparent';
      g.fillStyle = '#901010';
      g.font = 'bold 7px monospace';
      g.fillText('FITA 03', -14, -3);
      g.fillStyle = '#333';
      g.beginPath(); g.arc(-9, 5, 4, 0, 7); g.arc(9, 5, 4, 0, 7); g.fill();
    } else if (kind === 'ammo') {
      for (let i = 0; i < 5; i++) {
        const x = -14 + i * 7;
        g.fillStyle = '#a07a30';
        g.fillRect(x - 2.5, -6, 5, 14);
        g.fillStyle = '#6d6d6d';
        g.beginPath(); g.ellipse(x, -7, 2.5, 3.5, 0, 0, 7); g.fill();
      }
    }
    g.restore();
    // flash estourado + crunch de câmera barata
    const fl = g.createRadialGradient(S * 0.35, S * 0.3, 0, S * 0.35, S * 0.3, S * 0.5);
    fl.addColorStop(0, 'rgba(255,255,240,.18)');
    fl.addColorStop(1, 'rgba(255,255,240,0)');
    g.fillStyle = fl;
    g.fillRect(0, 0, S, S);
    const small = document.createElement('canvas');
    small.width = small.height = 40;
    const sg = small.getContext('2d')!;
    sg.drawImage(c, 0, 0, 40, 40);
    const url = small.toDataURL('image/jpeg', 0.6);
    this.icons.set(kind, url);
    return url;
  }
}
