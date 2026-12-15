import * as THREE from 'three';
import { settings, onSettings } from './Settings';

/**
 * Vértices "tremendo" estilo PlayStation 1: a posição de cada vértice na tela é
 * arredondada pra uma grade de baixa resolução, então a geometria pula de leve
 * quando a câmera mexe. Desliga com a opção "Estilo PS1".
 */
const snap = { value: new THREE.Vector2(10000, 10000) };

onSettings(() => {
  snap.value.set(settings.ps1 ? 200 : 10000, settings.ps1 ? 150 : 10000);
});

function patch(mat: THREE.Material): void {
  if (mat.userData.ps1) return;
  if (!(mat instanceof THREE.MeshStandardMaterial) && !(mat instanceof THREE.MeshBasicMaterial)) return;
  mat.userData.ps1 = true;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSnapRes = snap;
    shader.vertexShader = 'uniform vec2 uSnapRes;\n' + shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      {
        vec4 p = gl_Position;
        p.xy = floor(p.xy / p.w * uSnapRes + 0.5) / uSnapRes * p.w;
        gl_Position = p;
      }`,
    );
  };
  mat.needsUpdate = true;
}

/** Aplica em tudo que estiver na cena (chamar de vez em quando: modelos carregam depois). */
export function applyPS1(scene: THREE.Object3D): void {
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (o.layers.isEnabled(2)) return; // arma e celular na mão ficam firmes
    const m = mesh.material;
    if (Array.isArray(m)) m.forEach(patch);
    else if (m) patch(m);
  });
}
