// Monta o HTML de cada tipo de slide a partir do JSON do Copywriter.
// Tipos: capa, mito, texto, lista, passo, final. Ver maquinas/02-copywriter.md.
// Layouts (post.layout): classico, editorial, guia. Cada um muda a cara inteira do post (ver estilo.css).

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// *palavra* vira destaque
const rich = (s) => esc(s).replace(/\*([^*]+)\*/g, "<em>$1</em>");

const blobs = `<div class="blob b1"></div><div class="blob b2"></div><div class="blob b3"></div>`;
const sobre = (s) => (s ? `<div class="sobretitulo">${esc(s)}</div>` : "");

function rodape({ i, total, final, assets, capa, escuro, layout }) {
  const logo = (final && layout !== "editorial") || escuro ? assets.logoBranco : assets.logoPreto;
  const direita = capa && total > 1
    ? `<span class="arraste">Arraste <svg width="34" height="18" viewBox="0 0 34 18" fill="none"><path d="M1 9h30m0 0-7-7m7 7-7 7" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`
    : total > 1 ? `<span class="contador">${String(i + 1).padStart(2, "0")}/${String(total).padStart(2, "0")}</span>` : "";
  return `<div class="rodape"><img src="${logo}" alt="Dra. Giullia Campioni · CRO-PR 39945">${direita}</div>`;
}

const corpo = {
  capa: (s, ctx) => `
    ${s.ilustracao && !s.foto ? `<div class="ilustra">${ctx.ilustracao(s.ilustracao)}</div>` : ""}
    ${s.foto ? `<div class="foto-fundo"><img src="${ctx.foto(s.foto)}" alt=""></div>` : ""}
    <div class="conteudo">${sobre(s.sobretitulo)}<h1>${rich(s.titulo)}</h1>${s.subtitulo ? `<p class="sub">${esc(s.subtitulo)}</p>` : ""}</div>`,
  mito: (s) => {
    const v = String(s.veredito || "Mito");
    const cls = /verdade/i.test(v) ? "r-verdade" : /depende/i.test(v) ? "r-depende" : "r-mito";
    const palavra = /verdade/i.test(v) ? "Verdade." : /depende/i.test(v) ? "Depende." : "É mito.";
    return `<div class="conteudo">${sobre(s.sobretitulo)}<div class="afirmacao">${esc(s.afirmacao)}</div><div class="resposta ${cls}"><small>A resposta</small><strong>${palavra}</strong></div><p class="texto">${rich(s.explicacao)}</p></div>`;
  },
  texto: (s, ctx) => `${s.foto ? `<div class="foto-topo"><img src="${ctx.foto(s.foto)}" alt=""></div>` : ""}<div class="conteudo">${sobre(s.sobretitulo)}<h2>${rich(s.titulo)}</h2><p class="texto">${rich(s.texto)}</p></div>`,
  lista: (s) => `<div class="conteudo">${sobre(s.sobretitulo)}<h2>${rich(s.titulo)}</h2><ul class="itens">${(s.itens || []).map((t) => `<li>${rich(t)}</li>`).join("")}</ul></div>`,
  passo: (s, ctx) => {
    const n = s.numero != null ? String(s.numero).padStart(2, "0") : "";
    const tag = n ? `<span class="tag">${n}</span>` : "";
    const camera = `<svg width="72" height="72" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>`;
    const midia = s.foto
      ? `<div class="cartao"><img src="${ctx.foto(s.foto)}" alt="">${tag}</div>`
      : s.foto_descricao
        ? `<div class="cartao pendente"><div class="ph">${camera}<b>Foto da Giu</b><span>${esc(s.foto_descricao)}</span></div>${tag}</div>`
        : "";
    return `${midia}<div class="conteudo">${!midia && n ? `<div class="num">${n}</div>` : ""}${sobre(s.sobretitulo)}<h2>${rich(s.titulo)}</h2>${s.texto ? `<p class="texto">${rich(s.texto)}</p>` : ""}</div>`;
  },
  final: (s) => `<div class="conteudo">${sobre(s.sobretitulo)}<h2>${rich(s.titulo)}</h2>${s.texto ? `<p class="texto">${rich(s.texto)}</p>` : ""}${s.cta ? `<span class="pill">${esc(s.cta)}</span>` : ""}</div>`,
};

export function montarDocumento(post, { cssHref, assets, foto, ilustracao }) {
  const total = post.slides.length;
  const stories = post.formato === "stories";
  const layout = ["classico", "editorial", "guia"].includes(post.layout) ? post.layout : "classico";
  const html = post.slides.map((s, i) => {
    const tipo = corpo[s.tipo] ? s.tipo : "texto";
    const final = tipo === "final";
    const classes = ["slide", tipo, stories && "stories", i % 2 === 1 && !final && "alt", s.foto && "com-foto", s.ilustracao && !s.foto && "com-ilustracao", tipo === "passo" && (s.foto || s.foto_descricao) && "com-midia"].filter(Boolean).join(" ");
    return `<section class="${classes}" data-i="${i}">${blobs}${corpo[tipo](s, { foto, ilustracao })}${rodape({ i, total, final, assets, capa: tipo === "capa", escuro: tipo === "capa" && (!!s.foto || layout === "editorial"), layout })}</section>`;
  }).join("\n");

  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght,SOFT,WONK@0,9..144,400..650,0..100,0..1;1,9..144,400..650,0..100,0..1&family=Karla:wght@400;500;600;700&display=block">
<link rel="stylesheet" href="${cssHref}"></head><body class="l-${layout}">${html}</body></html>`;
}
