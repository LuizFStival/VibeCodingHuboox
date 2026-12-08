#!/usr/bin/env node
// Gera os PNGs de um post a partir do JSON aprovado.
// Uso: npm run render -- conteudos/<pasta>/post.json
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { readFileSync, existsSync } from "node:fs";
import { dirname, resolve, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
// require() também acha um Playwright instalado globalmente (NODE_PATH)
const { chromium } = createRequire(import.meta.url)("playwright");
import { montarDocumento } from "../templates/slides.js";

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const entrada = process.argv[2];
if (!entrada) {
  console.error("Uso: npm run render -- conteudos/<pasta>/post.json");
  process.exit(1);
}

const jsonPath = resolve(process.cwd(), entrada);
const post = JSON.parse(await readFile(jsonPath, "utf8"));
if (!Array.isArray(post.slides) || !post.slides.length) throw new Error("O JSON precisa ter um array 'slides'.");
if (post.formato === "post" && post.slides.length > 1) console.warn("Aviso: formato 'post' com mais de 1 slide; todos serão gerados.");

// Foto indicada no JSON mas ausente no disco (ex.: clone novo, sem as fotos): vira espaço "FOTO" e entra no aviso.
const naoEncontradas = [];
const conferir = (obj, onde) => {
  if (obj.foto && !existsSync(resolve(raiz, obj.foto))) {
    naoEncontradas.push(`${onde}: ${obj.foto}`);
    obj.foto_descricao = obj.foto_descricao || obj.nome || obj.foto.split("/").pop();
    delete obj.foto;
  }
};
post.slides.forEach((s, i) => { conferir(s, `slide ${i + 1}`); (s.fotos || []).forEach((f) => conferir(f, `slide ${i + 1} (${f.nome || "mosaico"})`)); });
if (naoEncontradas.length) console.warn(`Aviso: ${naoEncontradas.length} foto(s) não encontrada(s) em assets/fotos/. Os espaços saem marcados "FOTO":\n  - ${naoEncontradas.join("\n  - ")}`);

const pendentes = post.slides.map((s, i) => (s.foto_descricao && !s.foto ? `${i + 1} (${s.foto_descricao})` : null)).filter(Boolean);
const pasta = dirname(jsonPath);
const saida = join(pasta, "png");
await mkdir(saida, { recursive: true });

const url = (p) => pathToFileURL(p).href;
const html = montarDocumento(post, {
  cssHref: url(join(raiz, "templates/estilo.css")),
  assets: {
    logo: url(join(raiz, "assets/logo-principal.png")),
    patrocinadores: url(join(raiz, "assets/patrocinadores.png")),
    // um arquivo por patrocinador em assets/patrocinadores/ (a ordem do nome define a ordem no rodapé)
    patrocinadoresLista: (await import("node:fs")).readdirSync(join(raiz, "assets/patrocinadores")).filter((f) => /\.(png|jpe?g|webp|svg)$/i.test(f)).sort().map((f) => url(join(raiz, "assets/patrocinadores", f))),
  },
  foto: (p) => url(resolve(raiz, p)),
  ilustracao: (nome) => {
    const arq = join(raiz, "templates/ilustracoes", `${String(nome).replace(/[^a-z0-9-]/gi, "")}.svg`);
    if (!existsSync(arq)) { console.warn(`Aviso: ilustração "${nome}" não existe em templates/ilustracoes/.`); return ""; }
    return readFileSync(arq, "utf8");
  },
});
const htmlPath = join(saida, "_preview.html");
await writeFile(htmlPath, html);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 1400 }, deviceScaleFactor: 1 });
await page.goto(url(htmlPath), { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);

const faltaFonte = await page.evaluate(() => !document.fonts.check('800 40px "Montserrat"'));
if (faltaFonte) console.warn("Aviso: as fontes Montserrat não carregaram (sem internet?). As artes sairiam com fonte substituta.");

const estouros = await page.$$eval(".slide .conteudo", (els) => els.map((el, i) => (el.scrollHeight > el.clientHeight + 2 ? i + 1 : null)).filter(Boolean));

const slides = await page.$$(".slide");
for (const [i, el] of slides.entries()) {
  await el.screenshot({ path: join(saida, `${String(i + 1).padStart(2, "0")}.png`) });
}
// Moldura para o Canva: mesma arte com as janelas de foto transparentes (coloque as fotos por baixo)
if (post.slides.some((s) => /capa-foto|destaque|mosaico|fechamento/.test(s.tipo))) {
  const mold = join(pasta, "moldura-canva");
  await mkdir(mold, { recursive: true });
  await page.evaluate(() => document.body.classList.add("moldura"));
  for (const [i, el] of slides.entries()) await el.screenshot({ path: join(mold, `${String(i + 1).padStart(2, "0")}.png`), omitBackground: true });
  await page.evaluate(() => document.body.classList.remove("moldura"));
  console.log(`Molduras com janelas transparentes: ${mold}`);
}
// PDF com texto editável, uma página por slide: importe no Canva (Criar design > Importar arquivo)
const altura = post.formato === "stories" ? 1920 : 1350;
await page.addStyleTag({ content: `@page{size:1080px ${altura}px;margin:0}` });
await page.pdf({ path: join(pasta, `${post.id || "post"}-canva.pdf`), width: "1080px", height: `${altura}px`, printBackground: true, preferCSSPageSize: true });
await browser.close();

if (post.legenda) {
  await writeFile(join(saida, "legenda.txt"), `${post.legenda}\n\n${(post.hashtags || []).join(" ")}\n`);
}
console.log(`${slides.length} arte(s) gerada(s) em ${saida}`);
console.log(`PDF para editar no Canva: ${join(pasta, `${post.id || "post"}-canva.pdf`)}`);
if (pendentes.length) console.warn(`Foto pendente no(s) slide(s): ${pendentes.join("; ")}. Coloque a foto (aqui ou no Canva) e preencha o campo "foto".`);
if (estouros.length) {
  console.warn(`Atenção: texto cortado no(s) slide(s) ${estouros.join(", ")}. Encurte o texto (não diminua a fonte).`);
  process.exitCode = 2;
}
