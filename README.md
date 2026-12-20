# VOXEL OPS

FPS tático no browser, passado numa cidade de deserto feita de blocos que se podem destruir.
Sobrevive a vagas de soldados controlados por IA. Joga-se no PC e no telemóvel.

Feito com Three.js, TypeScript e Vite. Tudo é original e gerado por código: o mapa, as
texturas, os modelos, as armas (fictícias) e os sons (sintetizados com WebAudio). Não há
ficheiros externos.

## Jogar

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # gera dist/ (base relativa, funciona em qualquer pasta)
```

### Controlos

| Ação | PC | Telemóvel |
| --- | --- | --- |
| Mover | WASD | Joystick à esquerda (empurrar até ao fim corre) |
| Olhar | Rato (pointer lock; se o browser o bloquear, arrasta) | Arrastar na metade direita |
| Disparar | Clique esquerdo | Botão alvo (também roda a vista se arrastares) |
| Mira (ADS) | Clique direito (segurar) | MIRA (alterna) |
| Correr | Shift | Joystick no máximo, para a frente |
| Saltar / agachar | Espaço / C ou Ctrl | ↑ / ↓ (agachar alterna) |
| Recarregar | R | R |
| Granada | G ou Q | Botão granada |
| Armas | 1–4, roda do rato | ⇄ |
| Pausa | Esc / P | II |

### Regras

- **Vagas:** cada vaga traz mais inimigos, e eles ficam mais certeiros e reagem mais depressa.
  Entre vagas há uma pausa curta. Limpar uma vaga dá um bónus e +1 granada.
- **Vida:** a vida regenera depois de alguns segundos sem levar dano. O ecrã fica vermelho e os
  indicadores mostram de onde vêm os tiros.
- **Armas:**
  - VK-7 (espingarda automática);
  - KS-12 (caçadeira);
  - LR-50 (sniper com luneta);
  - P-9 (pistola).

  As armas têm dispersão, recuo, perda de dano com a distância e multiplicador de tiro na cabeça.
- **Destruição:** as balas e as granadas partem blocos (tijolo, madeira, caixas, sacos de areia…).
  Só a rocha das falésias e a base são indestrutíveis.
- **Munição:** os inimigos abatidos às vezes largam caixas de munição.
- **Minimapa:** mostra os inimigos que dispararam há pouco ou que estão muito perto.

## Arquitetura

```
src/
  config.ts          constantes afináveis (jogador, bots, vagas, granadas, pontos)
  core/              Engine (estados, ciclo em passo fixo, ligação de eventos), Save, RNG, EventBus
  world/             World (voxels), blocks, MapGen (cidade procedural), Raycast (DDA), Mesher
  game/              Game (simulação sem browser), Bot, Nav (flow field), Physics (AABB), Weapons
  render/            Renderer, WorldMesh (chunks), Atlas (texturas em canvas), Sky, Soldier,
                     ViewModel (arma na mão, cena própria), Effects (partículas, traçantes, clarões)
  input/             teclado/rato com pointer lock e comandos táteis
  audio/             som sintetizado e posicional
  ui/                HUD, menus e estilos
```

- **Simulação:** a simulação (`Game`) é determinística e corre a 60 Hz. Não depende do DOM nem
  do WebGL, por isso os testes correm o mesmo código do jogo.
- **Olhar e câmara:** o olhar é aplicado a cada frame, para não haver latência. A câmara
  interpola entre passos da simulação.
- **Malhas:** o mundo é dividido em chunks de 16×16. As malhas só incluem faces visíveis e trazem
  oclusão de ambiente por vértice e "luz do céu" (interiores mais escuros e frios). Quando um bloco
  parte, só os chunks afetados são refeitos.
- **IA dos inimigos:**
  - um campo de fluxo (BFS) em direção ao jogador, que sabe subir escadas e saltar 1 bloco;
  - linha de visão por raycast;
  - tempo de reação, rajadas e strafe;
  - precisão que depende da distância e do movimento do jogador.

## Testes

```bash
npm test          # Vitest: mundo, raycast, física, navegação, mesher, armas, bots, vagas
npm run e2e       # Playwright: build servido e jogado em PC e telemóvel, com capturas
```

O E2E precisa do Playwright com Chromium instalado:

```bash
NODE_PATH=$(npm root -g) npm run e2e
```

As capturas vão para `shots/`, ou para a pasta indicada em `SHOTS=`.
