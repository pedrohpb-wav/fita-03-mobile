# Fita 03 — como rodar no Android sem usar um PC

O projeto já tem controles de toque, modo paisagem, tela cheia, manifesto PWA e service worker.
Ele é um jogo web instalável: não é um APK Android nativo. Depois de publicado em HTTPS, pode
ser instalado pelo Chrome e aberto pelo ícone, em tela cheia.

## Caminho recomendado: publicar pelo navegador do próprio celular

1. Entre em https://github.com pelo Chrome e crie um repositório novo.
2. Envie o conteúdo desta pasta `jogo-terror` para o repositório (os arquivos `package.json`,
   `index.html`, `src/`, `public/` e os arquivos de configuração precisam ficar na raiz).
3. Entre em https://vercel.com, crie uma conta/entre e escolha **Add New → Project**.
4. Importe o repositório do GitHub. A configuração já está indicada em `vercel.json`:
   - Build command: `npm run build`
   - Output directory: `dist`
5. Toque em **Deploy** e espere a compilação terminar. A Vercel vai fornecer um endereço HTTPS.
6. Abra esse endereço no Chrome do Android. Espere o jogo carregar uma vez com internet.
7. No menu ⋮ do Chrome, escolha **Instalar app** ou **Adicionar à tela inicial**.

Depois de instalado e carregado, o jogo pode abrir pelo ícone e o service worker mantém em cache
os arquivos que o aparelho já baixou. A primeira abertura exige internet. Para garantir o modo
offline, abra o jogo uma vez e aguarde a tela inicial carregar completamente antes de desligar a rede.

## Alternativa: Netlify

O arquivo `netlify.toml` já informa o comando de build e a pasta `dist`. Importe o mesmo repositório
no Netlify e publique. Use o endereço HTTPS gerado para instalar pelo Chrome.

## Controles no celular

- Metade esquerda: analógico virtual para andar; empurrar até o limite para correr.
- Metade direita: arrastar para olhar.
- Botões na tela: atirar, mirar, interagir, recarregar, trocar câmera, celular, lanterna, inventário e pausa.
- O jogo tenta entrar em paisagem e tela cheia quando você inicia a partida.

## Observações importantes

- Não precisa converter para APK para jogar no celular.
- O jogo usa Three.js/WebGL; desempenho e aquecimento dependem do aparelho. Se ficar pesado,
  será necessário reduzir efeitos/resolução no código.
- O service worker usa estratégia de rede primeiro e cache como reserva. Uma atualização publicada
  pode precisar de uma abertura online para baixar os arquivos novos.
- Este pacote contém o código-fonte. A versão `dist/` é gerada automaticamente pela Vercel/Netlify;
  não precisa ser criada manualmente no celular.
