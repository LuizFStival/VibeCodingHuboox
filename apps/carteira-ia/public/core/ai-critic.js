// Junta as opiniões das IAs sobre o plano (GPT colado + Claude) e passa cada sugestão pelo
// crivo dos dados do mês antes de aplicar. Nada do que as IAs dizem vira verdade sozinho:
//   • o que as duas pedem (consenso) pesa mais do que o que só uma pede;
//   • quando uma pede o contrário da outra, não aplica (divergência);
//   • incluir um ativo exige que o relatório, a pesquisa do mês e o preço não contrariem;
//   • tirar é conservador, mas se só uma IA pede e os dados do mês dizem "comprar", não tira;
//   • limites: nunca passam dos tetos de segurança; afrouxar com uma IA só vai até +5 pontos;
//   • abrir mais posições novas só com as duas de acordo.
// O motor de aporte continua valendo por cima de tudo (limites, teto, setor).

export const LIMIT_GUARD = { acoes: 0.25, fiis: 0.25, internacional: 0.4, etfAmplo: 0.5, setor: 0.35 };
const LIMIT_LABEL = { acoes: 'por ação', fiis: 'por FII', internacional: 'por ativo internacional', etfAmplo: 'por ETF amplo', setor: 'por setor' };
const pct = (v) => `${Math.round(v * 1000) / 10}%`.replace('.', ',');

/**
 * opinions: [{ source: 'GPT' | 'Claude', adj }] (adj = parseAiAdjustments).
 * ctx: { assets: Map ticker → { rec, ceiling, price, type }, analyses: { ticker: item }, owned: Set, limits, maxNew }
 */
export function critiqueAiOpinions(opinions, ctx) {
  const ops = opinions.filter((o) => o?.adj);
  const n = ops.length;
  const decisions = [];
  const include = []; const exclude = []; const limits = {}; let maxNew;
  const who = (list) => list.join(' e ');
  const by = (field, t) => ops.filter((o) => o.adj[field].includes(t)).map((o) => o.source);

  const dataSays = (t) => {
    const a = ctx.assets.get(t); const an = ctx.analyses[t];
    const price = an?.price ?? a?.price;
    const problems = [];
    if (a?.rec === 'VENDER') problems.push('o relatório manda vender');
    if (an?.verdict === 'DISCORDA' || an?.aiRec === 'VENDER') problems.push(`a pesquisa do mês discorda${an.summary ? ` (${String(an.summary).split(/(?<=\.)\s/)[0].slice(0, 140)})` : ''}`);
    if (a?.ceiling && price > a.ceiling) problems.push(`o preço (${price}) está acima do teto do relatório (${a.ceiling})`);
    if (an?.riskLevel === 'alto') problems.push('a pesquisa classifica o risco como alto');
    if (an?.dividendQuality === 'insustentavel') problems.push('a pesquisa vê os dividendos como insustentáveis');
    const wait = an && (an.aiRec === 'AGUARDAR' || an.aiRec === 'MANTER');
    const strongBuy = a?.rec === 'COMPRAR' && an && an.aiRec === 'COMPRAR' && an.verdict !== 'DISCORDA' && !problems.length;
    return { problems, wait, strongBuy, known: Boolean(a) || ctx.owned.has(t) };
  };

  // O que a pesquisa do mês diz do ativo, para comparar com o argumento da IA.
  const DQ = { sustentavel: 'dividendos sustentáveis', incerta: 'dividendos incertos', insustentavel: 'dividendos insustentáveis' };
  const researchView = (t) => {
    const an = ctx.analyses[t]; if (!an) return '';
    return [an.aiRec ? String(an.aiRec).toLowerCase() : null, Number.isFinite(Number(an.quality)) && an.quality != null ? `qualidade ${an.quality}/10` : null,
      an.riskLevel ? `risco ${{ medio: 'médio' }[an.riskLevel] ?? an.riskLevel}` : null, DQ[an.dividendQuality] ?? null].filter(Boolean).join(', ');
  };

  // Incluir
  for (const t of [...new Set(ops.flatMap((o) => o.adj.incluir))]) {
    const yes = by('incluir', t); const no = by('tirar', t);
    const d = dataSays(t);
    const item = `incluir ${t}`;
    if (!d.known) decisions.push({ item, status: 'recusado', sources: yes, reason: 'não está nas carteiras recomendadas do mês nem na sua carteira' });
    else if (no.length) decisions.push({ item, status: 'recusado', sources: yes, reason: `as IAs divergem: ${who(no)} pediu para tirar` });
    else if (d.problems.length) decisions.push({ item, status: 'recusado', sources: yes, reason: `os dados do mês contrariam: ${d.problems.join('; ')}` });
    else if (d.wait && yes.length < 2) decisions.push({ item, status: 'recusado', sources: yes, reason: `só ${who(yes)} sugeriu e a pesquisa do mês pede ${String(ctx.analyses[t].aiRec).toLowerCase()}; precisaria das duas IAs concordando` });
    else { include.push(t); decisions.push({ item, status: 'aceito', sources: yes, reason: yes.length > 1 ? 'as duas IAs concordam e os dados do mês não contrariam' : `${yes[0]} sugeriu e os dados do mês não contrariam${n > 1 ? ' (a outra IA não se opôs)' : ''}` }); }
  }
  // Tirar
  for (const t of [...new Set(ops.flatMap((o) => o.adj.tirar))]) {
    const yes = by('tirar', t); const no = by('incluir', t);
    const d = dataSays(t);
    const item = `tirar ${t}`;
    if (no.length) decisions.push({ item, status: 'recusado', sources: yes, reason: `as IAs divergem: ${who(no)} pediu para incluir` });
    else if (yes.length < 2 && n > 1 && d.strongBuy) decisions.push({ item, status: 'recusado', sources: yes, reason: `só ${who(yes)} pediu, e o relatório e a pesquisa do mês recomendam comprar` });
    else {
      exclude.push(t);
      const base = yes.length > 1 ? 'as duas IAs concordam' : d.strongBuy ? `${yes[0]} pediu (só há uma opinião; tirar é a escolha conservadora)` : `${yes[0]} pediu e tirar é a escolha conservadora`;
      decisions.push({ item, status: 'aceito', sources: yes, reason: `${base}${researchView(t) ? `. Pesquisa do mês: ${researchView(t)}` : ''}` });
    }
  }
  // Limites
  for (const key of [...new Set(ops.flatMap((o) => Object.keys(o.adj.limites)))]) {
    const vals = ops.filter((o) => Number.isFinite(o.adj.limites[key])).map((o) => ({ source: o.source, v: o.adj.limites[key] }));
    const cur = ctx.limits?.[key];
    const sources = vals.map((x) => x.source);
    const item = `limite ${LIMIT_LABEL[key] ?? key}: ${vals.map((x) => `${x.source} ${pct(x.v)}`).join(', ')}`;
    let v = Math.min(...vals.map((x) => x.v)); // com as duas, fica com a mais conservadora
    const notes = [];
    if (vals.length > 1 && Math.abs(vals[0].v - vals[1].v) > 0.005) notes.push(`as IAs divergem; fica a mais conservadora (${pct(v)})`);
    if (LIMIT_GUARD[key] && v > LIMIT_GUARD[key]) { v = LIMIT_GUARD[key]; notes.push(`passa do teto de segurança do app (${pct(v)})`); }
    if (Number.isFinite(cur) && v > cur + 0.05 + 1e-9 && vals.length < 2) { v = cur + 0.05; notes.push(`só uma IA pediu para afrouxar: vai no máximo até +5 pontos (${pct(v)})`); }
    if (Number.isFinite(cur) && Math.abs(v - cur) < 0.001) { decisions.push({ item, status: 'recusado', sources, reason: `já é o limite atual (${pct(cur)})` }); continue; }
    limits[key] = Math.round(v * 1000) / 1000;
    decisions.push({ item, status: notes.length ? 'parcial' : 'aceito', sources, reason: notes.length ? `aplicado ${pct(limits[key])}: ${notes.join('; ')}` : `aplicado ${pct(limits[key])}${Number.isFinite(cur) ? ` (antes ${pct(cur)})` : ''}` });
  }
  // Posições novas
  const mx = ops.filter((o) => Number.isFinite(o.adj.maxNovos)).map((o) => ({ source: o.source, v: o.adj.maxNovos }));
  if (mx.length) {
    const v = Math.min(...mx.map((x) => x.v)); const cur = ctx.maxNew;
    const item = `ativos novos por aporte: ${mx.map((x) => `${x.source} ${x.v}`).join(', ')}`;
    if (Number.isFinite(cur) && v > cur && mx.length < 2) decisions.push({ item, status: 'recusado', sources: mx.map((x) => x.source), reason: `abrir mais posições (hoje ${cur}) só com as duas IAs de acordo` });
    else if (Number.isFinite(cur) && v === cur) decisions.push({ item, status: 'recusado', sources: mx.map((x) => x.source), reason: `já é o valor atual (${cur})` });
    else { maxNew = v; decisions.push({ item, status: 'aceito', sources: mx.map((x) => x.source), reason: mx.length > 1 ? `as duas opinam; fica o menor (${v})` : `aplicado ${v}${Number.isFinite(cur) ? ` (antes ${cur})` : ''}` }); }
  }
  const unknown = decisions.filter((x) => x.status === 'recusado' && /nem na sua carteira/.test(x.reason)).map((x) => x.item.replace(/^incluir /, ''));
  const vereditos = ops.map((o) => ({ source: o.source, veredito: o.adj.veredito }));
  const motivos = ops.flatMap((o) => o.adj.motivos.map((m) => `${o.source}: ${m}`));
  return { include, exclude, limits, maxNew, decisions, unknown, vereditos, motivos };
}
