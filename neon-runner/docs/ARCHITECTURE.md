# NEON RUNNER — Arquitetura

## Princípios

1. **Lógica separada da apresentação.** Tudo o que decide o resultado de uma partida (física, colisões,
   geração do mundo, pontuação) é TypeScript puro em `src/game` e `src/core`, sem Three.js nem DOM.
   É determinístico (RNG com semente) e por isso testável em Node com Vitest.
2. **Simulação 2D, apresentação 2.5D.** O jogo corre num plano X (avanço) × Y (altura). A profundidade Z
   só existe na renderização (cidade em camadas, câmara ortográfica inclinada).
3. **Fixed timestep.** A simulação avança em passos fixos de 1/120 s com acumulador; a renderização
   interpola entre o estado anterior e o atual. Resultado: física igual a 30, 60 ou 120 Hz.
4. **Zero alocações no ciclo quente.** Obstáculos, créditos e partículas vêm de *pools*; a cena usa
   `InstancedMesh` com capacidade fixa; vetores/matrizes temporários são reutilizados.
5. **Sistemas comunicam por eventos.** O `EventBus` tipado liga a simulação ao áudio, partículas,
   câmara, vibração e UI sem dependências cruzadas.

## Sistemas

| Sistema | Ficheiro | Responsabilidade |
|---|---|---|
| GameEngine | `src/core/GameEngine.ts` | Máquina de estados (menu → playing ⇄ paused → gameover), ciclo principal, liga todos os sistemas |
| FixedTimestep | `src/core/FixedTimestep.ts` | Acumulador, limite de passos por frame (anti *spiral of death*), alfa de interpolação |
| EventBus | `src/core/EventBus.ts` | Eventos tipados (`jump`, `land`, `credit`, `death`, …) |
| ObjectPool | `src/core/ObjectPool.ts` | Reutilização de objetos sem GC |
| Random | `src/core/Random.ts` | RNG Mulberry32 com semente |
| PlayerController | `src/game/PlayerController.ts` | Corrida automática, salto variável, salto duplo, coyote time, buffer de salto, slide, fast-fall, dash com cooldown |
| PhysicsSystem | `src/game/PhysicsSystem.ts` | Integração (gravidade, velocidade), apoio em plataformas, queda em precipícios, wall-run, ativação das plataformas instáveis |
| CollisionSystem | `src/game/CollisionSystem.ts` | AABB jogador × plataformas / perigos / créditos (aterragem por varrimento, choque lateral) |
| WorldGenerator | `src/game/WorldGenerator.ts` | Geração procedural por padrões com **garantia de percurso possível** (alcance calculado com a física real) |
| ObstacleManager | `src/game/ObstacleManager.ts` | Ciclo de vida das entidades do mundo (ativar, animar drones, recolher, reciclar) |
| Difficulty / Score | `src/game/Difficulty.ts`, `src/game/Score.ts` | Curvas de velocidade e dificuldade, pontuação e combos |
| InputManager | `src/input/InputManager.ts` | Teclado + toque multitouch (zonas e botões) + gestos → `InputFrame` por passo |
| CameraController | `src/render/CameraController.ts` | Câmara ortográfica lateral inclinada, *look-ahead*, suavização vertical, *shake*, adaptação ao aspeto |
| Renderer / WorldView | `src/render/*` | Cena Three.js, materiais emissivos, InstancedMesh, cidade em parallax, bloom |
| QualityManager | `src/render/QualityManager.ts` | Qualidade adaptativa (pixel ratio, bloom, chuva) pela média do tempo de frame |
| ParticleSystem | `src/render/ParticleSystem.ts` | Um único `THREE.Points` com pool de partículas e shader próprio |
| AudioManager | `src/audio/AudioManager.ts` | SFX e música sintetizados em WebAudio (sem ficheiros) |
| UIManager | `src/ui/UIManager.ts` | HUD, menus, pausa, game over, definições, aviso de orientação |
| SaveManager | `src/save/SaveManager.ts` | Recordes, carteira, compras, missões, fantasmas e definições em `localStorage` (esquema v2, migra a v1) |
| Progression | `src/meta/Progression.ts` | Missões rotativas por nível, conquistas, estatísticas totais |
| Shop | `src/meta/Shop.ts` | Catálogo de cosméticos, compra e equipamento |
| Daily | `src/meta/Daily.ts` | Semente do desafio diário (hash da data local) |
| Ghost | `src/meta/Ghost.ts` | Gravação compacta (20 Hz, 4 bytes/frame, base64) e reprodução interpolada |
| Leaderboard | `src/meta/Leaderboard.ts` | Top 10 local; tabela online via `claude.use('db')` + `use('user')` quando corre como artefacto |
| BiomeManager | `src/render/Biomes.ts` | Paletas por distância (céu, nevoeiro, arestas, luz) com transição suave |

## Fluxo de um frame

```
requestAnimationFrame
 └─ GameEngine.frame(dt real, limitado a 0.1 s)
     ├─ InputManager.sample()          → edges acumulados desde o último frame
     ├─ FixedTimestep.advance(dt)      → n passos de 1/120 s
     │    └─ step():
     │        PlayerController.update(input)   (intenções → velocidade/estado)
     │        PhysicsSystem.step()             (integração + plataformas via CollisionSystem)
     │        ObstacleManager.update()         (drones, créditos, perigos, reciclagem)
     │        WorldGenerator.ensureAhead()     (gera padrões até +140 m)
     │        Score / Difficulty
     ├─ render(alpha)                  → interpolação, câmara, partículas, instâncias
     └─ QualityManager.sample(dt)
```

## Garantia de percursos possíveis

O gerador nunca coloca um desafio sem verificar que é transponível à velocidade que o jogador terá
nesse ponto (a velocidade depende só da distância, logo é conhecida na geração):

* `Reachability` simula a física real (a mesma função `integrate` do jogo) para obter o alcance
  horizontal de um salto completo e de um salto duplo para cada desnível.
* Precipícios ≤ 70 % do alcance (simples) ou ≤ 62 % (duplo, só a partir de dificuldade 0.25).
* Subidas ≤ 75 % da altura máxima do salto simples.
* Entre dois desafios há sempre distância de aterragem + distância de reação (1.0 s → 0.55 s).
* Créditos seguem a trajetória possível (arco sobre saltos, linha baixa sob lasers).

Os testes verificam isto de duas formas: restrições analíticas sobre milhares de padrões e um
**bot de pesquisa** que joga mundos gerados com várias sementes usando apenas salto, salto duplo e
slide (sem dash) e tem de sobreviver.

## Estrutura de ficheiros

```
neon-runner/
├─ index.html                 shell, overlays de UI, meta PWA, safe areas
├─ vite.config.ts             build + plugin que gera o service worker com a lista de ficheiros
├─ public/                    manifest.webmanifest, ícones
├─ src/
│  ├─ main.ts                 arranque
│  ├─ config.ts               todas as constantes afináveis
│  ├─ core/                   GameEngine, FixedTimestep, EventBus, ObjectPool, Random
│  ├─ game/                   types, PlayerController, PhysicsSystem, CollisionSystem,
│  │                          WorldGenerator, Reachability, ObstacleManager, Difficulty, Score, Simulation
│  ├─ input/                  InputManager
│  ├─ render/                 Renderer, CameraController, PlayerView, WorldView, CityBackground,
│  │                          ParticleSystem, QualityManager, textures
│  ├─ audio/                  AudioManager
│  ├─ ui/                     UIManager, styles.css
│  ├─ meta/                   Progression, Shop, Daily, Ghost, Leaderboard
│  ├─ save/                   SaveManager
│  └─ pwa/                    registo do service worker
├─ sw/sw-template.js          service worker (precache injetado no build)
├─ tests/                     testes Vitest da lógica
└─ docs/                      ARCHITECTURE.md, ROADMAP.md
```
