import * as THREE from 'three';

/**
 * Navegação dos inimigos: a casa vira uma grade de células de 25cm.
 * Um "campo de fluxo" (BFS saindo do jogador) diz pra cada célula qual vizinho
 * chega mais perto dele — um cálculo só serve pra todos os inimigos.
 */
export class NavGrid {
  readonly w: number;
  readonly h: number;
  private blocked: Uint8Array;
  private dist: Float32Array;
  private queue: Int32Array;

  constructor(
    private minX: number, private minZ: number,
    maxX: number, maxZ: number,
    private cell = 0.25,
  ) {
    this.w = Math.ceil((maxX - minX) / cell);
    this.h = Math.ceil((maxZ - minZ) / cell);
    this.blocked = new Uint8Array(this.w * this.h);
    this.dist = new Float32Array(this.w * this.h).fill(Infinity);
    this.queue = new Int32Array(this.w * this.h);
  }

  /** Marca como bloqueado tudo que encosta nas caixas (com folga do raio do inimigo). */
  rebuild(colliders: THREE.Box3[], pad = 0.22): void {
    this.blocked.fill(0);
    for (const b of colliders) {
      if (b.isEmpty() || b.max.y < 0.25 || b.min.y > 1.8) continue;
      const x0 = Math.max(0, Math.floor((b.min.x - pad - this.minX) / this.cell));
      const x1 = Math.min(this.w - 1, Math.floor((b.max.x + pad - this.minX) / this.cell));
      const z0 = Math.max(0, Math.floor((b.min.z - pad - this.minZ) / this.cell));
      const z1 = Math.min(this.h - 1, Math.floor((b.max.z + pad - this.minZ) / this.cell));
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) this.blocked[z * this.w + x] = 1;
    }
  }

  private index(x: number, z: number): number {
    const cx = Math.floor((x - this.minX) / this.cell);
    const cz = Math.floor((z - this.minZ) / this.cell);
    if (cx < 0 || cz < 0 || cx >= this.w || cz >= this.h) return -1;
    return cz * this.w + cx;
  }

  /** Célula livre mais próxima (procura num raio pequeno). */
  private nearestFree(i: number): number {
    if (i < 0) return -1;
    if (!this.blocked[i]) return i;
    const cx = i % this.w;
    const cz = Math.floor(i / this.w);
    for (let r = 1; r <= 4; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          const x = cx + dx;
          const z = cz + dz;
          if (x < 0 || z < 0 || x >= this.w || z >= this.h) continue;
          const j = z * this.w + x;
          if (!this.blocked[j]) return j;
        }
      }
    }
    return -1;
  }

  /** Recalcula as distâncias até o alvo (normalmente o jogador). */
  computeFrom(target: THREE.Vector3): void {
    this.dist.fill(Infinity);
    const start = this.nearestFree(this.index(target.x, target.z));
    if (start < 0) return;
    let head = 0;
    let tail = 0;
    this.dist[start] = 0;
    this.queue[tail++] = start;
    const w = this.w;
    while (head < tail) {
      const i = this.queue[head++];
      const d = this.dist[i] + 1;
      const x = i % w;
      if (x > 0 && !this.blocked[i - 1] && this.dist[i - 1] > d) { this.dist[i - 1] = d; this.queue[tail++] = i - 1; }
      if (x < w - 1 && !this.blocked[i + 1] && this.dist[i + 1] > d) { this.dist[i + 1] = d; this.queue[tail++] = i + 1; }
      if (i >= w && !this.blocked[i - w] && this.dist[i - w] > d) { this.dist[i - w] = d; this.queue[tail++] = i - w; }
      if (i + w < this.blocked.length && !this.blocked[i + w] && this.dist[i + w] > d) { this.dist[i + w] = d; this.queue[tail++] = i + w; }
    }
  }

  /** Próximo ponto pra onde andar saindo de `from`. Retorna false se não há caminho. */
  step(from: THREE.Vector3, out: THREE.Vector3): boolean {
    const i = this.nearestFree(this.index(from.x, from.z));
    if (i < 0 || this.dist[i] === Infinity) return false;
    const w = this.w;
    const cx = i % w;
    const cz = Math.floor(i / w);
    let best = i;
    let bestD = this.dist[i];
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const x = cx + dx;
        const z = cz + dz;
        if (x < 0 || z < 0 || x >= w || z >= this.h) continue;
        const j = z * w + x;
        if (this.blocked[j]) continue;
        // diagonal só se não cortar quina
        if (dx && dz && (this.blocked[cz * w + x] || this.blocked[z * w + cx])) continue;
        const d = this.dist[j] + (dx && dz ? 0.4 : 0);
        if (d < bestD) { bestD = d; best = j; }
      }
    }
    out.set(this.minX + ((best % w) + 0.5) * this.cell, 0, this.minZ + (Math.floor(best / w) + 0.5) * this.cell);
    return true;
  }
}
