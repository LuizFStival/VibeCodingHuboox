# Norte — Fase 0: inventário por ambiente

Atualizado em 03/12/2026. Escopo: inventário e decisão do que reaproveitar. Nada implementado, nenhuma escrita em Notion.

Legenda: **verificado** = li o código, rodei os testes ou consultei o Notion nesta sessão. **Informado** = veio do Patrão e não foi conferido.

---

## 1. Painel Huboox — verificado

Fonte: zip "Huboox-Codigo-e-Estrutura-Copilot", exportação do Sites, commit `45c8063c`. Os 163 arquivos conferem com os hashes do `SOURCE-MANIFEST.json`. **82 de 82 testes passam** (`node --test tests/*.test.cjs`). O código não foi copiado para nenhum repositório: ele contém IDs das bases da Huboox e serve só de referência.

### 1.1 Reaproveitável quase como está (regras puras, com testes)

| Arquivo | O que faz | Por que serve ao Norte |
|---|---|---|
| `lib/periods.ts` | Semana civil, semana de planejamento do mês (versionada por `MONTHLY_WEEK_POLICY_FROM`), mês, intervalo livre, inferência do ano | É o coração do "hoje / semana / mês". Já preserva a numeração histórica |
| `lib/tasks.ts` → `day`, `onDay`, `taskLate`, `addDays`, `monday`, `validDate` | Datas em America/Sao_Paulo, tarefa ativa no dia, atraso | Atende a premissa de fuso. `day()` converte datetime para o dia local |
| `lib/goal-execution.ts` | Avanço da meta: deduplica tarefas por ID, conta só a unidade de execução (pai/subtarefa), devolve `percent: null` quando o vínculo é parcial | Atende "múltiplos vínculos não inflam totais" e "não presumir relação" |
| `lib/management.ts` | Normaliza status com e sem acento, Concluído/Concluída, tipo de meta | Útil para bases com vocabulários diferentes |
| `lib/task-activity.ts`, `lib/reports.ts`, `lib/cockpit.ts` | Entregas por período, por pessoa e projeto, concluídas em atraso | Relatórios e a visão Semana |
| `lib/weekly-recovery.ts` | Prazo original × novo prazo, concluída em atraso, continuidade de tarefa entre semanas | Atende "reagendamento preserva prazo original" |
| `lib/notion-content.ts` | Lê blocos paginados com limites; `assertChecklistOwner` confere que o checklist pertence à tarefa antes de marcar | Recebe a função de acesso ao Notion por parâmetro: já pronto para várias conexões |
| `tests/` | Regressões com provedor simulado | Vão junto com as libs |

### 1.2 Reaproveitável depois de parametrizar por conexão

Hoje isso está fixo na Huboox:

- **IDs de base:** `TASK_SOURCE` e `GOAL_SOURCE` em `lib/tasks.ts`; `GOALS` e `PROJECTS` em `app/api/notion/route.ts`. `lib/weekly-goal-completion.ts` importa as constantes direto.
- **Nomes de propriedade:** `parseTask` lê `'Nome da tarefa'`, `'Ínício'` (com acento errado, mas é o nome literal), `'Meta relacionada'`, `'Concluído em'`… `parseGoal` lê `Meta`, `Tipo`, `Mês`, `Semana`, `'Meta mensal'`.
- **Vocabulário de status:** `TASK_STATUSES` (sete status da Huboox). Tarefa usa "Concluído", meta usa "Concluída".
- **Token único:** `env.NOTION_TOKEN`, lido dentro das rotas.

Caminho: cada conexão passa a ter um **mapa de schema** (IDs, nomes de propriedade, status), e os parsers e `taskProperties` passam a recebê-lo. O padrão de segurança das rotas se mantém: validar ID, conferir que a página pertence à base autorizada (`ownedPage`), versão por `last_edited_time` (409 se mudou), lista branca de campos.

### 1.3 Depende do Sites e precisa ser trocado

| Peça | Situação |
|---|---|
| `app/chatgpt-auth.ts` | Confia nos cabeçalhos `oai-authenticated-user-*` que o Sites injeta. Fora do Sites, qualquer navegador poderia forjar esses cabeçalhos. **Precisa de login próprio** |
| `build/sites-*`, `build/connector-preview-*`, `scripts/connector-preview/`, `lib/connector-*`, `.openai/hosting.json`, `scripts/sites-env.*` | Infraestrutura do Sites. Não entra |
| `cloudflare:workers` `env`, binding D1 | Funciona em Cloudflare Workers comum, só muda a configuração (`wrangler.toml`) |
| `app/globals.css` (124 KB), `components/ui/` | Identidade visual da Huboox e kit shadcn. O Norte é mobile primeiro e mais enxuto; pode usar só partes |

### 1.4 D1 (tempo no status) e as premissas

`lib/status-tracking.ts` grava, por tarefa, o status, a versão da página e desde quando ela está naquele status. **Não vira verdade paralela:** o valor só aparece se a versão da página no Notion for a mesma gravada. Qualquer edição feita direto no Notion apaga a informação em vez de mostrar dado velho.

Ajuste necessário: a chave é só `task_id`. Com três conexões, passa a ser `(conexão, task_id)`.

### 1.5 Conclusão da meta semanal

`completeWeeklyGoals` roda na própria requisição de concluir a tarefa:

1. Confere que a meta é da base de metas, semanal e não concluída.
2. Busca todas as tarefas vinculadas.
3. Exige que a conclusão já apareça na consulta.
4. Recusa se algum vínculo estiver parcial.
5. Só então muda a meta para "Concluída" e confere a resposta.

Se falhar, a tarefa continua salva e a meta fica marcada para nova tentativa. Reaproveitável como está, com o mapa de schema.

### 1.6 Pontos de atenção

- **Ano inferido:** as bases da Huboox não têm campo Ano; `planningYear` deduz pelo prazo, início ou criação. Nas bases novas do Pessoal, isso some se houver data.
- **Limite de 2.000 registros por base** (20 páginas × 100). Acima disso a rota pede filtro no servidor. No Pessoal, o Check diário cresce 365 linhas por ano: precisa de filtro por data desde o início.
- **Sem compare-and-swap no Notion:** existe janela entre conferir a versão e gravar. O README já registra isso.

---

## 2. `operator-os` e GameOS — verificado

**Operator OS** é o repositório guarda-chuva: Notion como fonte de verdade, GitHub, skills, decisões (ADR) e os módulos. **GameOS** é um desses módulos: a interface gamificada (XP, quests, virtudes), um HTML de 2.500 linhas com um proxy Notion.

Estado do GameOS:

- As bases que ele usa não existem no Notion Pessoal (404).
- O proxy não tem autenticação.
- O cálculo de data é em UTC.
- O `CLAUDE.md` do `operator-os` está desatualizado: fala do Bloco 1 (ago–out) e lista IDs de base diferentes dos que estão no código.

Proposta: o **Norte entra como módulo novo, `apps/norte`, dentro do `operator-os`**, e substitui o GameOS como a interface pessoal. O GameOS fica congelado. Gamificação, se quiser, volta depois como camada em cima dos dados do Norte. O placar e o "cume" do Diário já são uma forma disso.

O que se aproveita do `operator-os`:

- ADR-001 (Notion como fonte).
- Stack Cloudflare Workers.
- No proxy: a ideia de lista branca de bases e de conferir a base de origem antes de editar. O código não.

---

## 3. Ambiente Pessoal ("Luiz's Notion") — verificado

Schemas conferidos: Objetivos/Projetos e Missões. Páginas lidas: Painel do Norte e Diário de Bordo (semana 45).

| Item | Notion hoje |
|---|---|
| Missões → Área | `select` com **Business** e **Pessoal**. Falta **Profissional** |
| Objetivos → Área | `multi_select` com Pessoal e Business. Falta Profissional |
| Diário → placar | Checkboxes Pessoal, Profissional, **Empresarial** |
| Objetivos → relação com Missões | Chama-se "Tarefas" |
| Missões → datas | Só `Prazo`. Tem `Bloco`. Não tem início nem mês |
| Metas da semana | Texto livre ("3 entregas da semana" no Diário) e checklist na página Painel do Norte |

### Áreas (decidido pelo Patrão em 03/12)

| Área | O que é | Ambiente Notion de origem |
|---|---|---|
| **Business** | Huboox | Notion Huboox. Também aparece no Pessoal, nas missões pessoais ligadas à Huboox |
| **Profissional** | A empresa onde trabalha (Arco) | Ambiente Profissional (a mapear) |
| **Pessoal** | Vida pessoal | Notion Pessoal |

**Área ≠ ambiente.** O ambiente diz em qual Notion o registro mora e para onde a edição volta. A área é a classificação. Uma missão "Business" do Notion Pessoal continua sendo editada no Notion Pessoal.

Ajustes no Notion, a fazer pelo Patrão:

- Adicionar a opção "Profissional" na Área de Missões e de Objetivos.
- Tratar a coluna "Empresarial" do Diário como Business: renomear a coluna, ou o adaptador mapeia.

---

## 4. Ambiente Profissional — não mapeado

Indícios: placar "Profissional" no Diário (AVD, tutorial do livro digital) e documentos no Claude ("Entregas 2026 — AVD 2026.2", "Cronograma do tutorial LD"). Parece não haver base de tarefas. Fase 3.

---

## 5. Perguntas abertas

| # | Pergunta | Resposta |
|---|---|---|
| 1 | Stack do painel e o que reaproveitar | React 19 + TypeScript + Vinext em Cloudflare Workers, D1 auxiliar, API Notion 2025-09-03. Reaproveitar: seção 1.1 inteira e a 1.2 depois de parametrizar. Trocar: autenticação e build do Sites (1.3) |
| 2 | Onde hospedar | Cloudflare Workers, mesma plataforma do painel e do `operator-os`. Atende o conector do Claude (HTTPS público, porta 443) |
| 3 | Onde mora o Profissional | Seção 4 |
| 4 | Conector MCP no Claude | Conector personalizado (MCP remoto) funciona nos planos Pro e Max com OAuth. Claude Code na nuvem já exige Pro ou superior, então o plano atual atende. O servidor precisa de OAuth próprio; "sem login" fere o item 7 |

Fontes da pergunta 4: [Get started with custom connectors using remote MCP](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp), [Add a connector that isn't in the directory](https://claude.com/docs/connectors/custom/remote-mcp).

---

## 6. Proposta para a Fase 1 (a aprovar)

1. **Bases novas do Pessoal com o mesmo formato da Huboox.**
   - Uma base **Metas** com `Tipo` (Mensal/Semanal), `Mês`, `Semana`, relação `Meta mensal`, Status, Prazo e Área.
   - Uma base **Tarefas** com `Início`, `Entrega`, `Prazo original`, `Concluído em`, Prioridade, Status, `Meta relacionada`, `item principal`/`Subitem`, Área.
   - Assim o adaptador Pessoal usa os mesmos parsers, só com outro mapa de schema.
   - Isso **muda o briefing**, que previa usar Missões como meta mensal. As Missões ficariam como estão (histórico) ou seriam migradas. Precisa do seu ok.
2. **Credencial nova para o Norte no Notion Huboox.** Integração interna própria, só com permissão de leitura nesta fase, compartilhada só com Metas, Projetos e Tarefas. O token do painel não é copiado.
3. **Código:**
   - Copiar a seção 1.1 (com os testes) para `operator-os/apps/norte`.
   - Parametrizar a 1.2 com mapa de schema por conexão.
   - Identidade composta `conexão + tipo + id` em tudo, inclusive na D1.
4. **Isolamento:**
   - Um Worker por ambiente, cada um só com o próprio token.
   - Um Worker de entrada (app + MCP + login) sem token do Notion, falando com os adaptadores por Service Binding.
5. **MCP somente leitura:** `listar_hoje`, `listar_semana`, `metas`, `pendencias`, `buscar`, cada item com `ambiente` e `url`.

---

## 7. Decisões de 03/12/2026

1. **Pessoal no padrão da Huboox.** Meta mensal = missão grande, meta semanal = missão menor, e as tarefas abaixo delas. As bases novas seguem o formato da Huboox (6.1).
2. **Escopo:** Huboox + Pessoal. O ambiente Profissional fica para depois. Objetivo: começar 2027 com o Pessoal organizado.
3. **Semana no Pessoal:** segunda a domingo. Fecha no domingo com o Diário.
4. **Semana na Huboox:** segue a regra do painel (Mês + Semana, cortada na virada do mês). Os encontros de segunda, terça e quinta são o ritmo de trabalho; não mudam os limites da semana no código.
5. **Tela Semana do Norte:** segunda a domingo (`civilWeekPeriod`). As metas da Huboox entram pela sobreposição de datas (`goalInPeriod`). Exemplo: "Dezembro · Semana 5" (28–31/12) aparece na semana de 28/12 a 03/01.

### Proposta de schema das bases novas do Pessoal (a aprovar antes de criar)

**Metas** (substitui Missões para o que vier daqui pra frente):

| Campo | Tipo | Observação |
|---|---|---|
| Meta | título | |
| Tipo | select | Mensal · Semanal |
| Período | data com início e fim | Mensal: dia 1 ao último dia. Semanal: segunda a domingo. Elimina a dedução de ano que a Huboox precisa |
| Área | select | Pessoal · Business · Profissional |
| Status | status | Não iniciada · Em andamento · Concluída · Arquivada |
| Meta mensal | relação → Metas | Só nas semanais. Vínculo explícito |
| Objetivo | relação → Objetivos/Projetos | |
| Resultado esperado | texto | Definição de pronto |

**Tarefas:** mesmos nomes da Huboox, para o adaptador mudar o mínimo.

| Campo | Tipo |
|---|---|
| Nome da tarefa | título |
| Status | status: Não iniciada · Em andamento · Aguardando · Concluído · Arquivada |
| Prioridade | select: Alta · Média · Baixa |
| Início, Entrega, Prazo original, Concluído em | data |
| Meta relacionada | relação → Metas |
| item principal / Subitem | relação → Tarefas |
| Área | select: Pessoal · Business · Profissional |

Regras: 3 metas semanais por semana, uma por área. A área Profissional pode existir no Notion Pessoal mesmo sem o ambiente Profissional. Missões atuais ficam como histórico; as abertas são revisadas na hora de criar as metas de janeiro.

### Pendente

- Aprovar o schema acima e autorizar a criação das duas bases no Notion Pessoal.
- Branch no `operator-os` para criar `apps/norte` e mover estes documentos para lá.
