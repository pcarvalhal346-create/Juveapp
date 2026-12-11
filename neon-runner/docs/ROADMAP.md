# NEON RUNNER — Roadmap e critérios de aceitação

## Fases do MVP

| Fase | Entrega | Validação |
|---|---|---|
| 0 | Arquitetura, estrutura, roadmap, critérios | Este documento e `ARCHITECTURE.md` |
| 1 | Núcleo: fixed timestep, event bus, pools, RNG | Testes unitários do núcleo |
| 2 | Lógica de jogo: jogador, física, colisões, dificuldade, pontuação | Testes de salto variável, duplo, coyote, slide, dash, colisões |
| 3 | Gerador procedural com garantia de percurso | Testes de restrições + bot de pesquisa com várias sementes |
| 4 | Renderização: câmara, cidade, jogador, perigos, partículas, qualidade adaptativa | Build sem erros, captura de ecrã, consola limpa |
| 5 | Input, áudio, UI (menu, HUD, pausa, game over, definições), save | Teste E2E no browser (Playwright) a jogar uma partida até ao game over e reiniciar |
| 6 | PWA (manifest, ícones, service worker offline), README, deploy | Build gera `sw.js` com precache; Lighthouse-ready |

## Critérios de aceitação do MVP

**Jogabilidade**
- [x] O jogador corre automaticamente; a velocidade sobe com a distância (10 → 23 m/s).
- [x] Salto com altura variável (soltar cedo corta a subida); salto duplo no ar; coyote time e buffer de salto.
- [x] Slide reduz a altura da caixa de colisão; slide no ar faz queda rápida.
- [x] Dash com cooldown visível; durante o dash o jogador é invulnerável a perigos e destrói drones.
- [x] Plataformas a várias alturas, precipícios, barreiras baixas, lasers (obrigam slide) e drones.
- [x] Créditos recolhíveis; pontuação = distância + créditos + drones destruídos.
- [x] Recordes (pontuação e distância) guardados entre sessões.
- [x] Todo o percurso gerado é possível sem dash (verificado por testes).

**Fluxo**
- [x] Menu inicial → partida → pausa (botão, Esc/P, perda de foco) → game over → reiniciar / menu.
- [x] Nenhum botão sem comportamento.

**Mobile**
- [x] Controlos táteis multitouch (saltar com a mão esquerda enquanto se faz slide/dash com a direita).
- [x] Layout responsivo com safe areas (`env(safe-area-inset-*)`); aviso para rodar em retrato, com opção de jogar assim.
- [x] PWA instalável, funciona offline depois da primeira visita.

**Performance**
- [x] Simulação em fixed timestep 1/120 s com interpolação.
- [x] Pools de objetos e InstancedMesh; sem alocações por frame no ciclo principal.
- [x] Qualidade adaptativa (alto/médio/baixo) automática ou manual.

**Qualidade**
- [x] `npm test` passa; `npm run build` sem erros de TypeScript.
- [x] README com instruções de desenvolvimento, build e deployment.

## Fase 2 — melhorias aplicadas

Todas as sugestões abaixo foram implementadas (com testes e E2E):

| Sugestão | Implementação | Validação |
|---|---|---|
| Loja | `src/meta/Shop.ts`: 6 fatos e 5 rastos comprados com a carteira; o fato muda as cores do modelo procedural | `tests/meta.test.ts`, E2E compra e equipa |
| Missões e conquistas | `src/meta/Progression.ts`: 3 missões rotativas por nível com recompensa; 13 conquistas | `tests/meta.test.ts` |
| Desafio diário | `src/meta/Daily.ts`: semente da data local, melhor do dia e tentativas guardados | testes + E2E |
| Power-ups | escudo (aguenta um golpe), íman (puxa créditos a 5 m), x2 (créditos a dobrar, 10 s) em `Simulation` | `tests/mechanics.test.ts` |
| Novos obstáculos | drones de patrulha (âmbar), plataformas instáveis que caem, painéis de wall-run sobre precipícios largos | testes de física + bot em 7 mundos |
| Biomas | `src/render/Biomes.ts`: 5 paletas que mudam a cada 1000 m com transição suave | captura visual |
| Fantasma | `src/meta/Ghost.ts`: posição gravada a 20 Hz (4 bytes/frame), reproduzida em "Revanche", no diário e em "Correr contra o melhor fantasma" | testes + E2E |
| Recordes online | `src/meta/Leaderboard.ts`: top 10 local + tabela partilhada (geral e diário) através da base de dados do artefacto Claude, com nomes dos perfis | testes da lógica; E2E confirma a mensagem fora do Claude |
| Acessibilidade | reduzir flashes e tremor, alto contraste, modo canhoto (troca os lados do toque) | E2E |
| Modelo melhor | sem assets externos (restrição do projeto): cachecol de néon com física simples, cores do fato configuráveis, pose de wall-run, escudo e íman visíveis | captura visual |

Nota: a tabela online confia nas pontuações enviadas por cada jogador (só pode escrever o seu
próprio documento). A validação por replay do input fica como trabalho futuro.

## Sugestões originais

1. **Loja com os créditos acumulados** (já são guardados em `totalCredits`): cores do fato, rastos néon,
   efeitos de dash. Puramente cosmético para não desequilibrar.
2. **Missões e conquistas** ("salta 3 drones seguidos", "1 km sem recolher créditos") com recompensas.
3. **Desafio diário com semente fixa**: o gerador já é determinístico, basta usar a data como semente
   para todos jogarem o mesmo percurso.
4. **Power-ups**: íman de créditos, escudo de um toque, multiplicador x2 temporário (encaixam no
   `WorldGenerator` como novos padrões e no `ObstacleManager` como nova pool).
5. **Novos obstáculos**: drones que patrulham na vertical, plataformas que caem, comboios maglev,
   paredes para *wall-run* (mecânica de parkour natural para o tema).
6. **Biomas**: zonas com outra paleta (distrito industrial, chuva ácida verde, bairro de hologramas) que
   trocam a cada 1 km — só muda uniforms dos shaders, sem novos assets.
7. **Fantasma do recorde**: gravar o input da melhor partida (a simulação é determinística) e mostrar
   um corredor translúcido a competir contigo.
8. **Tabela de recordes online** (precisa de um pequeno backend; com validação por replay do input).
9. **Acessibilidade**: modo de alto contraste, opção de reduzir flashes/tremor de câmara, controlos
   remapeáveis.
10. **Modelos e animações melhores**: trocar o corredor de caixas por um modelo glTF com animações (a
    `PlayerView` está isolada, por isso a troca não mexe na lógica).
