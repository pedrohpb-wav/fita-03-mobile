import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 5180,       // porta própria do jogo, pra não brigar com outros apps
    strictPort: true, // se a 5180 estiver ocupada, avisa em vez de pular pra outra
    open: true,       // abre o navegador sozinho
    host: true,       // aparece na rede de casa: dá pra abrir no celular pelo IP do PC
  },
  preview: {
    port: 5181,       // versão "de verdade" (npm run build && npm run preview), pra instalar como app
    strictPort: true,
    host: true,
  },
});
