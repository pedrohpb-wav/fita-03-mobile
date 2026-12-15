import * as THREE from 'three';

// Camadas de renderização:
// WORLD        -> visto por todo mundo
// ONLY_CAMERAS -> só aparece nas câmeras de segurança (seu corpo, a entidade...)
// VIEWMODEL    -> só aparece pro jogador (arma e celular na mão)
export const LAYERS = {
  WORLD: 0,
  ONLY_CAMERAS: 1,
  VIEWMODEL: 2,
} as const;

/** Põe todos os meshes de um objeto numa camada (luzes continuam na 0 pra iluminar tudo). */
export function setLayer(obj: THREE.Object3D, layer: number): void {
  obj.traverse((o: THREE.Object3D) => {
    if (!(o as THREE.Light).isLight) o.layers.set(layer);
  });
}
