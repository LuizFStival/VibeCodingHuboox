# Norte — Fase 0: inventário por ambiente

Data: 02/12/2026. Escopo: inventário e decisão do que reaproveitar. Nada implementado.

Legenda: **verificado** = li o código ou consultei o Notion nesta sessão. **Informado** = veio do briefing ou do Patrão e não foi conferido.

---

## 1. Huboox: painel existente

### Situação: não examinado

O código do painel está num projeto do **Sites do ChatGPT** (`appgprj_6ac42626b91081919f3ae0ee5c0d7cfe`, commit `45c8063c`), não no GitHub.

O que tentei nesta sessão, sem sucesso:

- **Integração Sites:** não existe nesta sessão (nenhuma ferramenta do Sites/ChatGPT disponível).
- **URL publicada** (`huboox-metas-painel.huboox.chatgpt.site`): bloqueada pela política de rede do ambiente (403 no proxy). E ela só serviria o build compilado, não o código-fonte.
- **GitHub:** os repositórios acessíveis (`VibeCodingHuboox`, `operator-os` e outros da conta) não contêm o painel. A busca de código do GitHub não está indexando estes repositórios.
- **Artifacts do Claude:** os quatro chamados "Tasks" são um modelo genérico vazio, sem relação com o painel.
- **Notion Huboox:** é outra conta e o conector desta sessão só enxerga "Luiz's Notion" (Pessoal).

**Consequência:** não dá para dizer o que é reaproveitável do painel. A decisão fica pendente até o código chegar aqui.

### Para destravar

Um destes caminhos:

1. No Sites, exportar ou enviar o repositório de origem para um repositório no GitHub da conta (privado), e eu anexo à sessão.
2. Baixar o código (zip) e subir num repositório privado.

### Arquitetura descrita (informado, não verificado)

- React + TypeScript + Vinext, rodando em Cloudflare Workers.
- O navegador chama rotas do próprio painel; o servidor fala com o Notion usando uma credencial de ambiente.
- D1 auxiliar guarda o início de status registrado pelo painel; o Notion continua sendo a fonte.
- Arquivos de interesse para o adaptador comum, quando o código chegar: `app/api/notion/route.ts`, `app/api/tasks/route.ts`, `lib/tasks.ts`, `lib/goals.ts`, `lib/goal-parser.ts`, `lib/periods.ts`, `lib/notion-content.ts`, `lib/weekly-goal-completion.ts`.

### O que conferir no código do painel

1. **Acoplamento a uma conta só:** credencial, IDs de base e nomes de propriedade fixos no código, ou já parametrizados.
2. **Versão da API do Notion:** `database_id` (2022-06-28) ou `data_source_id` (2025-09-03). As bases do Pessoal estão identificadas por data source (`collection://`).
3. **Fuso horário:** como "hoje" e "semana" são calculados. Precisa ser America/Sao_Paulo, não UTC.
4. **D1:** o que exatamente é gravado, e se isso entra em conflito com as premissas "sem verdade paralela" e "não inventar fotografia de estado anterior".
5. **Conclusão de meta semanal:** onde roda (na requisição do usuário ou em rotina agendada) e se respeita vínculo explícito tarefa↔meta.
6. **Totais com vínculos múltiplos:** se o relatório conta uma tarefa duas vezes quando ela tem duas metas.
7. **Autenticação do próprio painel:** quem consegue abrir e editar hoje.

---

## 2. Achado lateral: `operator-os` (GameOS + proxy Notion) — verificado

Repositório privado `LuizFStival/operator-os`. **Não é o painel Huboox**, mas já resolve parte do problema e define uma stack.

| Peça | O que é | Reaproveitável? |
|---|---|---|
| `decisions/001-notion-como-fonte-de-verdade.md` | ADR: Notion como fonte, sem banco próprio até haver limite real | Sim, como decisão. Bate com as premissas do Norte |
| Stack padrão (`CLAUDE.md`) | TypeScript, Cloudflare Workers + Pages | Sim. Coincide com o que foi descrito para o painel Huboox |
| `apps/notion-proxy/src/index.ts` | Worker que guarda o token como secret, lista branca de bases, confere a base de origem da página antes de um PATCH | O **padrão** sim (lista branca + checagem de base de origem = "escrita só na base de origem"). O código não, ver problemas abaixo |
| `apps/gameos/notion-provider.js` | Mapeamento de propriedades e paginação, no navegador | Só como referência; o mapeamento é específico do GameOS |

Problemas encontrados (não corrigir lá sem pedir, só não repetir no Norte):

- **O proxy não tem autenticação.** CORS não é controle de acesso: quem souber a URL do Worker consegue ler e escrever nas quatro bases liberadas. Isso fere o item 7 do briefing.
- **Um token só**, sem noção de ambiente.
- **API 2022-06-28** (`database_id`).
- **Data em UTC:** `new Date().toISOString().split('T')[0]` grava o dia seguinte depois das 21h em São Paulo.
- **As bases do GameOS não existem no Notion Pessoal** (ou não estão compartilhadas com o conector): `37e2c714…` retorna 404. E o `CLAUDE.md` lista IDs diferentes dos que estão no código. Precisa confirmar se o GameOS está morto; se estiver, ele não entra no Norte.

---

## 3. Ambiente Pessoal ("Luiz's Notion") — verificado

O conector desta sessão é dessa conta. Conferi os schemas de Objetivos/Projetos e Missões, e as páginas Painel do Norte e Diário de Bordo (semana 45).

Diferenças em relação ao briefing:

| Item | Briefing | Notion hoje |
|---|---|---|
| Missões → Área | "Área" | `select` (um valor só) com **Business** e **Pessoal**. Não existe Profissional |
| Objetivos → Área | multi | `multi_select` com Pessoal e Business |
| Nome das áreas | Pessoal, Profissional, Empresarial | Bases usam "Business". O Diário usa Pessoal/Profissional/Empresarial |
| Objetivos → relação | "relação com Projetos" | A relação de Objetivos para Missões se chama **"Tarefas"**: a mistura missão/tarefa está até no nome |
| Missões → datas | Prazo | Só `Prazo`. Não tem início nem mês. Tem `Bloco` (Bloco 1/2/3+) |
| Missões → Status | — | Não iniciada · Em andamento · Concluído · Arquivada |
| Objetivos → Status | — | Não iniciada · Planejando · Em andamento · Pausado · Concluído · Cancelado |

Outros pontos:

- **As metas da semana existem hoje, mas como texto livre:** campo "3 entregas da semana" no Diário de Bordo, mais uma checklist solta na página Painel do Norte. A base nova de Metas da Semana substitui as duas.
- **Painel do Norte** (página "Mark 1") já reúne Check diário e revisões de domingo dentro do Notion.
- Não reconferi a contagem "5 de 8 missões com Foco ligado".

Para a base nova de Metas da Semana: decidir um vocabulário único de área (sugestão: Pessoal / Profissional / Empresarial) e mapear "Business" → Empresarial no adaptador, ou renomear no Notion.

---

## 4. Ambiente Profissional — não mapeado

Indícios de onde ele mora hoje (sem conferir):

- Placar "Profissional" no Diário de Bordo (AVD, tutorial do livro digital).
- Documentos no Claude: "Entregas 2026 — AVD 2026.2", "Cronograma do tutorial LD até 11/12".

Ou seja: hoje parece não haver uma base de tarefas profissionais. Continua como Fase 3.

---

## 5. Perguntas abertas

| # | Pergunta | Resposta atual |
|---|---|---|
| 1 | Stack do painel Huboox e o que é reaproveitável | Stack **informada**: React + TS + Vinext em Workers + D1. Reaproveitamento **pendente**: código não acessado |
| 2 | Onde hospedar | Recomendação: Cloudflare Workers. É a stack do painel e do `operator-os`, e já existe uma conta (`stival-os.workers.dev`). Atende a exigência do conector do Claude: URL pública em HTTPS na porta 443 |
| 3 | Onde mora o Profissional | Ver seção 4. Provavelmente não existe base ainda |
| 4 | Conector MCP remoto no Claude | **Sim.** Conectores personalizados (MCP remoto) funcionam nos planos Free (limite de 1), Pro, Max, Team e Enterprise, com login OAuth. O servidor precisa estar na internet pública em HTTPS/443. A opção "sem login" deixaria qualquer pessoa com a URL usar o conector, e o item 7 proíbe isso, então o servidor tem de implementar OAuth. Falta confirmar o plano da conta |

Fontes da pergunta 4: [Get started with custom connectors using remote MCP](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp), [Add a connector that isn't in the directory](https://claude.com/docs/connectors/custom/remote-mcp).

---

## 6. Proposta de arquitetura (para decidir, não implementada)

**Isolamento de credenciais.** O briefing pede que nenhum adaptador enxergue o token do outro. Num Worker único, todos os secrets ficam no mesmo `env`, e o isolamento depende só da disciplina do código. A proposta:

- Um Worker por ambiente (`norte-huboox`, `norte-pessoal`, depois `norte-profissional`), cada um com **só o seu** token, lista branca das próprias bases e checagem de base de origem antes de qualquer escrita.
- Um Worker de entrada (API da PWA + servidor MCP + OAuth) que **não tem token do Notion** e fala com os adaptadores via Service Bindings, sem rota pública para eles.

**Modelo comum:** o `Item` do briefing, com `ambiente` e `base` obrigatórios e o fuso aplicado no adaptador.

**Notion API:** 2025-09-03 (data sources).

Esta proposta depende do que o código do painel Huboox mostrar. Se o painel já tiver uma camada Notion parametrizável, o adaptador Huboox nasce dela.

---

## 7. Decisões que dependem do Patrão

1. **Código do painel:** enviar o repositório do Sites para o GitHub (privado) para eu examinar. Bloqueia o resto da Fase 0.
2. **Onde o Norte vai morar:** app novo neste repositório, dentro do `operator-os` (que já tem o ADR e a stack), ou repositório próprio.
3. **GameOS:** confirmar se está desativado.
4. **Vocabulário de área:** Business ou Empresarial.
5. **Plano da conta do Claude** que vai usar o conector.
