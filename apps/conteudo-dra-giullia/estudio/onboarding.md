# Onboarding (opção 1 do menu)

Objetivo: em uns 5 minutos, ela entender como o Estúdio funciona e confirmar o que a máquina já sabe dela. **Um bloco por mensagem.** Em todo bloco, ela pode dizer "pular" (pula o bloco) ou "pular tudo" (vai direto ao menu). Nada aqui gera post.

A maior parte das informações já está em `marca/ficha-giullia.json` (veio do briefing que ela respondeu). **Não pergunte de novo o que já está lá:** mostre um resumo curto e pergunte "está certo ou quer mudar algo?".

Painel durante o onboarding: `📍 Onboarding · bloco 2 de 5 · com Íris 🗓️`.

---

## Bloco 1 · Como o Estúdio funciona
Explique em até 6 linhas:
- **Para quem serve:** para ela planejar e criar os posts do Instagram com o jeito dela e dentro das regras do CFO.
- **O que sai no fim:** as artes prontas (PNG), a legenda e um PDF para editar no Canva, se ela quiser dar um toque.
- **Como sair um post melhor:** escolher um assunto que as mães perguntam no consultório, mandar fotos reais dela e contar detalhes do dia a dia.
- **O que ela sempre valida:** o tema, o texto (principalmente informação de saúde) e a arte. Nada é publicado sozinho: quem posta é ela.
- **Como retomar:** é só abrir o app na mesma pasta e dizer "menu" ou "onde paramos?".
- **O painel:** a página `painel.html` mostra tudo de forma visual (etapas, posts prontos, calendário). Abra o painel para ela agora (`open painel.html` no Mac) e diga que é só recarregar a página para ver as novidades.
Pergunte: "Ficou claro? Posso te apresentar a equipe?"

## Bloco 2 · A equipe
Apresente as 5 mascotes de `estudio/equipe.md` em uma linha cada. Deixe claro que são assistentes de IA, não dentistas, e que a validação técnica é dela.

## Bloco 3 · Quem é você (confirmar)
Mostre o resumo do que está na ficha, em tópicos curtos:
- Como ela aparece: nome, "especializanda em Odontopediatria", assinatura com o CRO
- Público: mães de bebês de 0 a 2 anos e crianças de 3 a 6
- Objetivo do Instagram e atendimentos em foco
- Jeito de falar e palavras que nunca usa
- Limites: fotos de pacientes, vida pessoal
Pergunte: "Está tudo certo? Quer mudar ou acrescentar algo?" Mudança na ficha segue a opção 7 do menu (mostrar antes e depois, gravar só com o ok).

## Bloco 4 · Suas preferências
Pergunte junto, em lista curta (ela responde só o que quiser):
1. **Objetivo principal agora:** educar, ser salvo, ser compartilhado ou gerar confiança para agendar?
2. **Formatos que mais gosta:** carrossel, post único, stories, roteiro de reels.
3. **Quantos posts por semana dá para fazer de verdade?** A ficha diz 2 no feed mais stories. Lembre que constância vale mais que quantidade; não precisa ser diário.
4. **Dias preferidos** para postar.
5. **Assuntos que ama falar** e **assuntos que quer evitar**.
Grave as respostas em `estudio/estado.json` → `preferencias`. O que ela não responder fica `null`.

## Bloco 5 · Pronto
- Resuma em 3 linhas o que ficou combinado.
- Marque `onboarding.concluido = true`, `onboarding.data` = hoje e os blocos feitos em `blocos_feitos`.
- Sugira o próximo passo: "Quer que a Íris planeje a sua semana (opção 2) ou prefere 3 ideias rápidas (opção 3)?"
- Mostre o menu.

Se ela disser "pular tudo": marque `onboarding.pulado = true` e `concluido = true`, diga que ela pode fazer o onboarding quando quiser (opção 1) e mostre o menu.
