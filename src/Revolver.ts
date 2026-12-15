import * as THREE from 'three';

/**
 * O revólver .38 do tio, esculpido pelo gerador (tools/gerar-modelos.mjs → revolver).
 * Referencial: cano apontando pra -z, cabo pra baixo, origem no tambor.
 * Devolve um grupo vazio que se preenche quando o arquivo chega (usado na mão do
 * jogador, na mesa do escritório e na mão do Davi nas câmeras).
 */
interface PropData {
  groups: { mat: string; positions: number[]; normals: number[] }[];
}

let data: Promise<PropData> | null = null;
const mats: Record<string, THREE.Material> = {};

function material(name: string): THREE.Material {
  if (!mats[name]) {
    mats[name] = name === 'wood'
      ? new THREE.MeshStandardMaterial({ color: 0x5a3018, roughness: 0.7 })
      : new THREE.MeshStandardMaterial({ color: 0x24262b, roughness: 0.32, metalness: 0.75, emissive: 0x08080a });
  }
  return mats[name];
}

export function revolverModel(onReady?: (g: THREE.Group) => void): THREE.Group {
  const g = new THREE.Group();
  if (!data) {
    data = fetch('/models/gerados/moveis/revolver.json').then((r) => {
      if (!r.ok) throw new Error('revolver.json');
      return r.json() as Promise<PropData>;
    });
  }
  data.then((d) => {
    for (const grp of d.groups) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(grp.positions, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(grp.normals, 3));
      g.add(new THREE.Mesh(geo, material(grp.mat)));
    }
    onReady?.(g);
  }).catch((e) => console.warn('[Revolver] modelo não carregou, ficando com o provisório:', e));
  return g;
}

/** Onde sai o tiro, no referencial do modelo. */
export const REVOLVER_MUZZLE = new THREE.Vector3(0, 0.013, -0.18);
