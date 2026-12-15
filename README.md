# Fita 03: base de jogo de terror analógico

Jogo em primeira pessoa no navegador (TypeScript, Three.js e Vite). Você segura uma pistola na mão direita e um celular na esquerda. O celular mostra ao vivo as câmeras de segurança dos cômodos.

## Rodar

Precisa do Node 18 ou mais novo.

```bash
npm install
npm run dev
```

Abra o endereço que aparecer no terminal (http://localhost:5180; dá pra trocar a porta em `vite.config.ts`) e clique na tela.

## Controles

| Tecla | Ação |
|---|---|
| WASD / Shift | andar / correr |
| Mouse | olhar |
| Botão esquerdo | atirar (semi-automática) |
| Botão direito | mirar (zoom, menos espalhamento) |
| R | recarregar |
| F | levantar/abaixar o celular |
| T | lanterna do celular (gasta bateria) |
| Q / rodinha do mouse | trocar de câmera |
| 1 a 7 | ir direto pra câmera |
| Espaço | levanta o celular e pula pra câmera que detectou movimento |
| Tab / I | inventário (bilhetes, pilhas, chaves, fita, munição); o jogo pausa |
| E | interagir (pegar, abrir, ler); no inventário, inspecionar/usar |
| Enter | pular a intro |
| Esc | pausar (menu de pausa) |
| Setas / Enter | navegar nos menus |

A história e o passo a passo da fase estão em **HISTORIA.md**.

## O que já funciona

- **Tiro:** raycast saindo do centro da tela, coice, clarão com luz, buraco de bala, poeira, munição, recarga e marcador de acerto. Os manequins aguentam 3 tiros e depois caem.
- **Celular:** as câmeras são renderizadas numa textura de 320x180 a 12 fps, com filtro CCTV (chiado, tracking, "REC", data de 1998). Ao trocar de câmera aparece estática. Mirar abaixa o celular sozinho.
- **Camadas:** as câmeras de segurança veem coisas que você não vê.
  - O seu personagem aparece nelas, porque em primeira pessoa você não vê o próprio corpo.
  - Uma **entidade** só existe no feed e muda de lugar a cada troca de câmera. É a semente de uma mecânica: "só dá pra ver pelo celular".
- **Efeito VHS na tela:** granulado, aberração cromática, vinheta, curvatura e timecode.
- **Som sintetizado:** tiro, clique, passos, estática e zumbido de fundo. Dá pra trocar por samples depois.

## Jogar no celular (PWA)

No celular os controles aparecem na tela sozinhos (paisagem, tela cheia):
- **metade esquerda:** analógico que nasce onde o dedo encostar; empurrou até o fim pra frente = correr.
- **metade direita:** arraste pra olhar.
- **botões:** ATIRAR, MIRAR (liga/desliga), E (segurar funciona, ex.: manivela), R recarregar, MOV (pula pra câmera com movimento), CAM Q (troca câmera), 📱 F (celular), 🔦 T (lanterna), INV, ⏸ pausa.
- **nas cutscenes, inventário e bilhetes:** AVANÇAR, E, TAB, PULAR e setas.

**Jeito rápido (mesmo Wi-Fi, sem instalar):**
1. No PC: `npm run dev`. O terminal mostra uma linha `Network: http://192.168.x.x:5180`.
2. No celular, abra esse endereço no **Chrome**. (Se o Windows perguntar sobre o firewall, libere o Node na rede privada.)

**Instalar como app (ícone na tela, abre em tela cheia):**
1. No PC: `npm run app` (gera a versão final e serve em `http://192.168.x.x:5181`).
2. O Chrome só instala app por HTTPS. Pra testar em casa, no celular abra `chrome://flags`, procure **"Insecure origins treated as secure"**, coloque `http://192.168.x.x:5181`, ative e reinicie o Chrome.
3. Abra `http://192.168.x.x:5181`, menu ⋮ → **Instalar app** (ou "Adicionar à tela inicial").

Pra instalar sem esse truque (e mandar pra outras pessoas), publique a pasta `dist` em qualquer hospedagem com HTTPS (Netlify, Vercel, GitHub Pages...).

No celular o jogo usa um pouco mais de resolução, a câmera do celular atualiza 10 vezes por segundo em vez de 12 e a chuva do capítulo 2 tem metade das gotas.

## Capítulos

- **Capítulo 1 · A Casa do Tio:** posto Santa Rita, estrada e a casa (ver HISTORIA.md).
- **Capítulo 2 · Vídeo Central:** a locadora do seu Elias. Libera ao terminar o capítulo 1 (aparece **CAPÍTULO 2** no menu) e começa sozinho no fim dele. Arquivos: `src/Chapter2.ts` (roteiro, mecânica, final) e `src/Locadora.ts` (rua com chuva, beco, loja, câmeras).
- O "continuar" sabe em qual capítulo você parou.

Mecânica nova do capítulo 2: a CAM 01 do celular é **a câmera do próprio celular**, com modo noturno. O Inquilino segue o Davi o tempo todo e só aparece (e só trava) nela; depois da energia, as câmeras da loja entram na lista.

## Personagens

O Davi, o tio Osvaldo, o Davi criança, o seu Jair e o seu Elias são esculpidos pelo mesmo gerador (`HUMANOS` em `tools/gerar-modelos.mjs`), com roupa pintada por vértice (estilo PS1, sem textura) e o mesmo esqueleto. A cor de cada vértice já vem com **sombra assada** (oclusão ambiente calculada pelo próprio campo de distância: dobras, axilas, órbitas, gola), mais costuras de roupa e variação de tom. É isso que tira a cara de massinha. O Inquilino e os manequins recebem o mesmo tratamento. A animação é toda por código em `src/Actors.ts`: parado respirando, andando, correndo e poses de cena (sentado, mirando, celular, agachado, escrevendo, dirigindo...). Os pés ficam no chão sozinhos.

O corpo do jogador (que aparece nas câmeras) é o Davi esculpido. Pra voltar a usar o seu FBX do Mixamo, ponha `sculptedDavi: false` em `src/config.ts`. O problema do corpo enterrado no chão vinha das animações do Mixamo, que trazem a posição do quadril em outra escala; agora o carregador descarta essas trilhas de posição.

## Colocando o seu personagem (Mixamo)

1. Suba o modelo no Mixamo e baixe em **FBX Binary, With Skin**. Salve como `public/models/personagem.fbx`.
2. Para cada animação, baixe em **FBX Binary, Without Skin**, com **In Place** marcado (senão o boneco sai andando sozinho). Salve assim:
   - `public/models/anim/idle.fbx`
   - `public/models/anim/walk.fbx`
   - `public/models/anim/run.fbx`
   - `public/models/anim/aim.fbx` (opcional: parado mirando)
3. Recarregue a página e veja pelo celular (CAM 01, na sala).

O personagem é redimensionado sozinho pra `characterHeight` (1,75m) em `src/config.ts`; mude ali se quiser ele mais alto ou mais baixo. Se não houver arquivo nenhum, aparece um boneco cinza provisório.

## A arma: revólver .38 do tio

A arma agora é um revólver esculpido pelo mesmo gerador (`revolver` em `tools/gerar-modelos.mjs`): cano com capa do extrator, tambor com canaletas, cão, guarda-mato, gatilho e cabo de madeira com ranhuras. O mesmo modelo aparece na mão (primeira pessoa), em cima da mesa do escritório e na mão do Davi nas câmeras (`src/Revolver.ts`).

Munição: o Davi começa **sem nenhuma bala**. O revólver vem com 6 no tambor (`magSize: 6`), e as caixinhas de munição da casa dão +6 cada. No inventário, as balas só aparecem depois que você tem a arma ou acha munição.

## Trocando o revólver pelo seu modelo

1. No Blender, posicione a pistola com o cano apontando para **-Y** no Blender (que vira -Z no glTF) e o cabo na origem.
2. Crie um **Empty** chamado `Muzzle` na ponta do cano.
3. Exporte em **glTF Binary (.glb)** para `public/models/pistola.glb`.
4. Em `src/config.ts`, coloque `pistolModel: '/models/pistola.glb'` e ajuste `pistolScale` se precisar.

As posições na mão ficam em `HIP_POS` e `AIM_POS`, no topo de `src/Weapon.ts`.

## Modelos esculpidos (Inquilino e manequins)

Os modelos são gerados pelo script `tools/gerar-modelos.mjs`, nesta ordem:

1. As peças viram um sólido único: campo de distância com união suave, então as juntas se fundem como argila.
2. Entra um ruído de relevo, que cria calombos, rugas e amassados.
3. O script extrai uma malha densa (Surface Nets), com uns 100 a 200 mil triângulos.
4. A malha é simplificada por QEM, que tira polígono onde não faz falta e mantém a silhueta. O Inquilino fica com 6.500 triângulos e cada manequim com 2.200.

Detalhes atuais:
- **Inquilino:** crânio alongado pra trás, bocarra aberta com dentes e presas, narinas em fenda, espinhos saindo da coluna (maiores na corcova), ossos do quadril saltados, barriga chupada, pontas ósseas nos cotovelos, garras nas mãos e nos pés. A pele é quase preta mas úmida, pra boca e espinhos aparecerem no infravermelho.
- **Manequins:** rosto abstrato de manequim antigo (sobrancelha, nariz, lábios, órbitas rasas), emendas de molde na cintura, pescoço, ombros, quadril, joelhos e pulsos (o novo primitivo `groove`), dedos de verdade e lascas no plástico.

### Móveis

Os móveis passam pelo mesmo processo, com vários materiais por peça (madeira + metal, tecido + pés de madeira…) e UV projetada em metros, igual às paredes. Estão em `PROPS` no mesmo script e saem em `public/models/gerados/moveis/`: sofá, rack, TV de tubo, estante com livros, mesinha, bancada com cuba, geladeira anos 70, mesa e cadeiras, mesa e cadeira de escritório, rack do sistema, arquivo, cama (com um volume suspeito debaixo do edredom), criado-mudo, guarda-roupa, cômoda, banheira com pés de garra, pia de coluna, vaso, estante de metal, caixas de papelão e bancada do porão.

No jogo, a caixa antiga de cada móvel continua lá como colisão e alvo de tiro, só que invisível. Se o arquivo do móvel não carregar, a caixa volta a aparecer e nada quebra. Pra gerar só os móveis: `node tools/gerar-modelos.mjs moveis` (ou o nome de um, ex. `sofa`).

Os arquivos prontos vão pra `public/models/gerados/`, e o jogo carrega sozinho. Pra mudar a anatomia, o ruído ou a quantidade de polígonos, edite o script (`ENTITY`, `MANEQUIM`, `inquilino()`, `manequim()`) e rode:

```bash
node tools/gerar-modelos.mjs
```

## Menus, opções e save

- **Aviso inicial** (tela azul de videocassete) e **calibração de brilho** na primeira vez.
- **Menu principal** "ao vivo": o fundo é a câmera do corredor, e o Inquilino chega mais perto a cada chiado.
- **Opções** (salvas no navegador): sensibilidade, volume, ambiência, brilho, campo de visão, intensidade do efeito de fita e estilo PS1 (dithering + vértices tremendo).
- **Pausa** com ESC.
- **Save persistente**: os checkpoints ficam salvos no navegador. Dá pra fechar a aba e usar CONTINUAR depois.

## Estrutura

```
src/
  main.ts        loop principal, junta tudo
  config.ts      números pra ajustar (velocidade, munição, fps da câmera...)
  Player.ts      movimento em primeira pessoa + colisão
  Weapon.ts      pistola: tiro, recarga, coice, buracos de bala
  Phone.ts       celular + câmeras de segurança + shader CCTV
  PlayerBody.ts  corpo do Davi (esculpido ou FBX/Mixamo), visível só nas câmeras
  Actors.ts      atores humanos esculpidos + animação por código + biblioteca de poses
  Cinema.ts      câmera das cutscenes: corte, travelling, push-in, acompanhar ator/carro
  Exterior.ts    estrada, terreno, árvores, carro e o Posto Santa Rita
  Inventory.ts   inventário + leitor de bilhetes
  Scrawl.ts      letra à mão tremida + papel de caderno velho
  Textures.ts    texturas "foto low-res" geradas no código + UV no tamanho real
  Models.ts      modelos provisórios: manequins (5 variações) e o Inquilino
  Level.ts       a casa: 8 cômodos, portas, móveis, itens, 7 câmeras, luzes, manequins, entidade
  Menu.ts        telas de menu (aviso, calibração, principal, pausa, opções, créditos)
  Settings.ts    opções do jogador + save persistente (localStorage)
  Retro.ts       vértices tremendo estilo PS1
  Story.ts       ROTEIRO do capítulo: cutscenes, objetivos, bilhetes, sustos, IA, checkpoints, final
  Nav.ts         navegação dos inimigos pela casa (desviam de paredes e móveis)
  Sequencer.ts   relógio das cutscenes (await seq.wait(2))
  PostFX.ts      filtro VHS na tela inteira + modos cinema (faixas pretas) e flashback (película 1998)
  AudioFx.ts     sons sintetizados
  Input.ts       teclado/mouse/pointer lock
  Hud.ts         munição, timecode, mira
  layers.ts      camadas: mundo / só câmeras / só jogador
```

## Próximos passos sugeridos

- Bateria do celular, que acaba e obriga você a escolher quando olhar.
- Portas, chaves e interação com E.
- Trocar os sons sintetizados por gravações reais.
- Montar as fases no Blender e exportar em .glb, no lugar das caixas do `Level.ts`.
