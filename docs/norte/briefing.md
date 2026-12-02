# Norte: app único sobre três Notions (briefing)

Registro do briefing original, 02/12/2026. Inventário da Fase 0 em [`fase-0-inventario.md`](fase-0-inventario.md).

## 1. Objetivo

Uma aplicação que consulta três ambientes Notion independentes (Huboox, Pessoal, Profissional) e mostra tudo numa interface só: o que fazer hoje, o que entregar na semana e se as metas estão avançando. Cada registro mostra de qual ambiente veio. Qualquer edição volta ao Notion e à base corretos.

A aplicação também expõe um servidor MCP, para que o Claude (e outras IAs autorizadas) consulte os três ambientes a partir de qualquer conversa. Esse é o problema real a resolver: hoje cada IA só conhece o que está no próprio contexto e o que está desatualizado.

## 2. Premissas (não mudar sem avisar)

- Os três Notions pertencem a contas distintas. Cada conexão usa credenciais, bases e permissões próprias. Nada de juntar tudo num Notion só.
- O Notion é a fonte da verdade. A aplicação não guarda cópia que vire verdade paralela (cache só para velocidade, sempre descartável).
- Não duplicar registro para ele aparecer no dia, na semana e no projeto: as visões vêm das datas.
- Datas com horário em America/Sao_Paulo.
- Vínculos entre tarefa e meta são explícitos. Nunca presumir relação só porque o projeto é o mesmo.
- Registros com múltiplos vínculos não inflam totais.
- O histórico mostra os dados e status atuais. Não inventar fotografia de estado anterior.
- Pendência reagendada preserva o prazo original e o novo prazo.

## 3. Referência: painel da Huboox (já existe)

Estrutura: Projetos → metas mensais → metas semanais → tarefas → subtarefas/checklists. Tarefa tem: projeto, responsável, status, prioridade, início, entrega, prazo original, data de conclusão, metas relacionadas. O painel já faz: consulta por período/projeto/pessoa/status, Kanban por projeto, alterar status/prioridade/responsáveis/datas, ler conteúdo da página, marcar checklist, adicionar notas, relatórios. Ao concluir a última tarefa de uma meta semanal, uma rotina verifica os vínculos e pode concluir a meta.

Primeira tarefa: reaproveitar a camada Notion desse painel (leitura, escrita, mapeamento de propriedades) como base do adaptador comum. Confirmar a stack e o que é reutilizável antes de escrever código novo.

### Referência técnica do painel (informada pelo Patrão)

- Publicado pelo **Sites do ChatGPT**, não pelo GitHub. Projeto `appgprj_6ac42626b91081919f3ae0ee5c0d7cfe`, endereço `https://huboox-metas-painel.huboox.chatgpt.site/`, último commit publicado `45c8063cb0d504ad2cd535a1add15ba299b77a5b`. Para recuperar o código: integração Sites, abrir o projeto pelo identificador e obter o repositório de origem. Não presumir que outro repositório seja equivalente.
- React, TypeScript e Vinext, em Cloudflare Workers. O navegador consulta as rotas do próprio painel; o servidor acessa o Notion com a credencial do ambiente (nunca no navegador nem em documentação).
- D1 auxiliar para acompanhar o início de status registrados pelo painel; não substitui as bases do Notion.
- Edições vão ao Notion; a interface consulta de novo depois. Não é sincronização instantânea contínua.
- O painel atual **não** consulta três Notions. Isso é a evolução proposta.

| Arquivo | Responsabilidade |
|---|---|
| `app/page.tsx` | Entrada, navegação, seleção de períodos, carregamento |
| `app/api/notion/route.ts` | Consulta ao Notion pelo servidor |
| `app/api/tasks/route.ts` | Leitura e edição de tarefas, notas e checklists |
| `lib/tasks.ts` | Campos, interpretação e validação das tarefas |
| `lib/goals.ts`, `lib/goal-parser.ts` | Modelo e interpretação das metas |
| `lib/periods.ts` | Semanas de planejamento, meses, anos, filtros |
| `components/Execution.tsx` | Visão operacional e detalhe das tarefas |
| `components/Planning.tsx` | Metas semanais e mensais |
| `components/ActivityReports.tsx`, `lib/task-activity.ts` | Relatórios de tarefas e entregas |
| `lib/notion-content.ts`, `components/TaskContent.tsx` | Conteúdo das páginas, incluindo checklists |
| `lib/weekly-goal-completion.ts` | Conclusão de metas semanais após as tarefas |

## 4. Ambiente Pessoal (mapeado em 02/12/2026, só leitura)

Workspace "Luiz's Notion".

| Base | Data source | Observação |
|---|---|---|
| Objetivos/Projetos | `collection://25163566-b136-8040-8471-000b974aef6f` | Nome, Área (multi), Status, Prioridade, Período, Meta (definição de pronto), Progresso (fórmula) |
| Missões | `collection://25163566-b136-8090-85d0-000bc3811d1a` | Missão, Área, Status, Prazo, Bloco, Foco desta semana?, Resultado Esperado, relação com Projetos, item principal/Subitem. Mistura missão e tarefa |
| Diário de Bordo (revisão semanal) | `collection://25363566-b136-80c7-b889-000b0f02a096` | Placar por área (3 checkboxes), treinos, peso, bio, sono, passos, receita Huboox, entregas da semana |
| Check diário | `collection://42163566-b136-8115-b33f-000b7c804eb7` | 1 linha por dia: Treino, 6 mil passos, Deitei antes de 0h, Nota |
| AxisFin → Lançamentos | `collection://b063ac08-3c9d-443d-bed1-5aba07105d27` | Aportes, dividendos, caixinhas (fora da v1) |

Lacunas para espelhar a lógica da Huboox (a criar no Notion, não no app):

- **Metas mensais:** usar Missões, adicionando um campo de mês.
- **Metas da semana:** base nova, 3 por semana, uma por área (Pessoal, Profissional, Empresarial). O placar de domingo passa a ser calculado a partir delas.
- **Tarefas:** base nova, separada das Missões, com início, entrega, prazo original, data de conclusão, prioridade, vínculo com a meta da semana.

Dados desatualizados hoje: 5 das 8 missões abertas estão com "Foco desta semana" ligado, e as de novembro seguem "Não iniciada". Hábitos ficam no Check diário (Notion). Everlit e TickTick estão fora do desenho.

## 5. Ambiente Profissional

Ainda não mapeado. Descobrir onde mora hoje (Notion de outra conta, Culture Rocks do PDI ou inexistente). Entra por último.

## 6. Arquitetura proposta

- **Adaptadores por ambiente:** um por Notion, cada um com seu token e suas bases. Nenhum adaptador enxerga as credenciais do outro.
- **Modelo comum:** `Item { ambiente, base, id, tipo (projeto|meta_mensal|meta_semanal|tarefa|habito), titulo, status, prioridade, inicio, entrega, prazo_original, concluido_em, vinculos[], url }`. Campo `ambiente` obrigatório em tudo.
- **Escrita:** sempre pelo adaptador do ambiente de origem, na base de origem. Rejeitar escrita sem ambiente e base explícitos.
- **Interface (PWA):** Hoje, Semana, Metas. Marcação rápida de hábito e tarefa com um toque. Mobile primeiro.
- **Servidor MCP:** ferramentas de leitura primeiro (`listar_hoje`, `listar_semana`, `metas`, `pendencias`, `buscar`). Escrita só depois, com confirmação.

## 7. Segurança

- Tokens (integração interna do Notion, um por workspace) em variáveis de ambiente do servidor. Nunca no repositório, nunca no navegador, nunca em log.
- O servidor MCP exige autenticação própria. Sem endpoint público aberto.
- Cada integração do Notion recebe acesso só às bases necessárias.
- Leitura primeiro. Escrita só depois de a leitura estar validada, com registro de quem pediu o quê.

## 8. Fases

- **Fase 0 (agora):** inventário por ambiente e decisão do que reaproveitar. Sem implementar.
- **Fase 1:** adaptador Huboox (reaproveitado) + adaptador Pessoal, leitura. Tela Hoje/Semana. Servidor MCP somente leitura.
- **Fase 2:** escrita no Pessoal (hábitos, tarefas, status). Rotina de conclusão de meta semanal.
- **Fase 3:** adaptador Profissional.

Cada fase só começa quando a anterior estiver rodando por uns dias.

**Pronto da Fase 1:** abrir o app e ver, sem abrir nenhum Notion, as tarefas de hoje e as metas da semana de Huboox e Pessoal, cada uma com a origem. E uma conversa com o Claude, em qualquer lugar, responder "o que tenho hoje?" com dados dos dois ambientes.

## 9. Perguntas abertas

1. Qual a stack do painel da Huboox e o que dele é reaproveitável?
2. Onde hospedar o servidor (precisa ficar acessível para o conector do Claude)?
3. Onde mora o ambiente Profissional?
4. O Claude aceita conector MCP remoto próprio na conta do Patrão (confirmar o plano e o fluxo de autenticação)?
