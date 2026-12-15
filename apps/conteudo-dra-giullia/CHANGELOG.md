# Changelog · Estúdio Giu

## 2.0 · 15/12/2026 · Estúdio Giu (onboarding, equipe e fluxo guiado)
Motivo: no teste de 14/12 no Codex, a máquina já entrou sugerindo um carrossel de 7 slides sobre chupeta. A Giu precisa aprender o caminho e decidir o que publicar antes de qualquer arte.

- **Início sem geração automática:** toda conversa começa lendo `estudio/estado.json` e mostrando boas-vindas e menu. Nada de tema, roteiro ou arte sem ela escolher.
- **Menu de 8 opções:** Começar, Planejar minha semana, Me dê 3 ideias, Criar um post, Revisar um post, Ver calendário, Ajustar identidade, Ajuda.
- **Onboarding em 5 blocos** (`estudio/onboarding.md`): como funciona, equipe, confirmação do que já está na ficha, preferências (objetivo, formatos, frequência, dias, temas) e fechamento. Dá para pular e refazer.
- **Equipe de mascotes** (`estudio/equipe.md`): Íris (estratégia), Clara (curadoria técnica), Lia (texto), Nina (arte), Bia (revisão e publicação). Personagens de IA, não especialistas humanos; a validação clínica é sempre da Giu.
- **Fluxo de 9 etapas com aprovações** (`estudio/fluxo.md`), painel de status no fim de cada resposta e comandos "voltar", "quero outra opção", "editar briefing", "menu", "onde paramos?".
- **Arte só depois do texto aprovado:** o render recusa gerar arte se o `post.json` não tiver `"texto_aprovado": true`.
- **Novas máquinas:** `maquinas/05-curadoria-tecnica.md` (briefing e tabela de afirmações 🟢🟡🔴, sem fonte inventada) e `maquinas/06-publicacao.md` (checklist de publicação, texto alternativo e métricas de 2 e 7 dias).
- Máquinas 01 a 04 alinhadas às mascotes; Íris passa a entregar 3 ideias ou um calendário realista (`calendario/`).
- Atalhos do Claude: `/comecar`, `/pautas`, `/criar-post`, `/revisar-post`, `/atualizar-ficha`, `/ajuda` (todos seguem o `AGENTS.md`).
- **Painel visual** (`painel.html`, gerado por `npm run painel` e pelo render): post em andamento com as 9 etapas e pendências, galeria dos posts com slides, botão de copiar legenda e PDF do Canva, calendário, equipe, ficha e preferências. Funciona sem internet, no computador e no celular. Só mostra; quem cria é o chat.
- Os 3 posts aprovados passam a ter `"status": "aprovado"` (a observação anterior foi para `"nota"`).
- **Mac:** instalação do Node pelo instalador oficial (sem Homebrew) e o render usa o Google Chrome do computador se o navegador do Playwright não tiver sido baixado.
- O visual, os 3 posts aprovados e as saídas (PNG, legenda, PDF para o Canva) não mudaram: re-render pixel a pixel idêntico.

### Como atualizar quem já tem a versão anterior
Substitua a pasta antiga pela nova. Se já houver posts criados na pasta antiga, copie as pastas de `conteudos/` e as fotos de `assets/fotos/` para a pasta nova.

## 1.1 · 13/12/2026 · Pacote para o Codex
- `AGENTS.md`, fontes locais (render sem internet), aviso de foto não encontrada e guia reescrito para o Codex.

## 1.0 · 08/12/2026 · Versão aprovada pela Giu
- 3 layouts (clássico, editorial, guia) e 3 carrosséis de exemplo aprovados.
