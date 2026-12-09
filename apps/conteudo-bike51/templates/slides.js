// Máquina Bike51: monta os slides a partir do post.json.
// Tipos: capa, texto, lista, resultado, prova, final. Campo opcional "foto" em todos.
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const rich = (s) => esc(s).replace(/\*([^*]+)\*/g, "<em>$1</em>"); // *palavra* = destaque verde
const sobre = (s) => (s ? `<div class="sobretitulo">${esc(s)}</div>` : "");
const pincel = `<svg class="pincel" viewBox="0 0 300 30" preserveAspectRatio="none"><path d="M4 22 C60 10 140 6 296 4 L292 14 C190 16 90 22 10 28 Z" fill="currentColor"/></svg>`;
const seta = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>`;
const icone = {
  data: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>`,
  local: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/></svg>`,
  prova: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 20l6-10 4 6 3-4 5 8z"/></svg>`,
  distancia: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="6" cy="17" r="3.5"/><circle cx="18" cy="17" r="3.5"/><path d="M6 17l4-8h5l3 8M10 9l-1.5-3H6"/></svg>`,
  largada: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6"/></svg>`,
};
const medalha = (p) => (String(p).startsWith("1") ? "ouro" : String(p).startsWith("2") ? "prata" : String(p).startsWith("3") ? "bronze" : "");

const corpo = {
  capa: (s) => `<div class="conteudo">${sobre(s.sobretitulo)}<h1>${rich(s.titulo)}</h1>${pincel}${s.subtitulo ? `<p class="sub">${esc(s.subtitulo)}</p>` : ""}</div>`,
  texto: (s) => `<div class="conteudo">${sobre(s.sobretitulo)}<h2>${rich(s.titulo)}</h2>${s.texto ? `<p class="texto">${rich(s.texto)}</p>` : ""}</div>`,
  lista: (s) => `<div class="conteudo">${sobre(s.sobretitulo)}<h2>${rich(s.titulo)}</h2><ul class="box">${(s.itens || []).map((t) => `<li>${rich(t)}</li>`).join("")}</ul></div>`,
  resultado: (s) => `<div class="conteudo">${sobre(s.sobretitulo)}<h2>${rich(s.titulo)}</h2><ol class="podio">${(s.atletas || []).map((a) =>
      `<li class="${medalha(a.posicao)}"><span class="pos">${esc(a.posicao)}</span><span class="nome">${esc(a.nome)}${a.categoria ? `<small>${esc(a.categoria)}</small>` : ""}</span></li>`).join("")}</ol></div>`,
  prova: (s) => `<div class="conteudo">${sobre(s.sobretitulo)}<h2>${rich(s.titulo)}</h2><ul class="infos">${(s.infos || []).map((i) =>
      `<li><span class="ic">${icone[i.icone] || icone.prova}</span>${esc(i.texto)}</li>`).join("")}</ul></div>`,
  final: (s) => `<div class="conteudo">${sobre(s.sobretitulo)}<h2>${rich(s.titulo)}</h2>${s.texto ? `<p class="texto">${rich(s.texto)}</p>` : ""}<div class="assinatura">@EQUIPEBIKE51 <span>|</span> #BIKE51</div></div>`,
};

// ===== Layout "feed" v2: 70% foto, hierarquia de placar, janelas de foto transparentes para o Canva =====
const slot = (f, desc, cls, ctx, pos) => f
  ? `<div class="slot ${cls}"><img src="${ctx.foto(f)}" alt=""${pos ? ` style="object-position:${esc(pos)}"` : ""}></div>`
  : `<div class="slot vazio ${cls}"><span>FOTO<b>${esc(desc || "")}</b></span></div>`;
const olho = (t) => (t ? `<div class="olho">${esc(t)}</div>` : "");
const logoProva = (s, ctx) => {
  const logos = s.logos || (s.logo ? [s.logo] : []);
  if (logos.length) return `<div class="logo-prova${logos.length > 1 ? " varios" : ""}${s.logo_lugar === "base" ? " na-base" : ""}">${logos.map((l) => `<img src="${ctx.foto(l)}" alt="">`).join("")}</div>`;
  return s.logo_descricao ? `<div class="logo-prova vazio"><span>LOGO<b>${esc(s.logo_descricao)}</b></span></div>` : "";
};
const placar = (s) => `${s.numero ? `<div class="numero">${rich(s.numero)}</div>` : ""}${s.titulo ? `<h2>${rich(s.titulo)}</h2>` : ""}`;
const fx = {
  "capa-foto": (s, ctx) => `${slot(s.foto, s.foto_descricao, "s-capa", ctx, s.foto_posicao)}${logoProva(s, ctx)}<div class="degrade d-capa"></div><div class="escuro e-capa"></div><div class="faixa f-capa"></div>
    <div class="txt t-capa">${olho(s.sobretitulo)}<div class="linha-placar">${s.numero ? `<div class="numero">${rich(s.numero)}</div>` : ""}<h1>${rich(s.titulo)}</h1></div>${s.subtitulo ? `<p class="sub">${esc(s.subtitulo)}</p>` : ""}</div>`,
  destaque: (s, ctx) => `${slot(s.foto, s.foto_descricao, "s-cheia", ctx, s.foto_posicao)}<div class="degrade"></div>${s.logo_lugar === "base" ? "" : logoProva(s, ctx)}
    <div class="txt t-base">${s.logo_lugar === "base" ? logoProva(s, ctx) : ""}${olho(s.sobretitulo)}${placar(s)}${s.subtitulo ? `<p class="sub">${esc(s.subtitulo)}</p>` : ""}
    ${(s.dados || []).length ? `<div class="dados">${s.dados.map((d) => `<div class="dado"><strong>${esc(d.numero)}</strong><span>${esc(d.texto)}</span></div>`).join("")}</div>` : ""}
    ${s.meta ? `<div class="meta">${esc(s.meta)}</div>` : ""}</div>`,
  mosaico: (s, ctx) => { const f = (s.fotos || []).slice(0, 4);
    // grade conforme o número de fotos: 2 (empilhadas), 3 (uma larga + duas) ou 4 (2x2)
    const W = 900, G = 20, T = 290, H = 425, meia = (W - G) / 2;
    const caixas = f.length <= 2 ? [[90, T, W, H], [90, T + H + G, W, H]]
      : f.length === 3 ? [[90, T, W, H], [90, T + H + G, meia, H], [90 + meia + G, T + H + G, meia, H]]
      : [[90, T, meia, H], [90 + meia + G, T, meia, H], [90, T + H + G, meia, H], [90 + meia + G, T + H + G, meia, H]];
    const furos = caixas.slice(0, f.length).map(([x, y, w, h]) => `M${x} ${y}H${x + w}V${y + h}H${x}Z`).join(" ");
    return `${f.map((x, i) => { const [l, t, w, h] = caixas[i]; return slot(x.foto, x.descricao || x.nome, "", ctx, x.foto_posicao).replace('class="slot', `style="left:${l}px;top:${t}px;width:${w}px;height:${h}px" class="slot`); }).join("")}
    <div class="escuro" style="clip-path:path(evenodd,'M0 0H1080V1350H0Z ${furos}')"></div>
    ${f.map((x, i) => { const [l, t, , h] = caixas[i]; const logo = x.logo ? `<img src="${ctx.foto(x.logo)}" alt="">` : "";
      return `<div class="rotulo${x.logo ? " com-logo" : ""}${x.logo_com_nome ? " so-logo" : ""}" style="left:${l}px;top:${t + h - 62}px">${logo}${x.logo_com_nome ? "" : `<span>${esc(x.nome || "")}</span>`}</div>`; }).join("")}
    <div class="txt t-topo">${olho(s.sobretitulo)}<h2>${rich(s.titulo)}</h2></div>`; },
  // campeao: um atleta por slide, foto em tela cheia, categoria em destaque e nome grande
  campeao: (s, ctx) => `${slot(s.foto, s.foto_descricao, "s-cheia", ctx, s.foto_posicao)}<div class="degrade d-campeao"></div>${s.logo_lugar === "base" ? "" : logoProva(s, ctx)}
    <div class="txt t-base">${s.logo_lugar === "base" ? logoProva(s, ctx) : ""}${olho(s.sobretitulo)}${s.categoria ? `<div class="categoria">${esc(s.categoria)}</div>` : ""}
    <h2 class="nome">${rich(s.nome)}</h2>${s.meta ? `<div class="meta">${esc(s.meta)}</div>` : ""}</div>`,
  // lista: foto em tela cheia e um quadro de nomes (campeões, convocados, pódios)
  lista: (s, ctx) => `${slot(s.foto, s.foto_descricao, "s-cheia", ctx, s.foto_posicao)}<div class="degrade d-lista"></div>${logoProva(s, ctx)}
    <div class="txt t-base">${olho(s.sobretitulo)}${s.titulo ? `<h2>${rich(s.titulo)}</h2>` : ""}
    <ul class="quadro">${(s.itens || []).map((it) => `<li><strong>${esc(it.nome)}</strong><span>${esc(it.detalhe || "")}</span></li>`).join("")}</ul>
    ${s.meta ? `<div class="meta">${esc(s.meta)}</div>` : ""}</div>`,
  fechamento: (s, ctx) => `${slot(s.foto, s.foto_descricao, s.foto_ajuste === "topo" ? "s-fecha topo" : "s-fecha", ctx, s.foto_posicao)}<div class="degrade d-capa"></div><div class="escuro e-fecha"></div><div class="faixa f-fecha"></div>
    <div class="txt t-fecha"><h2>${rich(s.titulo)}</h2>${s.subtitulo ? `<p class="sub">${esc(s.subtitulo)}</p>` : ""}${s.pergunta ? `<p class="pergunta">${esc(s.pergunta)}</p>` : ""}</div>`,
};

export function montarDocumento(post, { cssHref, assets, foto }) {
  const total = post.slides.length;
  const stories = post.formato === "stories";
  const html = post.slides.map((s, i) => {
    if (fx[s.tipo]) {
      const direita = s.tipo === "capa-foto" && total > 1 ? `<span class="cta cheio">${esc(s.cta || "Arrasta pro lado")} ${seta}</span>` : total > 1 ? `<span class="contador">${String(i + 1).padStart(2, "0")} <i>/ ${String(total).padStart(2, "0")}</i></span>` : "";
      const patro = s.patrocinadores ?? s.tipo === "fechamento";
      return `<section class="slide fx ${s.tipo}${patro ? " com-patro" : ""}">${fx[s.tipo](s, { foto })}<div class="rodape"><img class="logo" src="${assets.logo}" alt="Equipe Bike51">${direita}</div>${patro ? `<div class="patro">${(assets.patrocinadoresLista || [assets.patrocinadores]).map((l) => `<img src="${l}" alt="">`).join("")}</div>` : ""}</section>`;
    }
    const tipo = corpo[s.tipo] ? s.tipo : "texto";
    const capa = tipo === "capa";
    const patro = s.patrocinadores ?? (post.patrocinadores && (tipo === "final" || (post.patrocinadores === "todos")));
    const cls = ["slide", tipo, stories && "stories", s.foto ? "com-foto" : "sem-foto"].filter(Boolean).join(" ");
    const fundo = s.foto ? `<div class="foto" style="background-position:${esc(s.foto_posicao || "center")}"><img src="${foto(s.foto)}" alt="" style="object-position:${esc(s.foto_posicao || "center")}"></div>` : `<div class="textura"></div>`;
    const direita = capa && total > 1 ? `<span class="cta">Arrasta pro lado ${seta}</span>` : total > 1 ? `<span class="contador">${String(i + 1).padStart(2, "0")}/${String(total).padStart(2, "0")}</span>` : "";
    const rodape = `<div class="rodape"><img class="logo" src="${assets.logo}" alt="Equipe Bike51">${direita}</div>${patro ? `<div class="patro"><img src="${assets.patrocinadores}" alt="Patrocinadores"></div>` : ""}`;
    return `<section class="${cls}">${fundo}${corpo[tipo](s)}${rodape}</section>`;
  }).join("\n");
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<link rel="stylesheet" href="${cssHref.replace(/estilo\.css$/, "fontes.css")}">
<link rel="stylesheet" href="${cssHref}"></head><body>${html}</body></html>`;
}
