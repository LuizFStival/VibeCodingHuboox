#!/usr/bin/env node
// Gera o painel.html: a página visual do Estúdio Giu (abre no navegador, sem internet).
// Mostra o post em andamento, as etapas, a equipe, o calendário, os posts prontos e o que a máquina sabe da Giu.
// Uso: npm run painel   (o render também atualiza o painel ao terminar)
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { dirname, resolve, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const RAIZ_PADRAO = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const semMarca = (s) => String(s ?? "").replace(/\*([^*]+)\*/g, "$1");
const lerJson = (p, padrao = null) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return padrao; } };
const lerTexto = (p) => { try { return readFileSync(p, "utf8"); } catch { return null; } };
const data = (iso) => { const m = String(iso ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso ?? ""); };
const href = (rel) => rel.split("/").map(encodeURIComponent).join("/");

const ETAPAS = [
  { n: 1, nome: "Objetivo", quem: "Íris 🗓️" },
  { n: 2, nome: "Ideias", quem: "Íris 🗓️" },
  { n: 3, nome: "Tema e ângulo", quem: "Íris 🗓️", aprova: "tema" },
  { n: 4, nome: "Briefing técnico", quem: "Clara 🔬", aprova: "briefing" },
  { n: 5, nome: "Roteiro e legenda", quem: "Lia ✍️ + Bia ✅" },
  { n: 6, nome: "Sua aprovação do texto", quem: "Você ✋", aprova: "texto" },
  { n: 7, nome: "Arte", quem: "Nina 🎨" },
  { n: 8, nome: "Conferência", quem: "Nina 🎨 + Bia ✅", aprova: "arte" },
  { n: 9, nome: "Publicação", quem: "Bia ✅" },
];

const EQUIPE = [
  { nome: "Íris", emoji: "🗓️", papel: "Estratégia e calendário", faz: "Entende o objetivo, sugere ideias, monta a semana e o gancho da capa.", etapas: "Etapas 1 a 3" },
  { nome: "Clara", emoji: "🔬", papel: "Checagem técnica", faz: "Organiza a informação de saúde e mostra o que você precisa validar. Não é dentista.", etapas: "Etapa 4" },
  { nome: "Lia", emoji: "✍️", papel: "Texto e conexão", faz: "Escreve os slides e a legenda no seu jeito, com um conceito por slide.", etapas: "Etapa 5" },
  { nome: "Nina", emoji: "🎨", papel: "Direção de arte", faz: "Monta as artes com a sua identidade e confere cada imagem.", etapas: "Etapas 7 e 8" },
  { nome: "Bia", emoji: "✅", papel: "Revisão e publicação", faz: "Revisa as regras do CFO e entrega o checklist para postar.", etapas: "Etapas 5, 8 e 9" },
];

const MENU = ["🚀 Começar (onboarding)", "🗓️ Planejar minha semana", "💡 Me dê 3 ideias", "✍️ Criar um post", "🔍 Revisar um post", "📅 Ver calendário", "🪪 Ajustar identidade", "❓ Ajuda / como usar"];

// Markdown simples (títulos, tabelas, listas, checklists, negrito) para o calendário e os arquivos dos posts
function markdown(md) {
  const inline = (s) => esc(s).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>").replace(/`([^`]+)`/g, "<code>$1</code>");
  const linhas = md.replace(/\r/g, "").split("\n");
  let html = "", lista = null, tabela = [];
  const fecharLista = () => { if (lista) { html += `</${lista}>`; lista = null; } };
  const fecharTabela = () => {
    if (!tabela.length) return;
    const celulas = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
    const [cab, ...corpo] = tabela.filter((l) => !celulas(l).every((c) => /^:?-+:?$/.test(c)));
    html += `<div class="tabela"><table><thead><tr>${celulas(cab).map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${corpo.map((l) => `<tr>${celulas(l).map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    tabela = [];
  };
  for (const l of linhas) {
    if (/^\s*\|/.test(l)) { fecharLista(); tabela.push(l); continue; }
    fecharTabela();
    let m;
    if ((m = l.match(/^(#{1,4})\s+(.*)/))) { fecharLista(); const n = Math.min(m[1].length + 2, 5); html += `<h${n}>${inline(m[2])}</h${n}>`; }
    else if ((m = l.match(/^\s*[-*]\s+\[( |x)\]\s+(.*)/i))) { if (lista !== "ul") { fecharLista(); html += '<ul class="check">'; lista = "ul"; } html += `<li class="${m[1].trim() ? "feito" : ""}">${inline(m[2])}</li>`; }
    else if ((m = l.match(/^\s*[-*]\s+(.*)/))) { if (lista !== "ul") { fecharLista(); html += "<ul>"; lista = "ul"; } html += `<li>${inline(m[1])}</li>`; }
    else if ((m = l.match(/^\s*\d+\.\s+(.*)/))) { if (lista !== "ol") { fecharLista(); html += "<ol>"; lista = "ol"; } html += `<li>${inline(m[1])}</li>`; }
    else if (/^\s*>/.test(l)) { fecharLista(); html += `<blockquote>${inline(l.replace(/^\s*>\s?/, ""))}</blockquote>`; }
    else if (!l.trim() || /^```/.test(l)) { fecharLista(); }
    else { fecharLista(); html += `<p>${inline(l)}</p>`; }
  }
  fecharLista(); fecharTabela();
  return html;
}

function lerPosts(raiz) {
  const base = join(raiz, "conteudos");
  if (!existsSync(base)) return [];
  return readdirSync(base)
    .filter((d) => !d.startsWith(".") && !d.startsWith("_") && existsSync(join(base, d, "post.json")))
    .map((d) => {
      const pasta = `conteudos/${d}`;
      const post = lerJson(join(raiz, pasta, "post.json"), {});
      const dirPng = join(raiz, pasta, "png");
      const pngs = existsSync(dirPng) ? readdirSync(dirPng).filter((f) => /^\d+\.png$/.test(f)).sort() : [];
      const pdf = readdirSync(join(raiz, pasta)).find((f) => f.endsWith("-canva.pdf"));
      const capa = (post.slides || []).find((s) => s.tipo === "capa") || (post.slides || [])[0] || {};
      const fotosPendentes = (post.slides || []).filter((s) => s.foto_descricao && !s.foto).length;
      const legenda = lerTexto(join(dirPng, "legenda.txt")) ?? (post.legenda ? `${post.legenda}\n\n${(post.hashtags || []).join(" ")}` : "");
      let situacao;
      if (String(post.status).toLowerCase() === "aprovado") situacao = fotosPendentes ? ["fotos", `Aprovado · faltam ${fotosPendentes} foto(s)`] : ["pronto", "Pronto para postar"];
      else if (post.texto_aprovado && pngs.length) situacao = ["arte", "Arte para você aprovar"];
      else if (post.texto_aprovado) situacao = ["texto", "Texto aprovado · arte a fazer"];
      else situacao = ["criando", "Em criação"];
      const mod = statSync(join(raiz, pasta, "post.json")).mtimeMs;
      return {
        pasta, post, pngs, pdf, legenda, situacao, mod,
        titulo: semMarca(capa.titulo || post.id || d),
        briefing: existsSync(join(raiz, pasta, "briefing.md")) ? `${pasta}/briefing.md` : null,
        publicacao: existsSync(join(raiz, pasta, "publicacao.md")) ? `${pasta}/publicacao.md` : null,
        publicacaoMd: lerTexto(join(raiz, pasta, "publicacao.md")),
        briefingMd: lerTexto(join(raiz, pasta, "briefing.md")),
      };
    })
    .sort((a, b) => b.pasta.localeCompare(a.pasta) || b.mod - a.mod);
}

function blocoAgora(estado, posts) {
  const atual = estado?.post_atual;
  if (!atual) {
    return `<section class="agora vazio"><div class="rotulo">Agora</div><h2>Nenhum post em andamento</h2>
      <p>No chat, escreva <b>4</b> ou “cria um post sobre…” para começar. Se quiser ideias antes, escreva <b>3</b>.</p></section>`;
  }
  const etapa = Number(atual.etapa) || 1;
  const ap = atual.aprovacoes || {};
  const falta = ["tema", "briefing", "texto", "arte"].filter((k) => !ap[k]);
  const passos = ETAPAS.map((e) => {
    const cls = e.n < etapa ? "feita" : e.n === etapa ? "atual" : "";
    return `<li class="${cls}"><span class="num">${e.n < etapa ? "✓" : e.n}</span><span class="nome">${esc(e.nome)}</span><span class="quem">${esc(e.quem)}</span></li>`;
  }).join("");
  const info = ETAPAS[etapa - 1] || ETAPAS[0];
  const proxima = ETAPAS[etapa] ? `${ETAPAS[etapa].nome} (${ETAPAS[etapa].quem})` : "Post concluído";
  const pend = (atual.pendencias || []).length
    ? `<div class="pendencias"><b>✋ Precisa do seu ok</b><ul>${atual.pendencias.map((p) => `<li>${esc(p)}</li>`).join("")}</ul></div>` : "";
  const doPost = posts.find((p) => p.pasta === atual.pasta);
  const miniatura = doPost?.pngs.length ? `<img class="mini" src="${href(`${doPost.pasta}/png/${doPost.pngs[0]}`)}" alt="">` : "";
  return `<section class="agora">
    <div class="agora-topo">${miniatura}<div><div class="rotulo">Agora · post em andamento</div>
      <h2>${esc(atual.tema || "Novo post")}</h2>
      <p class="meta">${esc(atual.formato || "carrossel")}${atual.atualizado_em ? ` · atualizado em ${esc(data(atual.atualizado_em))}` : ""}</p></div></div>
    <ol class="etapas">${passos}</ol>
    <div class="status">
      <div><span class="k">📍 Etapa ${etapa} de 9</span><span class="v">${esc(info.nome)} · com ${esc(info.quem)}</span></div>
      <div><span class="k">➡️ Próximo</span><span class="v">${esc(proxima)}</span></div>
      <div><span class="k">⏳ Falta aprovar</span><span class="v">${falta.length ? falta.join(" · ") : "nada, tudo aprovado ✓"}</span></div>
    </div>${pend}
    <p class="dica">Para continuar, escreva no chat: “onde paramos?”</p>
  </section>`;
}

function blocoPosts(posts) {
  if (!posts.length) return `<p class="vazio-txt">Ainda não há posts. Eles aparecem aqui assim que forem criados.</p>`;
  return `<div class="posts">${posts.map((p, i) => {
    const slides = p.pngs.map((f, j) => `<a href="${href(`${p.pasta}/png/${f}`)}" target="_blank"><img loading="lazy" src="${href(`${p.pasta}/png/${f}`)}" alt="Slide ${j + 1}"></a>`).join("");
    const capa = p.pngs.length
      ? `<img loading="lazy" src="${href(`${p.pasta}/png/${p.pngs[0]}`)}" alt="Capa do post ${esc(p.titulo)}">`
      : `<div class="sem-arte">Arte ainda não feita</div>`;
    return `<article class="post">
      <button class="capa" type="button" data-abre="post-${i}">${capa}<span class="qtd">${p.pngs.length ? `${p.pngs.length} slides` : ""}</span></button>
      <div class="post-info">
        <span class="selo s-${p.situacao[0]}">${esc(p.situacao[1])}</span>
        <h3>${esc(p.titulo)}</h3>
        <p class="meta">${esc(p.post.formato || "carrossel")} · layout ${esc(p.post.layout || "—")}${p.post.objetivo ? ` · objetivo: ${esc(p.post.objetivo)}` : ""}</p>
        <div class="acoes">
          ${p.pngs.length ? `<button type="button" data-abre="post-${i}">Ver slides</button>` : ""}
          ${p.legenda ? `<button type="button" data-copia="leg-${i}">Copiar legenda</button>` : ""}
          ${p.pdf ? `<a class="botao" href="${href(`${p.pasta}/${p.pdf}`)}" target="_blank">PDF para o Canva</a>` : ""}
          <a class="botao leve" href="${href(p.pasta)}" target="_blank">Abrir pasta</a>
        </div>
      </div>
      <dialog id="post-${i}" aria-label="${esc(p.titulo)}">
        <div class="dlg-topo"><h3>${esc(p.titulo)}</h3><button type="button" class="fechar" aria-label="Fechar">✕</button></div>
        ${slides ? `<div class="faixa">${slides}</div>` : ""}
        ${p.legenda ? `<div class="legenda"><div class="leg-topo"><b>Legenda</b><button type="button" data-copia="leg-${i}">Copiar legenda</button></div><pre id="leg-${i}">${esc(p.legenda.trim())}</pre></div>` : ""}
        ${p.briefingMd ? `<details><summary>Briefing da Clara 🔬</summary><div class="md">${markdown(p.briefingMd)}</div></details>` : ""}
        ${p.publicacaoMd ? `<details open><summary>Checklist de publicação e métricas · Bia ✅</summary><div class="md">${markdown(p.publicacaoMd)}</div></details>` : ""}
      </dialog>
    </article>`;
  }).join("")}</div>`;
}

function blocoCalendario(raiz) {
  const dir = join(raiz, "calendario");
  const arqs = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".md")).sort().reverse() : [];
  if (!arqs.length) return `<p class="vazio-txt">Nenhuma semana planejada ainda. No chat, escreva <b>2</b> (“planejar minha semana”) e a Íris monta o calendário.</p>`;
  const [ultimo, ...antigos] = arqs;
  return `<div class="cal"><p class="meta">Semana de ${esc(ultimo.replace(".md", "").split("-").reverse().join("/"))}</p><div class="md">${markdown(lerTexto(join(dir, ultimo)) || "")}</div>
    ${antigos.length ? `<details><summary>Semanas anteriores (${antigos.length})</summary><ul>${antigos.map((a) => `<li><a href="calendario/${href(a)}" target="_blank">${esc(a.replace(".md", ""))}</a></li>`).join("")}</ul></details>` : ""}</div>`;
}

function blocoVoce(ficha, estado) {
  const pega = (sec, r) => ficha?.secoes?.find((s) => s.id === sec)?.itens?.find((i) => i.r === r)?.t;
  const itens = [
    ["Como você aparece", pega("chamar", "Título profissional")],
    ["Assinatura", pega("chamar", "Assinatura das legendas")],
    ["Público", pega("foco", "Público")],
    ["Objetivo do Instagram", pega("foco", "Objetivo do Instagram")],
    ["Seu jeito de falar", pega("voz", "Como quero soar")],
    ["Nunca usar", pega("voz", "Nunca usar")],
    ["Ritmo", pega("rotina", "Ritmo")],
  ].filter(([, v]) => v);
  const pref = estado?.preferencias || {};
  const nomes = { objetivo_principal: "Objetivo principal agora", formatos: "Formatos preferidos", frequencia_semana: "Posts por semana", dias_preferidos: "Dias para postar", temas_favoritos: "Assuntos que ama", temas_evitar: "Assuntos para evitar", observacoes: "Observações" };
  const prefs = Object.entries(nomes).filter(([k]) => pref[k] != null && pref[k] !== "").map(([k, n]) => [n, Array.isArray(pref[k]) ? pref[k].join(", ") : pref[k]]);
  const ob = estado?.onboarding;
  const aviso = !ob?.concluido || ob?.pulado
    ? `<p class="aviso">Você ainda não fez o onboarding. No chat, escreva <b>1</b>: em 5 minutos eu aprendo suas preferências (dias, frequência, assuntos).</p>` : "";
  const dl = (lista) => `<dl>${lista.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>`;
  return `${aviso}<div class="duas"><div class="cartao"><h3>O que eu sei de você</h3>${dl(itens)}<p class="meta">Ficha atualizada em ${esc(ficha?.atualizado_em ? data(ficha.atualizado_em) : "—")}. Para mudar algo, escreva <b>7</b> no chat.</p></div>
    <div class="cartao"><h3>Suas preferências</h3>${prefs.length ? dl(prefs) : `<p class="vazio-txt">Ainda sem preferências salvas.</p>`}</div></div>`;
}

export function gerarPainel(raiz = RAIZ_PADRAO) {
  const estado = lerJson(join(raiz, "estudio/estado.json"), {});
  const ficha = lerJson(join(raiz, "marca/ficha-giullia.json"), {});
  const posts = lerPosts(raiz);
  const agora = new Date();
  const quando = agora.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const prontos = posts.filter((p) => p.situacao[0] === "pronto").length;

  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Estúdio Giu · painel</title>
<link rel="stylesheet" href="templates/fontes.css">
<style>
:root{--tinta:#14313A;--texto:#284956;--suave:#4F6D79;--petroleo:#227AA8;--azul:#3BAFE0;--ceu:#EAF7FF;--ceu-forte:#B8DFF5;--linha:#CBE8F7;--papel:#F8FBFC;--rosa:#F0A6B8;--rosa-claro:#F8DDE4;--rosa-forte:#E77496;--vinho:#8A3A55;--mel:#FFD56E;--verde:#2E8B6A;color-scheme:light}
*{box-sizing:border-box;margin:0;padding:0}
html,body{overflow-x:hidden}
body{font-family:"Karla","Helvetica Neue",Arial,sans-serif;background:var(--papel);color:var(--texto);font-size:16px;line-height:1.5}
h1,h2,h3{font-family:"Fraunces",Georgia,serif;color:var(--tinta);font-weight:600;line-height:1.15;font-variation-settings:"SOFT" 65}
.topo{background:var(--tinta);color:#fff}
.topo .in{max-width:1180px;margin:0 auto;padding:22px 24px;display:flex;align-items:center;gap:18px;justify-content:space-between;flex-wrap:wrap}
.topo img{height:34px}
.topo .marca{display:flex;align-items:center;gap:18px}
.topo .marca span{font-family:"Fraunces",serif;font-size:22px;border-left:1px solid #ffffff44;padding-left:18px}
.topo .atual{font-size:13px;opacity:.75}
main{max-width:1180px;margin:0 auto;padding:28px 24px 80px;display:grid;gap:40px}
nav.atalhos{display:flex;gap:8px;flex-wrap:wrap}
nav.atalhos a{font-size:14px;text-decoration:none;color:var(--petroleo);background:#fff;border:1px solid var(--linha);padding:6px 14px;border-radius:99px}
nav.atalhos a:hover{background:var(--ceu)}
section>h2{font-size:28px;margin-bottom:16px;display:flex;align-items:baseline;gap:4px 12px;flex-wrap:wrap}
section>h2 small{font-family:"Karla",sans-serif;font-size:14px;color:var(--suave);font-weight:500}
.rotulo{font-size:12px;letter-spacing:.14em;text-transform:uppercase;font-weight:700;color:var(--petroleo)}
.meta{font-size:14px;color:var(--suave)}
.vazio-txt{color:var(--suave)}
.agora{background:#fff;border:1px solid var(--linha);border-radius:22px;padding:28px;box-shadow:0 10px 30px -18px #14313a40}
.agora.vazio{background:var(--ceu);border-style:dashed}
.agora h2{font-size:32px;margin:4px 0}
.agora-topo{display:flex;gap:20px;align-items:center}
.agora .mini{width:92px;border-radius:10px;box-shadow:0 4px 14px -6px #0004}
ol.etapas{list-style:none;display:grid;grid-template-columns:repeat(9,1fr);gap:6px;margin:26px 0 22px;counter-reset:e}
ol.etapas li{position:relative;display:flex;flex-direction:column;align-items:center;text-align:center;gap:6px;font-size:12.5px;color:var(--suave)}
ol.etapas li::before{content:"";position:absolute;top:17px;left:-50%;width:100%;height:3px;background:var(--linha);z-index:0}
ol.etapas li:first-child::before{display:none}
ol.etapas li.feita::before,ol.etapas li.atual::before{background:var(--azul)}
ol.etapas .num{position:relative;z-index:1;width:36px;height:36px;border-radius:50%;display:grid;place-items:center;font-weight:700;background:#fff;border:2px solid var(--linha);color:var(--suave)}
ol.etapas li.feita .num{background:var(--azul);border-color:var(--azul);color:#fff}
ol.etapas li.atual .num{background:var(--rosa-forte);border-color:var(--rosa-forte);color:#fff;box-shadow:0 0 0 6px var(--rosa-claro)}
ol.etapas li.atual .nome{color:var(--tinta);font-weight:700}
ol.etapas .quem{font-size:11.5px;opacity:.8}
.status{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
.status>div{background:var(--papel);border-radius:14px;padding:12px 16px;display:flex;flex-direction:column;gap:2px}
.status .k{font-size:13px;font-weight:700;color:var(--tinta)}
.status .v{font-size:15px}
.pendencias{margin-top:14px;background:#FFF6DA;border:1px solid var(--mel);border-radius:14px;padding:12px 16px}
.pendencias ul{margin:6px 0 0 20px}
.dica{margin-top:14px;font-size:14px;color:var(--suave)}
.equipe{display:grid;grid-template-columns:repeat(5,1fr);gap:14px}
.mascote{background:#fff;border:1px solid var(--linha);border-radius:18px;padding:18px}
.mascote .emoji{font-size:30px;width:56px;height:56px;border-radius:50%;background:var(--ceu);display:grid;place-items:center;margin-bottom:10px}
.mascote:nth-child(2n) .emoji{background:var(--rosa-claro)}
.mascote h3{font-size:21px}
.mascote .papel{font-weight:700;color:var(--petroleo);font-size:14px;margin:2px 0 6px}
.mascote p{font-size:14px}
.mascote .et{display:inline-block;margin-top:10px;font-size:12px;color:var(--suave);background:var(--papel);padding:3px 10px;border-radius:99px}
.nota{font-size:13px;color:var(--suave);margin-top:10px}
.posts{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:20px}
.post{background:#fff;border:1px solid var(--linha);border-radius:18px;overflow:hidden;display:flex;flex-direction:column}
.post .capa{border:0;background:var(--ceu);cursor:pointer;position:relative;display:block;aspect-ratio:4/5;width:100%}
.post .capa img{width:100%;height:100%;object-fit:cover;display:block}
.post .capa .qtd{position:absolute;right:10px;bottom:10px;background:#14313Acc;color:#fff;font-size:12px;padding:3px 9px;border-radius:99px}
.post .capa .qtd:empty{display:none}
.sem-arte{height:100%;display:grid;place-items:center;color:var(--suave);font-size:14px}
.post-info{padding:16px;display:flex;flex-direction:column;gap:6px;flex:1}
.post-info h3{font-size:19px}
.selo{align-self:flex-start;font-size:12px;font-weight:700;padding:3px 10px;border-radius:99px}
.s-pronto{background:#DFF3EA;color:var(--verde)}.s-arte{background:var(--rosa-claro);color:var(--vinho)}.s-texto{background:var(--ceu);color:var(--petroleo)}.s-criando{background:#EEF2F4;color:var(--suave)}.s-fotos{background:#FFF1C9;color:#7A5A00}
.acoes{display:flex;flex-wrap:wrap;gap:6px;margin-top:auto;padding-top:8px}
button,.botao{font:inherit;font-size:13.5px;font-weight:700;border:0;cursor:pointer;background:var(--petroleo);color:#fff;padding:7px 13px;border-radius:99px;text-decoration:none;display:inline-block}
button:hover,.botao:hover{background:var(--tinta)}
.botao.leve{background:var(--papel);color:var(--petroleo);border:1px solid var(--linha)}
dialog{width:min(1100px,94vw);max-height:92vh;border:0;border-radius:20px;padding:0;margin:auto;overflow:auto;background:var(--papel);color:var(--texto)}
dialog::backdrop{background:#14313Acc}
.dlg-topo{position:sticky;top:0;background:var(--papel);display:flex;justify-content:space-between;align-items:center;padding:18px 22px;border-bottom:1px solid var(--linha);z-index:2}
.fechar{background:var(--ceu);color:var(--tinta);width:36px;height:36px;padding:0;font-size:16px}
.faixa{display:flex;gap:14px;overflow-x:auto;padding:20px 22px;scroll-snap-type:x mandatory;scroll-padding-inline:22px}
.faixa a{flex:0 0 300px;scroll-snap-align:start}
.faixa img{width:100%;border-radius:10px;display:block;box-shadow:0 6px 18px -8px #0005}
.legenda{margin:0 22px 18px;background:#fff;border:1px solid var(--linha);border-radius:14px;padding:16px}
.leg-topo{display:flex;justify-content:space-between;align-items:center;margin-bottom:10px}
.legenda pre{white-space:pre-wrap;font-family:inherit;font-size:15px}
dialog details{margin:0 22px 18px;background:#fff;border:1px solid var(--linha);border-radius:14px;padding:14px 16px}
summary{cursor:pointer;font-weight:700;color:var(--tinta)}
.md{margin-top:10px;display:grid;gap:8px;font-size:15px}
.md h3,.md h4,.md h5{font-family:"Fraunces",serif;color:var(--tinta);margin-top:6px}
.md ul,.md ol{margin-left:22px}
.md ul.check{list-style:none;margin-left:0}
.md ul.check li::before{content:"☐ ";color:var(--petroleo)}
.md ul.check li.feito::before{content:"☑ ";color:var(--verde)}
.md blockquote{border-left:3px solid var(--rosa);padding-left:12px;color:var(--suave)}
.md code{font-size:13px;background:var(--ceu);padding:1px 5px;border-radius:5px}
.tabela{overflow-x:auto}
table{border-collapse:collapse;width:100%;font-size:14px;background:#fff}
th,td{border:1px solid var(--linha);padding:8px 10px;text-align:left;vertical-align:top}
th{background:var(--ceu);color:var(--tinta)}
.cal{background:#fff;border:1px solid var(--linha);border-radius:18px;padding:20px}
.duas{display:grid;grid-template-columns:1fr 1fr;gap:16px}
.cartao{background:#fff;border:1px solid var(--linha);border-radius:18px;padding:20px;display:grid;gap:12px;align-content:start}
.cartao h3{font-size:20px}
dl{display:grid;gap:10px}
dt{font-size:12px;letter-spacing:.08em;text-transform:uppercase;font-weight:700;color:var(--petroleo)}
dd{font-size:15px}
.aviso{background:var(--rosa-claro);border-radius:14px;padding:12px 16px;margin-bottom:14px;color:var(--vinho)}
.menu{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;list-style:none;counter-reset:m}
.menu li{background:#fff;border:1px solid var(--linha);border-radius:14px;padding:12px 14px;font-size:15px;display:flex;gap:10px;align-items:center}
.menu b{font-family:"Fraunces",serif;font-size:20px;color:var(--rosa-forte)}
.comandos{margin-top:12px;font-size:14px;color:var(--suave)}
.toast{position:fixed;bottom:22px;left:50%;transform:translateX(-50%);background:var(--tinta);color:#fff;padding:10px 18px;border-radius:99px;font-size:14px;opacity:0;transition:opacity .2s;pointer-events:none}
.toast.on{opacity:1}
footer{text-align:center;font-size:13px;color:var(--suave);padding-bottom:30px}
@media (max-width:900px){.equipe{grid-template-columns:repeat(2,1fr)}.menu{grid-template-columns:repeat(2,1fr)}.duas,.status{grid-template-columns:1fr}
 ol.etapas{grid-template-columns:repeat(3,1fr);row-gap:16px}ol.etapas li::before{display:none}}
@media (max-width:560px){.topo .in{padding:18px 16px}.topo img{height:24px}.topo .marca{gap:12px}.topo .marca span{font-size:18px;padding-left:12px;white-space:nowrap}.faixa a{flex-basis:78vw}main{padding:20px 16px 60px}.equipe,.menu{grid-template-columns:1fr}.agora{padding:20px}.agora h2{font-size:26px}}
</style></head><body>
<header class="topo"><div class="in"><div class="marca"><img src="assets/logo-branco-recortado.png" alt="Dra. Giullia Campioni · CRO-PR 39945"><span>Estúdio Giu</span></div>
<div class="atual">Painel atualizado em ${esc(quando)} · atualize a página (⌘R ou F5) para ver as novidades</div></div></header>
<main>
<nav class="atalhos" aria-label="Seções"><a href="#agora">Agora</a><a href="#posts">Posts (${posts.length})</a><a href="#calendario">Calendário</a><a href="#equipe">Equipe</a><a href="#voce">Você</a><a href="#como">Como usar</a></nav>
<div id="agora">${blocoAgora(estado, posts)}</div>
<section id="posts"><h2>Seus posts <small>${posts.length} no total · ${prontos} pronto(s) para postar</small></h2>${blocoPosts(posts)}</section>
<section id="calendario"><h2>Calendário da semana</h2>${blocoCalendario(raiz)}</section>
<section id="equipe"><h2>A equipe</h2><div class="equipe">${EQUIPE.map((m) => `<div class="mascote"><div class="emoji">${m.emoji}</div><h3>${m.nome}</h3><div class="papel">${esc(m.papel)}</div><p>${esc(m.faz)}</p><span class="et">${m.etapas}</span></div>`).join("")}</div>
<p class="nota">As mascotes são assistentes de IA, não dentistas. A validação de informação de saúde é sempre sua.</p></section>
<section id="voce"><h2>Você</h2>${blocoVoce(ficha, estado)}</section>
<section id="como"><h2>Como usar</h2><ol class="menu">${MENU.map((m, i) => `<li><b>${i + 1}</b>${esc(m)}</li>`).join("")}</ol>
<p class="comandos">Tudo acontece no chat: escreva o número ou peça do seu jeito. Durante um post: “aprovo”, “quero outra opção”, “voltar”, “troca o slide 2”, “menu”, “onde paramos?”.</p></section>
</main>
<footer>Estúdio Giu · Dra. Giullia Campioni | CRO-PR 39945 · este painel só mostra; quem cria é o chat</footer>
<div class="toast" role="status" aria-live="polite"></div>
<script>
const toast=(t)=>{const el=document.querySelector(".toast");el.textContent=t;el.classList.add("on");setTimeout(()=>el.classList.remove("on"),1800)};
document.addEventListener("click",async(e)=>{
  const abre=e.target.closest("[data-abre]");if(abre){document.getElementById(abre.dataset.abre).showModal();return}
  if(e.target.closest(".fechar")){e.target.closest("dialog").close();return}
  if(e.target.tagName==="DIALOG"){e.target.close();return}
  const cp=e.target.closest("[data-copia]");if(!cp)return;
  const txt=document.getElementById(cp.dataset.copia).textContent;
  try{await navigator.clipboard.writeText(txt)}catch{const t=document.createElement("textarea");t.value=txt;document.body.appendChild(t);t.select();document.execCommand("copy");t.remove()}
  toast("Legenda copiada ✓");
});
</script>
</body></html>`;
  const saida = join(raiz, "painel.html");
  writeFileSync(saida, html);
  return saida;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const saida = gerarPainel();
  console.log(`Painel atualizado: ${saida}`);
}
