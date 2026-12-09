# Modelos de slide · Bike51

Um post é um arquivo `post.json`:

```json
{
  "id": "2026-12-resultado-cmmtb",
  "formato": "carrossel",
  "status": "rascunho",
  "confirmar": ["categoria do Fulano"],
  "slides": [ { "tipo": "capa-foto", "...": "..." } ],
  "legenda": "Texto da legenda.\n\n#BIKE51"
}
```

- `*palavra*` em qualquer título deixa a palavra em verde.
- Todo slide com foto aceita `foto` (caminho, ex. `assets/fotos/x.jpg`), `foto_posicao` (enquadramento CSS, ex. `"center 20%"`, `"center top"`) e `foto_descricao` (o que deve entrar enquanto a foto não chega).
- O contador "02 / 07" e o rodapé com o logo saem sozinhos. Na capa, o contador vira o botão "Arrasta pro lado".

## Modelos foto-primeiro (padrão atual do feed)

### `capa-foto`
Foto na parte de cima e placar embaixo.
| Campo | Exemplo |
|---|---|
| `sobretitulo` | `"Temporada 2026"` |
| `numero` | `"+150"` (fica verde e grande) |
| `titulo` | `"pódios"` |
| `subtitulo` | `"E ainda teve muita coisa no caminho."` |
| `cta` | `"Arrasta pro lado"` (padrão) |

A foto ocupa 1080×940. Fotos horizontais ou quadradas encaixam melhor.

### `destaque`
Foto em tela cheia, com o logo da prova no alto e o texto embaixo.
| Campo | Exemplo |
|---|---|
| `sobretitulo` | `"Rota das Colônias"` |
| `numero` + `titulo` | `"5ª"` + `"maior equipe"` |
| `dados` | `[{"numero":"7ª","texto":"colocada por equipes"},{"numero":"3","texto":"campeões de categoria"}]` (usa no lugar de `numero`) |
| `subtitulo`, `meta` | linha extra; `meta` sai em caixa alta com um fio acima |
| `logo` / `logos` | `"assets/provas/cmmtb.png"` ou uma lista de logos lado a lado |
| `logo_descricao` | sem logo ainda, desenha o espaço tracejado |
| `logo_lugar` | `"base"` põe o logo junto do texto (use quando a foto tem rostos no alto à direita) |

Prefira foto vertical, com os rostos na metade de cima.

### `mosaico`
De 2 a 4 fotos em grade, com uma etiqueta em cada.
```json
{ "tipo": "mosaico", "sobretitulo": "Participações", "titulo": "Também *passamos por*",
  "fotos": [
    { "nome": "Tour das Estações", "foto": "assets/fotos/tour.jpg", "foto_posicao": "center 22%" },
    { "nome": "Desafio dos Rochas", "foto": "...", "logo": "assets/provas/desafio-dos-rochas.png", "logo_com_nome": true },
    { "nome": "Copa Ninja", "foto": "...", "logo": "assets/provas/copa-ninja-branco.png" }
  ] }
```
- Com 2 fotos, elas ficam uma embaixo da outra. Com 3, uma larga em cima e duas embaixo. Com 4, uma grade 2×2.
- `logo` entra na etiqueta. Use `logo_com_nome: true` quando o logo já traz o nome escrito, e aí o texto sai.

### `campeao`
Um atleta por slide: foto em tela cheia, a categoria numa etiqueta verde e o nome grande.
```json
{ "tipo": "campeao", "foto": "assets/fotos/x.jpg", "sobretitulo": "Campeão · CMMTB 2026", "categoria": "Sport 55-59",
  "nome": "Waldir *Ramos*", "logos": ["assets/provas/cmmtb.png", "assets/provas/pdk-sports.png"], "patrocinadores": true }
```
- `patrocinadores: true` põe a faixa dos patrocinadores no rodapé, e o texto sobe sozinho.
- `meta` é uma linha extra (ex.: "ONG Dom Pedro II · apoio Bike51").
- Use foto vertical com o atleta inteiro na metade de cima.

### `lista`
Foto em tela cheia com um quadro de nomes embaixo, para campeões, convocados ou pódios.
```json
{ "tipo": "lista", "foto": "assets/fotos/x.jpg", "sobretitulo": "Campeões de categoria", "titulo": "No topo do *CMMTB*",
  "itens": [ { "nome": "Robson", "detalhe": "Sport 55-59" }, { "nome": "Celso", "detalhe": "Light 65-69" } ] }
```
Cabem até 5 nomes. Use foto com os rostos no terço de cima, porque o quadro cobre a metade de baixo. Aceita `logo`/`logos`, `meta` e `foto_posicao`.

### `fechamento`
Último slide: foto, frase e pergunta, com os patrocinadores no rodapé.
| Campo | Exemplo |
|---|---|
| `titulo` | `"2026 foi de *muito pedal*."` |
| `subtitulo` | `"Mérito de cada atleta que largou e terminou."` |
| `pergunta` | `"Qual prova de 2026 ficou na sua memória?"` |
| `foto_ajuste` | `"topo"` para foto horizontal (a foto fica só acima da faixa) |

Os patrocinadores saem de `assets/patrocinadores/`. A ordem do nome do arquivo define a ordem no rodapé. Para tirar o rodapé, use `"patrocinadores": false` no slide.

## Modelos clássicos (sem foto obrigatória)
`capa`, `texto`, `lista` (`itens`), `resultado` (`atletas`: `posicao`, `nome`, `categoria`), `prova` (`infos`: `icone` = data | local | prova | distancia | largada, `texto`) e `final`. Servem para agenda, resultado em lista e avisos. Veja um exemplo em `conteudos/exemplo-classico/post.json`.

## Logos disponíveis
- `assets/provas/`: rota-das-colonias, cmmtb, pdk-sports, brasil-ride, desafio-dos-rochas, copa-ninja (preto) e copa-ninja-branco.
- Logo novo de prova: salve em `assets/provas/<nome>.png`, de preferência em versão branca com fundo transparente, para aparecer sobre foto escura.
- Não use logo que pareça gerado por IA (com marca d'água ou estrela do Gemini). Peça o oficial.
