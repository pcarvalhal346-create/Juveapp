# NEON RUNNER

Endless runner cyberpunk em 2.5D, pensado primeiro para telemóvel. Corres sozinho pelos telhados de uma
cidade néon à noite: saltas (com altura variável), fazes salto duplo, deslizas e usas o dash para passar
precipícios, barreiras, lasers e drones, enquanto recolhes créditos.

Feito com **Three.js + TypeScript + Vite**. Não usa assets externos: os modelos, texturas, céu, cidade,
efeitos sonoros e música são todos gerados em código.

## Jogar

| | Toque | Teclado | Comando |
|---|---|---|---|
| Saltar | Metade esquerda do ecrã (segurar = mais alto; no ar = salto duplo) | Espaço / ↑ / W | A |
| Slide | Botão **Slide** ou deslizar para baixo (no ar: queda rápida) | ↓ / S | B / ↓ |
| Dash | Botão **Dash** ou deslizar para a direita | Shift / → / D | X / RB |
| Pausa | Botão ‖ | Esc / P | Start |

* O **dash** atravessa qualquer perigo e destrói drones (+25). Recarrega em 2,4 s; o anel do botão mostra a recarga.
* Créditos seguidos aumentam o **combo** (até x4).
* A velocidade sobe de 10 para 23 m/s com a distância e a dificuldade cresce até aos ~3,2 km.
* O jogo pausa sozinho quando mudas de app; ao continuar há uma contagem de 3 s.

## Desenvolvimento

Requisitos: Node 18+.

```bash
cd neon-runner
npm install
npm run dev        # servidor local (também acessível na rede local: abre o IP no telemóvel)
npm test           # testes da lógica (Vitest)
npm run build      # typecheck + build de produção em dist/
npm run preview    # serve o build de produção
```

Teste de fumo no browser (abre o build, joga, pausa, morre, reinicia e verifica a consola).
Usa o Playwright instalado globalmente:

```bash
npm run build && npm run preview -- --port 4173 &
NODE_PATH=$(npm root -g) node scripts/e2e.mjs http://localhost:4173/ ./capturas
```

Os PNG dos ícones são gerados a partir de `public/icons/icon.svg` com `node scripts/make-icons.mjs`
(o mesmo `NODE_PATH`).

## Deployment

O build (`dist/`) é 100% estático e usa caminhos relativos (`base: './'`), por isso funciona na raiz de
um domínio ou numa subpasta.

* **GitHub Pages**: publicar o conteúdo de `dist/` num ramo `gh-pages` (ou com a ação oficial
  `actions/deploy-pages`). Exemplo manual:
  ```bash
  npm run build
  npx gh-pages -d dist      # ou copiar dist/ para a pasta servida pelo Pages
  ```
* **Netlify / Cloudflare Pages / Vercel**: diretório base `neon-runner`, comando `npm run build`,
  pasta de publicação `dist`.
* **Qualquer servidor estático** (nginx, Apache, S3): copiar `dist/`. O `sw.js` não deve ficar em cache
  HTTP longa (`Cache-Control: no-cache`); os ficheiros em `assets/` têm hash no nome e podem ter cache longa.

É preciso **HTTPS** para o service worker (exceto em `localhost`).

### Instalar no telemóvel (PWA)

* **Android (Chrome)**: botão *Instalar app* no menu do jogo, ou menu ⋮ → *Instalar app*.
* **iPhone/iPad (Safari)**: Partilhar → *Adicionar ao ecrã principal*.

Depois da primeira visita, o jogo funciona **offline**: o service worker guarda todos os ficheiros do
build (lista gerada automaticamente no build) e as fontes.

## Arquitetura

Documentação completa em [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md); fases e critérios de aceitação
em [`docs/ROADMAP.md`](docs/ROADMAP.md).

```
src/
  core/     GameEngine (estados e ciclo), FixedTimestep, EventBus, ObjectPool, Random
  game/     PlayerController, PhysicsSystem, CollisionSystem, WorldGenerator, Reachability,
            ObstacleManager, Difficulty, Score, Simulation, AutoPilot
  input/    InputManager (teclado, multitouch, gestos, gamepad)
  render/   Renderer, CameraController, PlayerView, WorldView, CityBackground, ParticleSystem,
            QualityManager, materials (shaders)
  audio/    AudioManager (WebAudio sintetizado)
  ui/       UIManager + styles.css
  save/     SaveManager (localStorage com validação)
  pwa/      registo do service worker
sw/         modelo do service worker (o build injeta a lista de ficheiros)
tests/      testes Vitest
```

Pontos-chave:

* **Simulação 2D determinística** (x, y) em passo fixo de 1/120 s, separada da renderização 2.5D, com
  interpolação entre passos. A mesma `Simulation` corre no jogo e nos testes.
* **Percursos sempre possíveis**: o gerador dimensiona cada desafio com o alcance real do salto
  (simulado com a física do jogo) à velocidade que o jogador terá nesse ponto. Os testes confirmam-no
  com um **bot de pesquisa** que joga vários mundos gerados até 4,5 km **sem usar o dash**. O mesmo bot
  joga a demo no fundo do menu.
* **Performance**: pools de capacidade fixa, `InstancedMesh` para tudo o que se repete, partículas num
  único `THREE.Points`, chuva e janelas calculadas na GPU, zero alocações no ciclo de jogo, bloom só nos
  níveis alto/médio. Medido: ~66 draw calls e ~5,5 k triângulos por frame em qualidade baixa (~98 com
  bloom), 4 texturas, ~10 MB de heap JS.
* **Qualidade adaptativa**: auto (mede o FPS médio e ajusta pixel ratio, bloom, chuva, detalhe e
  partículas) ou fixa nas definições.

## Testes

`npm test` corre 58 testes:

* núcleo: passo fixo, eventos, pools, RNG;
* jogador: salto variável, salto duplo, coyote time, buffer de salto, slide, queda rápida, dash e cooldown;
* mundo: alcance dos saltos, restrições do gerador em 8 sementes × 6 km, determinismo, colisões, créditos,
  dash contra drones;
* bot: 7 mundos completos sem dash (até à dificuldade máxima);
* input (multitouch, toques rápidos), gravação (dados corrompidos, sem armazenamento), qualidade adaptativa.

## Próximos passos sugeridos

Ver a secção de sugestões em [`docs/ROADMAP.md`](docs/ROADMAP.md#depois-do-mvp-sugestões).
