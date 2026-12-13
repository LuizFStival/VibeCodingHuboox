// Front-end sem build: ES modules + CSS. Todo texto vindo dos relatórios ou da IA
// entra via textContent (helper h), nunca innerHTML.
// Não há servidor: os dados ficam no localStorage e o Gemini é chamado direto daqui.

import { createService } from './core/service.js';
import { createStore, memoryStorage, STORAGE_KEY } from './core/store.js';
import { createGemini, DEFAULT_MODEL, MODEL_OPTIONS, usefulModels, pickModel } from './core/gemini.js';
import { ASSET_TYPES, TYPE_IDS, detectMonth, detectType, reportStats, upside, checkReport } from './core/report.js';

// No painel de Artifact do Claude a página roda num frame que bloqueia chamadas externas
// (a API do Gemini), downloads e confirm(): lá o app usa só os fluxos de copiar e colar.
const EMBEDDED = window.__CARTEIRA_ARTIFACT__ === true;

const FAST_PAGES = 8; // leitura rápida: tabela, resumo, mudanças e desempenho ficam no começo
import { VERDICTS } from './core/prompts.js';
import { createClaudeAI } from './core/claude-ai.js';
import { createDbStorage } from './core/db-storage.js';
import { GROUPS } from './core/ranking.js';
import { makeLock, checkPassword, maskMoney, MASK, MIN_PASSWORD } from './core/lock.js';
import { sectorOf, isDiversified } from './core/sectors.js';

/** Outra aba (ou o Claude) mudou os dados: esta aba para de gravar e pede para recarregar. */
function showStale() {
  if (document.getElementById('stale-banner')) return;
  document.body.prepend(h('div', { id: 'stale-banner', class: 'stale-banner', role: 'alert' },
    h('span', {}, h('b', {}, 'Esta aba está desatualizada. '), 'Os dados foram alterados em outra aba ou pelo Claude. Para não desfazer essas mudanças, nada do que você fizer aqui será salvo. Recarregue a página.'),
    h('button', { class: 'btn small primary', type: 'button', onclick: () => location.reload() }, 'Recarregar')));
}

// store/svc são criados no boot(): no painel, depois de carregar o banco do Claude.
let store;
let svc;
let claudeAI = null;   // Claude do painel (capability `sample`), quando disponível
let dbBacked = false;  // dados salvos no banco do painel (histórico em qualquer aparelho)

const state = {
  tab: 'reports',
  month: null,
  type: null,           // carteira aberta na aba 1
  expanded: new Set(),  // linhas abertas na tabela
  anFilter: 'all',
  anSkip: new Set(),    // carteiras desmarcadas na aba de análise
  manualText: {},       // respostas coladas (modo manual), por relatório
  reviewPaste: {},      // pareceres colados do GPT, por tipo
  proposedKey: null,    // parâmetros do último "Propor aporte"
  importFlash: {},      // mensagem de sucesso da importação, por relatório
  mineClass: 'all',     // filtro da aba Minha carteira
  showPages: new Set(), // relatórios com a página original aberta
  manualRead: { type: 'acoes' }, // leitura de PDF pelo chat
  review: null,         // { key, text, sources } — opinião da IA sobre o último plano
  busy: false,
  diag: null,           // resultado do último teste em Configurações
  models: null,         // modelos disponíveis para a chave (listModels)
  privacy: false,       // "ocultar valores": dinheiro e quantidades viram •••
  locked: false,        // tela de senha aberta
  reg: {},              // compras editadas no cartão "Registrar compras", por ticker
};

// ---------- utilidades
const $ = (sel) => document.querySelector(sel);
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const monthLong = (m) => {
  const [y, mm] = m.split('-');
  const name = new Date(Date.UTC(+y, +mm - 1, 15)).toLocaleString('pt-BR', { month: 'long', timeZone: 'UTC' });
  return `${name[0].toUpperCase()}${name.slice(1)} ${y}`;
};
const monthShort = (m) => { const [y, mm] = m.split('-'); return `${MONTHS[+mm - 1]}/${y.slice(2)}`; };
// Com "ocultar valores" ligado, dinheiro e quantidades saem como ••• (as porcentagens continuam).
const brl = (v, digits = 2) => (state.privacy ? `R$ ${MASK}` : (v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: digits, maximumFractionDigits: digits }));
const money = (v, cur) => (v === null || v === undefined ? '—' : state.privacy ? `${cur === 'USD' ? 'US$' : 'R$'} ${MASK}` : v.toLocaleString('pt-BR', { style: 'currency', currency: cur, minimumFractionDigits: 2 }));
const pct = (x, digits = 1) => (x === null || x === undefined || Number.isNaN(x) ? '—' : `${(x * 100).toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`);
const signedPct = (x, digits = 1) => (x === null || x === undefined ? '—' : `${x > 0 ? '+' : ''}${pct(x, digits)}`);
const qtyFmt = (q) => (state.privacy ? MASK : q.toLocaleString('pt-BR', { maximumFractionDigits: 4 }));
const num = (v) => (state.privacy ? MASK : (Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const REC_LABEL = { COMPRAR: 'Comprar', AGUARDAR: 'Aguardar', MANTER: 'Manter', VENDER: 'Vender' };

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') for (const [p, val] of Object.entries(v)) el.style.setProperty(p, val);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}
const card = (title, right, ...body) => h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', {}, title), right ?? null), ...body);
const kpi = (label, value, hint, cls = '') => h('div', { class: `card kpi ${cls}` }, h('div', { class: 'label' }, label), h('div', { class: 'value' }, value), hint ? h('div', { class: 'hint' }, hint) : null);
/** Botão que pede um segundo clique para confirmar (o painel do Claude não mostra confirm()). */
function confirmButton(label, confirmLabel, action, cls = 'btn ghost small') {
  let armed = false; let timer;
  const b = h('button', { class: cls, type: 'button', onclick: () => {
    if (!armed) { armed = true; b.textContent = confirmLabel; b.classList.add('danger'); timer = setTimeout(() => { armed = false; b.textContent = label; b.classList.remove('danger'); }, 4000); return; }
    clearTimeout(timer); action();
  } }, label);
  return b;
}
const recBadge = (rec) => h('span', { class: `badge rec-${rec}` }, REC_LABEL[rec] ?? rec);
const verdictBadge = (v) => (v ? h('span', { class: `badge ver-${v}`, title: 'Veredito da IA sobre a recomendação' }, `IA: ${VERDICTS[v]}`) : null);
const tickerCell = (ticker, name) => h('td', { class: 'tk' }, ticker, name ? h('small', {}, name) : null);
const sourceLinks = (sources) => (sources?.length
  ? h('div', { class: 'sources' }, h('span', { class: 'muted' }, 'Fontes:'), sources.map((s) => h('a', { href: s.uri, target: '_blank', rel: 'noopener noreferrer', title: s.title || s.uri }, s.title || new URL(s.uri).hostname)))
  : null);

function bars(rows, { max } = {}) {
  const top = max ?? Math.max(...rows.map((r) => Math.max(r.value, r.target ?? 0)), 0.0001);
  return h('div', { class: 'bars' }, rows.map((r) => h('div', { class: 'bar-row', title: r.title ?? '' },
    h('span', { class: 'label' }, r.label),
    h('div', { class: 'bar-track' },
      h('div', { class: `bar-fill ${r.cls ?? ''}`, style: { width: `${(r.value / top) * 100}%` } }),
      r.target !== undefined ? h('span', { class: 'bar-target', style: { left: `calc(${(r.target / top) * 100}% - 1px)` }, title: `Alvo: ${pct(r.target)}` }) : null),
    h('span', { class: 'value' }, r.text))));
}

let toastTimer;
function toast(msg, isError = false) {
  const t = $('#toast');
  t.textContent = state.privacy ? maskMoney(msg) : msg;
  t.className = `toast${isError ? ' error' : ''}`;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, isError ? 7000 : 3500);
}

/** Barra de progresso de uma tarefa longa (leitura de PDF, análise). */
function job(label) {
  const box = $('#jobs');
  const text = h('span', {}, label);
  const fill = h('span', { style: { width: '0%' } });
  const el = h('div', { class: 'job' }, text, h('div', { class: 'bar' }, fill));
  box.append(el);
  box.hidden = false;
  const remove = (ms) => setTimeout(() => { el.remove(); box.hidden = !box.children.length; }, ms);
  return {
    update(msg, frac) { text.textContent = msg; if (frac !== undefined) fill.style.width = `${Math.round(frac * 100)}%`; },
    done(msg) { el.classList.add('done'); this.update(msg, 1); remove(4000); },
    fail(msg) { el.classList.add('error'); this.update(msg); remove(10000); },
  };
}

function gemini() {
  if (EMBEDDED) {
    if (!claudeAI) throw new Error('O Claude não está disponível neste painel. Use o copiar e colar.');
    return claudeAI;
  }
  return createGemini({
    apiKey: store.apiKey,
    model: svc.model || DEFAULT_MODEL,
    // Modelo desativado pelo Google: o cliente troca sozinho; aqui só salvamos e avisamos.
    onModelChange: (next, old) => { svc.setModel(next); toast(`O modelo ${old} não está mais disponível na sua chave. Passei a usar ${next}.`); },
  });
}
const hasKey = () => (EMBEDDED ? Boolean(claudeAI) : Boolean(store.apiKey));

/** Renderiza texto simples da IA (tópicos com "-", "*" ou "1)") sem usar HTML. */
function renderPlainText(text) {
  const out = h('div', { class: 'review' });
  let list = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\*\*/g, '').replace(/^#+\s*/, '').trim();
    if (!line) { list = null; continue; }
    const m = line.match(/^(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (m) { if (!list) { list = h('ul'); out.append(list); } list.append(h('li', {}, m[1])); } else { list = null; out.append(h('p', {}, line)); }
  }
  return out;
}

// ---------- mês e navegação
function refreshMonths() {
  const months = svc.months();
  if (!months.includes(state.month)) state.month = months[0] ?? null;
  const sel = $('#monthSelect');
  sel.replaceChildren(...(months.length ? months : ['']).map((m) => h('option', { value: m }, m ? monthLong(m) : '—')));
  sel.value = state.month ?? '';
  sel.disabled = !months.length;
}

function setTab(tab) {
  state.tab = tab;
  for (const b of document.querySelectorAll('.tabs button')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
  for (const s of document.querySelectorAll('.tab-panel')) s.hidden = s.id !== `tab-${tab}`;
  render();
}

// Trocar o conteúdo tira o foco do campo editado, e o "blur" pode disparar outro render no meio
// deste; nesse caso o segundo espera o primeiro terminar.
let rendering = false;
function render() {
  if (state.locked) return; // com a tela de senha aberta, nada de dados na página
  if (rendering) { queueMicrotask(render); return; }
  rendering = true;
  try {
    refreshMonths();
    const panel = $(`#tab-${state.tab}`);
    const fn = { reports: renderReports, analysis: renderAnalysis, mine: renderMine, aporte: renderAporte, settings: renderSettings }[state.tab];
    panel.replaceChildren(...[fn()].flat(Infinity).filter(Boolean));
    if (state.privacy) maskPanel(panel);
  } finally { rendering = false; }
}

// ---------- ocultar valores e senha
/** Rede de segurança do "ocultar valores": troca R$/US$ que vieram em textos prontos (avisos, motivos). */
function maskPanel(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (/(R\$|US\$)\s?-?\+?\d/.test(n.nodeValue)) n.nodeValue = maskMoney(n.nodeValue);
  }
}

function setPrivacy(on) {
  state.privacy = on;
  try { localStorage.setItem('carteira-ia:privacy', on ? '1' : '0'); } catch { /* sem armazenamento */ }
  document.body.classList.toggle('privacy', on);
  const b = $('#privacyBtn');
  b.setAttribute('aria-pressed', String(on));
  b.textContent = on ? 'Mostrar valores' : 'Ocultar valores';
  render();
}

const UNLOCK_KEY = 'carteira-ia:unlocked';
const lockOf = () => svc.settings().lock;
function sessionUnlocked() {
  const lock = lockOf();
  if (!lock) return true;
  try { return sessionStorage.getItem(UNLOCK_KEY) === lock.hash; } catch { return false; }
}
function refreshLockBtn() { $('#lockBtn').hidden = !lockOf(); }

/** Fecha o app atrás da tela de senha (tira os dados da tela) e resolve quando a senha confere. */
function lockApp() {
  if (!lockOf()) return Promise.resolve();
  try { sessionStorage.removeItem(UNLOCK_KEY); } catch { /* ignora */ }
  state.locked = true;
  document.body.classList.add('locked');
  for (const p of document.querySelectorAll('.tab-panel')) p.replaceChildren();
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  const screen = $('#lockScreen'), input = $('#lockInput'), err = $('#lockError');
  const hint = lockOf().hint;
  $('#lockHint').textContent = hint ? `Sua dica: ${hint}` : 'Você não cadastrou uma dica.';
  screen.hidden = false; err.hidden = true; input.value = '';
  setTimeout(() => input.focus(), 50);
  return new Promise((resolve) => {
    $('#lockForm').onsubmit = async (e) => {
      e.preventDefault();
      if (!(await checkPassword(input.value, lockOf()))) { err.hidden = false; input.select(); return; }
      try { sessionStorage.setItem(UNLOCK_KEY, lockOf().hash); } catch { /* pede de novo ao recarregar */ }
      state.locked = false; lastActivity = Date.now();
      screen.hidden = true; document.body.classList.remove('locked');
      render(); resolve();
    };
  });
}

// Bloqueio automático depois de um tempo sem mexer.
let lastActivity = Date.now();
for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(ev, () => { lastActivity = Date.now(); }, { passive: true });
setInterval(() => {
  const min = Number(svc?.settings().autoLockMin) || 0;
  if (svc && lockOf() && !state.locked && min > 0 && Date.now() - lastActivity > min * 60000) lockApp();
}, 20000);

function emptyState() {
  return h('section', { class: 'stack' },
    h('section', { class: 'empty' },
      h('h2', {}, 'Suba as carteiras recomendadas do mês'),
      EMBEDDED && !claudeAI
        ? h('p', { class: 'muted' }, 'Aqui o app não conseguiu falar com o Claude. Leia cada PDF pelo Gemini ou ChatGPT do site com o pedido pronto abaixo, ou importe um .json já extraído.')
        : EMBEDDED
        ? h('p', { class: 'muted' }, 'Envie os PDFs de Ações, FIIs e Internacional (pode ser os três de uma vez). O Claude lê as tabelas e o resumo e organiza tudo aqui; cada mês fica guardado no histórico. O tipo e o mês vêm do nome do arquivo, ex.: Carteira_Fiis_-_Outubro26.pdf.')
        : h('p', { class: 'muted' }, 'Envie os PDFs de Ações, FIIs e Internacional (pode ser os três de uma vez). A IA lê as tabelas e as teses e organiza tudo aqui. O tipo e o mês vêm do nome do arquivo, ex.: Carteira_Fiis_-_Outubro26.pdf.'),
      !EMBEDDED && !hasKey() ? h('p', { class: 'notice' }, 'Para ler os PDFs pela API, cole sua chave do Gemini em ', h('a', { href: '#', onclick: (e) => { e.preventDefault(); setTab('settings'); } }, 'Configurações'), ' (é gratuita). Sem chave, use a leitura pelo chat abaixo.') : null,
      h('div', { class: 'row', style: { 'justify-content': 'center' } },
        EMBEDDED && !claudeAI ? null : h('button', { class: 'btn primary', type: 'button', onclick: () => $('#fileInput').click() }, 'Escolher PDFs'),
        h('button', { class: 'btn', type: 'button', onclick: () => $('#fileInput').click() }, 'Importar .json')),
      h('p', { class: 'muted small' }, dbBacked ? '🔒 Os dados ficam salvos na sua conta do Claude, numa área só sua.' : '🔒 Os dados ficam só neste navegador.')),
    manualReadCard(EMBEDDED && !claudeAI));
}

/** Leitura do PDF sem API: o usuário anexa o PDF num chat com o pedido pronto e cola o JSON aqui. */
function manualReadCard(open = false) {
  const mr = state.manualRead;
  mr.month ??= state.month ?? new Date().toISOString().slice(0, 7);
  const paste = h('textarea', { rows: 5, placeholder: 'Cole aqui a resposta do chat (o bloco JSON inteiro)…', oninput: (e) => { mr.text = e.target.value; } });
  paste.value = mr.text ?? '';
  return h('details', { class: 'card', open: open || null },
    h('summary', { class: 'card-summary' }, h('b', {}, 'Ler um PDF pelo chat (sem API)'), h('span', { class: 'muted small' }, ' · grátis, pelo Gemini ou ChatGPT do site')),
    h('div', { class: 'stack', style: { 'margin-top': '12px' } },
      h('div', { class: 'row' },
        h('select', { id: 'mrType', 'aria-label': 'Carteira', onchange: (e) => { mr.type = e.target.value; } }, TYPE_IDS.map((t) => h('option', { value: t, selected: mr.type === t }, ASSET_TYPES[t].label))),
        h('input', { id: 'mrMonth', type: 'month', value: mr.month, 'aria-label': 'Mês', onchange: (e) => { mr.month = e.target.value; } }),
        h('button', { class: 'btn small primary', type: 'button', onclick: async () => {
          toast(await copyText(svc.manualExtractionPrompt(mr.type)) ? `Pedido de leitura (${ASSET_TYPES[mr.type].label}) copiado. Abra o chat, anexe o PDF e cole.` : 'Não consegui copiar.');
        } }, '1 · Copiar pedido de leitura'),
        CHAT_LINKS.map(([label, href]) => h('a', { class: 'btn small', href, target: '_blank', rel: 'noopener noreferrer' }, label))),
      h('p', { class: 'muted small' }, 'No chat: anexe o PDF (clipe ou arrastar), cole o pedido e envie. Depois copie o bloco JSON da resposta e cole abaixo.'),
      paste,
      h('div', { class: 'row' }, h('button', { class: 'btn small primary', type: 'button', onclick: () => {
        try {
          const res = svc.importManualReport(paste.value, { type: mr.type, month: mr.month });
          mr.text = '';
          state.month = mr.month; state.type = mr.type;
          const bad = checkReport(res.report).filter((c) => !c.ok).length;
          toast(`${ASSET_TYPES[mr.type].label}: ${res.report.assets.length} ativos importados${bad ? ` · ${bad} ponto(s) para conferir` : ''}.`);
          setTab('reports');
        } catch (e) { toast(e.message, true); }
      } }, '2 · Importar leitura'))));
}

/** O mês em 5 passos, com o que já foi feito. */
function stepsCard() {
  const month = state.month;
  const reports = svc.reportsFor(month);
  const analyses = svc.analysesFor(month);
  const total = reports.reduce((s, r) => s + r.assets.length, 0);
  const researched = reports.reduce((s, r) => s + r.assets.filter((a) => analyses[a.ticker]).length, 0);
  const reg = svc.aportes().find((a) => a.month === month);
  const lastReg = svc.aportes()[0];
  const steps = [
    { tab: 'reports', title: 'Subir os PDFs', ok: reports.length >= 3, info: `${reports.length} de 3 carteiras` },
    { tab: 'analysis', title: 'Pesquisar os ativos', ok: total > 0 && researched >= total, info: total ? `${researched} de ${total} pesquisados` : 'depois dos PDFs' },
    { tab: 'mine', title: 'Conferir minha carteira', ok: Boolean(reg) || svc.holdings().length > 0, info: lastReg ? `último registro: ${new Date(lastReg.at).toLocaleDateString('pt-BR')}` : `${svc.holdings().length} posições` },
    { tab: 'aporte', title: 'Propor o aporte', ok: Boolean(reg), info: 'perfil, valor e dólar' },
    { tab: 'aporte', title: 'Registrar as compras', ok: Boolean(reg), info: reg ? `feito em ${new Date(reg.at).toLocaleDateString('pt-BR')}` : 'depois de comprar na corretora' },
  ];
  const next = steps.findIndex((x) => !x.ok);
  const now = new Date().toISOString().slice(0, 7);
  const newer = svc.months()[0] < now;
  return card(`Seu aporte de ${monthLong(month)} em 5 passos`, newer ? h('span', { class: 'badge rec-AGUARDAR' }, `Chegou ${monthLong(now)}: suba os PDFs novos`) : null,
    h('div', { class: 'steps' }, steps.map((st, i) => h('button', { class: `step ${st.ok ? 'ok' : i === next ? 'now' : ''}`, type: 'button', onclick: () => setTab(st.tab) },
      h('span', { class: 'n' }, st.ok ? `✓ Passo ${i + 1}` : `Passo ${i + 1}`), h('b', {}, st.title), h('span', { class: 'small' }, st.info)))));
}

// ---------- 1 · Carteiras
function renderReports() {
  if (!state.month) return emptyState();
  const reports = svc.reportsFor(state.month);
  if (!reports.some((r) => r.type === state.type)) state.type = reports[0]?.type ?? null;
  const analyses = svc.analysesFor(state.month);

  const cards = h('div', { class: 'grid three' }, TYPE_IDS.map((type) => {
    const r = reports.find((x) => x.type === type);
    if (!r) {
      return h('button', { class: `type-card type-${type} missing`, type: 'button', onclick: () => $('#fileInput').click() },
        h('span', {}, h('span', { class: 'dot' }), ASSET_TYPES[type].label),
        h('span', { class: 'small' }, `Sem relatório de ${monthShort(state.month)} — clique para subir`));
    }
    const st = reportStats(r);
    return h('button', { class: `type-card type-${type}`, type: 'button', 'aria-pressed': String(state.type === type), onclick: () => { state.type = type; state.expanded.clear(); render(); } },
      h('span', { class: 'small' }, h('span', { class: 'dot' }), ASSET_TYPES[type].label, r.provider ? ` · ${r.provider}` : ''),
      h('span', { class: 'big' }, `${st.assets} ativos`),
      h('span', { class: 'small muted' }, `DY médio ${pct(st.dy)} · potencial ${signedPct(st.upside)}`),
      h('span', { class: 'chips' }, st.buy ? h('span', { class: 'badge rec-COMPRAR' }, `${st.buy} comprar`) : null,
        st.wait ? h('span', { class: 'badge rec-AGUARDAR' }, `${st.wait} aguardar`) : null,
        st.sell ? h('span', { class: 'badge rec-VENDER' }, `${st.sell} vender`) : null));
  }));

  const r = reports.find((x) => x.type === state.type);
  return [stepsCard(), inUseCard(state.month), cards, r ? reportDetail(r, analyses) : null, manualReadCard(false)];
}

const dateTimeBR = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
const RESEARCH_TXT = {
  ok: ['falta', '✓ pesquisa feita depois desta leitura'],
  parcial: ['preco', 'pesquisa incompleta'],
  antiga: ['preco', 'pesquisa anterior a esta leitura — refaça no passo 2'],
  pendente: ['preco', 'sem pesquisa ainda — faça no passo 2'],
};

/** "Versão em uso": uma linha por classe; os detalhes e os avisos ficam recolhidos. */
function inUseCard(month) {
  const u = svc.inUse(month);
  const ex = (r) => (r.extraction?.pagesTotal ? ` · ${r.extraction.pagesSent} de ${r.extraction.pagesTotal} páginas lidas` : '');
  const rows = u.types.map(({ type, report: r, tickers, researched, research }) => {
    if (!r) return h('div', { class: 'iu-row' }, h('span', { class: `dot type-${type}` }), h('b', {}, ASSET_TYPES[type].label),
      h('span', { class: 'chip-status warn' }, '⚠ falta o PDF deste mês'));
    const warns = checkReport(r).filter((c) => !c.ok);
    const resOk = research === 'ok';
    const resTxt = resOk ? '✓ pesquisa feita' : research === 'parcial' ? `⚠ pesquisa ${researched}/${tickers.length}` : research === 'antiga' ? '⚠ refazer pesquisa' : '⚠ sem pesquisa';
    const key = `iu:${type}`;
    const open = state.expanded.has(key);
    return h('div', { class: 'iu-item' },
      h('button', { class: 'iu-row', type: 'button', 'aria-expanded': String(open), onclick: () => { open ? state.expanded.delete(key) : state.expanded.add(key); render(); } },
        h('span', { class: `dot type-${type}` }), h('b', {}, ASSET_TYPES[type].label),
        h('span', { class: 'muted small' }, `${tickers.length} ativos · lido ${dateTimeBR(r.importedAt)}`),
        h('span', { class: 'spacer' }),
        h('span', { class: `chip-status ${resOk ? 'ok' : 'warn'}` }, resTxt),
        h('span', { class: `chip-status ${warns.length ? 'info' : 'ok'}` }, warns.length ? `${warns.length} aviso${warns.length > 1 ? 's' : ''} do relatório` : '✓ leitura conferida'),
        h('span', { class: 'iu-caret', 'aria-hidden': 'true' }, open ? '▴' : '▾')),
      open ? h('div', { class: 'iu-detail small' },
        h('div', {}, h('b', {}, 'Arquivo: '), r.filename || '—', ex(r)),
        warns.length ? h('div', {}, h('b', {}, 'Avisos (não são erro do app: são pontos do próprio PDF para você saber):'),
          h('ul', {}, warns.map((w) => h('li', {}, w.msg)))) : null,
        h('div', { class: 'muted' }, tickers.join(' · '))) : null);
  });
  const all = u.types.every((t) => t.report);
  return card('Versão em uso', h('span', { class: `chip-status ${u.isLatest && all ? 'ok' : 'warn'}` }, u.isLatest ? `${monthLong(month)} · a mais recente` : `${monthLong(month)} · existe mês mais novo`),
    h('p', { class: 'muted small', style: { margin: '0 0 8px' } }, 'Os relatórios que a pesquisa e o aporte estão usando. Toque numa linha para ver arquivo, avisos e ativos.'),
    !u.isLatest ? h('p', { class: 'small' }, h('button', { class: 'btn small primary', type: 'button', onclick: () => { state.month = u.latest; refreshMonths(); render(); } }, `Usar ${monthLong(u.latest)}`)) : null,
    h('div', { class: 'iu-list' }, rows),
    u.older.length ? h('p', { class: 'muted small', style: { 'margin-top': '8px' } }, `Histórico guardado: ${u.older.map(monthLong).join(', ')}.`) : null);
}

/** Cotação do dólar: pede para atualizar quando está velha (o app não consegue buscar sozinho). */
function dollarCard(month) {
  const u = svc.usdStatus(month);
  const when = u.at ? new Date(u.at).toLocaleDateString('pt-BR') : 'nunca confirmada';
  if (!u.stale) return h('p', { class: 'muted small', style: { margin: '0 0 6px' } }, `Dólar: R$ ${u.value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })} (atualizado em ${when}). `,
    h('a', { href: 'https://www.google.com/search?q=cota%C3%A7%C3%A3o+d%C3%B3lar+hoje', target: '_blank', rel: 'noopener' }, 'conferir'));
  const input = h('input', { id: 'usdNow', type: 'number', min: 1, step: 0.0001, value: String(u.suggestion?.value ?? u.value), style: { width: '110px' } });
  const save = (v) => { const n = Math.round((Number(v) || 0) * 10000) / 10000; if (!(n > 1 && n < 20)) { toast('Digite a cotação em reais, ex.: 5,42.', true); return; } svc.updateSettings({ usdBrl: n }); toast(`Dólar atualizado: R$ ${n.toLocaleString('pt-BR')}.`); render(); };
  return h('div', { class: 'notice', style: { 'margin-bottom': '12px' } },
    h('b', {}, 'Atualize a cotação do dólar antes de propor o aporte'),
    h('p', { class: 'small', style: { margin: '4px 0 8px' } }, `Está em R$ ${u.value.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} (${when}). Ela converte o internacional e a caixinha. O app não consegue buscar a cotação sozinho (a página do Claude não acessa sites de fora), então confira e confirme aqui.`),
    u.suggestion ? h('p', { class: 'small', style: { margin: '0 0 8px' } }, `A pesquisa do internacional trouxe R$ ${u.suggestion.value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}${u.suggestion.date ? ` (${u.suggestion.date.split('-').reverse().join('/')})` : ''}.`) : null,
    h('div', { class: 'row' }, 'R$', input,
      h('button', { class: 'btn small primary', type: 'button', onclick: () => save(input.value) }, 'Confirmar cotação'),
      h('a', { class: 'btn small', href: 'https://www.google.com/search?q=cota%C3%A7%C3%A3o+d%C3%B3lar+hoje', target: '_blank', rel: 'noopener' }, 'Ver o dólar de hoje no Google')));
}

/** Uma linha curta no aporte: de onde vieram os dados. */
function inUseLine(month) {
  const u = svc.inUse(month);
  const parts = u.types.map(({ type, report: r, tickers, research }) => (r
    ? `${ASSET_TYPES[type].short} ${monthShort(r.month)} (${tickers.length} ativos, lido ${dateTimeBR(r.importedAt)}${research === 'ok' ? '' : ', pesquisa ' + research})`
    : `${ASSET_TYPES[type].short}: sem relatório`));
  return h('p', { class: 'muted small', style: { margin: '0 0 10px' } }, 'Baseado em: ', parts.join(' · '), ' ',
    h('button', { class: 'btn small', type: 'button', onclick: () => setTab('reports') }, 'ver versão em uso'));
}

function reportDetail(r, analyses) {
  const st = reportStats(r);
  const cur = ASSET_TYPES[r.type].currency;
  const an = svc.analysis(r.id);

  const head = h('div', { class: 'card' },
    h('div', { class: 'card-head' },
      h('div', { class: 'stack', style: { gap: '4px' } },
        h('h2', {}, r.title || `Carteira de ${ASSET_TYPES[r.type].label}`),
        h('span', { class: 'muted small' }, [r.provider, monthLong(r.month), r.filename, `importado em ${new Date(r.importedAt).toLocaleDateString('pt-BR')}`].filter(Boolean).join(' · '))),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary small', type: 'button', onclick: () => runAnalysis([r.id]) }, an ? 'Reanalisar com IA' : 'Analisar com IA'),
        h('button', { class: 'btn small', type: 'button', onclick: () => editReport(r) }, 'Corrigir dados'),
        confirmButton('Remover', 'Clique de novo para remover', () => { svc.removeReport(r.id); toast('Relatório removido.'); render(); }))),
    r.summary ? h('p', { class: 'prose' }, r.summary) : null,
    r.macro.length ? h('div', { class: 'chips', style: { 'margin-top': '10px' } }, r.macro.map((m) => h('span', { class: 'chip' }, m))) : null);

  const perf = r.performance.items;
  const kpis = h('div', { class: 'grid kpis' },
    kpi('Ativos', String(st.assets), `${st.buy} comprar · ${st.wait} aguardar${st.sell ? ` · ${st.sell} vender` : ''}`, 'hero'),
    kpi('DY médio', pct(st.dy), 'ponderado pelo peso'),
    kpi('Potencial até o teto', signedPct(st.upside), 'média ponderada'),
    perf.length ? kpi('Desde o início', perf.map((p) => `${p.name.length > 12 ? p.name.slice(0, 12) : p.name} ${p.returnPct > 0 ? '+' : ''}${p.returnPct.toLocaleString('pt-BR')}%`)[0], [perf.slice(1).map((p) => `${p.name} ${p.returnPct > 0 ? '+' : ''}${p.returnPct.toLocaleString('pt-BR')}%`).join(' · '), r.performance.period].filter(Boolean).join(' — ')) : null);

  const changes = r.changes.length ? card('Mudanças do mês', null,
    h('ul', { class: 'alert-list' }, r.changes.map((c) => h('li', { class: /vend|sa[ií]da/i.test(c.action) ? 'vender' : /entr|compr/i.test(c.action) ? 'falta' : '' },
      h('b', {}, c.ticker), c.action ? ` — ${c.action}` : '', c.reason ? h('div', { class: 'muted small' }, c.reason) : null)))) : null;

  const active = r.assets.filter((a) => a.weight > 0).sort((a, b) => b.weight - a.weight);
  const charts = h('div', { class: 'grid two' },
    card('Alocação por ativo', h('span', { class: 'muted small' }, `soma ${pct(st.weightSum, 0)}`),
      bars(active.map((a) => ({ label: a.ticker, value: a.weight, text: pct(a.weight, 2), cls: `fill-${a.rec}`, title: `${a.name} — ${REC_LABEL[a.rec]}` }))),
      h('div', { class: 'legend' }, ['COMPRAR', 'AGUARDAR', 'MANTER'].map((x) => h('span', { class: `fill-${x}` }, h('i'), REC_LABEL[x])))),
    card('Por segmento', null, bars(st.segments.map((s) => ({ label: s.name, value: s.share, text: pct(s.share), cls: `fill-${r.type}` })))));

  const cols = r.type === 'fiis' ? ['Ativo', 'Segmento', 'Peso', 'DY', 'P/VP', 'Preço', 'Teto', 'Potencial', 'Recomendação', 'IA'] : ['Ativo', 'Segmento', 'Peso', 'DY', 'Preço', 'Teto/justo', 'Potencial', 'Recomendação', 'IA'];
  const body = h('tbody');
  for (const a of [...r.assets].sort((x, y) => y.weight - x.weight)) {
    const up = upside(a);
    const ai = analyses[a.ticker];
    const open = state.expanded.has(a.ticker);
    body.append(h('tr', { class: `clickable${a.rec === 'VENDER' ? ' sold' : ''}`, 'aria-expanded': String(open), onclick: () => { open ? state.expanded.delete(a.ticker) : state.expanded.add(a.ticker); render(); } },
      tickerCell(a.ticker, a.name),
      h('td', { class: 'small' }, a.segment || '—'),
      h('td', { class: 'num' }, pct(a.weight, 2)),
      h('td', { class: 'num' }, pct(a.dy, 2)),
      r.type === 'fiis' ? h('td', { class: 'num' }, a.pvp?.toLocaleString('pt-BR') ?? '—') : null,
      h('td', { class: 'num' }, money(a.price, cur)),
      h('td', { class: 'num' }, money(a.ceiling, cur)),
      h('td', { class: `num ${up > 0 ? 'pos' : up < 0 ? 'neg' : ''}` }, signedPct(up)),
      h('td', {}, recBadge(a.rec)),
      h('td', {}, ai ? verdictBadge(ai.verdict) : h('span', { class: 'muted small' }, '—'))));
    if (open) {
      body.append(h('tr', { class: 'detail' }, h('td', { colspan: cols.length },
        h('div', { class: 'stack' },
          h('span', { class: 'small muted' }, [a.strategy ? `Estratégia: ${a.strategy}` : '', a.page ? `lido na página ${a.page} do PDF` : ''].filter(Boolean).join(' · ')),
          h('p', { class: 'prose' }, a.thesis || 'O relatório não traz tese para este ativo.'),
          ai ? h('div', { class: 'stack' }, h('div', { class: 'row' }, h('b', {}, 'Leitura da IA'), verdictBadge(ai.verdict), h('span', { class: 'small muted' }, `sugere ${REC_LABEL[ai.aiRec]}`)), h('p', { class: 'prose' }, ai.summary)) : null))));
    }
  }
  const table = card('Carteira em detalhes', h('span', { class: 'muted small' }, 'clique numa linha para ver a tese'),
    h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, cols.map((c) => h('th', {}, c)))), body)));

  return [head, verifyCard(r), kpis, changes, charts, table].filter(Boolean);
}

/** Conferência da leitura: verificações automáticas + a página original da tabela. */
function verifyCard(r) {
  const checks = checkReport(r);
  const bad = checks.filter((c) => !c.ok).length;
  const ex = r.extraction;
  const pages = state.showPages.has(r.id) ? svc.tablePages(r.id) : [];
  const where = r.tablePages?.length ? `tabela na página ${r.tablePages.join(', ')}` : '';
  return h('div', { class: 'card' },
    h('div', { class: 'card-head' },
      h('h2', {}, bad ? `Conferir a leitura · ${bad} ponto(s) de atenção` : 'Conferir a leitura · tudo certo'),
      ex && !ex.manual ? h('button', { class: 'btn small', type: 'button', onclick: () => { state.showPages.has(r.id) ? state.showPages.delete(r.id) : state.showPages.add(r.id); render(); } }, state.showPages.has(r.id) ? 'Esconder página' : 'Ver página original da tabela') : null),
    h('p', { class: 'muted small', style: { 'margin-bottom': '8px' } }, ex?.manual
      ? `Lido pelo chat (copiar e colar)${where ? ` · ${where}` : ''}${ex.edited ? ' · corrigido à mão' : ''}. Para conferir, compare com o PDF aberto.`
      : ex
      ? `Lido do PDF pelo ${ex.model} em ${ex.seconds} s · ${ex.pagesSent} de ${ex.pagesTotal} páginas enviadas${where ? ` · ${where}` : ''}${ex.edited ? ' · corrigido à mão' : ''}.`
      : 'Importado de um arquivo .json (não veio da leitura de um PDF).'),
    h('ul', { class: 'alert-list' }, checks.map((c) => h('li', { class: c.ok ? 'falta' : 'preco' }, `${c.ok ? '✓' : '!'} ${c.msg}`))),
    pages.length ? h('div', { class: 'page-shots' }, pages.map((pg) => h('figure', {},
      h('img', { src: pg.url ?? `data:${pg.mimeType};base64,${pg.data}`, alt: `Página ${pg.page} do PDF`, loading: 'lazy' }),
      h('figcaption', { class: 'muted small' }, `Página ${pg.page} do PDF original — compare com a tabela abaixo.`)))) : null,
    state.showPages.has(r.id) && !pages.length ? h('p', { class: 'muted small' }, 'A imagem da página não foi guardada (espaço do navegador cheio).') : null,
    bad ? h('p', { class: 'muted small', style: { 'margin-top': '8px' } }, 'Achou diferença? Use "Corrigir dados" no topo para ajustar.') : null);
}

function editReport(r) {
  const raw = {
    provider: r.provider, title: r.title, summary: r.summary, macroHighlights: r.macro, changes: r.changes,
    assets: r.assets.map((a) => ({
      ticker: a.ticker, name: a.name, segment: a.segment, allocationPct: +(a.weight * 100).toFixed(4), strategy: a.strategy,
      dividendYieldPct: a.dy === null ? null : +(a.dy * 100).toFixed(4), price: a.price, ceilingPrice: a.ceiling, pvp: a.pvp, recommendation: a.rec, thesis: a.thesis,
    })),
    performance: r.performance,
  };
  openTextDialog({
    title: `Corrigir ${ASSET_TYPES[r.type].label} · ${monthLong(r.month)}`,
    hint: 'A IA pode errar algum número na leitura do PDF. Ajuste aqui (percentuais em %, ex.: 12 = 12%).',
    value: JSON.stringify(raw, null, 2),
    onSave: (text) => { svc.updateReport(r.id, JSON.parse(text)); toast('Relatório atualizado.'); render(); },
  });
}

// ---------- 2 · Análise IA
/** ids: relatórios a analisar. only: { [id]: tickers } para analisar só alguns (continuar de onde parou). */
async function runAnalysis(ids, only = {}) {
  if (!hasKey()) { toast('Configure a chave da API do Gemini primeiro.', true); setTab('settings'); return; }
  if (state.busy) { toast('Já existe uma análise em andamento.'); return; }
  if (!ids.length) { toast('Selecione ao menos uma carteira.'); return; }
  state.busy = true;
  if (state.tab !== 'analysis') setTab('analysis'); else render();
  const g = gemini();
  try {
    for (const id of ids) {
      const r = svc.report(id);
      const name = ASSET_TYPES[r.type].label;
      const j = job(`${name}: preparando…`);
      let base = '';
      try {
        const res = await svc.analyzeReport(g, id, {
          tickers: only[id],
          onProgress: (done, total, tickers) => { base = tickers.length ? `${name}: pesquisando ${tickers.join(', ')} (${done}/${total})` : `${name}: concluído`; j.update(base, total ? done / total : 1); },
          onStatus: (msg) => j.update(`${base} — ${msg}`),
        });
        const n = Object.keys(res.items).length;
        if (res.fatal) { j.fail(`${name}: ${res.fatal}`); render(); break; }
        if (res.pending.length || res.errors.length) j.fail(`${name}: ${n} analisados, ${res.pending.length} faltando. Detalhes no cartão de ${name}.`);
        else j.done(`${name}: ${n} ativos analisados${res.searched < n ? ` (${n - res.searched} sem pesquisa na web)` : ''}.`);
      } catch (e) {
        j.fail(`${name}: ${e.message}`);
      }
      render();
    }
  } finally {
    state.busy = false;
    render();
  }
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* sem permissão: usa o método antigo */ }
  const ta = h('textarea', { style: { position: 'fixed', opacity: '0' } });
  ta.value = text; document.body.append(ta); ta.select();
  const ok = document.execCommand('copy'); ta.remove();
  return ok;
}

const CHAT_LINKS = [['Abrir Gemini', 'https://gemini.google.com/app'], ['Abrir ChatGPT', 'https://chatgpt.com/']];

/** Uma carteira no modo manual: 1) copiar pedido 2) colar no chat 3) colar a resposta aqui. */
function manualRow(r) {
  const an = svc.analysis(r.id);
  const done = an ? r.assets.filter((a) => an.items[a.ticker]).length : 0;
  const missing = r.assets.length - done;
  const paste = h('textarea', { rows: 4, placeholder: 'Cole aqui a resposta do chat (o bloco JSON inteiro)…', oninput: (e) => { state.manualText[r.id] = e.target.value; } });
  paste.value = state.manualText[r.id] ?? '';
  const copy = async (all) => {
    const { prompt, count } = svc.manualPrompt(r.id, { all });
    toast(await copyText(prompt) ? `Pedido de ${count} ativo(s) copiado. Cole no Gemini ou ChatGPT.` : 'Não consegui copiar — selecione o texto manualmente.', false);
  };
  return h('div', { class: 'manual-row' },
    h('div', { class: 'row' },
      h('b', {}, h('span', { class: `dot type-${r.type}` }), ASSET_TYPES[r.type].label),
      h('span', { class: `badge ${missing ? 'rec-AGUARDAR' : 'rec-COMPRAR'}` }, `${done}/${r.assets.length} analisados`),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn small primary', type: 'button', onclick: () => copy(false) }, missing && done ? `1 · Copiar pedido (${missing} que faltam)` : '1 · Copiar pedido'),
      done ? h('button', { class: 'btn small', type: 'button', onclick: () => copy(true), title: 'Pedir de novo todos os ativos' }, 'Refazer todos') : null,
      CHAT_LINKS.map(([label, href]) => h('a', { class: 'btn small', href, target: '_blank', rel: 'noopener noreferrer' }, label))),
    state.importFlash[r.id] ? h('p', { class: 'notice ok' }, state.importFlash[r.id]) : null,
    paste,
    h('div', { class: 'row' },
      h('button', { class: 'btn small primary', type: 'button', onclick: () => {
        try {
          const res = svc.importManualAnalysis(r.id, paste.value);
          state.manualText[r.id] = '';
          state.importFlash[r.id] = `✓ ${res.count} ativo(s) importados${res.pending.length ? `. Faltam ${res.pending.length}: ${res.pending.join(', ')} — clique em Copiar pedido de novo para pedir só eles.` : ' — todos desta carteira analisados.'} Veja o ranking abaixo.`;
          render();
          document.getElementById('ranking')?.scrollIntoView({ behavior: 'smooth' });
        } catch (e) { toast(e.message, true); }
      } }, '2 · Importar resposta'),
      h('span', { class: 'muted small' }, 'Se o chat cortar a resposta, importe o que veio e copie o pedido de novo: ele pede só os que faltam.')));
}

/** Ranking do mês: nota 0-100 por ativo, em 4 grupos. */
function rankingCard() {
  const ranking = svc.ranking(state.month);
  const cls = { oportunidade: 'falta', potencial: '', aguardar: 'preco', risco: 'vender' };
  return h('div', { class: 'card', id: 'ranking' },
    h('div', { class: 'card-head' }, h('h2', {}, `Ranking de ${monthLong(state.month)}`),
      h('span', { class: 'muted small' }, 'nota 0-100 = recomendação do relatório + pesquisa da IA + margem até o teto + DY')),
    h('div', { class: 'rank-groups' }, Object.entries(GROUPS).map(([g, info]) => {
      const items = ranking.filter((r) => r.group === g);
      return h('section', { class: `rank-group ${g}` },
        h('h3', {}, `${info.label} (${items.length})`), h('p', { class: 'muted small' }, info.hint),
        items.length ? h('ul', { class: 'alert-list' }, items.map((r) => rankItem(r, cls[g]))) : h('p', { class: 'muted small' }, '—'));
    })),
    h('p', { class: 'muted small', style: { 'margin-top': '8px' } }, 'Toque num ativo para ver a conta da nota, o motivo completo da IA e os riscos.'));
}

/** Primeira frase (ou ~170 caracteres) do resumo da pesquisa: o "porquê" em uma linha. */
const firstSentence = (t = '') => { const m = t.match(/^.{20,200}?[.!?](\s|$)/); return (m ? m[0] : t.slice(0, 170) + (t.length > 170 ? '…' : '')).trim(); };

function rankItem(r, cls) {
  const key = `rk:${r.ticker}`;
  const open = state.expanded.has(key);
  const an = r.an;
  const disagree = an && (an.verdict === 'DISCORDA' || an.verdict === 'PARCIAL' || (an.aiRec && an.aiRec !== r.rec));
  const toggle = () => { open ? state.expanded.delete(key) : state.expanded.add(key); render(); };
  return h('li', { class: `${cls} clickable`, role: 'button', tabindex: 0, 'aria-expanded': String(open), onclick: toggle, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } } },
    h('div', { class: 'row' }, h('b', {}, r.ticker), h('span', { class: `dot type-${r.type}` }), h('span', { class: 'spacer' }), h('span', { class: 'score' }, String(r.score))),
    h('div', { class: 'small' }, 'Relatório ', recBadge(r.rec), an?.aiRec ? [' → IA ', recBadge(an.aiRec)] : null, an?.verdict ? [' ', verdictBadge(an.verdict)] : null),
    disagree && an.summary ? h('div', { class: 'small', style: { 'margin-top': '4px' } }, h('b', {}, an.verdict === 'DISCORDA' ? 'Por que a IA discorda: ' : 'Ressalva da IA: '), open ? an.summary : firstSentence(an.summary))
      : h('div', { class: 'muted small' }, r.parts.filter((p) => Math.abs(p.pts) >= 3).sort((a, b) => Math.abs(b.pts) - Math.abs(a.pts)).slice(0, 3).map((p) => p.why).join(' · ')),
    open ? h('div', { class: 'stack small', style: { gap: '4px', 'margin-top': '6px' } },
      !disagree && an?.summary ? h('p', {}, an.summary) : null,
      an?.risks?.length ? h('div', {}, h('b', {}, 'Riscos: '), an.risks.join(' · ')) : null,
      h('div', { class: 'muted' }, h('b', {}, `Conta da nota (base 45 → ${r.score}): `), r.parts.map((p) => `${p.pts > 0 ? '+' : ''}${p.pts} ${p.why}`).join(' · '))) : null);
}

function renderAnalysis() {
  if (!state.month) return emptyState();
  const reports = svc.reportsFor(state.month);
  const selected = reports.filter((r) => !state.anSkip.has(r.id)).map((r) => r.id);
  const calls = reports.reduce((s, r) => s + Math.ceil(r.assets.length / 5), 0);

  const mode = EMBEDDED && !claudeAI ? 'manual' : svc.settings().analysisMode ?? 'manual';
  const modeSwitch = h('div', { class: 'row' },
    [['manual', 'Copiar e colar (grátis, com pesquisa)'], ['api', EMBEDDED ? 'Automático pelo Claude (sem pesquisa web)' : 'Automático pela API']].map(([k, label]) => h('button', {
      class: `btn small${mode === k ? ' primary' : ''}`, type: 'button', onclick: () => { svc.updateSettings({ analysisMode: k }); render(); },
    }, label)));

  const apiControls = [
    h('p', { class: 'muted small', style: { 'margin-bottom': '12px' } },
      EMBEDDED
        ? 'O Claude deste painel analisa cada ativo com o que já sabe, sem pesquisar na web (as respostas saem marcadas "sem pesquisa web"). Para notícias e resultados atuais, use o copiar e colar com o Gemini ou ChatGPT do site.'
        : 'O app chama a API do Gemini direto. A pesquisa na web pela API exige faturamento ativo no Google AI Studio; sem ele, a análise sai só com o conhecimento do modelo (marcada "sem pesquisa web").'),
    h('div', { class: 'row' },
      reports.map((r) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !state.anSkip.has(r.id), onchange: (e) => { e.target.checked ? state.anSkip.delete(r.id) : state.anSkip.add(r.id); render(); } }),
        `${ASSET_TYPES[r.type].label} (${r.assets.length})`)),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn primary', type: 'button', disabled: state.busy || !reports.length, onclick: () => runAnalysis(selected) }, state.busy ? 'Analisando…' : 'Analisar selecionadas')),
    h('p', { class: 'muted small', style: { 'margin-top': '8px' } }, `Cerca de ${calls} chamadas à API (5 ativos por chamada), uma por vez.`),
    hasKey() || EMBEDDED ? null : h('p', { class: 'notice', style: { 'margin-top': '8px' } }, 'Configure a chave da API do Gemini em Configurações.'),
  ];

  const manualControls = [
    h('p', { class: 'muted small', style: { 'margin-bottom': '12px' } },
      'O Gemini e o ChatGPT do site (gratuitos) pesquisam na web. O app monta o pedido de cada carteira; você cola lá, copia a resposta e cola aqui. ',
      'Dica: abra uma conversa nova para cada carteira.'),
    h('div', { class: 'stack' }, reports.map((r) => manualRow(r))),
  ];

  const controls = card('Revisar as recomendações com IA', EMBEDDED && !claudeAI ? null : modeSwitch, mode === 'api' ? apiControls : manualControls);

  const filter = h('div', { class: 'row' }, h('span', { class: 'muted small' }, 'Mostrar:'),
    [['all', 'Todos'], ['DISCORDA', 'Discorda'], ['PARCIAL', 'Em parte'], ['CONCORDA', 'Concorda']].map(([k, label]) => h('button', {
      class: `btn small${state.anFilter === k ? ' primary' : ''}`, type: 'button', onclick: () => { state.anFilter = k; render(); },
    }, label)));

  const sections = reports.map((r) => {
    const an = svc.analysis(r.id);
    if (!an) return card(ASSET_TYPES[r.type].label, null, h('p', { class: 'muted' }, 'Ainda não analisada.'));
    const items = r.assets.map((a) => ({ a, ai: an.items[a.ticker] })).filter((x) => x.ai);
    const counts = Object.fromEntries(Object.keys(VERDICTS).map((v) => [v, items.filter((x) => x.ai.verdict === v).length]));
    const shown = items.filter((x) => state.anFilter === 'all' || x.ai.verdict === state.anFilter);
    return h('div', { class: 'card' },
      h('div', { class: 'card-head' },
        h('h2', {}, h('span', { class: `dot type-${r.type}` }), ASSET_TYPES[r.type].label),
        h('span', { class: 'muted small' }, `${new Date(an.at).toLocaleString('pt-BR')} · ${an.model} · `,
          `${counts.CONCORDA} concorda · ${counts.PARCIAL} em parte · ${counts.DISCORDA} discorda`)),
      an.pending?.length || an.errors?.length ? h('div', { class: 'notice', style: { 'margin-bottom': '12px' } },
        an.pending?.length ? h('div', { class: 'row' }, h('b', {}, `Faltam ${an.pending.length} ativo(s): ${an.pending.join(', ')}`), h('span', { class: 'spacer' }),
          h('button', { class: 'btn small primary', type: 'button', disabled: state.busy, onclick: () => runAnalysis([r.id], { [r.id]: an.pending }) }, 'Continuar de onde parou')) : null,
        an.errors?.length ? h('details', { open: !items.length }, h('summary', { class: 'small' }, `${an.errors.length} problema(s) na última execução`), h('ul', { class: 'small' }, an.errors.map((e) => h('li', {}, e)))) : null) : null,
      an.overview ? h('p', { class: 'prose', style: { 'margin-bottom': '12px' } }, an.overview) : null,
      h('div', { class: 'an-grid' }, shown.map(({ a, ai }) => analysisCard(a, ai, r))),
      shown.length ? null : h('p', { class: 'muted small' }, 'Nenhum ativo neste filtro.'));
  });

  const analyzed = reports.some((r) => svc.analysis(r.id));
  return [controls,
    analyzed ? rankingCard() : null,
    analyzed ? aiReviewCard('ranking', { title: 'Parecer do mês', intro: 'A IA lê o ranking e as pesquisas e escreve a conclusão: melhores oportunidades, potenciais, riscos e o momento de cada classe.' }) : null,
    analyzed ? h('h2', { style: { 'margin-top': '8px' } }, 'Análise de cada ativo') : null,
    analyzed ? filter : null, ...sections];
}

function analysisCard(a, ai, r) {
  const cur = ASSET_TYPES[r.type].currency;
  const list = (title, items, fn = (x) => h('li', {}, x)) => (items.length ? h('div', { class: 'stack', style: { gap: '4px' } }, h('h4', {}, title), h('ul', {}, items.map(fn))) : null);
  return h('article', { class: `an-card ${ai.verdict}` },
    h('div', { class: 'row' }, h('b', {}, a.ticker), h('span', { class: 'muted small' }, a.name), h('span', { class: 'spacer' }), verdictBadge(ai.verdict)),
    h('div', { class: 'row small' }, 'Relatório:', recBadge(a.rec), '→ IA:', recBadge(ai.aiRec),
      ai.price ? h('span', { class: 'muted' }, `preço ${money(ai.price, cur)}${a.ceiling ? ` · teto ${money(a.ceiling, cur)}` : ''}`) : null,
      h('span', { class: 'muted' }, `confiança ${ai.confidence}`),
      ai.searched === false ? h('span', { class: 'badge rec-AGUARDAR', title: 'O modelo respondeu sem consultar o Google — pode estar desatualizado' }, 'sem pesquisa web') : null,
      ai.manual ? h('span', { class: 'badge rec-MANTER', title: 'Resposta colada de um chat com pesquisa na web' }, 'via chat') : null),
    ai.summary ? h('p', { class: 'prose' }, ai.verdict === 'DISCORDA' ? h('b', {}, 'Por que discorda: ') : ai.verdict === 'PARCIAL' ? h('b', {}, 'Onde discorda: ') : null, ai.summary) : null,
    list('Fundamentos', ai.fundamentals),
    list('Notícias', ai.news, (n) => h('li', { class: `imp-${n.impact}` }, n.title, n.date ? h('span', { class: 'muted small' }, ` (${n.date})`) : null)),
    list('Riscos', ai.risks),
    sourceLinks(ai.sources));
}

// ---------- 3 · Minha carteira
function renderMine() {
  const month = state.month;
  const cmp = month ? svc.compare(month) : svc.compare('0000-00');
  const settings = svc.settings();

  const addForm = h('form', { class: 'form-grid', onsubmit: (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      svc.upsertHolding({ ticker: f.get('ticker'), qty: f.get('qty'), avgPrice: f.get('avgPrice'), price: f.get('price'), type: f.get('type') || undefined });
      render();
    } catch (err) { toast(err.message, true); }
  } },
  h('label', { class: 'field' }, 'Ativo', h('input', { name: 'ticker', type: 'text', placeholder: 'ITUB3, HGLG11, VOO', required: true, autocomplete: 'off' })),
  h('label', { class: 'field' }, 'Classe', h('select', { name: 'type' }, h('option', { value: '' }, 'Detectar'), TYPE_IDS.map((t) => h('option', { value: t }, ASSET_TYPES[t].short)))),
  h('label', { class: 'field' }, 'Quantidade', h('input', { name: 'qty', type: 'text', inputmode: 'decimal', required: true })),
  h('label', { class: 'field' }, 'Preço médio', h('input', { name: 'avgPrice', type: 'text', inputmode: 'decimal', placeholder: 'opcional' })),
  h('label', { class: 'field' }, 'Preço atual', h('input', { name: 'price', type: 'text', inputmode: 'decimal', placeholder: 'do relatório/IA' })),
  h('button', { class: 'btn primary', type: 'submit' }, 'Adicionar'));

  // Filtro por classe: Todas · Ações · FIIs · Internacional.
  const sel = TYPE_IDS.includes(state.mineClass) ? state.mineClass : 'all';
  const inSel = (t) => sel === 'all' || t === sel;
  const selClass = sel === 'all' ? null : cmp.classes.find((c) => c.type === sel);
  const base = selClass ? selClass.value : cmp.total;
  const rows = [...cmp.rows].filter((r) => inSel(r.type)).sort((a, b) => TYPE_IDS.indexOf(a.type) - TYPE_IDS.indexOf(b.type) || b.value - a.value);
  const filterBar = h('div', { class: 'row' },
    [['all', `Todas (${cmp.rows.length})`], ...TYPE_IDS.map((t) => [t, `${ASSET_TYPES[t].short} (${cmp.rows.filter((r) => r.type === t).length})`])].map(([k, label]) => h('button', {
      class: `btn${sel === k ? ' primary' : ''}`, type: 'button', onclick: () => { state.mineClass = k; render(); },
    }, k === 'all' ? label : [h('span', { class: `dot type-${k}` }), label])));
  const universe = new Map(svc.reportsFor(month ?? '').flatMap((r) => r.assets.map((a) => [a.ticker, a])));
  const analyses = month ? svc.analysesFor(month) : {};
  const edit = (hd, field) => (e) => { try { svc.upsertHolding({ ...hd, [field]: e.target.value }); render(); } catch (err) { toast(err.message, true); render(); } };

  const table = rows.length ? h('div', { class: 'table-wrap' }, h('table', {},
    h('thead', {}, h('tr', {}, ['Ativo', 'Classe', 'Segmento', 'Qtd', 'Preço médio', 'Preço atual', 'Valor (R$)', selClass ? `% em ${ASSET_TYPES[sel].short}` : '% total', 'Relatório', ''].map((c) => h('th', {}, c)))),
    h('tbody', {}, rows.map((r) => {
      const rec = universe.get(r.ticker);
      return h('tr', {},
        h('td', { class: 'tk' }, r.ticker, r.frozen ? h('small', { title: rec ? 'Voltou ao relatório: vale normalmente neste mês' : 'Antigo, fora do relatório: mantido, sem aporte' }, rec ? '↺ voltou ao relatório' : '❄ congelado') : null),
        h('td', {}, h('select', { onchange: edit(r, 'type'), 'aria-label': 'Classe' }, TYPE_IDS.map((t) => h('option', { value: t, selected: r.type === t }, ASSET_TYPES[t].short)))),
        h('td', {}, rec?.segment
          ? h('span', { class: 'small', title: 'segmento do relatório do mês' }, rec.segment)
          : h('input', { type: 'text', list: `seg-${r.type}`, value: r.segment ?? '', placeholder: 'informe', onchange: edit(r, 'segment'), 'aria-label': 'Segmento', style: { 'min-width': '110px' } })),
        h('td', {}, h('input', { type: 'text', inputmode: 'decimal', value: String(r.qty), onchange: edit(r, 'qty'), 'aria-label': 'Quantidade' })),
        h('td', {}, h('input', { type: 'text', inputmode: 'decimal', value: r.avgPrice ?? '', onchange: edit(r, 'avgPrice'), 'aria-label': 'Preço médio' })),
        h('td', {}, h('input', { type: 'text', inputmode: 'decimal', value: r.price ?? '', placeholder: r.priceUsed ? String(r.priceUsed) : 'informe', onchange: edit(r, 'price'), 'aria-label': 'Preço atual' })),
        h('td', { class: 'num' }, brl(r.value)),
        h('td', { class: 'num' }, pct(base ? r.value / base : 0)),
        h('td', {}, rec ? recBadge(rec.rec) : h('span', { class: 'muted small' }, 'fora'), ' ', analyses[r.ticker] ? verdictBadge(analyses[r.ticker].verdict) : null),
        h('td', { style: { 'white-space': 'nowrap' } },
          h('button', { class: `btn small${r.frozen ? ' primary' : ' ghost'}`, type: 'button', title: r.frozen ? 'Descongelar' : 'Congelar: posição antiga, fora do relatório. Fica na carteira sem aporte; se voltar ao relatório, volta a valer sozinho', onclick: () => { svc.setFrozen(r.ticker, !r.frozen); toast(r.frozen ? `${r.ticker} descongelado.` : `${r.ticker} congelado: fica na carteira sem aporte enquanto estiver fora do relatório.`); render(); } }, r.frozen ? '❄ congelado' : '❄'),
          h('button', { class: 'btn ghost small', type: 'button', title: 'Remover', onclick: () => { svc.removeHolding(r.id); render(); } }, '✕')));
    })),
    h('tfoot', {}, h('tr', {}, h('td', { colspan: 6 }, selClass ? `Total em ${ASSET_TYPES[sel].label}` : 'Total'), h('td', { class: 'num' }, brl(base)), h('td', { colspan: 3 }))))) : h('p', { class: 'muted' }, cmp.rows.length ? 'Nenhuma posição nesta classe.' : 'Nenhuma posição ainda. Adicione acima ou cole a lista da sua corretora.');

  const segLists = TYPE_IDS.map((t) => h('datalist', { id: `seg-${t}` }, [...new Set(svc.reportsFor(month ?? '').filter((r) => r.type === t).flatMap((r) => r.assets.map((a) => a.segment)).filter(Boolean))].map((sg) => h('option', { value: sg }))));
  const holdingsCard = card('Minhas posições', h('div', { class: 'row' },
    h('button', { class: 'btn small', type: 'button', onclick: pasteHoldings }, 'Colar lista'),
    rows.length ? confirmButton('Limpar', 'Clique de novo para apagar tudo', () => { svc.importHoldingsText('', { replace: true }); render(); }) : null),
  addForm, h('div', { style: { 'margin-top': '14px' } }, table), segLists,
  h('p', { class: 'muted small', style: { 'margin-top': '8px' } }, `Preço atual em branco = usa o preço da análise da IA ou do relatório. Internacional em US$, convertido a ${brl(settings.usdBrl)} (ajuste no Aporte).`));

  if (!cmp.rows.length) return [holdingsCard];

  const classCard = card('Distribuição por classe', h('span', { class: 'muted small' }, 'traço = alvo'),
    h('div', { class: 'stacked', style: { 'margin-bottom': '14px' } }, cmp.classes.filter((c) => c.value > 0).map((c) => h('span', { class: `fill-${c.type}`, style: { width: `${c.pct * 100}%` }, title: `${c.label}: ${pct(c.pct)}` }))),
    bars(cmp.classes.map((c) => ({ label: ASSET_TYPES[c.type].short, value: c.pct, target: c.target, cls: `fill-${c.type}`, text: `${pct(c.pct)} · ${brl(c.value, 0)}` })), { max: 1 }));

  const alertsCard = card('O que chama atenção', h('span', { class: 'muted small' }, month ? `vs. carteiras de ${monthShort(month)}` : ''),
    (() => { const al = cmp.alerts.filter((a) => sel === 'all' || (a.ticker ? (cmp.rows.find((r) => r.ticker === a.ticker)?.type ?? svc.reportsFor(month ?? '').find((rp) => rp.assets.some((x) => x.ticker === a.ticker))?.type) === sel : a.message.startsWith(ASSET_TYPES[sel].short))); return al.length ? h('ul', { class: 'alert-list' }, al.map((a) => h('li', { class: a.kind }, a.message))) : h('p', { class: 'muted' }, 'Tudo alinhado com as carteiras recomendadas.'); })());

  const perClass = cmp.classes.filter((c) => c.hasReport && inSel(c.type)).map((c) => card(`${c.label}: sua carteira × recomendada`, h('span', { class: 'muted small' }, `${brl(c.value, 0)} na classe`),
    h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Ativo', 'Recomendação', 'Peso alvo', 'Seu peso', 'Diferença', 'Seu valor'].map((x) => h('th', {}, x)))),
      h('tbody', {},
        c.assets.filter((a) => a.targetWeight > 0 || a.owned).sort((x, y) => y.targetWeight - x.targetWeight).map((a) => h('tr', { class: a.rec === 'VENDER' ? 'sold' : '' },
          tickerCell(a.ticker, a.name),
          h('td', {}, recBadge(a.rec), ' ', verdictBadge(a.verdict)),
          h('td', { class: 'num' }, pct(a.targetWeight)),
          h('td', { class: 'num' }, pct(a.myWeight)),
          h('td', { class: `num ${a.gap > 0.005 ? 'pos' : a.gap < -0.005 ? 'neg' : ''}` }, a.gap > 0.005 ? `faltam ${pct(a.gap)}` : a.gap < -0.005 ? `sobram ${pct(-a.gap)}` : 'ok'),
          h('td', { class: 'num' }, a.myValue ? brl(a.myValue, 0) : '—'))),
        c.outside.map((o) => h('tr', {}, h('td', { class: 'tk' }, o.ticker, h('small', {}, 'fora da recomendada deste mês')), h('td', {}, '—'), h('td', { class: 'num' }, '0%'), h('td', { class: 'num' }, pct(c.value ? o.value / c.value : 0)), h('td', { class: 'num muted' }, 'mantido, sem aporte'), h('td', { class: 'num' }, brl(o.value, 0)))))))));

  // Onde e quanto está o patrimônio: total, aportado, resultado, por classe e por ativo.
  const costRows = rows.filter((r) => r.cost !== null);
  const cost = costRows.reduce((a, r) => a + r.cost, 0);
  const valueWithCost = costRows.reduce((a, r) => a + r.value, 0);
  const result = valueWithCost - cost;
  const kpis = h('div', { class: 'grid kpis' },
    selClass
      ? kpi(ASSET_TYPES[sel].label, brl(selClass.value), `${rows.length} ativos · ${pct(selClass.pct)} do patrimônio (alvo ${pct(selClass.target, 0)})`, 'hero')
      : kpi('Patrimônio investido', brl(cmp.total), `${cmp.rows.length} ativos · valor atual`, 'hero'),
    kpi('Total aportado', cost ? brl(cost) : '—', costRows.length < rows.length ? `${rows.length - costRows.length} sem preço médio` : 'soma do preço médio × cotas'),
    kpi('Resultado', cost ? `${result >= 0 ? '+' : ''}${brl(result)}` : '—', cost ? signedPct(result / cost) : 'informe o preço médio', ''),
    ...(selClass ? [] : cmp.classes.filter((c) => c.value > 0).map((c) => kpi(ASSET_TYPES[c.type].label, brl(c.value), `${pct(c.pct)} do patrimônio`))));
  const byAsset = card(selClass ? `Seus ${ASSET_TYPES[sel].short}: onde está cada real` : 'Onde está cada real', h('span', { class: 'muted small' }, `${brl(base)} no total`),
    bars([...rows].filter((r) => r.value > 0).sort((a, b) => b.value - a.value).map((r) => ({
      label: r.ticker, value: r.value / (base || 1), cls: `fill-${r.type}`,
      text: `${brl(r.value, 0)} · ${pct(base ? r.value / base : 0)}${selClass ? ` (${pct(cmp.total ? r.value / cmp.total : 0)} do total)` : ''}`,
      title: `${ASSET_TYPES[r.type].short}${r.cost ? ` · aportado ${brl(r.cost)}` : ''}`,
    }))),
    h('div', { class: 'legend' }, TYPE_IDS.map((t) => h('span', { class: `fill-${t}` }, h('i'), ASSET_TYPES[t].short))));

  // Segmentos dentro de cada classe: você × recomendado (traço = peso recomendado do segmento).
  const segmentCard = card(selClass ? `Segmentos em ${ASSET_TYPES[sel].label}` : 'Segmentos por classe', h('span', { class: 'muted small' }, 'barra = você · traço = recomendado'),
    h('div', { class: selClass ? 'stack' : 'grid three' }, TYPE_IDS.filter(inSel).map((t) => {
      const mine = cmp.rows.filter((r) => r.type === t);
      const tot = mine.reduce((a, r) => a + r.value, 0);
      const rep = svc.reportsFor(month ?? '').find((r) => r.type === t);
      const rw = new Map();
      if (rep) { const act = rep.assets.filter((a) => a.weight > 0); const sw = act.reduce((a, x) => a + x.weight, 0) || 1; for (const a of act) rw.set(a.segment || 'Outros', (rw.get(a.segment || 'Outros') ?? 0) + a.weight / sw); }
      const segs = new Map();
      for (const r of mine) segs.set(r.segment || 'Outros', (segs.get(r.segment || 'Outros') ?? 0) + r.value);
      const names = [...new Set([...segs.keys(), ...rw.keys()])].sort((a, b) => (segs.get(b) ?? 0) - (segs.get(a) ?? 0) || (rw.get(b) ?? 0) - (rw.get(a) ?? 0));
      return h('section', { class: 'stack', style: { gap: '6px', 'min-width': '0' } },
        selClass ? null : h('h3', {}, h('span', { class: `dot type-${t}` }), `${ASSET_TYPES[t].short} · ${brl(tot, 0)}`),
        names.length ? bars(names.map((n) => ({
          label: n, value: tot ? (segs.get(n) ?? 0) / tot : 0, target: rw.get(n) ?? 0, cls: `fill-${t}`,
          text: `${pct(tot ? (segs.get(n) ?? 0) / tot : 0, 0)}${rw.has(n) ? ` / ${pct(rw.get(n), 0)}` : ''}`,
          title: `${n}: ${mine.filter((r) => (r.segment || 'Outros') === n).map((r) => r.ticker).join(', ') || 'nenhum ativo seu'}`,
        })), { max: 1 }) : h('p', { class: 'muted small' }, 'sem ativos'));
    })),
    h('p', { class: 'muted small', style: { 'margin-top': '8px' } }, 'Passe o mouse num segmento para ver quais ativos seus estão nele. O aporte prioriza os segmentos abaixo do traço.'));

  return [filterBar, kpis, h('div', { class: 'grid two' }, byAsset, classCard), segmentCard, diagnosisCard(cmp, sel),
    aiReviewCard('portfolio', { title: 'Análise da carteira pela IA', intro: 'A IA cruza a sua carteira com o ranking e as pesquisas do mês: concentração, pontos fortes, posições em risco, o que falta e as prioridades dos próximos aportes.' }),
    balanceCard(cmp), aportesHistoryCard(), holdingsCard, alertsCard, ...perClass];
}

/** Diagnóstico: cada posição cruzada com o ranking do mês. */
function diagnosisCard(cmp, sel = 'all') {
  const ranking = state.month ? svc.ranking(state.month) : [];
  const byTicker = new Map(ranking.map((r) => [r.ticker, r]));
  const rows = [...cmp.rows].filter((r) => sel === 'all' || r.type === sel).sort((a, b) => b.value - a.value).map((r) => {
    const rk = byTicker.get(r.ticker);
    const share = cmp.total ? r.value / cmp.total : 0;
    const cls = cmp.classes.find((c) => c.type === r.type);
    const flags = [];
    if (share > 0.2) flags.push(`concentração: ${pct(share)} do patrimônio num ativo só`);
    else if (cls?.value && r.value / cls.value > 0.4) flags.push(`pesado na classe: ${pct(r.value / cls.value)} de ${ASSET_TYPES[r.type].short}`);
    if (rk?.upside !== null && rk?.upside < 0) flags.push('preço acima do teto');
    if (!rk && !r.frozen) flags.push('fora das recomendadas do mês: mantido, sem aporte novo');
    if (r.frozen) flags.unshift(rk ? 'voltou ao relatório: saiu do congelado neste mês' : 'congelado: antigo, fora do relatório, mantido sem aporte');
    const status = r.frozen && !rk ? { label: 'Congelado', cls: 'MANTER' } : !rk ? { label: 'Fora', cls: 'MANTER' } : rk.group === 'risco' ? { label: 'Em risco', cls: 'VENDER' } : rk.group === 'aguardar' ? { label: 'Aguardar', cls: 'AGUARDAR' } : { label: rk.group === 'oportunidade' ? 'Forte' : 'Bom', cls: 'COMPRAR' };
    return { r, rk, share, flags, status };
  });
  const risky = rows.filter((x) => x.status.label === 'Em risco');
  return card('Diagnóstico da carteira', h('span', { class: 'muted small' }, `${rows.length} posições · ${risky.length} em risco`),
    h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Ativo', 'Situação', 'Nota', '% do patrimônio', 'Resultado', 'O que observar'].map((x) => h('th', {}, x)))),
      h('tbody', {}, rows.map(({ r, rk, share, flags, status }) => h('tr', {},
        h('td', { class: 'tk' }, r.ticker, h('small', {}, ASSET_TYPES[r.type].short)),
        h('td', {}, h('span', { class: `badge rec-${status.cls}` }, status.label)),
        h('td', { class: 'num' }, rk ? String(rk.score) : '—'),
        h('td', { class: 'num' }, pct(share)),
        h('td', { class: `num ${r.cost ? (r.value >= r.cost ? 'pos' : 'neg') : ''}` }, r.cost ? signedPct(r.value / r.cost - 1) : '—'),
        h('td', { class: 'small', style: { 'white-space': 'normal', 'min-width': '240px' } },
          flags.length ? h('div', {}, flags.join(' · ')) : null,
          rk?.an?.summary ? h('div', { class: 'muted' }, rk.an.summary.slice(0, 200) + (rk.an.summary.length > 200 ? '…' : '')) : null)))))),
    h('p', { class: 'muted small', style: { 'margin-top': '8px' } }, '"Em risco" não quer dizer vender já: significa não aportar mais e acompanhar. A decisão de vender considera IR e o motivo da tese ter mudado.'));
}

/** Balanço mensal: foto do patrimônio de cada mês, para ver a evolução. */
function balanceCard(cmp) {
  const snaps = svc.snapshots();
  const month = state.month ?? new Date().toISOString().slice(0, 7);
  const saved = snaps.find((x) => x.month === month);
  return card('Balanço mensal', h('button', { class: 'btn small primary', type: 'button', onclick: () => { svc.saveSnapshot(month); toast(`Balanço de ${monthLong(month)} salvo.`); render(); } },
    saved ? `Atualizar balanço de ${monthLong(month)}` : `Salvar balanço de ${monthLong(month)}`),
  h('p', { class: 'muted small', style: { 'margin-bottom': '10px' } }, 'Salve uma vez por mês (de preferência depois do aporte). O histórico mostra como o patrimônio e a divisão por classe evoluem.'),
  snaps.length ? h('div', { class: 'table-wrap' }, h('table', {},
    h('thead', {}, h('tr', {}, ['Mês', 'Patrimônio', 'Variação', 'Aportado', 'Resultado', 'Ações', 'FIIs', 'Internac.', ''].map((x) => h('th', {}, x)))),
    h('tbody', {}, snaps.map((sn, i) => {
      const prev = snaps[i + 1];
      const res = sn.total - sn.cost;
      const share = (t) => (sn.total ? `${pct((sn.byClass[t] ?? 0) / sn.total, 0)}` : '—');
      return h('tr', {},
        h('td', {}, monthLong(sn.month)),
        h('td', { class: 'num' }, brl(sn.total)),
        h('td', { class: `num ${prev ? (sn.total >= prev.total ? 'pos' : 'neg') : ''}` }, prev ? `${sn.total >= prev.total ? '+' : ''}${brl(sn.total - prev.total, 0)}` : '—'),
        h('td', { class: 'num' }, sn.cost ? brl(sn.cost) : '—'),
        h('td', { class: `num ${res >= 0 ? 'pos' : 'neg'}` }, sn.cost ? `${res >= 0 ? '+' : ''}${brl(res, 0)} (${signedPct(res / sn.cost)})` : '—'),
        h('td', { class: 'num' }, share('acoes')), h('td', { class: 'num' }, share('fiis')), h('td', { class: 'num' }, share('internacional')),
        h('td', {}, confirmButton('✕', 'Apagar?', () => { svc.removeSnapshot(sn.month); render(); })));
    })))) : h('p', { class: 'muted' }, `Nenhum balanço salvo ainda. Patrimônio de hoje: ${brl(cmp.total)}.`));
}

function pasteHoldings() {
  openTextDialog({
    title: 'Colar posições',
    hint: 'Uma posição por linha: TICKER QUANTIDADE [PREÇO MÉDIO] [PREÇO ATUAL]. Aceita tab (copiado de planilha), ponto e vírgula ou espaços. Ex.: "ITUB3 100 32,50".',
    value: '',
    replaceOption: true,
    onSave: (text, replace) => {
      const r = svc.importHoldingsText(text, { replace });
      toast(`${r.count} posições importadas${r.errors.length ? ` · ${r.errors.join('; ')}` : ''}.`, Boolean(r.errors.length));
      render();
    },
  });
}

// ---------- 4 · Aporte
function renderAporte() {
  if (!state.month) return emptyState();
  const s = svc.settings();
  const aporte = Number(s.aporteAmount ?? 500) || 0;
  const plan = svc.plan(state.month, aporte);
  const planKey = JSON.stringify([state.month, aporte, s, plan.lines.map((l) => [l.ticker, l.qty])]);
  if (state.review && state.review.key !== planKey) state.review = null;

  const setTarget = (t) => (e) => { svc.updateSettings({ targets: { [t]: Math.max(0, Number(e.target.value) || 0) / 100 } }); render(); };
  const sumTargets = TYPE_IDS.reduce((acc, t) => acc + (s.targets[t] ?? 0), 0);
  // Perfis de alocação para escolher na hora; "como está hoje" mantém a divisão atual.
  const cmpNow = svc.compare(state.month);
  const nowTargets = cmpNow.total ? Object.fromEntries(TYPE_IDS.map((t) => [t, Math.round((cmpNow.classes.find((c) => c.type === t).pct) * 100) / 100])) : null;
  const PRESETS = [
    nowTargets ? ['Manter como está hoje', nowTargets] : null,
    ['Carteira em construção', { acoes: 0.35, fiis: 0.4, internacional: 0.25 }],
    ['Equilibrada', { acoes: 0.4, fiis: 0.3, internacional: 0.3 }],
    ['Mais Brasil', { acoes: 0.5, fiis: 0.3, internacional: 0.2 }],
    ['Mais renda (FIIs)', { acoes: 0.35, fiis: 0.45, internacional: 0.2 }],
    ['Mais exterior', { acoes: 0.35, fiis: 0.25, internacional: 0.4 }],
  ].filter(Boolean);
  const same = (a, b) => TYPE_IDS.every((t) => Math.abs((a[t] ?? 0) - (b[t] ?? 0)) < 0.005);
  const upd = (patch) => { svc.updateSettings(patch); render(); };
  const numInput = (value, onchange, attrs = {}) => h('input', { type: 'number', class: 'rule-num', value: String(value), onchange, ...attrs });
  const locked = Boolean(s.goalLock?.on);
  const buildForm = () => h('div', { class: 'rules-body' },
    lockBar(s),
    h('fieldset', { class: 'lockable', disabled: locked || null }, ruleSection('Divisão entre as classes', locked ? 'Travada. Para mudar, toque em "Destravar para editar" acima.' : 'Quanto da carteira você quer em cada classe.',
      chips(PRESETS.map(([label, tg]) => ({ label, sub: TYPE_IDS.map((t) => Math.round(tg[t] * 100)).join('/'), active: same(s.targets, tg), onclick: () => upd({ targets: tg }) }))),
      h('div', { class: 'rule-fields' }, TYPE_IDS.map((t) => h('label', { class: 'field' }, ASSET_TYPES[t].short,
        h('span', { class: 'suffix' }, numInput(Math.round((s.targets[t] ?? 0) * 100), setTarget(t), { min: 0, max: 100, step: 5 }), '%')))),
      Math.abs(sumTargets - 1) > 0.001 ? h('p', { class: 'muted small' }, `Os alvos somam ${Math.round(sumTargets * 100)}%; o app ajusta para 100%.`) : null)),
    ruleSection('Dólar e exterior', `O dólar na corretora compra direto. O resto do internacional junta na caixinha até passar do envio mínimo (US$ ${num(s.minRemitUSD ?? 50)}).`,
      h('div', { class: 'rule-fields' },
        h('label', { class: 'field' }, 'Cotação (R$)', numInput(s.usdBrl, (e) => upd({ usdBrl: Number(e.target.value) || 0 }), { min: 0, step: 0.01 })),
        h('label', { class: 'field' }, 'Já na corretora (US$)', numInput(s.usdCash ?? 0, (e) => upd({ usdCash: Math.max(0, Math.round((Number(e.target.value) || 0) * 100) / 100) }), { id: 'usdCash', min: 0, step: 0.01 })),
        h('label', { class: 'field' }, 'Caixinha do dólar (R$)', numInput(s.dollarReserve ?? 0, (e) => upd({ dollarReserve: Math.max(0, Math.round((Number(e.target.value) || 0) * 100) / 100) }), { id: 'dollarReserve', min: 0, step: 0.01 })),
        h('label', { class: 'field' }, 'Envio mínimo (US$)', numInput(s.minRemitUSD ?? 50, (e) => upd({ minRemitUSD: Math.max(0, Math.round((Number(e.target.value) || 0) * 100) / 100) }), { id: 'minRemitUSD', min: 0, step: 1 })))),
    ruleSection('O que pode entrar na compra', 'Filtros aplicados a cada ativo antes da conta.',
      h('div', { class: 'toggle-grid' },
        toggle(s.respectAi, 'Respeitar o "discorda" da IA', 'Não aporta onde a pesquisa discorda do relatório.', (v) => upd({ respectAi: v })),
        toggle(s.respectAiWait !== false, 'Seguir o "aguardar" da IA', 'Use "Exceções por ativo" para liberar um só.', (v) => upd({ respectAiWait: v })),
        toggle(s.respectCeiling !== false, 'Respeitar o preço teto', 'Não compra acima do teto do relatório.', (v) => upd({ respectCeiling: v })),
        toggle(s.requireResearch !== false, 'Exigir pesquisa atual', 'Só compra o que a IA pesquisou neste mês.', (v) => upd({ requireResearch: v })),
        toggle(s.includeAguardar, 'Incluir AGUARDAR do relatório', 'Normalmente desligado.', (v) => upd({ includeAguardar: v })),
        toggle(s.fractionalIntl, 'Internacional fracionado', 'Compra frações de ações no exterior.', (v) => upd({ fractionalIntl: v }))),
      aiWaitModeRow(s)),
    ruleSection('Quantas compras por mês', null,
      h('div', { class: 'rule-fields' },
        h('label', { class: 'field' }, 'Ativos por aporte', numInput(s.maxOrders ?? 5, (e) => upd({ maxOrders: Math.max(0, Math.round(Number(e.target.value) || 0)) }), { id: 'maxOrders', min: 0, max: 30, step: 1 }), h('span', { class: 'hint' }, '0 = sem limite')),
        h('label', { class: 'field' }, 'Ativos novos por aporte', numInput(s.maxNew ?? 2, (e) => upd({ maxNew: Math.max(0, Math.round(Number(e.target.value) || 0)) }), { id: 'maxNew', min: 0, max: 10, step: 1 }), h('span', { class: 'hint' }, '0 = só reforça'))),
      toggle(s.preferOwned !== false, 'Reforçar o que já tenho antes de abrir novos', null, (v) => upd({ preferOwned: v })),
      maxPositionsRow(s)),
    h('fieldset', { class: 'lockable', disabled: locked || null }, limitsRow(s)),
    h('details', { class: 'fold rules-how' }, h('summary', {}, h('span', { class: 'small' }, 'Como o app calcula')),
      h('p', { class: 'muted small' }, 'Ele simula combinações de compras dentro dos limites e fica com a que deixa a carteira mais perto das metas, com ativos de nota maior e menos risco. Se nenhuma compra melhora a carteira, o dinheiro fica em caixa. Nada é vendido; ações e FIIs em cotas inteiras.'),
      h('p', { class: 'muted small' }, 'O que está dentro dos ETFs também conta: o DIVO11 é tratado como ≈ 10% Petrobras, 8% Banco do Brasil, 30% bancos, 22% energia elétrica e 12% petróleo (aproximação do índice IDIV). Por isso DIVO11 e PETR4 no mesmo mês somam no limite de petróleo.')));

  // O plano só aparece depois de "Propor aporte"; se os parâmetros mudarem, pede para propor de novo.
  const paramsKey = JSON.stringify([state.month, aporte, s.targets, s.usdBrl, s.respectAi, s.respectAiWait, s.includeAguardar, s.fractionalIntl, s.respectCeiling, s.maxOrders, s.preferOwned, s.maxNew, s.usdCash, s.dollarReserve, s.minRemitUSD, s.limits, s.requireResearch, s.limitMargin, s.aiWaitMode, s.maxPositions, svc.holdings().map((x) => [x.ticker, x.qty]), svc.planOverrides(state.month)]);
  if (state.keepProposal) { state.proposedKey = paramsKey; state.keepProposal = false; }
  const proposed = true; // a proposta aparece direto; mudar uma regra recalcula na hora
  const proposeBtn = h('button', { class: 'btn primary', type: 'button', style: { 'font-size': '16px', 'min-height': '44px' }, onclick: () => { state.proposedKey = paramsKey; render(); document.getElementById('plano')?.scrollIntoView({ behavior: 'smooth' }); } },
    proposed ? 'Propor de novo' : `Propor aporte de ${brl(aporte)}${Number(s.usdCash) > 0 ? ` + US$ ${num(s.usdCash)}` : ''}`);
  const copyForAi = async () => {
    const ok = await copyText(svc.reviewPromptFor('plan', state.month, { web: true, plan }));
    toast(ok ? 'Proposta copiada. Cole no ChatGPT ou Gemini e traga a resposta para "Opinião final das IAs".' : 'Não consegui copiar.');
    state.aporteTab = 'ia'; render();
    document.getElementById('review-plan')?.scrollIntoView({ behavior: 'smooth' });
  };
  const proposeCard = h('div', { class: 'card row' }, proposeBtn,
    proposed ? h('button', { class: 'btn', type: 'button', title: 'Copia o balanço usado, como o app chegou na proposta e onde colocar o dinheiro, com o pedido de opinião', onclick: copyForAi }, '📋 Copiar proposta para a IA') : null,
    h('span', { class: 'muted small' }, state.proposedKey && !proposed ? 'Você mudou o valor ou a divisão: clique para recalcular a proposta.' : proposed ? 'Proposta abaixo. Para uma segunda opinião, copie para a IA e cole a resposta em "Opinião final da IA".' : 'Escolha o perfil e o valor acima e clique para ver onde colocar o dinheiro.'));

  const kpis = h('div', { class: 'grid kpis' },
    plan.usdCash > 0 || plan.reserve > 0 ? kpi('Já separado', [plan.usdCash > 0 ? `US$ ${num(plan.usdCash)} na corretora` : '', plan.reserve > 0 ? `${brl(plan.reserve)} na caixinha` : ''].filter(Boolean).join(' + '), 'entra na conta do internacional') : null,
    kpi('Comprar agora', brl(plan.invested), `${plan.lines.length} ativos`, 'hero'),
    plan.remitNow
      ? kpi('Enviar ao exterior', brl(plan.remitted), `≈ US$ ${num(plan.remitted / s.usdBrl)} · passou do mínimo de US$ ${num(plan.minRemit)}`)
      : plan.toReserve > 0.5
      ? kpi('Guardar na caixinha do dólar', brl(plan.toReserve), `fica com ${brl(plan.reserveAfter)} ≈ US$ ${num(plan.reserveAfter / s.usdBrl)} · faltam US$ ${num(Math.max(0, plan.minRemit - plan.reserveAfter / s.usdBrl))} (≈ ${brl(Math.max(0, plan.minRemit * s.usdBrl - plan.reserveAfter))}) para enviar`)
      : null,
    kpi('Sobra', brl(plan.brlLeftover), `em reais${plan.usdLeftover > 0.01 ? ` · US$ ${num(plan.usdLeftover)} ficam na corretora` : ''}`));

  // O balanço que a conta usou: quanto cada classe tem, quanto deveria ter depois do aporte e quanto falta.
  const balance = card('Balanço por classe', h('span', { class: 'muted small' }, `patrimônio da carteira ${brl(plan.totalBefore, 0)}${plan.reservedBefore > 0.5 ? ` (posições ${brl(plan.investedBefore, 0)} + ${[plan.usdCash > 0 ? `US$ ${num(plan.usdCash)} parados na corretora` : '', plan.reserve > 0 ? `${brl(plan.reserve, 0)} na caixinha do dólar, separados para o internacional` : ''].filter(Boolean).join(' + ')})` : ''} + aporte ${brl(plan.brlAmount, 0)} = projetado ${brl(plan.totalAfter, 0)}${plan.brlLeftover > 0.5 ? ` · sobra ${brl(plan.brlLeftover, 0)} em caixa` : ''}`),
    h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Classe', 'Hoje', 'Alvo', 'Valor no alvo', 'Falta para o alvo', 'Recebe agora', 'Por quê'].map((x) => h('th', {}, x)))),
      h('tbody', {}, plan.classes.map((c) => h('tr', {},
        h('td', {}, h('span', { class: `dot type-${c.type}` }), c.label),
        h('td', { class: 'num' }, `${brl(c.before, 0)} (${pct(c.pctBefore)})`, c.cash > 0 ? h('div', { class: 'muted small' }, `com ${brl(c.cash, 0)} já separados (corretora/caixinha)`) : null),
        h('td', { class: 'num' }, pct(c.target, 0)),
        h('td', { class: 'num' }, brl(c.targetValue, 0)),
        h('td', { class: 'num' }, c.need > 1 ? brl(c.need, 0) : '—'),
        h('td', { class: `num ${c.added > 0 ? 'pos' : ''}` }, c.added > 0 ? brl(c.added, 0) : 'R$ 0'),
        h('td', { class: 'small', style: { 'white-space': 'normal' } },
          !c.hasReport ? 'sem relatório neste mês'
            : c.type === 'internacional' && plan.remitNow ? `envia ${brl(plan.remitted, 0)} ao exterior (passou do mínimo de US$ ${num(plan.minRemit)})${plan.usdCash > 0 ? ' e usa o dólar que já está na corretora' : ''}`
            : c.type === 'internacional' && plan.toReserve > 0.5 ? `guarda ${brl(plan.toReserve, 0)} na caixinha do dólar (abaixo do envio mínimo)${c.added > 0 ? `; compra agora só com o dólar que já está na corretora` : ''}`
            : c.type === 'internacional' && c.added > 0 && plan.usdCash > 0 ? 'usa o dólar que já está na corretora, em vez de deixá-lo parado'
            : c.need <= 1 ? 'já está no alvo (ou acima): não precisa de dinheiro este mês'
            : c.added <= 0 ? 'falta dinheiro, mas nenhum ativo da classe está liberado para compra (veja abaixo)'
            : c.added < c.need * 0.95 - 5 ? 'recebe parte do que falta; o resto nos próximos aportes' : 'recebe o que falta (a diferença é o arredondamento das cotas)')))))),
    h('p', { class: 'muted small', style: { 'margin-top': '8px' } }, `A proposta é uma conta (sai em segundos): o app testou ${plan.combosTried ?? 0} combinações de compras e ficou com a que mais melhora a carteira inteira. A IA entra de novo na opinião final, abaixo.`));

  const balanceDetails = h('details', { class: 'fold' }, h('summary', {}, 'Ver o balanço por classe (quanto cada uma tem, o alvo e quanto recebe)'), balance);
  const notices = plan.warnings.length || plan.sellAlerts.length || plan.excludedItems?.length ? h('details', { class: 'notice fold' },
    h('summary', {}, h('b', {}, 'Como o app chegou nessa proposta'), h('span', { class: 'muted small' }, ` · ${plan.warnings.length} observação(ões), ${(plan.excludedItems ?? []).length} ativo(s) de fora`)), h('ul', {}, plan.warnings.map((w) => h('li', {}, w)), plan.sellAlerts.map((a) => h('li', {}, `${a.message} Avalie vender (veja o relatório para a questão do IR/DARF).`))),
    onlyOwnedNote(plan),
    excludedDetails(plan.excludedItems ?? [])) : null;

  const classes = card('Classes: antes → depois', h('span', { class: 'muted small' }, 'traço = alvo'),
    bars(plan.classes.map((c) => ({ label: ASSET_TYPES[c.type].short, value: c.pctAfter, target: c.target, cls: `fill-${c.type}`, text: `${pct(c.pctBefore)} → ${pct(c.pctAfter)} (+${brl(c.added, 0)})` })), { max: 1 }));

  const lines = plan.lines.length ? card(svc.planOverrides(state.month).ai ? 'Compre isto (com a revisão da IA)' : 'Compre isto', h('span', { class: 'muted small' }, 'toque em "por quê" para ver o motivo de cada compra'),
    h('div', { class: 'table-wrap' }, h('table', { class: 'buy-table mstack' },
      h('thead', {}, h('tr', {}, ['Ativo', 'Comprar', 'Preço', 'Valor', 'Você fica com', ''].map((x) => h('th', {}, x)))),
      h('tbody', {}, plan.lines.map((l) => h('tr', {},
        h('td', { class: 'tk', 'data-l': 'Ativo' }, h('span', {}, h('span', { class: `dot type-${l.type}` }), l.ticker, l.forced ? h('span', { class: 'badge rec-MANTER' }, 'incluído por você') : null,
          !l.ownedQty ? h('span', { class: 'badge rec-MANTER' }, 'novo') : null),
          h('small', {}, [ASSET_TYPES[l.type].short, l.segment].filter(Boolean).join(' · ')), l.why ? whyDetails(l.why) : null),
        h('td', { class: 'num', 'data-l': 'Comprar' }, h('b', {}, `${qtyFmt(l.qty)} ${l.fractional ? 'un.' : l.qty === 1 ? 'cota' : 'cotas'}`)),
        h('td', { class: 'num', 'data-l': 'Preço' }, priceInput(l)),
        h('td', { class: 'num', 'data-l': 'Valor' }, brl(l.amount), l.currency === 'USD' && l.price ? h('div', { class: 'muted small' }, `US$ ${num(l.amount / (l.unitBRL / l.price))}`) : null),
        h('td', { class: 'num small', 'data-l': 'Você fica com' }, l.ownedQty > 0 ? `${qtyFmt(Math.round((l.ownedQty + l.qty) * 10000) / 10000)} (hoje ${qtyFmt(l.ownedQty)})` : `${qtyFmt(l.qty)} (posição nova)`),
        h('td', { 'data-l': '' }, h('button', { class: 'btn ghost small', type: 'button', 'aria-label': `Tirar ${l.ticker} desta proposta`, onclick: () => adjustPlan(l.ticker, 'exclude') }, '✕ tirar'))))),
      h('tfoot', {}, h('tr', {}, h('td', { colspan: 3 }, `Total · ${plan.lines.filter((l) => l.ownedQty).length} reforço(s)${plan.lines.some((l) => !l.ownedQty) ? `, ${plan.lines.filter((l) => !l.ownedQty).length} novo(s)` : ''}`), h('td', { class: 'num' }, h('b', {}, brl(plan.invested))), h('td', { colspan: 2 }))))) ) : card('Compre isto', null, h('p', { class: 'muted' }, aporte > 0 ? 'Nenhum ativo passa nas regras deste mês. Veja a aba "Investir mais".' : 'Informe um valor para calcular.'));

  const review = () => planReviewCard(plan, aporte);

  const allowList = svc.planOverrides(state.month).allow ?? [];
  const attention = plan.attentionItems?.length || allowList.length ? card('Exceções por ativo', h('span', { class: 'muted small' }, 'o relatório manda comprar, mas a pesquisa da IA pede aguardar/manter'),
    h('p', { class: 'muted small' }, 'Libere só o ativo em que você confia. Os outros continuam bloqueados, e o liberado ainda passa pelos limites, pelo teto e pelo "discorda" da IA.'),
    plan.attentionItems?.length ? h('ul', { class: 'alert-list' }, plan.attentionItems.map((x) => h('li', { class: 'preco' }, h('div', { class: 'row' }, h('b', {}, x.ticker), h('span', { class: 'spacer' }),
      h('button', { class: 'btn small primary', type: 'button', title: 'Libera só este ativo do aguardar da IA, neste mês', onclick: () => adjustPlan(x.ticker, 'allow') }, 'Liberar exceção')),
      x.why ? h('div', { class: 'muted small' }, x.why.slice(0, 220) + (x.why.length > 220 ? '…' : '')) : null))) : null,
    allowList.length ? h('div', { class: 'row', style: { 'margin-top': '8px' } }, h('span', { class: 'small' }, h('b', {}, 'Liberados por você:')),
      allowList.map((t) => h('button', { class: 'btn small', type: 'button', title: 'Volta a seguir a IA neste ativo', onclick: () => adjustPlan(t, 'disallow') },
        `${t}${plan.lines.some((l) => l.ticker === t) ? ' (comprado)' : ' (não coube nas regras)'} · desfazer`))) : null) : null;

  // Ajustar a proposta à mão (ex.: aplicar "trocar X por Y" sugerido pela IA).
  const ov = svc.planOverrides(state.month);
  const inPlan = new Set(plan.lines.map((l) => l.ticker));
  const allRec = svc.reportsFor(state.month).flatMap((r) => r.assets.filter((a) => a.rec !== 'VENDER').map((a) => ({ ...a, type: r.type })));
  const addSel = h('select', { id: 'planAdd', 'aria-label': 'Incluir ativo' }, h('option', { value: '' }, 'Incluir outro ativo recomendado…'),
    TYPE_IDS.map((t) => h('optgroup', { label: ASSET_TYPES[t].label }, allRec.filter((a) => a.type === t && !inPlan.has(a.ticker)).map((a) => h('option', { value: a.ticker }, `${a.ticker} · ${a.segment || '—'} · ${a.rec.toLowerCase()}`)))));
  const adjust = card('Ajustar a proposta', h('span', { class: 'muted small' }, 'para aplicar uma troca sugerida pela IA, ou a sua preferência'),
    h('div', { class: 'stack' },
      h('div', { class: 'row' }, addSel, h('button', { class: 'btn small primary', type: 'button', onclick: () => { if (addSel.value) adjustPlan(addSel.value, 'include'); } }, '+ incluir')),
      plan.queue?.length ? h('div', { class: 'row' }, h('span', { class: 'muted small' }, 'Na fila (entram nos próximos meses):'), plan.queue.map((t) => h('button', { class: 'btn small', type: 'button', title: `Incluir ${t} já neste aporte`, onclick: () => adjustPlan(t, 'include') }, `+ ${t}`))) : null,
      ov.include.length ? h('div', { class: 'row' }, h('span', { class: 'muted small' }, 'Incluídos por você:'), ov.include.map((t) => h('button', { class: 'btn small', type: 'button', onclick: () => adjustPlan(t, 'reset') }, `${t} ✕`))) : null,
      ov.exclude.length ? h('div', { class: 'row' }, h('span', { class: 'muted small' }, 'Tirados por você:'), ov.exclude.map((t) => h('button', { class: 'btn small', type: 'button', onclick: () => adjustPlan(t, 'reset') }, `desfazer ${t}`))) : null));

  const amountInput = h('label', { class: 'field hero-amount' }, 'Valor do aporte (R$)', h('input', { id: 'aporteAmount', class: 'input-money', type: 'number', min: 0, step: 0.01, value: String(aporte), onchange: (e) => { svc.updateSettings({ aporteAmount: Math.max(0, Math.round((Number(e.target.value) || 0) * 100) / 100) }); render(); } }));
  const L = { ...{ acoes: 0.15, fiis: 0.12, setor: 0.2 }, ...(plan.limits ?? s.limits ?? {}) };
  const mp = { acoes: 8, fiis: 8, internacional: 5, ...(s.maxPositions ?? {}) };
  const rulesSummary = `alvo ${TYPE_IDS.map((t) => Math.round((s.targets[t] ?? 0) * 100)).join('/')} · limite por ação ${Math.round(L.acoes * 100)}%, FII ${Math.round(L.fiis * 100)}%, setor ${Math.round(L.setor * 100)}% · até ${mp.acoes}/${mp.fiis}/${mp.internacional} posições · IA ${(s.aiWaitMode ?? 'equilibrado')}`;
  const rulesCard = () => h('div', { class: 'card rules-card' },
    h('div', { class: 'card-head' }, h('h2', {}, 'Regras do aporte'), h('span', { class: 'muted small' }, rulesSummary)), buildForm());
  const rules = h('details', { class: 'card rules', open: state.rulesOpen, ontoggle: (e) => { state.rulesOpen = e.target.open; render(); } },
    h('summary', {}, h('b', {}, 'Regras do aporte'), h('span', { class: 'muted small' }, rulesSummary)), state.rulesOpen ? buildForm() : null);
  const hero = h('div', { class: 'card hero-card', id: 'plano' },
    h('div', { class: 'card-head' }, h('h2', {}, `Aporte de ${monthLong(state.month)}`),
      h('button', { class: 'btn small', type: 'button', title: 'Copia o balanço, como o app chegou na proposta e onde colocar o dinheiro, para pedir a opinião de outra IA', onclick: copyForAi }, 'Copiar para outra IA')),
    h('div', { class: 'hero-grid' }, amountInput, kpis));
  // Antes de propor, pergunta quanto vai aportar neste mês (a proposta só aparece depois).
  state.asked ??= {};
  if (!state.asked[state.month] && !s.aporteAsked?.[state.month]) {
    const inp = h('input', { id: 'aporteAsk', class: 'input-money', type: 'number', min: 0, step: 0.01, inputmode: 'decimal', placeholder: aporte > 0 ? `último: ${num(aporte)}` : 'ex.: 500', 'aria-describedby': 'aporteAskHint' });
    const go = () => {
      const v = Math.round((Number(inp.value || aporte) || 0) * 100) / 100;
      if (!(v > 0)) { toast('Informe quanto vai aportar.', true); inp.focus(); return; }
      svc.updateSettings({ aporteAmount: v, aporteAsked: { ...(s.aporteAsked ?? {}), [state.month]: true } });
      state.asked[state.month] = true;
      render();
      document.getElementById('plano')?.scrollIntoView({ behavior: 'smooth' });
    };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    const ask = h('div', { class: 'card hero-card ask-card' },
      h('h2', {}, `Quanto você vai aportar em ${monthLong(state.month)}?`),
      h('p', { class: 'muted small', id: 'aporteAskHint' }, 'O app usa os relatórios do mês, a pesquisa da IA e a sua carteira para dizer o que comprar com esse valor.'),
      h('div', { class: 'row ask-row' },
        h('label', { class: 'field hero-amount' }, 'Valor do aporte (R$)', inp),
        h('button', { class: 'btn primary', type: 'button', style: { 'min-height': '48px', 'font-size': '16px' }, onclick: go }, 'Propor aporte')),
      aporte > 0 ? h('p', { class: 'muted small' }, `Deixe em branco para usar o último valor (${brl(aporte)}).`) : null);
    setTimeout(() => inp.focus(), 0);
    return [dollarCard(state.month), ask, rules, inUseLine(state.month)];
  }
  const left = plan.brlLeftover ?? plan.leftover ?? 0;
  const TABS = [
    ['proposta', 'Proposta', `${plan.lines.length} compra(s)`],
    ['mais', 'Investir mais', left >= 1 ? `sobra ${brl(left, 0)}` : 'nada sobrando'],
    ['ia', 'Opinião das IAs', ov.ai ? 'revisão aplicada' : 'pedir parecer'],
    ['regras', 'Regras', 'alvos e limites'],
    ['detalhes', 'Detalhes', 'balanço e ajustes'],
    ['registrar', 'Registrar', 'depois de comprar'],
  ];
  const tab = TABS.some(([k]) => k === state.aporteTab) ? state.aporteTab : 'proposta';
  const nav = h('nav', { class: 'subtabs', 'aria-label': 'Partes do aporte' }, TABS.map(([k, label, sub]) => h('button', {
    type: 'button', class: `subtab${k === tab ? ' active' : ''}`, 'aria-current': k === tab ? 'page' : null,
    onclick: () => { state.aporteTab = k; render(); },
  }, h('span', { class: 'subtab-label' }, label), h('span', { class: 'subtab-sub' }, sub))));
  const body = {
    proposta: () => [aiFinalCard(plan, ov), lines, attention, healthCard(plan, s)],
    mais: () => [leftoverCard(plan, aporte, true)],
    ia: () => [review()],
    regras: () => [rulesCard()],
    detalhes: () => [notices, balanceDetails, adjust],
    registrar: () => [registerCard(plan, s)],
  }[tab]();
  return [dollarCard(state.month), goalCard(s), hero, loosenedCard(s), nav, ...body, inUseLine(state.month)];
}

const goalTxt = (tg) => TYPE_IDS.map((t) => Math.round((tg?.[t] ?? 0) * 100)).join('/');
const limTxt = (l) => ['acoes', 'fiis', 'internacional', 'etfAmplo', 'setor'].map((k) => Math.round((l?.[k] ?? 0) * 100)).join('/');
const sameNums = (a, b, keys) => keys.every((k) => Math.abs((a?.[k] ?? 0) - (b?.[k] ?? 0)) < 0.001);
const LIM_KEYS = ['acoes', 'fiis', 'internacional', 'etfAmplo', 'setor'];
/** Trava da meta e dos limites: mostra o que está travado e o botão para travar/destravar. */
function lockBar(s) {
  const g = s.goalLock;
  if (g?.on) {
    return h('div', { class: 'lock-bar locked' },
      h('span', {}, '🔒 ', h('b', {}, 'Meta e limites travados'), ` · classes ${goalTxt(g.targets)} · limites ${limTxt(g.limits)}`),
      h('button', { class: 'btn small', type: 'button', onclick: () => { svc.updateSettings({ goalLock: { ...g, on: false } }); render(); } }, 'Destravar para editar'));
  }
  return h('div', { class: 'lock-bar' },
    h('span', {}, '🔓 ', h('b', {}, 'Destravado'), ` · classes ${goalTxt(s.targets)} · limites ${limTxt({ acoes: 0.15, fiis: 0.12, internacional: 0.2, etfAmplo: 0.4, setor: 0.2, ...(s.limits ?? {}) })}. Confira e trave para não mudar sem querer.`),
    h('button', { class: 'btn small primary', type: 'button', onclick: () => {
      const cur = svc.settings();
      svc.updateSettings({ goalLock: { on: true, targets: { ...cur.targets }, limits: { acoes: 0.15, fiis: 0.12, internacional: 0.2, etfAmplo: 0.4, setor: 0.2, ...(cur.limits ?? {}) }, at: new Date().toISOString() } });
      toast('Meta e limites travados.'); render();
    } }, 'Travar com estes valores'));
}
/** No topo do aporte: avisa se a meta/limites em uso não são os travados (ou se nada está travado). */
function goalCard(s) {
  const g = s.goalLock;
  if (!g?.targets) {
    return h('div', { class: 'card goal-card' }, h('div', { class: 'row' },
      h('span', { class: 'small' }, h('b', {}, 'Meta não travada: '), `o app está usando ${goalTxt(s.targets)} (ações/FIIs/internacional). Se estiver certo, trave em Regras.`),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn small primary', type: 'button', onclick: () => { state.aporteTab = 'regras'; render(); } }, 'Abrir Regras')));
  }
  const L = { acoes: 0.15, fiis: 0.12, internacional: 0.2, etfAmplo: 0.4, setor: 0.2, ...(s.limits ?? {}) };
  const tOk = sameNums(s.targets, g.targets, TYPE_IDS);
  const lOk = s.looseBackup || sameNums(L, g.limits, LIM_KEYS);
  if (tOk && lOk) return null;
  const diffs = [];
  if (!tOk) diffs.push(`classes ${goalTxt(s.targets)} (travado: ${goalTxt(g.targets)})`);
  if (!lOk) diffs.push(`limites ${limTxt(L)} (travado: ${limTxt(g.limits)})`);
  return h('div', { class: 'card goal-card warn' }, h('div', { class: 'row' },
    h('span', { class: 'small' }, h('b', {}, 'Atenção: a proposta não está usando a sua meta travada. '), `Em uso: ${diffs.join('; ')}.`),
    h('span', { class: 'spacer' }),
    h('button', { class: 'btn small primary', type: 'button', onclick: () => { svc.updateSettings({ targets: { ...g.targets }, ...(lOk ? {} : { limits: { ...g.limits } }), goalLock: { ...g, on: true } }); toast('Meta travada de volta.'); render(); } }, 'Voltar para a meta travada')));
}

/** Regra afrouxada pelo "Usar esta": fica visível no topo, com o caminho de volta. */
function loosenedCard(s) {
  const b = s.looseBackup;
  const waitOff = s.respectAiWait === false;
  if (!b && !waitOff) return null;
  const pc = (v) => `${Math.round((v ?? 0) * 100)}%`;
  const L = s.limits ?? {};
  const items = [];
  if (waitOff && (b ? b.respectAiWait !== false : true)) items.push('Comprando também onde a IA só pediu "aguardar" e o relatório diz COMPRAR');
  if (b && JSON.stringify(b.limits ?? null) !== JSON.stringify(s.limits ?? null)) items.push(`Limites trocados: por ação ${pc(L.acoes)}, por FII ${pc(L.fiis)}, por setor ${pc(L.setor)}${b.limits ? ` (antes ${pc(b.limits.acoes)}, ${pc(b.limits.fiis)}, ${pc(b.limits.setor)})` : ''}`);
  if (!items.length) return null;
  const back = () => {
    svc.updateSettings(b ? { respectAiWait: b.respectAiWait ?? true, limits: b.limits, looseBackup: null } : { respectAiWait: true });
    toast('Regras de antes de volta.'); render();
  };
  return h('div', { class: 'card loosened-card' },
    h('div', { class: 'card-head' }, h('h2', {}, 'Regra afrouxada em uso'), h('button', { class: 'btn small primary', type: 'button', onclick: back }, 'Voltar às regras de antes')),
    h('ul', { class: 'small' }, items.map((t) => h('li', {}, t))),
    h('p', { class: 'muted small' }, 'Você escolheu isso em "Se quiser investir mais, escolha uma regra para afrouxar". Vale para os próximos meses também, até você voltar.'));
}

/** Saúde da carteira: por classe, peso × alvo, maior ativo e maior setor × limite, posições × máximo. */
function healthCard(plan, s) {
  const cmp = svc.compare(state.month);
  const reports = svc.reportsFor(state.month);
  const L = { acoes: 0.15, fiis: 0.12, internacional: 0.2, etfAmplo: 0.4, setor: 0.2, ...(plan.limits ?? s.limits ?? {}) };
  const mp = { acoes: 8, fiis: 8, internacional: 5, ...(s.maxPositions ?? {}) };
  const segOf = (r) => reports.find((rep) => rep.type === r.type)?.assets.find((a) => a.ticker === r.ticker)?.segment || r.segment;
  const meter = (value, limit, label) => {
    const over = value > limit + 0.001;
    return h('div', { class: 'meter-cell' },
      h('div', { class: 'meter', role: 'img', 'aria-label': `${label}: ${pct(value, 0)} de um limite de ${pct(limit, 0)}` },
        h('div', { class: `meter-fill${over ? ' over' : ''}`, style: { width: `${Math.min(100, (value / Math.max(limit, 0.01)) * 100)}%` } })),
      h('span', { class: 'small' }, `${label} ${pct(value, 0)}`, h('span', { class: 'muted' }, ` / ${pct(limit, 0)}`), over ? h('span', { class: 'over-txt' }, ' · acima do limite') : null));
  };
  const rows = plan.classes.map((c) => {
    const rows = cmp.rows.filter((x) => x.type === c.type && x.value > 0);
    const total = rows.reduce((a, x) => a + x.value, 0) || 1;
    let topA = null; const bySec = new Map();
    for (const x of rows) {
      const sec = sectorOf(x.ticker, segOf(x), s.sectorOverrides ?? {});
      const w = x.value / total;
      const lim = isDiversified(sec) ? L.etfAmplo : L[c.type];
      if (!topA || w / lim > topA.w / topA.lim) topA = { t: x.ticker, w, lim };
      if (!isDiversified(sec)) bySec.set(sec, (bySec.get(sec) ?? 0) + w);
    }
    const topS = [...bySec].sort((a, b) => b[1] - a[1])[0];
    const diff = c.pctAfter - c.target;
    return h('tr', {},
      h('td', { 'data-l': 'Classe' }, h('span', { class: `dot type-${c.type}` }), h('b', {}, ASSET_TYPES[c.type].short)),
      h('td', { 'data-l': 'Peso → alvo' }, h('span', { class: 'small' }, `${pct(c.pctBefore, 0)} → ${pct(c.pctAfter, 0)}`, h('span', { class: 'muted' }, ` (alvo ${pct(c.target, 0)})`)),
        h('div', { class: `small ${Math.abs(diff) < 0.03 ? 'pos' : 'muted'}` }, Math.abs(diff) < 0.03 ? '✓ no alvo' : diff > 0 ? 'acima do alvo' : 'abaixo do alvo')),
      h('td', { 'data-l': 'Maior ativo' }, topA ? meter(topA.w, topA.lim, topA.t) : '—'),
      h('td', { 'data-l': 'Maior setor' }, topS ? meter(topS[1], L.setor, topS[0].replace(/ \(.*\)$/, '')) : '—'),
      h('td', { 'data-l': 'Posições', class: 'num' }, `${rows.length}`, h('span', { class: 'muted' }, ` / ${mp[c.type] || '∞'}`), rows.length >= (mp[c.type] || Infinity) ? h('div', { class: 'small muted' }, 'cheia: só reforça') : null));
  });
  return card('Saúde da carteira', h('span', { class: 'muted small' }, 'hoje, antes desta compra; a barra é o peso perto do limite'),
    h('div', { class: 'table-wrap' }, h('table', { class: 'health mstack' },
      h('thead', {}, h('tr', {}, ['Classe', 'Peso → alvo', 'Maior ativo / limite', 'Maior setor / limite', 'Posições'].map((x) => h('th', {}, x)))),
      h('tbody', {}, rows))));
}

/** Versão final: o que a revisão da IA mudou na proposta, o que não deu para aplicar e por quê. */
/** Sobrou muito dinheiro: diz por quê, em números, e mostra alternativas prontas para escolher. */
function leftoverCard(plan, aporte, always = false) {
  const left = plan.brlLeftover ?? plan.leftover ?? 0;
  if (!always && left < Math.max(50, aporte * 0.25)) return null;
  if (left < 1) return card('Investir mais', null, h('p', { class: 'small' }, 'Não sobrou dinheiro: a proposta já usa o aporte todo.'));
  const items = plan.excludedItems ?? [];
  const n = (cats) => items.filter((x) => cats.includes(x.category)).length;
  const reasons = [
    [n(['ia']), 'IA pediu aguardar ou discordou'],
    [n(['casa']), 'relatório diz aguardar'],
    [n(['teto']), 'acima do preço teto'],
    [n(['posicoes']), 'classe sem vaga para posição nova'],
    [n(['concentracao', 'setor']), 'bateriam no limite por ativo ou setor'],
    [plan.intlShare < 1 ? items.filter((x) => x.category === 'orcamento' && /d[óo]lar/.test(x.detail)).length : 0, 'internacional acima do alvo'],
  ].filter(([k]) => k > 0);
  const alts = svc.planAlternatives(state.month, aporte, plan);
  const base = plan.brlInvested ?? plan.invested ?? 0;
  const altCard = (a) => h('div', { class: 'alt-card' },
    h('div', { class: 'alt-title' }, a.id === 'aiWait' ? 'Seguir menos a IA' : a.id === 'limits' ? 'Limites mais concentrados' : 'As duas juntas'),
    h('div', { class: 'alt-desc' }, a.label),
    h('div', { class: 'alt-amount' }, brl(a.invested), h('span', { class: 'alt-delta' }, ` +${brl(a.invested - base, 0)}`)),
    h('div', { class: 'alt-left' }, `sobra ${brl(a.leftover)}`),
    h('div', { class: 'alt-chips' }, a.lines.map((l) => h('span', { class: 'tchip' }, `${l.ticker} ${qtyFmt(l.qty)}`))),
    h('button', { class: 'btn small primary', type: 'button', onclick: () => { const cur = svc.settings(); svc.updateSettings({ ...a.patch, looseBackup: cur.looseBackup ?? { respectAiWait: cur.respectAiWait !== false, limits: cur.limits ?? null } }); state.aporteTab = 'proposta'; toast('Regra afrouxada. Para voltar, use "Voltar às regras de antes" no topo.'); render(); } }, 'Usar esta'));
  return card(`Sobraram ${brl(left)} de ${brl(aporte)}`, null,
    h('div', { class: 'reason-chips' }, reasons.map(([k, txt]) => h('span', { class: 'rchip' }, h('b', {}, String(k)), ` ${txt}`))),
    h('div', { class: 'alt-grid' },
      h('div', { class: 'alt-card current' },
        h('div', { class: 'alt-title' }, 'Como está (proposta atual)'),
        h('div', { class: 'alt-desc' }, 'Segue todas as regras. Guardar a sobra no Tesouro Selic/CDB e somar ao aporte do mês que vem é uma escolha válida.'),
        h('div', { class: 'alt-amount' }, brl(base)),
        h('div', { class: 'alt-left' }, `sobra ${brl(left)}`),
        h('div', { class: 'alt-chips' }, plan.lines.map((l) => h('span', { class: 'tchip' }, `${l.ticker} ${qtyFmt(l.qty)}`)))),
      alts.map(altCard)),
    alts.length ? null : h('p', { class: 'muted small' }, 'Nem afrouxando as regras dá para investir muito mais neste mês.'));
}

function aiFinalCard(plan, ov) {
  const ai = ov.ai;
  if (!ai) return null;
  const now = plan.lines.map((l) => `${l.ticker} ${qtyFmt(l.qty)}`);
  const before = (ai.before ?? []).map((b) => `${b.ticker} ${qtyFmt(b.qty)}`);
  const why = (t) => plan.excludedItems?.find((x) => x.ticker === t)?.detail ?? 'não coube nas regras desta proposta';
  const decisions = ai.decisions ?? [];
  // incluído e aceito, mas o motor não comprou: diz o motivo
  const engineNo = (ai.include ?? []).filter((t) => !plan.lines.some((l) => l.ticker === t)).map((t) => `${t}: aceito, mas o motor não comprou (${why(t)})`);
  // Conferência do resultado: quem entrou pela conta do app e argumentos das IAs que o plano final contraria.
  const beforeQty = new Map((ai.before ?? []).map((b) => [b.ticker, b.qty]));
  const byApp = plan.lines.filter((l) => !beforeQty.has(l.ticker) && !(ai.include ?? []).includes(l.ticker)).map((l) => l.ticker);
  const checks = [];
  for (const m of ai.motivos ?? []) {
    for (const t of new Set(m.match(/\b[A-Z]{4}\d{1,2}\b/g) ?? [])) {
      const was = beforeQty.get(t) ?? 0; const isNow = plan.lines.find((l) => l.ticker === t)?.qty ?? 0;
      const wantsLess = /reduz|diminu|menos|tirar|evitar|cortar/i.test(m); const wantsMore = /prioriz|reforç|aument|mais /i.test(m);
      if ((wantsLess && isNow > was) || (wantsMore && isNow < was)) checks.push(`${m.split(':')[0]} falou em ${wantsLess ? 'reduzir' : 'reforçar'} ${t}, mas no plano final ${t} foi de ${qtyFmt(was)} para ${qtyFmt(isNow)}: o dinheiro liberado foi para ele. Ajuste à mão se concordar com a IA.`);
    }
  }
  const ST = { aceito: ['ok', 'aceito'], parcial: ['warn', 'em parte'], recusado: ['info', 'recusado'] };
  const V = { aprovar: 'aprova', ajustar: 'pede ajustes' };
  return h('div', { class: 'card', id: 'ai-final' },
    h('div', { class: 'card-head' }, h('h2', {}, 'Versão final: o que o app aceitou das IAs'), h('span', { class: 'muted small' }, `conferido em ${new Date(ai.at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}`)),
    h('div', { class: 'stack' },
      ai.vereditos?.length ? h('p', { class: 'small' }, ai.vereditos.map((v) => `${v.source} ${V[v.veredito] ?? 'sem veredito'}`).join(' · '),
        ai.unreadable?.length ? ` · não consegui ler a resposta de ${ai.unreadable.join(' e ')} (peça o bloco JSON no fim)` : '') : null,
      decisions.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'mstack crit-table' },
        h('thead', {}, h('tr', {}, ['Sugestão', 'De', 'Decisão', 'Por quê'].map((x) => h('th', {}, x)))),
        h('tbody', {}, decisions.map((x) => h('tr', {},
          h('td', { 'data-l': 'Sugestão' }, h('b', {}, x.item)),
          h('td', { 'data-l': 'De', class: 'small' }, (x.sources ?? []).join(' + ') || '—'),
          h('td', { 'data-l': 'Decisão' }, h('span', { class: `chip-status ${ST[x.status][0]}` }, ST[x.status][1])),
          h('td', { 'data-l': 'Por quê', class: 'small', style: { 'white-space': 'normal' } }, x.reason))))))
        : h('p', {}, 'As IAs não pediram trocas automáticas: a proposta continua a mesma. Confira os pontos delas abaixo.'),
      engineNo.length ? h('p', { class: 'small' }, h('b', {}, 'Regras do app por cima: '), engineNo.join(' · ')) : null,
      byApp.length ? h('p', { class: 'small' }, h('b', {}, 'Entrou pela conta do app: '), `${byApp.join(', ')} (não foi pedido pelas IAs; coube com o espaço ou os limites liberados).`) : null,
      checks.length ? h('div', { class: 'notice' }, h('b', {}, 'Para conferir: '), h('ul', { class: 'small' }, checks.map((c) => h('li', {}, c)))) : null,
      (ai.unknown ?? []).length && !decisions.length ? h('p', { class: 'small' }, `Fora das carteiras do mês: ${ai.unknown.join(', ')}`) : null,
      ai.motivos?.length ? h('details', { class: 'fold' }, h('summary', { class: 'small' }, `Argumentos das IAs (${ai.motivos.length}): confira, não são verdade por si só`), h('ul', { class: 'small' }, ai.motivos.map((m) => h('li', {}, m)))) : null,
      before.length ? h('p', { class: 'small' }, h('b', {}, 'Antes: '), before.join(', '), h('br'), h('b', {}, 'Agora: '), now.join(', ') || 'nenhuma compra') : null,
      h('div', { class: 'row' }, confirmButton('Desfazer e voltar à proposta do app', 'Clique de novo para confirmar', () => { svc.clearAiReview(state.month); state.keepProposal = true; toast('Voltei para a proposta original do app.'); render(); }, 'btn small'))));
}

const EXCLUDED_LABEL = {
  concentracao: 'Concentração no ativo', setor: 'Concentração no setor', teto: 'Preço acima do teto', casa: 'O relatório recomenda aguardar',
  ia: 'A pesquisa da IA não recomenda comprar', dados: 'Faltam dados atuais (revise a pesquisa)', novas: 'Limite de posições novas',
  ordens: 'Limite de compras', 'mesmo-setor': 'Já tem um do mesmo setor tão bom quanto (reforça o seu)', posicoes: 'Classe já tem posições demais (só reforça)', orcamento: 'Orçamento', atratividade: 'Baixa atratividade', 'menor-ganho': 'Outras compras foram melhores',
};
/** Quem ficou de fora, agrupado pelo motivo (expansível, para a tela não ficar poluída). */
function excludedDetails(items) {
  if (!items.length) return null;
  const groups = new Map();
  for (const x of items) { if (!groups.has(x.category)) groups.set(x.category, []); groups.get(x.category).push(x); }
  return h('details', { style: { 'margin-top': '8px' } },
    h('summary', {}, `Por que ${items.length} ativo(s) ficaram de fora`),
    h('ul', {}, [...groups].map(([cat, xs]) => {
      const same = xs.every((x) => x.detail === xs[0].detail);
      return h('li', {}, h('b', {}, `${EXCLUDED_LABEL[cat] ?? cat}: `), xs.map((x) => x.ticker).join(', '),
        same ? h('div', { class: 'muted small' }, xs[0].detail)
          : h('ul', { class: 'muted small' }, xs.map((x) => h('li', {}, `${x.ticker}: ${x.detail}`))));
    })));
}
/** O porquê de uma compra: motivo, peso, setor, fundamento e principal risco. */
function whyDetails(why) {
  return h('details', { class: 'small', style: { 'margin-top': '4px', 'max-width': '340px', 'white-space': 'normal' } },
    h('summary', {}, 'por quê'),
    h('div', {}, h('b', {}, 'Peso: '), why.peso),
    h('div', {}, h('b', {}, 'Diversificação: '), why.setor),
    why.alternativa ? h('div', {}, h('b', {}, 'Por que não reforçar o que você já tem: '), why.alternativa) : null,
    h('div', {}, h('b', {}, 'Fundamento: '), why.fundamento),
    h('div', {}, h('b', {}, 'Principal risco: '), why.risco));
}
/** Preço da linha editável: corrija com a cotação de agora e a proposta recalcula (checando o teto de novo). */
function priceInput(l) {
  const cur = l.currency === 'USD' ? 'US$' : 'R$';
  const own = svc.planOverrides(state.month).prices?.[l.ticker];
  return h('div', {},
    h('span', { class: 'row', style: { gap: '4px', 'justify-content': 'flex-end', 'flex-wrap': 'nowrap' } }, h('span', { class: 'muted small' }, cur),
      h('input', { type: 'number', min: 0, step: 0.01, value: String(Math.round(l.price * 100) / 100), style: { width: '84px' }, title: 'Cotação de agora: altere e a proposta recalcula',
        onchange: (e) => { svc.setPlanPrice(state.month, l.ticker, Number(e.target.value) || null); state.keepProposal = true; toast(`${l.ticker}: preço atualizado, proposta recalculada.`); render(); } })),
    h('div', { class: 'muted small' }, l.priceSource ?? ''),
    own ? h('button', { class: 'btn ghost small', type: 'button', onclick: () => { svc.setPlanPrice(state.month, l.ticker, null); state.keepProposal = true; render(); } }, 'voltar ao preço da pesquisa') : null);
}

/** "Abrir posição nova compensa?": a melhor proposta só reforçando o que você já tem, para comparar. */
function onlyOwnedNote(plan) {
  const o = plan.onlyOwned;
  if (!o) return null;
  const novos = plan.lines.filter((l) => !l.ownedQty).map((l) => l.ticker);
  return h('p', { style: { 'margin-top': '8px' } }, h('b', {}, 'Novo × reforço: '),
    o.buys.length
      ? `só reforçando o que você já tem, a melhor proposta seria ${o.buys.map((b) => `${b.ticker} ${qtyFmt(b.qty)}`).join(', ')} (${brl(o.invested, 0)}, sobrando ${brl(o.leftover, 0)}). `
      : `só reforçando o que você já tem, nada caberia nos limites (sobrariam ${brl(o.leftover, 0)}). `,
    `Abrir ${novos.join(' e ')} ${o.better ? 'deixa a carteira melhor: mais perto das metas, com ativos de nota maior e dentro dos limites' : 'empata com só reforçar'}. Para não abrir nada, ponha 0 em "ativos novos por aporte".`);
}

const LIMIT_PRESETS = [
  ['Diversificado', { acoes: 0.15, fiis: 0.12, internacional: 0.25, etfAmplo: 0.40, setor: 0.20 }],
  ['Equilibrado', { acoes: 0.18, fiis: 0.18, internacional: 0.35, etfAmplo: 0.45, setor: 0.25 }],
  ['Mais concentrado', { acoes: 0.20, fiis: 0.20, internacional: 0.40, etfAmplo: 0.50, setor: 0.30 }],
];
/** Quanto pesa hoje o maior ativo de cada tipo e o maior setor de cada classe (para comparar com o limite). */
function currentConcentration() {
  const cmp = svc.compare(state.month);
  const reports = svc.reportsFor(state.month);
  const segOf = (r) => reports.find((rep) => rep.type === r.type)?.assets.find((a) => a.ticker === r.ticker)?.segment || r.segment;
  const out = {};
  const sectors = [];
  for (const c of cmp.classes) {
    if (!c.value) continue;
    const bySector = new Map();
    for (const r of cmp.rows.filter((x) => x.type === c.type)) {
      const sec = sectorOf(r.ticker, segOf(r), svc.settings().sectorOverrides ?? {});
      const key = isDiversified(sec) ? 'etfAmplo' : c.type;
      const w = r.value / c.value;
      if (!out[key] || w > out[key].w) out[key] = { w, t: r.ticker };
      if (!isDiversified(sec)) bySector.set(sec, (bySector.get(sec) ?? 0) + w);
    }
    for (const [sec, w] of bySector) sectors.push({ w, t: `${sec} (${ASSET_TYPES[c.type].short})` });
  }
  out.setor = sectors.sort((a, b) => b.w - a.w)[0];
  return out;
}
/** Blocos visuais das regras. */
function ruleSection(title, hint, ...body) {
  return h('section', { class: 'rules-section' }, h('h3', {}, title), hint ? h('p', { class: 'muted small rules-hint' }, hint) : null, ...body);
}
function chips(items) {
  return h('div', { class: 'chips' }, items.map((c) => h('button', { type: 'button', class: `chip${c.active ? ' active' : ''}`, 'aria-pressed': String(Boolean(c.active)), onclick: c.onclick },
    h('span', {}, c.label), c.sub ? h('span', { class: 'chip-sub' }, c.sub) : null)));
}
function toggle(checked, label, hint, onchange) {
  return h('label', { class: 'rule-toggle' },
    h('input', { type: 'checkbox', class: 'switch', checked: Boolean(checked), onchange: (e) => onchange(e.target.checked) }),
    h('span', { class: 'stack', style: { gap: '1px' } }, h('span', { class: 'rule-toggle-label' }, label), hint ? h('span', { class: 'hint' }, hint) : null));
}
function aiWaitModeRow(s) {
  if (s.respectAiWait === false) return null;
  const mode = s.aiWaitMode ?? 'equilibrado';
  return h('div', { class: 'rule-sub' }, h('span', { class: 'small' }, 'Quando a IA pede "aguardar" e o relatório diz COMPRAR:'),
    chips([
      { label: 'Equilibrado', sub: 'libera se bom, barato e dividendo sustentável', active: mode === 'equilibrado', onclick: () => { svc.updateSettings({ aiWaitMode: 'equilibrado' }); render(); } },
      { label: 'Estrito', sub: 'nunca compra', active: mode === 'estrito', onclick: () => { svc.updateSettings({ aiWaitMode: 'estrito' }); render(); } },
    ]));
}
function maxPositionsRow(s) {
  const mp = { acoes: 8, fiis: 8, internacional: 5, ...(s.maxPositions ?? {}) };
  return h('div', { class: 'rule-sub' }, h('span', { class: 'small' }, 'Máximo de posições por classe (com a classe cheia, só reforça; 0 = sem limite)'),
    h('div', { class: 'rule-fields' }, TYPE_IDS.map((t) => {
      const held = state.month ? svc.compare(state.month).rows.filter((x) => x.type === t && x.value > 0).length : 0;
      return h('label', { class: 'field' }, ASSET_TYPES[t].short,
        h('input', { type: 'number', class: 'rule-num', min: 0, max: 30, step: 1, value: String(mp[t]),
          onchange: (e) => { svc.updateSettings({ maxPositions: { ...mp, [t]: Math.max(0, Math.round(Number(e.target.value) || 0)) } }); render(); } }),
        h('span', { class: 'hint' }, `você tem ${held}`));
    })));
}
/** Limites de diversificação: perfis prontos + campos com o que você tem hoje ao lado. */
function limitsRow(s) {
  const L = { acoes: 0.15, fiis: 0.12, internacional: 0.2, etfAmplo: 0.4, setor: 0.2, ...(s.limits ?? {}) };
  const now = state.month ? currentConcentration() : {};
  const same = (a, b) => Object.keys(b).every((k) => Math.abs((a[k] ?? 0) - b[k]) < 0.001);
  const field = (key, label) => {
    const over = now[key] && now[key].w > L[key] + 0.001;
    return h('label', { class: 'field' }, label,
      h('span', { class: 'suffix' }, h('input', { type: 'number', class: 'rule-num', min: 1, max: 100, step: 1, value: String(Math.round(L[key] * 100)),
        onchange: (e) => { const v = Math.min(100, Math.max(1, Number(e.target.value) || 0)) / 100; svc.updateSettings({ limits: { ...L, [key]: v } }); render(); } }), '%'),
      now[key] ? h('span', { class: `hint${over ? ' over' : ''}` }, `hoje ${now[key].t} ${pct(now[key].w, 0)}${over ? ' · acima' : ''}`) : null);
  };
  return ruleSection('Diversificação', 'O máximo que um ativo ou setor pode pesar dentro da classe. Quem passou do limite não é vendido, só para de receber.',
    chips(LIMIT_PRESETS.map(([label, v]) => ({ label, sub: `${Math.round(v.acoes * 100)}/${Math.round(v.fiis * 100)}/${Math.round(v.setor * 100)}`, active: same(L, v), onclick: () => { svc.updateSettings({ limits: { ...v } }); render(); } }))),
    h('div', { class: 'rule-fields' },
      field('acoes', 'Por ação'), field('fiis', 'Por FII'), field('internacional', 'Por ativo internacional'), field('etfAmplo', 'Por ETF amplo'), field('setor', 'Por setor')),
    h('label', { class: 'field', style: { 'max-width': '260px' } }, 'Folga abaixo do limite',
      h('span', { class: 'suffix' }, h('input', { id: 'limitMargin', type: 'number', class: 'rule-num', min: 0, max: 5, step: 0.5, value: String(Math.round((s.limitMargin ?? 0.01) * 1000) / 10),
        onchange: (e) => { svc.updateSettings({ limitMargin: Math.min(5, Math.max(0, Number(e.target.value) || 0)) / 100 }); render(); } }), 'pontos'),
      h('span', { class: 'hint' }, 'espaço para a cotação subir depois da compra')));
}

/**
 * Depois de comprar na corretora: confere quantidade e preço pago de cada linha (pode mudar)
 * e registra. As posições, o caixa em dólar/caixinha e o balanço do mês se atualizam sozinhos.
 */
function registeredCard(month) {
  const rec = svc.aportes().find((a) => a.month === month);
  if (!rec) return null;
  const last = svc.aportes()[0];
  {
    return card(`Aporte de ${monthLong(month)} registrado`, h('span', { class: 'muted small' }, new Date(rec.at).toLocaleString('pt-BR')),
      h('p', { class: 'small' }, rec.buys.map((b) => `${b.ticker} +${qtyFmt(b.qty)}`).join(' · ')),
      h('p', { class: 'muted small' }, 'As compras já estão em Minha carteira e o balanço do mês foi salvo. Comprou algo diferente? Desfaça e registre de novo, ou ajuste a posição em Minha carteira.'),
      last?.id === rec.id ? h('div', { class: 'row' }, confirmButton('Desfazer este registro', 'Clique de novo para desfazer', () => { svc.undoAporte(rec.id); state.reg = {}; toast('Registro desfeito: posições e caixa voltaram como estavam.'); render(); }, 'btn small')) : null);
  }
}

function registerCard(plan, s) {
  const month = state.month;
  const done = registeredCard(month);
  if (done) return done;
  const fx = (l) => (l.currency === 'USD' ? Number(s.usdBrl) || 0 : 1);
  const regKey = `${month}|${plan.lines.map((l) => `${l.ticker}:${l.qty}`).join(',')}`;
  if (state.regKey !== regKey) { state.reg = {}; state.regKey = regKey; } // proposta mudou: recomeça
  const rows = plan.lines.map((l) => {
    state.reg[l.ticker] ??= { on: true, qty: l.qty, price: l.price };
    return { l, r: state.reg[l.ticker] };
  });
  const intlSpent = rows.filter(({ l, r }) => r.on && l.currency === 'USD').reduce((t, { l, r }) => t + (Number(r.qty) || 0) * (Number(r.price) || 0) * fx(l), 0);
  const usdPool = (plan.usdCashBRL || 0) + (plan.remitNow ? plan.remitted : 0);
  const usdAfter = s.usdBrl ? Math.max(0, usdPool - intlSpent) / s.usdBrl : 0;
  const cash = { usdCash: Math.round(usdAfter * 100) / 100, dollarReserve: Math.round((plan.reserveAfter || 0) * 100) / 100 };
  const field = (r, key, step) => h('input', { type: 'number', min: 0, step, value: String(r[key] ?? ''), onchange: (e) => { r[key] = Number(e.target.value) || 0; render(); } });
  const total = rows.filter(({ r }) => r.on).reduce((t, { l, r }) => t + (Number(r.qty) || 0) * (Number(r.price) || 0) * fx(l), 0);
  return card('Registrar as compras na minha carteira', h('span', { class: 'muted small' }, 'depois de comprar na corretora'),
    h('p', { class: 'muted small' }, 'Confira o que você comprou de verdade: mude a quantidade ou o preço pago se for diferente da proposta, ou desmarque o que não comprou. Ao registrar, as posições somam (com o preço médio recalculado), o dólar e a caixinha ficam prontos para o próximo mês e o balanço do mês é salvo.'),
    h('div', { class: 'table-wrap' }, h('table', { class: 'reg-table' },
      h('thead', {}, h('tr', {}, ['', 'Ativo', 'Quantidade', 'Preço pago', 'Total'].map((x) => h('th', {}, x)))),
      h('tbody', {}, rows.map(({ l, r }) => h('tr', {},
        h('td', {}, h('input', { type: 'checkbox', checked: r.on, 'aria-label': `Comprei ${l.ticker}`, onchange: (e) => { r.on = e.target.checked; render(); } })),
        h('td', { class: 'tk' }, l.ticker, h('small', {}, l.ownedQty ? `tem ${qtyFmt(l.ownedQty)}` : 'novo')),
        h('td', {}, field(r, 'qty', l.fractional ? 0.0001 : 1)),
        h('td', {}, field(r, 'price', 0.01), h('span', { class: 'muted small' }, ` ${l.currency === 'USD' ? 'US$' : 'R$'}`)),
        h('td', { class: 'num' }, brl((Number(r.qty) || 0) * (Number(r.price) || 0) * fx(l)))))),
      h('tfoot', {}, h('tr', {}, h('td', { colspan: 4 }, 'Total comprado'), h('td', { class: 'num' }, brl(total)))))),
    h('p', { class: 'muted small' }, `Depois do registro: dólar na corretora US$ ${num(cash.usdCash)} · caixinha do dólar ${brl(cash.dollarReserve)}.`),
    h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: () => {
      try {
        const buys = rows.filter(({ r }) => r.on).map(({ l, r }) => ({ ticker: l.ticker, type: l.type, qty: r.qty, price: r.price, segment: l.segment }));
        const rec = svc.registerAporte(month, buys, { cash, brlAmount: plan.brlAmount });
        state.reg = {};
        toast(`Aporte registrado: ${rec.buys.length} compra(s) somadas à sua carteira.`);
        render();
      } catch (e) { toast(e.message, true); }
    } }, 'Registrar na minha carteira')));
}

/** Histórico dos aportes registrados (Minha carteira). */
function aportesHistoryCard() {
  const list = svc.aportes();
  if (!list.length) return null;
  return card('Histórico de aportes', h('span', { class: 'muted small' }, `${list.length} registrado(s)`),
    h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Mês', 'Registrado em', 'Compras', 'Aporte em reais'].map((x) => h('th', {}, x)))),
      h('tbody', {}, list.map((a) => h('tr', {},
        h('td', {}, monthLong(a.month)),
        h('td', {}, new Date(a.at).toLocaleDateString('pt-BR')),
        h('td', { class: 'small', style: { 'white-space': 'normal' } }, a.buys.map((b) => `${b.ticker} +${qtyFmt(b.qty)}`).join(' · ')),
        h('td', { class: 'num' }, a.brlAmount ? brl(a.brlAmount) : '—')))))));
}

/** Tira/inclui um ativo da proposta do mês e recalcula na hora, mantendo a proposta aberta. */
function adjustPlan(ticker, action) {
  svc.togglePlan(state.month, ticker, action);
  state.keepProposal = true;
  render();
}

/**
 * Parecer da IA (ranking do mês, carteira ou plano): pedir ao Claude do painel (ou Gemini pela API)
 * ou copiar o pedido para o GPT/Gemini do site e colar a resposta. Fica salvo no mês.
 */
function aiReviewCard(kind, { title, intro, plan, aporte }) {
  const month = state.month;
  const note = svc.note(month, kind);
  const canAsk = EMBEDDED ? Boolean(claudeAI) : hasKey();
  const paste = h('textarea', { rows: 4, placeholder: 'Cole aqui a resposta do chat…', oninput: (e) => { state.reviewPaste[kind] = e.target.value; } });
  paste.value = state.reviewPaste[kind] ?? '';
  const ask = async () => {
    state.busy = true; render();
    const j = job(`${title}: a IA está escrevendo…`);
    try { await svc.askReview(gemini(), kind, month, { plan, onStatus: (m) => j.update(m) }); j.done(`${title}: pronto.`); }
    catch (e) { j.fail(`${title}: ${e.message}`); }
    finally { state.busy = false; render(); }
  };
  return h('div', { class: 'card', id: `review-${kind}` },
    h('div', { class: 'card-head' }, h('h2', {}, title), note ? h('span', { class: 'muted small' }, `por ${note.by} · ${new Date(note.at).toLocaleString('pt-BR')}`) : null),
    note ? (note.text.length > 500 ? h('details', { class: 'fold' }, h('summary', {}, h('span', { class: 'small' }, `Ver a resposta que você colou (${note.text.length} caracteres)`)), renderPlainText(note.text)) : renderPlainText(note.text)) : h('p', { class: 'muted small' }, intro),
    h('div', { class: 'stack', style: { 'margin-top': '12px' } },
      h('div', { class: 'row' },
        canAsk ? h('button', { class: 'btn small primary', type: 'button', disabled: state.busy, onclick: ask }, note ? 'Pedir de novo ao Claude' : (EMBEDDED ? 'Pedir ao Claude' : 'Pedir à IA')) : null,
        h('button', { class: 'btn small', type: 'button', onclick: async () => {
          toast(await copyText(svc.reviewPromptFor(kind, month, { web: true, plan })) ? 'Pedido copiado. Cole no ChatGPT ou Gemini (eles pesquisam na web) e traga a resposta.' : 'Não consegui copiar.');
        } }, 'Copiar pedido para o GPT'),
        CHAT_LINKS.map(([label, href]) => h('a', { class: 'btn small', href, target: '_blank', rel: 'noopener noreferrer' }, label))),
      h('details', { open: Boolean(state.reviewPaste[kind]) || null }, h('summary', { class: 'small muted' }, 'Colar a resposta do GPT/Gemini'),
        h('div', { class: 'stack', style: { 'margin-top': '8px' } }, paste,
          h('div', { class: 'row' }, h('button', { class: 'btn small primary', type: 'button', onclick: () => {
            try { svc.saveNote(month, kind, paste.value, 'GPT/Gemini (copiar e colar)'); state.reviewPaste[kind] = ''; toast('Parecer salvo no histórico do mês.'); render(); }
            catch (e) { toast(e.message, true); }
          } }, 'Salvar parecer')))),
      kind === 'plan' && plan ? h('div', { class: 'row' },
        h('button', { class: 'btn primary', type: 'button', onclick: () => applyAiReturn(month, paste.value || note?.text || '', plan, aporte) }, 'Aplicar o retorno da IA e recalcular'),
        h('span', { class: 'muted small' }, 'Lê os ajustes da resposta (tirar, incluir, limites, nº de novos), refaz a conta respeitando as regras e mostra a versão final no topo da proposta.')) : null),
    h('p', { class: 'muted small', style: { 'margin-top': '10px' } }, 'Ferramenta de apoio. Não é recomendação de investimento — a decisão final é sua.'));
}

/**
 * Opinião final sobre o plano: a do GPT/Gemini (colada) e a do Claude (pedida aqui), lado a lado.
 * "Juntar e conferir" passa as duas pelo crivo do app (core/ai-critic.js) e recalcula.
 */
function planReviewCard(plan, aporte) {
  const month = state.month;
  const gpt = svc.note(month, 'plan'); const cla = svc.note(month, 'plan-claude');
  const canAsk = EMBEDDED ? Boolean(claudeAI) : hasKey();
  const paste = h('textarea', { rows: 4, placeholder: 'Cole aqui a resposta do ChatGPT ou Gemini…', 'aria-label': 'Resposta do GPT ou Gemini', oninput: (e) => { state.reviewPaste.plan = e.target.value; } });
  paste.value = state.reviewPaste.plan ?? '';
  const askClaude = async () => {
    state.busy = true; render();
    const j = job('Opinião do Claude sobre o plano: escrevendo…');
    try { await svc.askReview(gemini(), 'plan', month, { plan, onStatus: (m) => j.update(m) }); j.done('Opinião do Claude: pronta.'); }
    catch (e) { j.fail(`Opinião do Claude: ${e.message}`); }
    finally { state.busy = false; render(); }
  };
  const when = (n) => `${new Date(n.at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}`;
  const noteBody = (n) => h('details', { class: 'fold' }, h('summary', {}, h('span', { class: 'small' }, `Ver a resposta (${n.text.length} caracteres)`)), renderPlainText(n.text));
  const col = (label, n, actions) => h('div', { class: 'op-col' },
    h('div', { class: 'row', style: { gap: '8px' } }, h('b', {}, label),
      n ? h('span', { class: 'chip-status ok' }, `✓ recebida · ${when(n)}`) : h('span', { class: 'chip-status info' }, 'pendente')),
    n ? noteBody(n) : null, actions);
  const gptCol = col('GPT / Gemini', gpt, h('div', { class: 'stack', style: { gap: '8px' } },
    h('div', { class: 'row' },
      h('button', { class: 'btn small', type: 'button', onclick: async () => { toast(await copyText(svc.reviewPromptFor('plan', month, { web: true, plan })) ? 'Pedido copiado. Cole no ChatGPT ou Gemini e traga a resposta.' : 'Não consegui copiar.'); } }, 'Copiar pedido'),
      CHAT_LINKS.map(([l, href]) => h('a', { class: 'btn small', href, target: '_blank', rel: 'noopener noreferrer' }, l))),
    h('details', { open: Boolean(state.reviewPaste.plan) || !gpt || null }, h('summary', { class: 'small muted' }, gpt ? 'Colar outra resposta' : 'Colar a resposta'),
      h('div', { class: 'stack', style: { 'margin-top': '8px' } }, paste,
        h('div', { class: 'row' }, h('button', { class: 'btn small', type: 'button', onclick: () => {
          try { svc.saveNote(month, 'plan', paste.value, 'GPT/Gemini (copiar e colar)'); state.reviewPaste.plan = ''; toast('Opinião do GPT salva.'); render(); } catch (e) { toast(e.message, true); }
        } }, 'Salvar opinião do GPT'))))));
  const claCol = col('Claude', cla, canAsk
    ? h('div', { class: 'row' }, h('button', { class: 'btn small', type: 'button', disabled: state.busy, onclick: askClaude }, cla ? 'Pedir de novo' : 'Pedir ao Claude'),
      h('span', { class: 'muted small' }, 'o Claude daqui vê o plano inteiro, mas não pesquisa na web'))
    : h('p', { class: 'muted small' }, 'Disponível quando o app está aberto no Claude.'));
  const count = [gpt || state.reviewPaste.plan, cla].filter(Boolean).length;
  return h('div', { class: 'card', id: 'review-plan' },
    h('div', { class: 'card-head' }, h('h2', {}, 'Opinião final das IAs sobre o plano')),
    h('p', { class: 'muted small' }, 'Peça a opinião das duas IAs. O app junta as respostas, confere cada sugestão com os relatórios e a pesquisa do mês e só aplica o que se sustenta. O que as duas pedem pesa mais; o que diverge não entra.'),
    h('div', { class: 'op-grid' }, gptCol, claCol),
    h('div', { class: 'row', style: { 'margin-top': '14px' } },
      h('button', { class: 'btn primary', type: 'button', disabled: !count || null, onclick: () => applyAiReturn(month, plan, aporte) }, count > 1 ? 'Juntar as duas, conferir e recalcular' : 'Conferir e recalcular'),
      h('span', { class: 'muted small' }, !count ? 'Traga pelo menos uma opinião.' : count < 2 ? 'Só uma opinião: o app aplica com mais cautela (afrouxar limite ou abrir posições exige as duas).' : 'Mostra o que foi aceito e recusado, e por quê, no topo da proposta.')),
    h('p', { class: 'muted small', style: { 'margin-top': '10px' } }, 'Ferramenta de apoio. Não é recomendação de investimento: a decisão final é sua.'));
}

function applyAiReturn(month, plan, aporte) {
  try {
    if (state.reviewPaste.plan) { svc.saveNote(month, 'plan', state.reviewPaste.plan, 'GPT/Gemini (copiar e colar)'); state.reviewPaste.plan = ''; }
    const ops = [['GPT', svc.note(month, 'plan')], ['Claude', svc.note(month, 'plan-claude')]].filter(([, n]) => n).map(([source, n]) => ({ source, text: n.text }));
    if (!ops.length) { toast('Traga a opinião do GPT ou peça ao Claude antes.', true); return; }
    const ai = svc.applyAiReview(month, ops, { amount: aporte, before: plan.lines.map((l) => ({ ticker: l.ticker, qty: l.qty })) });
    state.keepProposal = true;
    const ok = ai.decisions.filter((x) => x.status !== 'recusado').length; const no = ai.decisions.length - ok;
    toast(ai.decisions.length ? `Conferido: ${ok} sugestão(ões) aplicada(s), ${no} recusada(s). Veja o quadro no topo da proposta.` : 'As IAs não pediram trocas: a proposta continua igual.');
    render();
    setTimeout(() => document.getElementById('ai-final')?.scrollIntoView({ behavior: 'smooth' }), 50);
  } catch (e) { toast(e.message, true); }
}

// ---------- Configurações
async function diagnose(kind) {
  const model = svc.model || DEFAULT_MODEL;
  state.busy = true;
  state.diag = { ok: true, title: 'Testando…', lines: [] };
  render();
  try {
    const g = gemini();
    if (kind === 'models') {
      state.models = await g.listModels();
      const useful = usefulModels(state.models);
      const lines = [`Úteis para o app: ${useful.join(', ')}`];
      if (useful.includes(model)) lines.push(`O modelo atual (${model}) está disponível.`);
      else {
        const best = pickModel(state.models);
        if (best) { svc.setModel(best); lines.push(`O modelo ${model} não está disponível na sua chave — passei a usar ${best}.`); }
      }
      state.diag = { ok: true, title: `${useful.length} modelos disponíveis para a sua chave`, lines };
    } else if (kind === 'conn') {
      const res = await g.generate({ parts: [{ text: 'Responda apenas: OK' }], temperature: 0, onRetry: (m) => { state.diag.lines = [m]; render(); } });
      state.diag = { ok: true, title: `Conexão ok com ${g.model}`, lines: [`Resposta: ${res.text.trim().slice(0, 60)}`] };
    } else {
      const res = await g.generate({ parts: [{ text: 'Qual foi a última taxa Selic definida pelo Copom e em que data? Responda em uma frase.' }], search: true, onRetry: (m) => { state.diag.lines = [m]; render(); } });
      state.diag = res.searched
        ? { ok: true, title: `Pesquisa na web funcionando (${g.model})`, lines: [`Resposta: ${res.text.trim().slice(0, 240)}`, `Buscas: ${res.queries.join(' · ') || '—'}`, `${res.sources.length} fonte(s).`] }
        : { ok: false, title: `O modelo respondeu, mas sem pesquisar na web (${g.model})`, lines: [`Resposta: ${res.text.trim().slice(0, 240)}`, 'Sem pesquisa, a análise usa só o conhecimento do modelo (pode estar desatualizado). Tente outro modelo.'] };
    }
  } catch (e) {
    state.diag = { ok: false, title: e.message, lines: e.raw && e.raw !== e.message ? [`Resposta da API: ${e.raw}`] : [] };
  } finally {
    state.busy = false;
    render();
  }
}

function renderSettings() {
  const keyInput = h('input', { type: 'password', placeholder: hasKey() ? '•••••••• (salva)' : 'Cole aqui a sua chave', autocomplete: 'off', style: { flex: '1 1 260px' } });
  const modelSelect = h('select', {}, [...new Set([svc.model || DEFAULT_MODEL, ...MODEL_OPTIONS, ...usefulModels(state.models ?? [])])].map((m) => h('option', { value: m, selected: (svc.model || DEFAULT_MODEL) === m }, m)));
  const customModel = h('input', { type: 'text', placeholder: 'ou digite outro modelo (ex.: gemini-3.8-flash)', style: { flex: '1 1 260px' } });

  const api = EMBEDDED ? card('IA e dados neste painel', null, h('ul', { class: 'alert-list' },
    h('li', { class: claudeAI ? 'falta' : 'preco' }, claudeAI ? '✓ Leitura dos PDFs e análise pelo Claude do painel (o Claude pede permissão no primeiro uso; usa o seu plano do Claude).' : '! O Claude do painel não está disponível aqui: use a leitura e a análise por copiar e colar.'),
    h('li', { class: dbBacked ? 'falta' : 'preco' }, dbBacked ? '✓ Histórico salvo na sua conta do Claude, numa área privada: abre igual em qualquer aparelho.' : '! Dados salvos só neste navegador.'),
    h('li', {}, 'A API do Gemini não funciona aqui (o painel bloqueia). Para pesquisa na web, use o copiar e colar com o Gemini ou ChatGPT do site.'))) : card('API do Gemini', null,
    h('div', { class: 'stack' },
      h('p', { class: 'muted small' }, 'Crie uma chave gratuita em ', h('a', { href: 'https://aistudio.google.com/apikey', target: '_blank', rel: 'noopener noreferrer' }, 'aistudio.google.com/apikey'), '. Ela fica salva só neste navegador e não entra no backup.'),
      h('div', { class: 'row' }, keyInput,
        h('button', { class: 'btn primary', type: 'button', onclick: () => { if (!keyInput.value.trim()) return; store.apiKey = keyInput.value.trim(); toast('Chave salva.'); render(); } }, 'Salvar chave'),
        hasKey() ? h('button', { class: 'btn ghost', type: 'button', onclick: () => { store.apiKey = ''; toast('Chave removida.'); render(); } }, 'Remover') : null),
      h('div', { class: 'row' }, h('span', { class: 'muted small' }, 'Modelo:'), modelSelect, customModel,
        h('button', { class: 'btn', type: 'button', onclick: () => { svc.setModel(customModel.value.trim() || modelSelect.value); toast('Modelo salvo.'); render(); } }, 'Usar')),
      h('div', { class: 'row' },
        h('button', { class: 'btn', type: 'button', disabled: !hasKey() || state.busy, onclick: () => diagnose('conn') }, 'Testar conexão'),
        h('button', { class: 'btn', type: 'button', disabled: !hasKey() || state.busy, onclick: () => diagnose('search') }, 'Testar pesquisa na web'),
        h('button', { class: 'btn', type: 'button', disabled: !hasKey() || state.busy, onclick: () => diagnose('models') }, 'Ver modelos da minha chave')),
      state.diag ? h('div', { class: state.diag.ok ? 'notice ok' : 'notice' }, h('b', {}, state.diag.title), state.diag.lines.map((l) => h('div', { class: 'small' }, l))) : null,
      h('p', { class: 'muted small' }, 'Recomendado: gemini-flash-latest (sempre o Flash mais novo). Pro lê tabelas e raciocina melhor, mas tem limites menores. No plano gratuito os limites por minuto e por dia são baixos — se a análise parar por cota, use "Continuar de onde parou" mais tarde, troque o modelo ou ative o faturamento no AI Studio.')));

  const data = card('Dados', null,
    h('div', { class: 'stack' },
      h('p', { class: 'muted small' }, 'Tudo fica no localStorage deste navegador. Para levar para outro aparelho, exporte o backup e restaure lá.'),
      h('div', { class: 'row' },
        EMBEDDED ? h('button', { class: 'btn', type: 'button', onclick: async () => {
          toast(await copyText(svc.exportBackup()) ? 'Backup copiado. Cole num arquivo de texto e salve como .json.' : 'Não consegui copiar o backup.');
        } }, 'Copiar backup') : h('button', { class: 'btn', type: 'button', onclick: () => {
          const blob = new Blob([svc.exportBackup()], { type: 'application/json' });
          const a = h('a', { href: URL.createObjectURL(blob), download: `carteira-ia-backup-${new Date().toISOString().slice(0, 10)}.json` });
          a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        } }, 'Exportar backup'),
        h('button', { class: 'btn', type: 'button', onclick: () => {
          const input = h('input', { type: 'file', accept: '.json,application/json' });
          input.addEventListener('change', async () => {
            try { svc.restoreBackup(await input.files[0].text()); toast('Backup restaurado.'); render(); } catch (e) { toast(`Backup inválido: ${e.message}`, true); }
          });
          input.click();
        } }, 'Restaurar backup'),
        confirmButton('Apagar tudo', 'Clique de novo para apagar relatórios, análises e carteira', () => { svc.clearAll(); toast('Dados apagados.'); render(); }, 'btn ghost')),
      h('p', { class: 'muted small' }, 'Também dá para subir um relatório já extraído em .json (mesmo formato do "Corrigir dados", com "type" e "month") pelo botão Subir relatórios.')));

  return [securityCard(), api, data];
}

/** Senha de acesso, bloqueio automático e "ocultar valores". */
function securityCard() {
  const s = svc.settings();
  const lock = s.lock;
  const pw = (ph, ac = 'new-password') => h('input', { type: 'password', placeholder: ph, autocomplete: ac, style: { flex: '1 1 180px' } });
  const cur = pw('Senha atual', 'current-password'), n1 = pw(`Nova senha (mín. ${MIN_PASSWORD})`), n2 = pw('Repita a nova senha');
  const hint = h('input', { type: 'text', placeholder: 'Dica para lembrar (opcional, aparece na tela de senha)', maxlength: 80, style: { flex: '1 1 260px' }, value: lock?.hint ?? '' });
  const save = async () => {
    try {
      if (lock && !(await checkPassword(cur.value, lock))) throw new Error('A senha atual não confere.');
      if (n1.value !== n2.value) throw new Error('As duas senhas novas não são iguais.');
      const next = await makeLock(n1.value, hint.value);
      svc.updateSettings({ lock: next });
      try { sessionStorage.setItem(UNLOCK_KEY, next.hash); } catch { /* ignora */ }
      refreshLockBtn();
      toast(lock ? 'Senha trocada.' : 'Senha ativada. O app pede a senha ao abrir e depois de um tempo parado.');
      render();
    } catch (e) { toast(e.message, true); }
  };
  const remove = async () => {
    if (!(await checkPassword(cur.value, lock))) { toast('Digite a senha atual para remover.', true); return; }
    svc.updateSettings({ lock: null }); refreshLockBtn(); toast('Senha removida.'); render();
  };
  return card('Senha e privacidade', lock ? h('span', { class: 'badge rec-COMPRAR' }, 'senha ativa') : h('span', { class: 'badge rec-MANTER' }, 'sem senha'),
    h('div', { class: 'stack' },
      h('p', { class: 'muted small' }, 'A senha impede que alguém que abra o app (no seu computador ou no seu link) veja a carteira. Ela é guardada só como uma "impressão digital" (hash), nunca em texto. É uma trava simples, não um cofre: quem tiver acesso ao seu navegador ou à sua conta ainda consegue chegar aos dados.'),
      lock ? h('div', { class: 'row' }, cur) : null,
      h('div', { class: 'row' }, n1, n2),
      h('div', { class: 'row' }, hint),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', type: 'button', onclick: save }, lock ? 'Trocar senha' : 'Ativar senha'),
        lock ? h('button', { class: 'btn ghost', type: 'button', onclick: remove }, 'Remover senha') : null,
        lock ? h('button', { class: 'btn', type: 'button', onclick: () => lockApp() }, 'Bloquear agora') : null),
      lock ? h('label', { class: 'check' }, 'Bloquear sozinho depois de',
        h('select', { onchange: (e) => { svc.updateSettings({ autoLockMin: Number(e.target.value) }); toast('Bloqueio automático atualizado.'); } },
          [[5, '5 minutos'], [15, '15 minutos'], [30, '30 minutos'], [60, '1 hora'], [0, 'nunca']].map(([v, l]) => h('option', { value: String(v), selected: (Number(s.autoLockMin ?? 15)) === v }, l))),
        'sem mexer') : null,
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s.startHidden === true, onchange: (e) => { svc.updateSettings({ startHidden: e.target.checked }); toast(e.target.checked ? 'O app vai abrir com os valores ocultos.' : 'O app abre com os valores visíveis.'); } }),
        'Abrir sempre com os valores ocultos'),
      h('p', { class: 'muted small' }, 'Botão "Ocultar valores" (no topo): troca reais, dólares e quantidades por •••, inclusive nos campos. As porcentagens e os nomes dos ativos continuam, para você mostrar a tela a alguém sem expor quanto tem.')));
}

// ---------- diálogos
function openTextDialog({ title, hint, value, onSave, replaceOption = false }) {
  const dlg = $('#textDialog');
  $('#textDialogTitle').textContent = title;
  $('#textDialogHint').textContent = hint;
  $('#textDialogInput').value = value;
  $('#textDialogReplaceWrap').hidden = !replaceOption;
  $('#textDialogReplace').checked = false;
  dlg.onclose = () => {
    if (dlg.returnValue !== 'ok') return;
    try { onSave($('#textDialogInput').value, $('#textDialogReplace').checked); } catch (e) { toast(e.message, true); }
  };
  dlg.returnValue = '';
  dlg.showModal();
}

// ---------- upload
let pending = [];
function openUpload(files) {
  if (EMBEDDED && !claudeAI) {
    const pdfs = [...files].filter((f) => !/\.json$/i.test(f.name));
    if (pdfs.length) toast('Aqui no painel o app não lê PDFs pela API. Use "Ler um PDF pelo chat" na aba Carteiras.', true);
    files = [...files].filter((f) => /\.json$/i.test(f.name));
    if (!files.length) { setTab('reports'); return; }
  }
  pending = [...files].map((file) => {
    const isJson = /\.json$/i.test(file.name) || file.type === 'application/json';
    return { file, isJson, type: detectType(file.name) ?? 'acoes', month: detectMonth(file.name) ?? new Date().toISOString().slice(0, 7) };
  });
  // Arquivos do mesmo lote com meses diferentes: quase sempre é a casa que esqueceu de trocar o nome.
  // Sugere o mês mais novo para todos (e, de qualquer jeito, na leitura vale o mês escrito na capa).
  const pdfMonths = pending.filter((p) => !p.isJson).map((p) => p.month);
  const newest = pdfMonths.sort().at(-1);
  for (const p of pending) if (!p.isJson && p.month < newest) { p.fileMonth = p.month; p.month = newest; }
  const list = $('#uploadList');
  list.replaceChildren(...pending.map((p) => h('div', { class: 'upload-item' },
    h('span', { title: p.file.name }, `${p.isJson ? '🧾' : '📄'} ${p.file.name} (${(p.file.size / 1e6).toFixed(1)} MB)`),
    p.isJson ? h('span', { class: 'muted small' }, 'tipo e mês no JSON') : h('select', { 'aria-label': 'Tipo', onchange: (e) => { p.type = e.target.value; } }, TYPE_IDS.map((t) => h('option', { value: t, selected: p.type === t }, ASSET_TYPES[t].label))),
    p.isJson ? h('span') : h('input', { type: 'month', value: p.month, 'aria-label': 'Mês', onchange: (e) => { p.month = e.target.value; } }),
    p.fileMonth ? h('span', { class: 'muted small', style: { 'flex-basis': '100%' } }, `O nome diz ${monthLong(p.fileMonth)}, mas os outros arquivos são de ${monthLong(p.month)}: usei ${monthLong(p.month)}. Na leitura vale o mês escrito na capa.`) : null)));
  const needsKey = pending.some((p) => !p.isJson) && !hasKey();
  $('#uploadKeyNotice').hidden = !needsKey;
  $('#uploadConfirm').textContent = pending.every((p) => p.isJson) ? 'Importar' : 'Ler com IA';
  $('#uploadDialog').returnValue = '';
  $('#uploadDialog').showModal();
}

$('#uploadDialog').addEventListener('close', async () => {
  if ($('#uploadDialog').returnValue !== 'ok') return;
  const items = pending; pending = [];
  if (items.some((p) => !p.isJson) && !hasKey()) { toast('Configure a chave da API do Gemini para ler PDFs.', true); setTab('settings'); return; }
  const { pdfToImages } = items.some((p) => !p.isJson) ? await import('./core/pdf.js') : {};
  let lastMonth = null; let lastType = null;
  await Promise.all(items.map(async (p) => {
    if (p.isJson) {
      try {
        const res = svc.importReportJson(JSON.parse(await p.file.text()), { filename: p.file.name });
        const last = svc.report(res.at(-1).id); lastMonth = last.month; lastType = last.type;
        toast(`${p.file.name}: ${res.length} relatório(s) importado(s).`);
      } catch (e) { toast(`${p.file.name}: ${e.message}`, true); }
      return;
    }
    const label = `${ASSET_TYPES[p.type].label} · ${monthLong(p.month)}`;
    const j = job(`${label}: preparando o PDF…`);
    const t0 = Date.now();
    const read = async (maxPages) => {
      const { images, pages } = await pdfToImages(p.file, { maxPages, onPage: (n, total) => j.update(`${label}: convertendo página ${n}/${total}`, (n / total) * 0.3) });
      j.update(`${label}: a IA está lendo ${images.length} de ${pages} páginas…`, 0.4);
      return svc.extractReport(gemini(), { images, pagesTotal: pages, type: p.type, month: p.month, filename: p.file.name, onStatus: (m) => j.update(`${label}: ${m}`) });
    };
    try {
      let res;
      const full = $('#uploadFull').checked;
      try {
        res = await read(full ? undefined : FAST_PAGES);
      } catch (e) {
        if (full || !/Nenhum ativo/.test(e.message)) throw e;
        res = null;
      }
      // Leitura rápida não achou a tabela (ou os pesos não fecham): lê o PDF inteiro.
      if (!full && (!res || !checkReport(res.report)[0].ok)) {
        j.update(`${label}: a tabela não fechou nas primeiras páginas — lendo o PDF inteiro…`, 0.5);
        res = await read(undefined);
      }
      const bad = checkReport(res.report).filter((c) => !c.ok).length;
      const moved = res.monthChanged ? ` · a capa é de ${monthLong(res.monthChanged.to)} (o arquivo dizia ${monthLong(res.monthChanged.from)}): salvei em ${monthLong(res.monthChanged.to)}` : '';
      j.done(`${ASSET_TYPES[p.type].label} · ${monthLong(res.report.month)}: ${res.report.assets.length} ativos em ${Math.round((Date.now() - t0) / 1000)} s${bad ? ` · ${bad} ponto(s) para conferir` : ' · conferência ok'}${res.replaced ? ' (substituiu o anterior)' : ''}${moved}.`);
      lastMonth = res.report.month; lastType = p.type;
    } catch (e) {
      j.fail(`${label}: ${e.message}${e.raw && e.raw !== e.message ? ` — resposta do Google: ${e.raw.slice(0, 300)}` : ''}`);
    }
    render();
  }));
  if (lastMonth) { state.month = lastMonth; state.type = lastType; }
  if (state.tab !== 'reports') setTab('reports'); else render();
});

$('#uploadBtn').addEventListener('click', () => $('#fileInput').click());
$('#fileInput').addEventListener('change', (e) => { if (e.target.files.length) openUpload(e.target.files); e.target.value = ''; });
$('#monthSelect').addEventListener('change', (e) => { state.month = e.target.value; state.expanded.clear(); render(); });
for (const b of document.querySelectorAll('.tabs button')) b.addEventListener('click', () => setTab(b.dataset.tab));

// Arrastar e soltar PDFs em qualquer lugar da página.
document.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
document.addEventListener('drop', (e) => {
  const files = [...(e.dataTransfer?.files ?? [])].filter((f) => /\.(pdf|json)$/i.test(f.name));
  if (!files.length) return;
  e.preventDefault();
  openUpload(files);
});


async function boot() {
  let storage;
  try { storage = window.localStorage; storage.getItem('probe'); } catch { storage = memoryStorage(); }
  if (EMBEDDED && window.claude?.use) {
    $('#tab-reports').replaceChildren(h('p', { class: 'muted' }, 'Carregando seus dados…'));
    const [db, user, assets, sample] = await Promise.all(['db', 'user', 'assets', 'sample'].map((n) => window.claude.use(n).catch(() => null)));
    if (sample) claudeAI = createClaudeAI(sample);
    try {
      const dbs = db && user ? await createDbStorage({ db, user, assets, onError: (m) => toast(m, true), onStale: showStale }) : null;
      if (dbs) { storage = dbs; dbBacked = true; }
    } catch (e) { toast(`Não consegui abrir o banco do Claude (${e?.code ?? e?.message}); usando só este navegador.`, true); }
  }
  store = createStore(storage);
  svc = createService(store);
  // Primeira abertura com o banco: traz o que já estava salvo só neste navegador.
  if (dbBacked && !svc.months().length && !svc.holdings().length) {
    try {
      const old = window.localStorage.getItem(STORAGE_KEY);
      if (old) { store.replaceAll(JSON.parse(old)); toast('Trouxe para o histórico os dados que estavam neste navegador.'); }
    } catch { /* sem dados antigos */ }
  }
  if (EMBEDDED && !claudeAI) { $('#uploadBtn').textContent = 'Importar .json'; $('#fileInput').accept = '.json,application/json'; }
  let hidden = false;
  try { hidden = localStorage.getItem('carteira-ia:privacy') === '1'; } catch { /* sem armazenamento */ }
  state.privacy = hidden || svc.settings().startHidden === true;
  document.body.classList.toggle('privacy', state.privacy);
  $('#privacyBtn').setAttribute('aria-pressed', String(state.privacy));
  $('#privacyBtn').textContent = state.privacy ? 'Mostrar valores' : 'Ocultar valores';
  refreshLockBtn();
  if (!sessionUnlocked()) await lockApp(); else render();
}
$('#privacyBtn').addEventListener('click', () => setPrivacy(!state.privacy));
$('#lockBtn').addEventListener('click', () => lockApp());
boot();
