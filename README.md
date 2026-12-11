# Bianconeri — Fan App (não oficial)

> Este repositório inclui também o jogo **[NEON RUNNER](neon-runner/)** (endless runner cyberpunk 2.5D em Three.js + TypeScript), numa pasta independente.

App web instalável (PWA) para adeptos da Juventus. **Sem login, sem registo, sem compras, sem publicidade.**

## Funcionalidades
- **Início** — próximo jogo com contagem decrescente, últimas notícias e resultados.
- **Notícias** — Google News em Português, Italiano, Inglês e PT-Brasil (abre o artigo no site original).
- **Jogos** — calendário de próximos jogos e resultados, com forma recente (V/E/D).
- **Ao Vivo** — campo 2D estilo casa de apostas: bola em movimento com rasto, zonas de ataque/ataque perigoso,
  remates, cantos, livres, animação de golo, estatísticas (posse, remates, cantos, faltas, cartões…), eventos e onzes.
  Atualiza o resultado real a cada 30 s. Inclui um **jogo de demonstração** (velocidade 1×–45×).
- **Classificação** da Serie A, **Plantel**, **O Clube** (história, palmarés, lendas),
  **Previsões** (só por diversão, guardadas no telemóvel) e **Quiz**.
- Funciona offline com os últimos dados guardados.

## Fontes de dados (gratuitas, sem conta)
- [TheSportsDB](https://www.thesportsdb.com) — jogos, resultados, classificação, plantel, estatísticas (quando disponíveis).
- Google News RSS via rss2json / allorigins — notícias.

> Nota sobre o campo ao vivo: as coordenadas reais da bola só existem em feeds pagos (os que as casas de apostas usam).
> Aqui o resultado, o tempo e os golos são reais; o movimento da bola é uma animação gerada a partir do ritmo do jogo
> e a app indica sempre quando as estatísticas são estimativas. A camada de dados (`js/api.js`) está isolada,
> por isso é possível ligar um fornecedor pago mais tarde.

## Correr localmente
```bash
python3 -m http.server 8080
# abrir http://localhost:8080
```

## Publicar e instalar no telemóvel
Publicada automaticamente no GitHub Pages a partir do ramo `gh-pages`:
https://pcarvalhal346-create.github.io/Juveapp/

Também serve qualquer outro alojamento estático serve (GitHub Pages, Netlify, Cloudflare Pages, Vercel) — basta enviar a pasta.
Depois, no telemóvel:
- **iPhone (Safari):** Partilhar → *Adicionar ao ecrã principal*
- **Android (Chrome):** menu ⋮ → *Instalar app*

## Estrutura
```
index.html            shell da app + navegação
css/style.css         design (tema escuro preto/branco/dourado)
js/app.js             páginas e router
js/api.js             acesso às APIs + cache offline
js/live.js            motor do jogo ao vivo + desenho do campo
js/data.js            conteúdo fixo (história, quiz, plantel de reserva)
sw.js, manifest       PWA / offline
```

App de adeptos, sem ligação oficial à Juventus FC. Não usa o emblema nem marcas oficiais do clube.
