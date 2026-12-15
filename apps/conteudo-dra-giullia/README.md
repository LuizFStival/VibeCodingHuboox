# Máquina de conteúdo · Dra. Giullia Campioni

Sistema que gera os posts do Instagram da **Dra. Giullia Campioni** (@giucampioni · CRO-PR 39945): carrossel, post único e stories, com o tom de voz, o público e a identidade visual dela, passando por uma revisão das regras de publicidade do CFO.

```
Pesquisador de pautas → Copywriter → Revisor CFO → Diretor de arte → aprovação da Giullia → postagem
   (temas da semana)    (texto + JSON)   (checa ética)    (PNG no template)
```

## Páginas
| Página | Para quê |
|---|---|
| [Ficha da Giullia](https://claude.ai/artifact/MCtt9NzFXpgToijNKMhpze) | **Fonte da verdade editável**: fatos e regras (título profissional, formação, atendimentos, limites). Quem tem acesso de edição altera direto; quem não tem copia uma sugestão para o WhatsApp. Antes de gerar conteúdo, a máquina confere a ficha e atualiza `marca/` se algo mudou. |
| [Design System](https://claude.ai/artifact/Ni4rgZQoPh1m5U4Ss6XEr7) | Cores, fontes, logo, fotos, ícones e os modelos de slide |
| [Briefing](https://claude.ai/artifact/SUhz5QZDc69kMETwdihcwG) | Formulário respondido pela cliente (nov/2026) |
| [Prévia para validação](https://claude.ai/artifact/GMkz34zcEbRHJHCK7G4jo5) | Os 3 carrosséis de exemplo, com avaliação por carrossel, para a Giullia aprovar |

## Como a Giullia usa
Guia sem termos técnicos: [`GUIA-DA-GIULLIA.md`](GUIA-DA-GIULLIA.md). Ela recebe esta pasta em zip, descompacta e abre no **Codex** (app do ChatGPT, "trabalhar com uma pasta do computador"). A partir da v2 a máquina é o **Estúdio Giu**: começa com boas-vindas e menu, tem onboarding, uma equipe de mascotes (Íris, Clara, Lia, Nina, Bia) e um fluxo de 9 etapas com aprovações. Ver [`CHANGELOG.md`](CHANGELOG.md).
- `AGENTS.md`: instruções completas (vale para Codex e Claude).
- `painel.html` (gerado por `scripts/painel.js`, fora do Git e incluído no zip): painel visual que só mostra o andamento e os posts.
- `estudio/`: estado (`estado.json`), onboarding, equipe, fluxo e ajuda.
- `CLAUDE.md` + `.claude/skills/`: atalhos do Claude (`/comecar`, `/pautas`, `/criar-post`, `/revisar-post`, `/atualizar-ficha`, `/ajuda`).
- As fontes estão em `assets/fontes/`: depois do `npm install` e do `npx playwright install chromium`, o render funciona sem internet.

## Estrutura
| Pasta | O que tem |
|---|---|
| `marca/` | Base de conhecimento, montada a partir do briefing respondido pela cliente: quem é ela, público, tom de voz, pilares e pautas, identidade visual, regras do CFO |
| `maquinas/` | Instruções de cada mascote: 01 Íris, 02 Lia, 03 e 06 Bia, 04 Nina, 05 Clara |
| `estudio/` | Estado da conversa, onboarding, equipe, fluxo de 9 etapas e ajuda |
| `calendario/` | Planejamentos da semana |
| `templates/` | Template visual das artes (`estilo.css`) e montagem dos tipos de slide (`slides.js`) |
| `scripts/render.js` | Gera os PNGs a partir do JSON aprovado |
| `assets/` | Logos (preto e branco), `fontes/` (Fraunces e Karla, OFL) e `fotos/` |
| `conteudos/` | Um post por pasta: `briefing.md`, `post.json` (com `texto_aprovado`), `png/`, PDF do Canva e `publicacao.md` |

## Fase 1: usar no Claude (sem automação)
1. No claude.ai, crie um Projeto **"Dra. Giullia · Conteúdo"**.
2. Em *Conhecimento do projeto*, suba os 6 arquivos de `marca/` e os logos.
3. Em *Instruções do projeto*, cole: "Você trabalha no conteúdo da Dra. Giullia Campioni. Siga sempre os arquivos de marca. Nunca a chame de odontopediatra ou especialista."
4. Crie uma conversa por máquina e cole o arquivo de `maquinas/` correspondente como primeira mensagem:
   - **Pautas:** "pautas da semana 01/12"
   - **Copy:** cole a pauta escolhida → recebe o JSON + a legenda
   - **Revisão:** cole o JSON → recebe o status e o JSON corrigido
5. Salve o JSON aprovado em `conteudos/<data>-<tema>/post.json` e gere as artes (abaixo).

## Gerar as artes
Requer Node 20+ e Playwright (com o Chromium).
```bash
cd apps/conteudo-dra-giullia
npm install          # só na primeira vez (se o Playwright não estiver instalado)
npm run render -- conteudos/2026-12-carrossel-mitos/post.json
```
Saída: `conteudos/<pasta>/png/01.png …` (1080×1350, ou 1080×1920 em stories), `legenda.txt` e `<id>-canva.pdf` (uma página por slide, com texto editável: no Canva, Criar design → Importar arquivo).
O script avisa se algum texto não coube no slide ou se as fontes não carregaram.

Tipos de slide disponíveis: `capa` (com `foto`, com `ilustracao` de `templates/ilustracoes/` ou só tipografia), `mito` (pergunta e resposta: "É mito.", "Verdade." ou "Depende."), `texto` (com ou sem `foto`), `lista`, `passo` (etapa numerada, com `foto` ou com `foto_descricao` enquanto a foto não chega), `final`.

Layouts (`"layout"` no post): `classico` (mitos), `editorial` (passo a passo) e `guia` (técnicas com foto). Dois posts seguidos nunca usam o mesmo, a pedido da Giullia. Esquema completo em `maquinas/02-copywriter.md`.

## Fase 2: automação (próximo passo)
- Pesquisa de pautas agendada toda semana (tarefa agendada no Claude) → pautas caem num quadro do Notion
- A Giullia aprova no Notion ou no WhatsApp → copy e revisão rodam pela API → PNGs gerados e anexados ao card
- Futuro: publicação agendada no Instagram via API da Meta

## Pendências
- [x] A Giullia validou a prévia (dez/2026): ajustes aplicados na v2 (capa mais séria, retorno de 4 a 6 meses, primeira consulta reescrita, novas posições de escovação, um layout por post)
- [x] A Giullia aprovou a v2 (08/12/2026): os 3 layouts e os textos ("Amei, é a minha cara"), e confirmou que entendeu como vai usar a máquina
- [ ] Receber as 4 fotos demonstrativas do carrossel de escovação
- [x] Pacote em zip para ela usar no Codex, com o app na raiz (dez/2026)
- [x] v2 Estúdio Giu: onboarding, menu, mascotes e fluxo de 9 etapas (15/12/2026)
- [ ] Schina retestar a v2 no Codex em pasta limpa antes de enviar
- [ ] Onboarding com ela (instalar o Codex, abrir a pasta, primeiro post) e piloto de 3 semanas
- [ ] Receber mais fotos dela e do consultório → `assets/fotos/` (por enquanto, as 2 do site)
- [ ] Fotos de banco (Unsplash/Pexels): precisam de uma chave de API ou de baixar manualmente
- [ ] Analisar os 10 posts de referência que ela enviou (ver `marca/05-identidade-visual.md`)
- [ ] Templates de stories com enquete e de post único com foto
