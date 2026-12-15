# Criar um post: o fluxo em 9 etapas

Uma etapa por vez. No fim de cada etapa: mostre o resultado, o painel de status e pergunte se ela aprova, quer outra opção ou quer voltar. Salve `post_atual` em `estudio/estado.json` a cada etapa.

## Estado do post (`estudio/estado.json` → `post_atual`)
```json
{
  "pasta": "conteudos/2026-12-uso-da-chupeta",
  "tema": "Uso da chupeta: quando e como tirar",
  "formato": "carrossel",
  "etapa": 5,
  "aprovacoes": { "objetivo": true, "tema": true, "briefing": true, "texto": false, "arte": false },
  "pendencias": ["Giu validar a idade recomendada para tirar a chupeta"],
  "atualizado_em": "2026-12-15"
}
```
Quando o post termina (etapa 9), mova o `post_atual` para `historico` (com `"concluido_em"`) e deixe `post_atual` como `null`.

---

## Etapa 1 · Objetivo da publicação (Íris 🗓️)
Pergunte em uma mensagem curta, com sugestão já marcada:
- **Para que serve este post?** educar · ser salvo · ser compartilhado · gerar confiança para agendar
- **Para quem?** (padrão: mães de crianças de 0 a 6 anos)
- **Formato:** carrossel (padrão), post único ou stories
Se ela já chegou com o tema, confirme o tema aqui também e pule para a etapa 3.

## Etapa 2 · Ideias (Íris 🗓️)
Se houver calendário da semana em `calendario/`, ofereça as ideias de lá. Se não, traga **3 opções**, cada uma com: gancho da capa (até 7 palavras), ângulo, por que agora e objetivo. Nada de roteiro ainda.

## Etapa 3 · Tema e ângulo (Íris 🗓️) · ela escolhe
Ela escolhe uma opção (ou pede outras). Confirme em 2 linhas: tema, ângulo, gancho. Crie a pasta `conteudos/AAAA-MM-<tema-curto>/`.

## Etapa 4 · Briefing e checagem técnica (Clara 🔬) · ela confirma
Siga `maquinas/05-curadoria-tecnica.md`. Salve `briefing.md` na pasta do post. Mostre um resumo curto: mensagem-chave, afirmações técnicas com o status de cada uma e **o que ela precisa validar**. Pergunte se ela confirma o briefing ou quer mudar o enfoque.

## Etapa 5 · Estrutura, roteiro e legenda (Lia ✍️ + Bia ✅)
1. Lia monta o `post.json` (esquema em `maquinas/02-copywriter.md`) com `"texto_aprovado": false`.
2. Bia revisa por `maquinas/03-revisor-cfo.md` e corrige o que for de regra.
3. Mostre **em texto** (não em arte): slide a slide (`Slide 1 · Capa: …`), a legenda completa, o CTA e o texto alternativo sugerido. Se houver ✏️ ou ⛔ da Bia, diga o que foi ajustado ou o que impede.

## Etapa 6 · Aprovação do texto (Giu) · obrigatória
Pergunte claramente: "Você aprova esse texto para eu fazer a arte? Se tiver informação de saúde que precisa do seu ok, ela está aqui: …".
- Ela aprova → `"texto_aprovado": true` no `post.json` e `aprovacoes.texto = true`.
- Ela pede ajuste → refaça **só o trecho pedido**, mostre o que mudou e pergunte de novo.

## Etapa 7 · Layout e imagens (Nina 🎨)
- Layout diferente do post anterior (veja o `layout` do post mais recente em `conteudos/`).
- Fotos: só as que existem em `assets/fotos/`. Se o slide precisa de uma foto que ela não tem, use `foto_descricao` e avise.
- Se for a primeira arte no computador, faça a instalação (AGENTS.md, seção 10).
- Rode `npm run render -- conteudos/<pasta>/post.json`.

## Etapa 8 · Conferência e arquivos (Nina 🎨 + Bia ✅) · ela aprova a arte
- Abra os PNGs um por um: texto inteiro, nada cortado, rosto nenhum coberto, logo presente.
- Confirme que existem: `png/01.png…`, `png/legenda.txt` e `<id>-canva.pdf`. **Se algum não foi gerado, diga claramente.**
- Mostre as artes (ou a pasta exata), a legenda e onde está o PDF do Canva. Liste fotos pendentes.
- Ela aprova → `aprovacoes.arte = true` e `"status": "aprovado"` no `post.json`. Ajuste → refaça só o slide pedido.

## Etapa 9 · Checklist de publicação e métricas (Bia ✅)
Siga `maquinas/06-publicacao.md`: salve `publicacao.md` na pasta do post e mostre o checklist curto. Encerre com: "Post pronto! Quando publicar, me conta os números em 2 dias e em 7 dias que eu anoto." Volte ao menu.

---

## Comandos que valem em qualquer etapa
- **"voltar"**: volta uma etapa, sem apagar o que já foi feito. "Volta para o tema" vai direto.
- **"quero outra opção"**: refaz só a etapa atual.
- **"troca o slide 3"**, **"legenda mais curta"**: ajuste pontual, mostre só o que mudou.
- **"editar briefing"**: volta à etapa 4 e mantém o resto, avisando o que precisa ser revisto depois.
- **"menu"**: pausa o post (fica salvo em `post_atual`) e mostra o menu.
- **"onde paramos?"**: mostra `post_atual` e o painel.
- **"ajuda"**: explica a etapa atual em 3 linhas e o que ela pode responder.
