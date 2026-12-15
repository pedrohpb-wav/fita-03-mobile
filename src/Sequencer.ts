/**
 * Relógio das cutscenes. Os roteiros são funções async:
 *   await seq.wait(2); // espera 2s de jogo (pausa junto com o jogo)
 * Com skip ligado, todas as esperas resolvem na hora.
 */
export class Sequencer {
  private waits: { t: number; resolve: () => void; advanceable: boolean }[] = [];
  private skipping = false;

  wait(seconds: number): Promise<void> {
    if (this.skipping) return Promise.resolve();
    return new Promise((resolve) => this.waits.push({ t: seconds, resolve, advanceable: false }));
  }

  /** Espera que o jogador pode encurtar (espaço/clique) — usada nos textos de cinema. */
  waitLine(seconds: number): Promise<void> {
    if (this.skipping) return Promise.resolve();
    return new Promise((resolve) => this.waits.push({ t: seconds, resolve, advanceable: true }));
  }

  /** Avança: termina na hora as esperas de texto em andamento. */
  advance(): void {
    for (let i = this.waits.length - 1; i >= 0; i--) {
      const w = this.waits[i];
      if (!w.advanceable) continue;
      this.waits.splice(i, 1);
      w.resolve();
    }
  }

  /** Pula tudo até o roteiro chamar endSkip(). */
  skip(): void {
    this.skipping = true;
    for (const w of this.waits) w.resolve();
    this.waits = [];
  }

  endSkip(): void {
    this.skipping = false;
  }

  update(dt: number): void {
    for (let i = this.waits.length - 1; i >= 0; i--) {
      const w = this.waits[i];
      w.t -= dt;
      if (w.t <= 0) {
        this.waits.splice(i, 1);
        w.resolve();
      }
    }
  }
}
