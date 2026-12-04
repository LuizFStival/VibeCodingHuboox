# 05 · Identidade visual

> Opinião dela sobre o visual atual: **"Gosto, mas quero evoluir."** Manter a base do site e deixar mais marcante e consistente.

## Logo
- `assets/logo-preto.png` e `assets/logo-branco.png` (2000×2000, fundo transparente)
- Versões recortadas para as artes: `assets/logo-preto-recortado.png` e `assets/logo-branco-recortado.png`
- Composição: **DRA. GIULLIA CAMPIONI** em caixa alta bem espaçada, com **ODONTOLOGIA | CRO-PR 39945** embaixo. O logo já leva o CRO, o que resolve a exigência de identificação nas artes.

## Paleta (tokens reais do site dragiucampioni.com.br)
| Token | Papel | HEX |
|---|---|---|
| tinta | Títulos | `#14313A` |
| texto | Texto corrido | `#284956` |
| suave | Rótulos e legendas | `#4F6D79` |
| petroleo | Primária: botões, sobretítulos, destaque, fundo do slide final | `#227AA8` |
| azul | Detalhes e ícones (não usar em texto) | `#3BAFE0` |
| ceu / ceu-forte / linha | Manchas, fundos e divisórias | `#EAF7FF` / `#B8DFF5` / `#CBE8F7` |
| papel | Fundo das artes | `#F8FBFC` |
| rosa / rosa-claro | Assinatura afetiva (nunca em texto) | `#F0A6B8` / `#F8DDE4` |
| vinho | Resposta "É mito." | `#8A3A55` |
| mel | Detalhe de datas comemorativas | `#FFD56E` |

## Tipografia (igual ao site)
- **Títulos:** Fraunces 500 a 600, com `font-variation-settings: "SOFT" 65, "WONK" 1`. Itálico para a palavra em destaque e para a resposta do mito.
- **Textos:** Karla 400 a 700
- **Capa sempre com frase curta**, de no máximo 7 palavras

> Design System completo (tokens, componentes, logos, fotos): https://claude.ai/artifact/Ni4rgZQoPh1m5U4Ss6XEr7

## Estilo gráfico
- **Clean**, com bastante respiro
- Elementos **orgânicos e modernos**: manchas arredondadas (*blobs*), arcos e traços finos, nada geométrico rígido
- Detalhe de assinatura do site: **traço rosa curto antes do sobretítulo** (— MITO OU VERDADE)
- Fotos reais dela e do consultório, sempre que possível (fotos de paciente só com termo assinado). As duas fotos do site estão em `assets/fotos/`.
- Banco de imagens (Unsplash/Pexels) só como último recurso, e nunca com cara de banco
- Nada de ilustração infantilizada, cartoon ou excesso de emoji na arte

## Layouts: um design diferente a cada post
Pedido dela: "quando os posts ficam todos com o mesmo design, não chama atenção no feed". As cores, fontes e logo são sempre os mesmos; o que muda é o **layout** (campo `"layout"` no `post.json`):

| Layout | Cara | Usar em |
|---|---|---|
| `classico` | Fundo claro com manchas orgânicas, final em petróleo | Mito ou verdade (ela aprovou para os mitos) |
| `editorial` | Branco com linhas retas, número gigante, capa escura com foto em arco, final rosa | Passo a passo, "o que acontece na consulta", listas numeradas |
| `guia` | Fundo rosado, fotos em cartão numerado, texto em painel branco, final vinho | Técnicas e dicas com foto demonstrativa |

**Regra:** dois posts seguidos nunca saem com o mesmo layout. Antes de criar, veja o layout do último post em `conteudos/`.

## Formatos
| Formato | Tamanho |
|---|---|
| Carrossel e post do feed | 1080 × 1350 (4:5) |
| Stories e capa de reels | 1080 × 1920 (9:16) |

## Referências que ela admira (estilo)
- @drajuliabrill: identidade de perfil definida e constância
- @drigorzen: mistura de tudo um pouco, casos todos os dias
- @odontopediatria_com_amor e @jordanapandini.odontopediatria: mistura de vida pessoal e profissional
- @dradaphynne: naturalidade nos stories
- @drajulianamaya_: vídeos mais descontraídos
- @draleticia.odontopediatria: perfil completo

**Não quer parecer:** trends infantilizadas (@dra.giuliadalpizzol), posts grosseiros (@odontologia.caro), conteúdo para estudante e venda de protocolo, story informal demais, tipo de pijama (@dradentinhos).

### Posts de referência enviados por ela
- https://www.instagram.com/p/DZ5brB4HANQ/
- https://www.instagram.com/p/DerjDlxkQcR/
- https://www.instagram.com/p/DX5QUPoFzoa/
- https://www.instagram.com/p/DMEPPvkM3pw/
- https://www.instagram.com/p/DdABzgshLdo/
- https://www.instagram.com/p/DcMGadQjYKv/
- https://www.instagram.com/p/DbGth73nEvb/
- https://www.instagram.com/p/DgGaE0THbeq/
- https://www.instagram.com/p/DfNqqW0qQfJ/
- https://www.instagram.com/p/DeZ4fyqHXa4/

> Pendente: abrir esses posts (o Instagram exige login) e anotar o padrão visual de cada um: cores, tipo de capa, quantidade de texto por slide.
