// Tudo que dá vontade de ajustar fica aqui.
export const CONFIG = {
  // Câmera / mouse
  fov: 72,
  aimFov: 55,
  mouseSensitivity: 0.0022,
  aimSensitivityMul: 0.6,

  // Movimento (metros por segundo)
  walkSpeed: 2.0,
  runSpeed: 3.6,
  aimSpeed: 1.2,
  eyeHeight: 1.62,
  stamina: 5, // segundos de corrida até cansar
  playerRadius: 0.3,

  // Pistola
  magSize: 6, // revólver .38: seis no tambor
  reserveAmmo: 0, // o Davi começa sem bala: a munição vem com o revólver e nas caixinhas da casa
  fireInterval: 0.16, // segundos entre tiros (semi-automática)
  reloadTime: 1.5,
  recoil: 0.035, // radianos de coice na câmera
  damage: 1,
  // Quando você modelar a pistola: exporte .glb do Blender, jogue em public/models/
  // e coloque o caminho aqui. Um Empty chamado "Muzzle" marca o cano.
  pistolModel: '', // ex: '/models/pistola.glb'
  pistolScale: 1,

  // Celular / câmeras de segurança
  feedWidth: 320,
  feedHeight: 180,
  feedFps: 12, // câmera de segurança engasgada fica mais assustadora
  feedGain: 3.0, // exposição da "visão noturna" do feed (maior = mais claro)
  cameraIR: 12, // força da luz infravermelha das câmeras (só as câmeras enxergam essa luz)
  feedFogDensity: 0.035,
  batteryDrainCams: 0.45, // % por segundo com o celular levantado vendo as câmeras
  batteryDrainLight: 0.3, // % por segundo com a lanterna ligada
  batteryPickup: 35, // % que cada pilha/carregador dá // névoa nas câmeras (o jogo usa 0.09; menor = enxerga mais longe)

  // Pós-processamento
  renderScale: 0.75, // <1 = imagem mais "suja"/baixa resolução e mais leve

  // Seu personagem (aparece nas câmeras de segurança)
  // Davi esculpido (combina com a estética). Pra usar o seu FBX do Mixamo, ponha false.
  sculptedDavi: true,
  // true = o Davi já começa com o revólver (no roteiro ele acha a arma no escritório)
  startWithGun: false,
  characterModel: '/models/personagem.fbx',
  characterScale: 0.01, // escala inicial (FBX do Mixamo vem em centímetros)
  characterHeight: 1.75, // altura final em metros: o modelo é redimensionado sozinho pra isso (0 = não mexe)
  characterYOffset: 0, // ajuste fino: + sobe, - desce (metros), se o pé ainda ficar no chão/flutuando
  characterAnimations: {
    idle: '/models/anim/idle.fbx',
    walk: '/models/anim/walk.fbx',
    run: '/models/anim/run.fbx',
    aim: '/models/anim/aim.fbx',
  } as Record<string, string>,
};
