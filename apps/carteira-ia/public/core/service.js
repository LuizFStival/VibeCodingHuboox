// Casos de uso do app. A interface (app.js) só fala com este módulo.
// O cliente do Gemini é passado de fora (createGemini), o que permite testar com um fake.

import { normalizeReport, reportId, TYPE_IDS, normalizeTicker, parseNumber, findAssets, validMonth } from './report.js';
import { EXTRACTION_SCHEMA, ANALYSIS_SCHEMA, extractionPrompt, manualExtractionPrompt, analysisPrompt, manualAnalysisPrompt, structurePrompt, normalizeAnalysis, aporteReviewPrompt } from './prompts.js';
import { parseJsonLoose } from './gemini.js';
import { comparePortfolio, planAporte, classifyTicker, buildUniverse } from './portfolio.js';
import { buildRanking } from './ranking.js';
import { rankingReviewPrompt, portfolioReviewPrompt, planReviewPrompt, parseAiAdjustments } from './prompts.js';
import { critiqueAiOpinions } from './ai-critic.js';

const CHUNK = 5; // ativos por chamada de análise (respostas menores = menos cortes)
const uid = () => Math.random().toString(36).slice(2, 10);
const todayISO = () => new Date().toISOString().slice(0, 10);

export function createService(store) {
  const d = () => store.data;

  const reportsFor = (month) => TYPE_IDS.map((t) => d().reports.find((r) => r.month === month && r.type === t)).filter(Boolean);

  /** Análises da IA do mês, achatadas por ticker. */
  function analysesFor(month) {
    const out = {};
    for (const r of reportsFor(month)) {
      const an = d().analyses[r.id];
      // data da pesquisa em cada item (para saber se está desatualizada)
      for (const [t, it] of Object.entries(an?.items ?? {})) out[t] = { ...it, analyzedAt: it.analyzedAt ?? an.at ?? null };
    }
    return out;
  }

  function saveReport(normalized, { filename = '' } = {}) {
    const id = reportId(normalized.month, normalized.type);
    return store.update((data) => {
      const replaced = data.reports.some((r) => r.id === id);
      data.reports = data.reports.filter((r) => r.id !== id);
      data.reports.push({ id, filename, importedAt: new Date().toISOString(), ...normalized });
      if (!normalized.extraction?.pagesSent) store.removePages?.(id);
      // A análise antiga se refere a outros dados: descarta só os tickers que saíram.
      const an = data.analyses[id];
      if (an) for (const t of Object.keys(an.items)) if (!normalized.assets.some((a) => a.ticker === t)) delete an.items[t];
      return { id, replaced };
    });
  }

  return {
    months() {
      return [...new Set(d().reports.map((r) => r.month))].sort().reverse();
    },
    reportsFor,
    /**
     * Qual versão de cada relatório está valendo no mês: arquivo, quando foi lido,
     * quantos ativos e se a pesquisa da IA é posterior a essa leitura.
     */
    inUse(month) {
      const latest = [...new Set(d().reports.map((r) => r.month))].sort().reverse()[0] ?? null;
      const types = TYPE_IDS.map((type) => {
        const r = d().reports.find((x) => x.month === month && x.type === type);
        if (!r) return { type, report: null };
        const items = d().analyses[r.id]?.items ?? {};
        const anAt = d().analyses[r.id]?.at ?? null;
        const tickers = r.assets.map((a) => a.ticker);
        const done = tickers.filter((t) => items[t]);
        const stale = done.filter((t) => { const at = items[t].analyzedAt ?? anAt; return at && r.importedAt && at < r.importedAt; });
        const research = !done.length ? 'pendente' : stale.length ? 'antiga' : done.length < tickers.length ? 'parcial' : 'ok';
        return { type, report: r, tickers, researched: done.length - stale.length, stale: stale.length, research };
      });
      return { month, latest, isLatest: month === latest, older: [...new Set(d().reports.map((r) => r.month))].filter((m) => m < month).sort().reverse(), types };
    },
    report: (id) => d().reports.find((r) => r.id === id) ?? null,
    analysis: (id) => d().analyses[id] ?? null,
    analysesFor,

    /**
     * images: [{ mimeType, data(base64) }] das páginas do PDF, na ordem (página 1, 2, …).
     * Cada imagem vai com o rótulo "Página N" para a IA dizer onde achou cada ativo;
     * as páginas da tabela ficam guardadas para conferência.
     */
    async extractReport(gemini, { images, type, month, filename, signal, onStatus, pagesTotal }) {
      const partial = pagesTotal && images.length < pagesTotal;
      const t0 = Date.now();
      const ask = async (from, to, withThesis) => (await gemini.generate({
        parts: [{ text: extractionPrompt(type, { withThesis }) }, ...images.slice(from, to).flatMap((img, i) => [{ text: `Página ${from + i + 1}` }, { inlineData: img }])],
        schema: EXTRACTION_SCHEMA,
        temperature: 0,
        fast: true,
        parallel: true,
        signal,
        onRetry: onStatus,
      })).json();
      // O painel do Claude aceita um número limitado de imagens por pedido: PDF maior vai em partes.
      const max = (await gemini.maxImages?.().catch(() => 0)) || images.length;
      let raw = await ask(0, Math.min(max, images.length), !partial && images.length <= max);
      // Sem ativos (a tabela ficou depois do limite, ou a IA não a achou): procura a tabela em blocos.
      if (!findAssets(raw).length && images.length > 1) {
        const step = Math.max(1, Math.min(max, 8));
        for (let from = 0; from < images.length && !findAssets(raw).length; from += step) {
          onStatus?.(`procurando a tabela nas páginas ${from + 1} a ${Math.min(from + step, images.length)}…`);
          const part = await ask(from, Math.min(from + step, images.length), false);
          const found = findAssets(part);
          if (found.length) raw = { ...part, ...raw, assets: found, tablePages: part.tablePages, summary: raw.summary || part.summary };
        }
      }
      // Vale o mês escrito na capa: a casa às vezes publica o arquivo com o nome do mês anterior.
      const fromCover = validMonth(raw.referenceMonth);
      const monthChanged = fromCover && fromCover !== month ? { from: month, to: fromCover } : null;
      const normalized = normalizeReport(raw, { type, month: fromCover ?? month });
      normalized.extraction = {
        model: gemini.model, seconds: Math.round((Date.now() - t0) / 1000),
        pagesSent: images.length, pagesTotal: pagesTotal ?? images.length, at: new Date().toISOString(),
      };
      const saved = saveReport(normalized, { filename });
      const wanted = [...new Set([...normalized.tablePages, ...normalized.assets.map((a) => a.page)].filter((n) => n && n <= images.length))].slice(0, 2);
      store.savePages(saved.id, wanted.map((n) => ({ page: n, mimeType: images[n - 1].mimeType, data: images[n - 1].data })));
      return { ...saved, report: normalized, monthChanged };
    },
    tablePages: (id) => store.pages(id),

    /** Leitura do PDF por um chat: pedido pronto e importação da resposta colada. */
    manualExtractionPrompt: (type) => manualExtractionPrompt(type),
    importManualReport(text, { type, month }) {
      let raw;
      try { raw = parseJsonLoose(text); } catch (e) { throw new Error(`Não encontrei o JSON na resposta colada (${e.message}) Copie a resposta inteira do chat.`); }
      const normalized = normalizeReport(raw, { type, month });
      normalized.extraction = { model: 'chat (copiar e colar)', manual: true, at: new Date().toISOString() };
      return { ...saveReport(normalized, { filename: 'lido pelo chat' }), report: normalized };
    },

    importReportJson(json, { filename = 'importado.json' } = {}) {
      const items = Array.isArray(json) ? json : Array.isArray(json?.reports) ? json.reports : [json];
      return items.map((raw) => saveReport(normalizeReport(raw, { type: raw.type, month: raw.month }), { filename: raw.filename ?? filename }));
    },

    updateReport(id, raw) {
      const cur = this.report(id);
      if (!cur) throw new Error('Relatório não encontrado.');
      const normalized = normalizeReport(raw, { type: cur.type, month: cur.month });
      if (cur.extraction) normalized.extraction = { ...cur.extraction, edited: true }; // mantém o registro da leitura e as páginas
      return saveReport(normalized, { filename: cur.filename });
    },

    removeReport(id) {
      store.update((data) => {
        data.reports = data.reports.filter((r) => r.id !== id);
        delete data.analyses[id];
      });
      store.removePages(id);
    },

    /**
     * Analisa um relatório com pesquisa na web, em lotes de CHUNK ativos.
     * Salva o progresso a cada lote: se a cota acabar no meio, o que já veio fica,
     * e `pending` guarda os tickers que faltam para "Continuar de onde parou".
     * onProgress(feitos, total, tickersDoLote) · onStatus(mensagem) para esperas/novas tentativas.
     */
    async analyzeReport(gemini, id, { tickers, onProgress, onStatus, signal } = {}) {
      const report = this.report(id);
      if (!report) throw new Error('Relatório não encontrado.');
      const assets = report.assets.filter((a) => !tickers || tickers.includes(a.ticker));
      const result = { at: new Date().toISOString(), model: gemini.model, overview: '', items: {}, errors: [], fatal: null, searched: 0 };

      let noSearch = false;
      const ask = async (chunk) => {
        const wanted = chunk.map((a) => a.ticker);
        const parts = [{ text: analysisPrompt(report, chunk, todayISO()) }];
        let res;
        if (!noSearch) {
          try {
            res = await gemini.generate({ parts, search: true, temperature: 0.3, signal, onRetry: onStatus });
          } catch (e) {
            if (!e.searchUnsupported && !e.searchQuota) throw e;
            // Sem pesquisa disponível: segue o resto da análise sem ela (marcado em cada ativo).
            noSearch = true;
            result.errors.push(`${e.message} A análise seguiu sem pesquisa na web, só com o conhecimento do modelo.`);
            onStatus?.('pesquisa do Google indisponível na sua chave — seguindo sem pesquisa');
          }
        }
        if (!res) res = await gemini.generate({ parts: [{ text: `${parts[0].text}\n\nATENÇÃO: você está sem acesso à web agora. Use o que sabe, deixe claro até quando vão seus dados e use confiança "baixa" quando não tiver certeza.` }], schema: ANALYSIS_SCHEMA, temperature: 0.3, signal, onRetry: onStatus });
        let raw;
        try {
          raw = res.json();
        } catch {
          // Com a pesquisa ligada o modelo às vezes responde em texto: pede para estruturar.
          onStatus?.(`Organizando a resposta de ${wanted.join(', ')}…`);
          raw = (await gemini.generate({ parts: [{ text: structurePrompt(res.text, wanted) }], schema: ANALYSIS_SCHEMA, temperature: 0, signal, onRetry: onStatus })).json();
        }
        const norm = normalizeAnalysis(raw, wanted, res.sources);
        for (const it of Object.values(norm.items)) { it.searched = Boolean(res.searched); it.queries = res.queries ?? []; }
        if (res.searched) result.searched += Object.keys(norm.items).length;
        return norm;
      };

      const persist = (pending) => store.update((data) => {
        const prev = data.analyses[id];
        data.analyses[id] = {
          at: result.at, model: gemini.model,
          overview: result.overview || prev?.overview || '',
          items: { ...(prev?.items ?? {}), ...result.items },
          errors: result.errors.slice(0, 20),
          pending,
        };
      });

      const pendingOf = () => assets.filter((a) => !result.items[a.ticker]).map((a) => a.ticker);
      for (let i = 0; i < assets.length; i += CHUNK) {
        const chunk = assets.slice(i, i + CHUNK);
        onProgress?.(i, assets.length, chunk.map((a) => a.ticker));
        try {
          const norm = await ask(chunk);
          Object.assign(result.items, norm.items);
          if (!result.overview && norm.overview) result.overview = norm.overview;
          const missing = chunk.filter((a) => !norm.items[a.ticker]).map((a) => a.ticker);
          if (missing.length) result.errors.push(`A IA não respondeu sobre ${missing.join(', ')}.`);
        } catch (e) {
          if (e.name === 'AbortError') throw e;
          const msg = `${chunk.map((a) => a.ticker).join(', ')}: ${e.message}`;
          result.errors.push(e.raw && e.raw !== e.message ? `${msg} [${e.raw.slice(0, 200)}]` : msg);
          // Sem chance de dar certo nos próximos lotes: para e avisa.
          if (e.daily || e.status === 401 || e.status === 404) { result.fatal = e.message; break; }
        }
        persist(pendingOf());
      }
      const pending = pendingOf();
      persist(pending);
      result.pending = pending;
      onProgress?.(assets.length - pending.length, assets.length, []);
      return result;
    },

    // ---------------- modo manual (copiar e colar no Gemini/ChatGPT do site)

    /** Pedido pronto para colar num chat com pesquisa na web. Por padrão, só os ativos que faltam. */
    manualPrompt(id, { all = false } = {}) {
      const report = this.report(id);
      if (!report) throw new Error('Relatório não encontrado.');
      const done = d().analyses[id]?.items ?? {};
      const assets = all ? report.assets : report.assets.filter((a) => !done[a.ticker]);
      return { prompt: manualAnalysisPrompt(report, assets.length ? assets : report.assets, todayISO()), count: assets.length || report.assets.length };
    },

    /** Lê a resposta colada (JSON, com ou sem ```), junta à análise e diz o que faltou. */
    importManualAnalysis(id, text) {
      const report = this.report(id);
      if (!report) throw new Error('Relatório não encontrado.');
      let raw;
      try { raw = parseJsonLoose(text); } catch (e) { throw new Error(`Não encontrei o JSON na resposta colada (${e.message}) Copie a resposta inteira do chat, incluindo o bloco de código.`); }
      if (Array.isArray(raw)) raw = { ativos: raw };
      const norm = normalizeAnalysis(raw, report.assets.map((a) => a.ticker));
      const got = Object.keys(norm.items);
      if (!got.length) throw new Error('A resposta não tem nenhum ativo desta carteira (confira se colou a carteira certa).');
      for (const it of Object.values(norm.items)) { it.searched = true; it.manual = true; }
      store.update((data) => {
        const prev = data.analyses[id];
        const items = { ...(prev?.items ?? {}), ...norm.items };
        data.analyses[id] = {
          at: new Date().toISOString(), model: 'manual (chat com pesquisa)',
          overview: norm.overview || prev?.overview || '',
          usdBrl: norm.usdBrl ?? prev?.usdBrl ?? null,
          items, errors: [],
          pending: report.assets.filter((a) => !items[a.ticker]).map((a) => a.ticker),
        };
      });
      return { count: got.length, pending: d().analyses[id].pending };
    },

    // ---------------- carteira do usuário
    holdings: () => d().holdings,

    upsertHolding(h) {
      const ticker = normalizeTicker(h.ticker);
      if (!ticker) throw new Error('Informe o código do ativo.');
      const qty = parseNumber(h.qty);
      if (!(qty > 0)) throw new Error(`${ticker}: quantidade inválida.`);
      const row = {
        id: h.id ?? uid(), ticker, type: TYPE_IDS.includes(h.type) ? h.type : classifyTicker(ticker, buildUniverse(d().reports)),
        qty, avgPrice: parseNumber(h.avgPrice), price: parseNumber(h.price),
        segment: String(h.segment ?? '').trim().slice(0, 40) || null,
      };
      store.update((data) => {
        const i = data.holdings.findIndex((x) => x.id === row.id || x.ticker === row.ticker);
        // mantém o que não veio no formulário (ex.: congelado)
        if (i >= 0) data.holdings[i] = { ...data.holdings[i], ...row, id: data.holdings[i].id, segment: h.segment === undefined ? data.holdings[i].segment ?? null : row.segment }; else data.holdings.push(row);
      });
      return row;
    },

    /** Congelar: a posição fica no patrimônio e no balanço, mas nunca recebe aporte novo. */
    setFrozen(ticker, frozen) {
      store.update((data) => {
        const hd = data.holdings.find((x) => x.ticker === ticker);
        if (!hd) throw new Error(`${ticker} não está na sua carteira.`);
        if (frozen) { hd.frozen = true; hd.frozenAt = new Date().toISOString(); } else { delete hd.frozen; delete hd.frozenAt; }
      });
    },

    removeHolding(id) { store.update((data) => { data.holdings = data.holdings.filter((h) => h.id !== id); }); },

    /**
     * Importa texto colado: uma posição por linha, "TICKER QTD [PREÇO_MÉDIO] [PREÇO_ATUAL]",
     * separado por espaço, tab, ponto e vírgula ou vírgula (números em formato BR ou US).
     */
    importHoldingsText(text, { replace = false } = {}) {
      const universe = buildUniverse(d().reports);
      const rows = []; const errors = [];
      for (const [n, line] of String(text).split(/\r?\n/).entries()) {
        const t = line.trim();
        const cells = (/[\t; ]/.test(t) ? t.split(/\t|;|\s+|,(?=\s)/) : t.split(',')).map((c) => c.trim()).filter(Boolean);
        if (!cells.length || !/[a-z]/i.test(cells[0]) || /^(ticker|ativo|c[oó]digo)$/i.test(cells[0])) continue;
        const ticker = normalizeTicker(cells[0]);
        const qty = parseNumber(cells[1]);
        if (!(qty > 0)) { errors.push(`Linha ${n + 1}: quantidade inválida`); continue; }
        rows.push({ ticker, qty, avgPrice: parseNumber(cells[2]), price: parseNumber(cells[3]), type: classifyTicker(ticker, universe) });
      }
      if (replace) store.update((data) => { data.holdings = []; });
      for (const r of rows) this.upsertHolding(r);
      return { count: rows.length, errors };
    },

    // ---------------- ranking e pareceres da IA (ranking do mês, carteira, plano de aporte)
    ranking(month) { return buildRanking(reportsFor(month), analysesFor(month)); },
    note: (month, kind) => d().notes?.[month]?.[kind] ?? null,
    saveNote(month, kind, text, by) {
      const clean = String(text ?? '').trim().slice(0, 20000);
      if (!clean) throw new Error('Cole a resposta antes de salvar.');
      store.update((data) => { data.notes ??= {}; data.notes[month] = { ...(data.notes[month] ?? {}), [kind]: { text: clean, by, at: new Date().toISOString() } }; });
    },
    /** kind: 'ranking' | 'portfolio' | 'plan'. web = versão para um chat que pesquisa. */
    reviewPromptFor(kind, month, { web = false, plan } = {}) {
      const ranking = this.ranking(month);
      const today = todayISO();
      if (kind === 'ranking') return rankingReviewPrompt({ month, ranking, today, web });
      if (kind === 'portfolio') return portfolioReviewPrompt({ month, cmp: this.compare(month), ranking, today, web });
      if (kind === 'plan') return planReviewPrompt({ plan, cmp: this.compare(month), ranking, today, web, month });
      throw new Error(`Parecer desconhecido: ${kind}`);
    },
    async askReview(ai, kind, month, { plan, onStatus, signal } = {}) {
      const res = await ai.generate({ parts: [{ text: this.reviewPromptFor(kind, month, { plan }) }], temperature: 0.4, signal, onRetry: onStatus });
      // No plano, a opinião do Claude fica ao lado da do GPT colada (as duas são comparadas).
      this.saveNote(month, kind === 'plan' ? 'plan-claude' : kind, res.text, ai.model);
      return res.text;
    },

    // ---------------- balanço mensal (foto do patrimônio, para acompanhar a evolução)
    snapshots: () => [...d().snapshots].sort((a, b) => b.month.localeCompare(a.month)),
    saveSnapshot(month) {
      const cmp = this.compare(month);
      const cost = cmp.rows.reduce((s, r) => s + (r.cost ?? 0), 0);
      const snap = {
        month, at: new Date().toISOString(), total: Math.round(cmp.total * 100) / 100, cost: Math.round(cost * 100) / 100,
        usdBrl: d().settings.usdBrl,
        byClass: Object.fromEntries(cmp.classes.map((c) => [c.type, Math.round(c.value * 100) / 100])),
        byAsset: cmp.rows.map((r) => ({ ticker: r.ticker, type: r.type, qty: r.qty, value: Math.round(r.value * 100) / 100 })),
      };
      store.update((data) => { data.snapshots = [...data.snapshots.filter((x) => x.month !== month), snap]; });
      return snap;
    },
    removeSnapshot(month) { store.update((data) => { data.snapshots = data.snapshots.filter((x) => x.month !== month); }); },

    // ---------------- aportes registrados (as compras feitas entram na carteira)
    aportes: () => [...(d().aportes ?? [])].sort((a, b) => b.at.localeCompare(a.at)),
    /**
     * Soma as compras às posições (preço médio ponderado), guarda o caixa em dólar/caixinha
     * do mês seguinte e salva o balanço do mês. `buys`: [{ ticker, type, qty, price, segment }],
     * com o preço na moeda do ativo. Guarda o estado anterior para poder desfazer.
     */
    registerAporte(month, buys, { cash = null, brlAmount = null } = {}) {
      const valid = buys.map((b) => ({ ...b, ticker: normalizeTicker(b.ticker), qty: parseNumber(b.qty), price: parseNumber(b.price) }))
        .filter((b) => b.ticker && b.qty > 0);
      if (!valid.length) throw new Error('Nenhuma compra com quantidade para registrar.');
      const r4 = (x) => Math.round(x * 10000) / 10000;
      const rec = { id: uid(), month, at: new Date().toISOString(), brlAmount, buys: valid, prev: [], cash: null };
      store.update((data) => {
        for (const b of valid) {
          const i = data.holdings.findIndex((x) => x.ticker === b.ticker);
          const old = i >= 0 ? data.holdings[i] : null;
          rec.prev.push(old ? { ...old } : { ticker: b.ticker, added: true });
          if (old) {
            const qty = r4(old.qty + b.qty);
            const avg = old.avgPrice && b.price ? (old.qty * old.avgPrice + b.qty * b.price) / qty : (old.avgPrice || b.price || null);
            data.holdings[i] = { ...old, qty, avgPrice: avg ? r4(avg) : null };
          } else {
            data.holdings.push({ id: uid(), ticker: b.ticker, type: TYPE_IDS.includes(b.type) ? b.type : classifyTicker(b.ticker, buildUniverse(data.reports)), qty: r4(b.qty), avgPrice: b.price || null, price: null, segment: b.segment || null });
          }
        }
        if (cash) {
          rec.cash = { before: { usdCash: data.settings.usdCash ?? 0, dollarReserve: data.settings.dollarReserve ?? 0 }, after: cash };
          data.settings = { ...data.settings, ...cash };
        }
        data.aportes = [...(data.aportes ?? []), rec];
      });
      this.saveSnapshot(month);
      return rec;
    },
    /** Desfaz o último aporte registrado: devolve as posições e o caixa como estavam. */
    undoAporte(id) {
      const last = this.aportes()[0];
      if (!last || last.id !== id) throw new Error('Só dá para desfazer o último aporte registrado.');
      store.update((data) => {
        for (const p of last.prev) {
          const i = data.holdings.findIndex((x) => x.ticker === p.ticker);
          if (p.added) { if (i >= 0) data.holdings.splice(i, 1); } else if (i >= 0) data.holdings[i] = { ...p }; else data.holdings.push({ ...p });
        }
        if (last.cash) data.settings = { ...data.settings, ...last.cash.before };
        data.aportes = data.aportes.filter((x) => x.id !== id);
      });
      this.saveSnapshot(last.month);
    },

    // ---------------- configurações
    settings: () => d().settings,
    updateSettings(patch) {
      // A cotação do dólar guarda quando foi informada, para o app pedir de novo quando ficar velha.
      const stamp = 'usdBrl' in patch && !('usdBrlAt' in patch) ? { usdBrlAt: new Date().toISOString() } : {};
      store.update((data) => { data.settings = { ...data.settings, ...patch, ...stamp, targets: { ...data.settings.targets, ...(patch.targets ?? {}) } }; });
    },
    /**
     * Situação da cotação do dólar: velha se nunca foi confirmada, se tem mais de 3 dias ou se
     * é anterior aos relatórios do mês. Traz a sugestão da pesquisa do internacional, se houver.
     */
    usdStatus(month, now = new Date()) {
      const s = d().settings;
      const at = s.usdBrlAt ? new Date(s.usdBrlAt) : null;
      const reps = reportsFor(month);
      const newest = reps.map((r) => r.importedAt).filter(Boolean).sort().pop();
      const intl = reps.find((r) => r.type === 'internacional');
      const suggestion = intl ? d().analyses[intl.id]?.usdBrl ?? null : null;
      const stale = !at || (now - at) / 86400000 > 3 || (newest && at < new Date(newest));
      return { value: Number(s.usdBrl) || 0, at: s.usdBrlAt ?? null, stale, suggestion };
    },
    get model() { return d().model; },
    setModel(m) { store.update((data) => { data.model = m || null; }); },

    // ---------------- comparação e aporte
    compare(month) {
      return comparePortfolio({ holdings: d().holdings, reports: reportsFor(month), analyses: analysesFor(month), settings: d().settings });
    },
    plan(month, amount) {
      const ov = d().settings.planOverrides?.[month] ?? {};
      const ai = ov.ai ?? {};
      // ajustes manuais (✕ tirar / + incluir) e, por cima, os da revisão da IA aplicada
      const exclude = [...new Set([...(ov.exclude ?? []), ...(ai.exclude ?? [])])].filter((t) => !(ov.include ?? []).includes(t));
      const include = [...new Set([...(ov.include ?? []), ...(ai.include ?? [])])].filter((t) => !exclude.includes(t));
      const s = d().settings;
      return planAporte({ amount, holdings: d().holdings, reports: reportsFor(month), analyses: analysesFor(month),
        settings: { ...s, include, exclude, allowWait: ov.allow ?? [], prices: ov.prices ?? {}, limits: { ...(s.limits ?? {}), ...(ai.limits ?? {}) }, maxNew: ai.maxNew ?? s.maxNew } });
    },
    /** Simula a proposta com algumas configurações trocadas, sem gravar nada. */
    planWith(month, amount, patch) {
      const saved = d().settings;
      try {
        store.data.settings = { ...saved, ...patch };
        return this.plan(month, amount);
      } finally { store.data.settings = saved; }
    },
    /**
     * Quando sobra muito dinheiro, testa afrouxar uma regra por vez (e juntas) e diz quanto
     * cada alternativa investiria. Não muda nada: o usuário escolhe se quer aplicar.
     */
    planAlternatives(month, amount, base = this.plan(month, amount)) {
      const left = base.brlLeftover ?? base.leftover ?? 0;
      if (left < Math.max(50, amount * 0.25)) return [];
      const s = d().settings;
      // "Mais concentrado" nunca baixa um limite que você já tem: fica com o maior de cada um.
      const CONC = { acoes: 0.2, fiis: 0.2, internacional: 0.4, etfAmplo: 0.5, setor: 0.3 };
      const curL = { acoes: 0.15, fiis: 0.12, internacional: 0.2, etfAmplo: 0.4, setor: 0.2, ...(s.limits ?? {}) };
      const LOOSE = Object.fromEntries(Object.keys(CONC).map((k) => [k, Math.max(CONC[k], curL[k] ?? 0)]));
      const pc = (v) => `${Math.round(v * 100)}%`;
      const options = [
        { id: 'aiWait', label: 'Comprar também onde a IA só pediu "aguardar" (sem discordar) e o relatório diz COMPRAR', patch: { respectAiWait: false } },
        { id: 'limits', label: `Limites "Mais concentrado" (${pc(LOOSE.acoes)} por ação, ${pc(LOOSE.fiis)} por FII, ${pc(LOOSE.setor)} por setor)`, patch: { limits: LOOSE } },
        { id: 'both', label: 'As duas coisas juntas', patch: { respectAiWait: false, limits: LOOSE } },
      ];
      const out = [];
      for (const o of options) {
        if (o.patch.respectAiWait === false && s.respectAiWait === false) continue;
        if (o.id === 'limits' && Object.keys(LOOSE).every((k) => Math.abs(LOOSE[k] - curL[k]) < 0.001)) continue;
        const saved = d().settings;
        try {
          store.data.settings = { ...saved, ...o.patch };
          const p = this.plan(month, amount);
          const inv = p.brlInvested ?? p.invested ?? 0;
          if (inv > (base.brlInvested ?? base.invested ?? 0) + 30) out.push({ ...o, invested: inv, leftover: p.brlLeftover ?? p.leftover ?? 0, lines: p.lines.map((l) => ({ ticker: l.ticker, qty: l.qty, amount: l.amount })) });
        } finally { store.data.settings = saved; }
      }
      return out;
    },
    /** Ajuste manual da proposta do mês: tirar ou incluir um ativo (ex.: aplicar a sugestão da IA). */
    planOverrides: (month) => d().settings.planOverrides?.[month] ?? { include: [], exclude: [] },
    togglePlan(month, ticker, action) {
      store.update((data) => {
        const all = { ...(data.settings.planOverrides ?? {}) };
        const ov = { ...(all[month] ?? {}), include: [...(all[month]?.include ?? [])], exclude: [...(all[month]?.exclude ?? [])] };
        if (action === 'allow' || action === 'disallow') {
          const allow = (all[month]?.allow ?? []).filter((t) => t !== ticker);
          if (action === 'allow') allow.push(ticker);
          all[month] = { ...ov, allow };
          data.settings = { ...data.settings, planOverrides: all };
          return;
        }
        const drop = (k) => { ov[k] = ov[k].filter((t) => t !== ticker); };
        if (action === 'exclude') { drop('include'); ov.exclude.push(ticker); }
        else if (action === 'include') { drop('exclude'); ov.include.push(ticker); }
        else { drop('include'); drop('exclude'); }
        all[month] = ov;
        data.settings = { ...data.settings, planOverrides: all };
      });
    },
    /**
     * Aplica o retorno da IA sobre a proposta (tirar/incluir ativos, limites, nº de novos) só neste
     * mês e guarda o "antes" para comparar. As regras continuam valendo: o que a IA sugerir e não
     * passar nelas (aguardar, teto, limites) aparece como "não aplicado" com o motivo.
     */
    applyAiReview(month, text, { amount, before = [] } = {}) {
      // text: a resposta de uma IA, ou várias [{ source, text }] (GPT colado + Claude) para juntar.
      const inputs = Array.isArray(text) ? text : [{ source: 'IA', text }];
      const opinions = inputs.filter((x) => String(x.text ?? '').trim()).map((x) => ({ source: x.source, adj: parseAiAdjustments(x.text) }));
      const bad = opinions.filter((o) => !o.adj).map((o) => o.source);
      if (!opinions.some((o) => o.adj)) throw new Error('Não encontrei ajustes na resposta. Peça à IA para terminar com o bloco JSON do pedido (ou frases como "trocar X por Y").');
      const reps = reportsFor(month);
      const assets = new Map(reps.flatMap((r) => r.assets.map((a) => [a.ticker, { ...a, type: r.type }])));
      const s = d().settings;
      const crit = critiqueAiOpinions(opinions, { assets, analyses: analysesFor(month), owned: new Set(d().holdings.map((h) => h.ticker)), limits: s.limits ?? {}, maxNew: s.maxNew });
      const sources = opinions.filter((o) => o.adj).map((o) => o.source);
      const ai = {
        exclude: crit.exclude, include: crit.include, limits: crit.limits, maxNew: crit.maxNew,
        motivos: crit.motivos, decisions: crit.decisions, vereditos: crit.vereditos, unreadable: bad,
        veredito: crit.vereditos.every((v) => v.veredito === 'aprovar') ? 'aprovar' : crit.vereditos.some((v) => v.veredito === 'ajustar') ? 'ajustar' : null,
        unknown: crit.unknown, sources, at: new Date().toISOString(), amount, before,
      };
      store.update((data) => {
        const all = { ...(data.settings.planOverrides ?? {}) };
        all[month] = { include: [], exclude: [], ...(all[month] ?? {}), ai };
        data.settings = { ...data.settings, planOverrides: all };
      });
      return ai;
    },
    /** Cotação de agora para um ativo neste mês (corrige o preço da pesquisa). null apaga. */
    setPlanPrice(month, ticker, price) {
      const p = parseNumber(price);
      store.update((data) => {
        const all = { ...(data.settings.planOverrides ?? {}) };
        const ov = { include: [], exclude: [], ...(all[month] ?? {}) };
        const prices = { ...(ov.prices ?? {}) };
        if (p > 0) prices[ticker] = p; else delete prices[ticker];
        all[month] = { ...ov, prices };
        data.settings = { ...data.settings, planOverrides: all };
      });
    },
    clearAiReview(month) {
      store.update((data) => {
        const all = { ...(data.settings.planOverrides ?? {}) };
        if (all[month]) { const { ai, ...rest } = all[month]; all[month] = rest; }
        data.settings = { ...data.settings, planOverrides: all };
      });
    },

    /** Segmento de cada posição (do relatório do mês; senão o informado na posição). */
    segmentOf(month, ticker) {
      const h = d().holdings.find((x) => x.ticker === ticker);
      for (const r of reportsFor(month)) { const a = r.assets.find((x) => x.ticker === ticker); if (a?.segment) return a.segment; }
      return h?.segment || 'Outros';
    },
    reviewPrompt(month, plan) {
      return aporteReviewPrompt({ plan, reports: reportsFor(month), analyses: analysesFor(month), today: todayISO() });
    },
    async reviewPlan(gemini, month, plan, { signal, onStatus } = {}) {
      const parts = [{ text: aporteReviewPrompt({ plan, reports: reportsFor(month), analyses: analysesFor(month), today: todayISO() }) }];
      try {
        const res = await gemini.generate({ parts, search: true, temperature: 0.4, signal, onRetry: onStatus });
        return { text: res.text, sources: res.sources, searched: res.searched };
      } catch (e) {
        if (!e.searchQuota && !e.searchUnsupported) throw e;
        const res = await gemini.generate({ parts, temperature: 0.4, signal, onRetry: onStatus });
        return { text: `(Sem pesquisa na web: ${e.message})\n\n${res.text}`, sources: [], searched: false };
      }
    },

    // ---------------- backup
    exportBackup: () => JSON.stringify(d(), null, 2),
    restoreBackup(text) { store.replaceAll(JSON.parse(text)); },
    clearAll() { store.replaceAll({ ...JSON.parse(JSON.stringify(d())), reports: [], analyses: {}, holdings: [] }); },
  };
}
