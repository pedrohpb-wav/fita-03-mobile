import * as THREE from 'three';
import { CONFIG } from './config';
import { settings, onSettings } from './Settings';

/**
 * Filtro de fita VHS + PS1 na tela inteira:
 * curvatura, aberração cromática, cor vazando (croma borrado), ruído de troca de cabeça
 * no rodapé, tracking, granulado, scanline, vinheta, brilho calibrável e
 * cores reduzidas com dithering (padrão Bayer 4x4, como no PlayStation).
 */
export class PostFX {
  private rt: THREE.WebGLRenderTarget;
  private mat: THREE.ShaderMaterial;
  private quadScene = new THREE.Scene();
  private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor(width: number, height: number) {
    this.rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: this.rt.texture },
        uTime: { value: 0 },
        uRes: { value: new THREE.Vector2() },
        uCctv: { value: 0 },
        uFilm: { value: 0 },
        uFlashback: { value: 0 },
        uLetter: { value: 0 },
        uFlash: { value: 0 },
        uStatic: { value: 0 },
        uFear: { value: 0 },
        uBrightness: { value: 1 },
        uVhs: { value: 1 },
        uDither: { value: 1 },
      },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: FRAG,
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    quad.frustumCulled = false;
    this.quadScene.add(quad);
    this.setSize(width, height);

    onSettings(() => {
      this.mat.uniforms.uBrightness.value = settings.brightness;
      this.mat.uniforms.uVhs.value = settings.vhs;
      this.mat.uniforms.uDither.value = settings.ps1 ? 1 : 0;
    });
  }

  setSize(width: number, height: number): void {
    const w = Math.max(1, Math.floor(width * CONFIG.renderScale));
    const h = Math.max(1, Math.floor(height * CONFIG.renderScale));
    this.rt.setSize(w, h);
    this.mat.uniforms.uRes.value.set(w, h);
  }

  /**
   * mode: 'player' (olhos do Davi), 'cctv' (câmera de segurança), 'film' (plano de cinema,
   * com faixas pretas) ou 'flashback' (1998: âmbar, película, poeira).
   * staticAmt: chiado (0..1); fear: distorção de medo (0..1); letter: faixas pretas 0..1;
   * flash: clarão branco de transição 0..1.
   */
  setEffects(mode: ViewMode, staticAmt: number, fear: number, letter = 0, flash = 0): void {
    this.mat.uniforms.uCctv.value = mode === 'cctv' ? 1 : 0;
    this.mat.uniforms.uFilm.value = mode === 'film' || mode === 'flashback' ? 1 : 0;
    this.mat.uniforms.uFlashback.value = mode === 'flashback' ? 1 : 0;
    this.mat.uniforms.uLetter.value = letter;
    this.mat.uniforms.uFlash.value = flash;
    this.mat.uniforms.uStatic.value = staticAmt;
    this.mat.uniforms.uFear.value = fear;
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, time: number): void {
    renderer.setRenderTarget(this.rt);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    this.mat.uniforms.uTime.value = time;
    renderer.render(this.quadScene, this.quadCam);
  }
}

export type ViewMode = 'player' | 'cctv' | 'film' | 'flashback';

const FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
uniform float uTime;
uniform vec2 uRes;
uniform float uCctv;
uniform float uFilm;
uniform float uFlashback;
uniform float uLetter;
uniform float uFlash;
uniform float uStatic;
uniform float uFear;
uniform float uBrightness;
uniform float uVhs;
uniform float uDither;
varying vec2 vUv;

float rand(vec2 co) { return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453); }
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }

void main() {
  vec2 c = vUv - 0.5;
  vec2 uv = 0.5 + c * (1.0 + dot(c, c) * 0.08 * uVhs);   // curvatura de TV
  float line = floor(uv.y * uRes.y);

  // Ruído de troca de cabeça: faixa torta e chiada no rodapé (marca registrada do VHS)
  float head = smoothstep(0.05, 0.0, uv.y) * uVhs;
  uv.x += head * ((rand(vec2(line, floor(uTime * 30.0))) - 0.5) * 0.05 + 0.025);

  // Onda lenta da fita + linha tremendo de vez em quando
  uv.x += sin(uv.y * 11.0 + uTime * 1.7) * 0.0008 * uVhs;
  float wob = step(0.985, rand(vec2(floor(uTime * 8.0), 1.0)));
  uv.x += wob * (rand(vec2(floor(uv.y * 60.0), uTime)) - 0.5) * 0.01 * uVhs;

  // Medo: a imagem rasga e sobe/desce quando a coisa está perto
  uv.x += (rand(vec2(floor(uv.y * 40.0), floor(uTime * 20.0))) - 0.5) * 0.025 * uFear * uFear;
  uv.y += sin(uTime * 3.0) * 0.003 * uFear;

  // Flashback: película tremendo no projetor (gate weave)
  uv += uFlashback * vec2(sin(uTime * 7.3) * 0.0012, sin(uTime * 5.1 + 1.0) * 0.0018 + step(0.97, rand(vec2(floor(uTime * 24.0), 3.0))) * 0.004);

  float ca = (0.0012 + dot(c, c) * 0.006) * uVhs + uFear * 0.006;
  vec3 col;
  col.r = texture2D(tDiffuse, uv + vec2(ca, 0.0)).r;
  col.g = texture2D(tDiffuse, uv).g;
  col.b = texture2D(tDiffuse, uv - vec2(ca, 0.0)).b;

  // Croma borrado na horizontal (cor "vazando" como em fita), brilho fica nítido
  vec2 px = vec2(2.5 / uRes.x, 0.0);
  vec3 blur = (texture2D(tDiffuse, uv + px).rgb + texture2D(tDiffuse, uv - px).rgb + texture2D(tDiffuse, uv + 2.0 * px).rgb) / 3.0;
  float l0 = luma(col);
  vec3 bleed = mix(col, blur, 0.6 * uVhs);
  col = bleed - luma(bleed) + l0;

  col = mix(vec3(luma(col)), col, 0.65);     // dessatura
  col += vec3(0.004, 0.006, 0.01) * uVhs;    // preto nunca é preto em fita

  float grain = rand(floor(uv * uRes) + fract(uTime * 13.7) * 91.0) - 0.5;
  col += grain * (0.02 + 0.015 * uVhs + uFear * 0.03);

  if (uCctv > 0.5) {
    float l = luma(col);
    l = 1.0 - exp(-l * 5.0);
    l = min(l, 0.82 + 0.18 * smoothstep(0.82, 1.0, l) * 0.4);   // joelho: perto da lente não vira branco chapado
    l = clamp((l - 0.5) * 1.25 + 0.5, 0.0, 1.0);
    col = vec3(l) * vec3(0.85, 1.0, 0.9);
    col *= 0.82 + 0.18 * sin(uv.y * uRes.y * 1.2);
    col += grain * 0.12;
    float band = abs(fract(uv.y - uTime * 0.07) - 0.5);
    col += (1.0 - smoothstep(0.0, 0.02, band)) * 0.08;
  }

  if (uFilm > 0.5) {
    // plano de cinema: contraste em S, sombra fria e luz quente
    float l = luma(col);
    col *= 1.35;                                                         // exposição de cinema
    col += vec3(0.010, 0.014, 0.022) * (1.0 - smoothstep(0.0, 0.25, l)); // sombra fria, mas visível
    col = mix(col, col * vec3(1.08, 1.0, 0.9), smoothstep(0.3, 0.8, l)); // luz quente
    col = col / (1.0 + max(col - 0.85, 0.0));                            // segura o estouro
  }
  if (uFlashback > 0.5) {
    // 1998: lembrança em película — âmbar, preto levantado, brilho estourado, poeira e riscos
    vec3 glow = vec3(0.0);
    for (int i = -2; i <= 2; i++) for (int j = -2; j <= 2; j++)
      glow += texture2D(tDiffuse, uv + vec2(float(i), float(j)) * 3.0 / uRes).rgb;
    glow /= 25.0;
    col += max(glow - 0.45, 0.0) * 0.6;
    float l = luma(col);
    col = mix(vec3(l), col, 0.35) * vec3(1.18, 0.98, 0.7) + vec3(0.06, 0.045, 0.02);
    col *= 0.92 + 0.08 * rand(vec2(floor(uTime * 24.0), 7.0));          // flicker do projetor
    float dust = step(0.9993, rand(floor(uv * uRes * 0.5) + floor(uTime * 24.0)));
    col = mix(col, vec3(0.05), dust);
    float sx = rand(vec2(floor(uTime * 6.0), 11.0));
    col *= 1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.0015, abs(uv.x - sx))) * step(0.6, rand(vec2(floor(uTime * 6.0), 5.0)));
    col *= 1.0 - smoothstep(0.25, 0.75, length(c)) * 0.55;               // vinheta forte
  }

  col = mix(col, vec3(rand(floor(uv * uRes * 0.5) + uTime) * 0.6), clamp(uStatic, 0.0, 1.0));
  col = mix(col, vec3(rand(vec2(line, uTime)) * 0.5), head * 0.35);

  // Scanline entrelaçada (alterna linhas pares/ímpares a cada quadro)
  float field = mod(floor(uTime * 30.0), 2.0);
  col *= 1.0 - 0.06 * uVhs * step(0.5, abs(mod(gl_FragCoord.y + field, 2.0) - 0.5));
  col *= 0.96 + 0.04 * sin(uv.y * uRes.y * 1.6 + uTime * 5.0);
  col *= 1.0 - smoothstep(0.3, 0.8, length(c)) * 0.8;

  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) col = vec3(0.0);

  // faixas pretas de cinema (2.39:1) entrando/saindo
  float bar = uLetter * 0.5 * (1.0 - (uRes.x / uRes.y) / 2.39);
  if (vUv.y < bar || vUv.y > 1.0 - bar) col = vec3(0.0);
  col = mix(col, vec3(1.0, 0.97, 0.9), uFlash);

  // Brilho calibrado pelo jogador
  col = pow(max(col, 0.0), vec3(1.0 / uBrightness));

  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>

  // Cores de 15 bits com dithering (feito já em sRGB, como no PS1)
  if (uDither > 0.5) {
    float d = bayer4(vUv * uRes) - 0.5;
    gl_FragColor.rgb = floor(gl_FragColor.rgb * 31.0 + 0.5 + d * 0.9) / 31.0;
  }
}`;
