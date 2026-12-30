import crypto from "node:crypto";
import express from "express";
import fs from "node:fs";
import { createActiveClinicMiddleware, createRequireAuth, hasAccess } from "./auth.mjs";
import { safeJsonParse } from "./db.mjs";
import { audit } from "./security.mjs";
import { apagarFoto } from "./midia.mjs";

/*
 * O site da clínica por componentes: cada página é uma lista de blocos, na ordem em que aparecem.
 * Só fica gravado o que a clínica mudou; o que não foi mudado usa o texto padrão de site-blocos.json,
 * que a página pública lê do mesmo arquivo. Texto é sempre texto (nunca HTML) e link só http(s).
 */

const DEF = JSON.parse(fs.readFileSync(new URL("./dados/site-blocos.json", import.meta.url), "utf8"));
const MAX_PAGINAS = 30;
const MAX_BLOCOS = 40;
const ACOES = ["agendar", "whatsapp", "pagina", "secao", "link"];
/** O título, o apoio e a foto da capa do início são os mesmos das abas Identidade e Fotos. */
const DA_CLINICA = { titulo: "hero_headline", apoio: "hero_subheadline", imagem: "hero_image" };

export function ensureSiteSchema(db) {
  const cols = db.prepare("PRAGMA table_info(clinics)").all().map((c) => c.name);
  if (!cols.includes("site_json")) db.exec("ALTER TABLE clinics ADD COLUMN site_json TEXT NOT NULL DEFAULT ''");
}

class SiteError extends Error {
  constructor(msg, code) {
    super(msg);
    this.status = 400;
    this.code = code;
  }
}

const texto = (v, max) => String(v ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").slice(0, max).trim();
const idDe = (v, prefixo) => (/^[\w-]{3,40}$/.test(String(v || "")) ? String(v) : `${prefixo}_${crypto.randomBytes(5).toString("hex")}`);
export const enderecoDe = (v) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50).replace(/-+$/, "");

export function linkSeguro(v) {
  try {
    const u = new URL(String(v || "").trim());
    return ["https:", "http:"].includes(u.protocol) && !u.username && !u.password ? u.href.slice(0, 500) : "";
  } catch {
    return "";
  }
}

function lerCampo(c, v, ctx) {
  if (c.t === "curto") return texto(v, c.max || 160).replace(/\n/g, " ");
  if (c.t === "longo") return texto(v, c.max || 1500);
  if (c.t === "liga") return v !== false;
  if (c.t === "opcao") return c.opcoes.some(([k]) => k === v) ? v : c.p;
  if (c.t === "linhas") return texto(v, 1200);
  if (c.t === "imagem") {
    const u = String(v || "");
    if (!u) return "";
    if (/^\/clinica\/[\w.-]+\.(webp|jpg|png)$/.test(u) || ctx.atuais.has(u)) return u;
    if (new RegExp(`^/midia/${ctx.pasta}/img_[\\w-]+\\.(jpg|png|webp)$`).test(u)) return u;
    throw new SiteError("Uma das fotos não é desta clínica. Envie de novo.", "INVALID_IMAGE");
  }
  if (c.t === "fotos") {
    const img = { t: "imagem" };
    return (Array.isArray(v) ? v : []).slice(0, 12).map((x) => ({ url: lerCampo(img, x?.url, ctx), caption: texto(x?.caption, 160) })).filter((x) => x.url);
  }
  if (c.t === "itens") {
    return (Array.isArray(v) ? v : []).slice(0, 20).map((x) => Object.fromEntries(c.campos.map((s) => [s.k, lerCampo(s, x?.[s.k], ctx)]))).filter((x) => Object.values(x).some(Boolean));
  }
  if (c.t === "escolha") return [...new Set((Array.isArray(v) ? v : []).map(String))].filter((x) => /^[\w-]{1,60}$/.test(x)).slice(0, 200);
  if (c.t === "botao") {
    const acao = ACOES.includes(v?.acao) ? v.acao : "agendar";
    const rotulo = texto(v?.texto, 60).replace(/\n/g, " ");
    let destino = "";
    if (acao === "link") {
      destino = linkSeguro(v?.destino);
      if (rotulo && !destino) throw new SiteError(`O link do botão “${rotulo}” precisa começar com https://`, "INVALID_LINK");
    } else if (acao === "pagina" || acao === "secao") destino = String(v?.destino || "").replace(/[^\w-]/g, "").slice(0, 40);
    return { texto: rotulo, acao, destino };
  }
  return "";
}

const lerCampos = (campos, dados, ctx) => {
  const r = {};
  for (const c of campos) {
    const v = dados && Object.hasOwn(dados, c.k) ? dados[c.k] : undefined;
    if (v !== undefined && v !== null) r[c.k] = lerCampo(c, v, ctx);
  }
  return r;
};

const PADRAO = () => ({
  geral: {},
  paginas: [{ id: "inicio", titulo: "Início", endereco: "", descricao: "", noMenu: false, publicada: true, blocos: DEF.inicio.map((tipo) => ({ id: `b_${tipo}`, tipo, oculto: false, dados: {} })) }],
});

/** Confere tudo o que veio do editor e devolve só o que é conhecido. */
export function lerSite(body, ctx) {
  const vistos = new Set();
  const unico = (v, prefixo) => {
    let id = idDe(v, prefixo);
    if (vistos.has(id)) id = idDe("", prefixo);
    vistos.add(id);
    return id;
  };
  const vindas = Array.isArray(body?.paginas) ? body.paginas : [];
  if (!vindas.length || vindas[0]?.id !== "inicio") throw new SiteError("A página inicial não pode ser tirada.", "HOME_REQUIRED");
  if (vindas.length > MAX_PAGINAS) throw new SiteError(`O site tem no máximo ${MAX_PAGINAS} páginas.`, "TOO_MANY_PAGES");
  const enderecos = new Set();
  const paginas = vindas.map((p, n) => {
    const inicio = n === 0;
    const id = inicio ? unico("inicio", "p") : unico(p?.id, "p");
    const titulo = inicio ? "Início" : texto(p?.titulo, 80).replace(/\n/g, " ");
    if (!titulo) throw new SiteError("Dê um nome para a página nova.", "TITLE_REQUIRED");
    const endereco = inicio ? "" : enderecoDe(p?.endereco || titulo);
    if (!inicio && !endereco) throw new SiteError(`Escreva o endereço da página “${titulo}” com letras ou números.`, "INVALID_ADDRESS");
    if (enderecos.has(endereco)) throw new SiteError(`Já existe outra página com o endereço “${endereco}”. Mude um dos dois.`, "ADDRESS_IN_USE");
    enderecos.add(endereco);
    const blocos = (Array.isArray(p?.blocos) ? p.blocos : []).filter((b) => Object.hasOwn(DEF.blocos, b?.tipo));
    if (blocos.length > MAX_BLOCOS) throw new SiteError(`A página “${titulo}” passou de ${MAX_BLOCOS} partes.`, "TOO_MANY_BLOCKS");
    return {
      id, titulo, endereco,
      descricao: texto(p?.descricao, 200).replace(/\n/g, " "),
      noMenu: !inicio && p?.noMenu !== false,
      publicada: inicio || p?.publicada === true,
      blocos: blocos.map((b) => ({ id: unico(b.id, "b"), tipo: b.tipo, oculto: b.oculto === true, dados: lerCampos(DEF.blocos[b.tipo].campos, b.dados, ctx) })),
    };
  });
  return { geral: lerCampos(DEF.geral.campos, body?.geral, ctx), paginas };
}

const doBanco = (clinic) => {
  const s = safeJsonParse(clinic.site_json, null);
  return Array.isArray(s?.paginas) && s.paginas.length ? s : PADRAO();
};

/** Marca da versão, para duas pessoas não se atropelarem. A capa fica de fora: ela também muda pelas outras abas. */
const versaoDe = (clinic) => crypto.createHash("sha256").update(clinic.site_json || "").digest("hex").slice(0, 16);

/** O que qualquer pessoa pode ver: páginas publicadas e partes à mostra. */
export function sitePublico(clinic) {
  const s = doBanco(clinic);
  return { geral: s.geral || {}, paginas: s.paginas.filter((p) => p.publicada).map((p) => ({ ...p, blocos: p.blocos.filter((b) => !b.oculto) })) };
}

/** Privacidade, termos, cancelamento e contato existem em todo site; a página que a clínica fizer com o mesmo endereço vale no lugar. */
const LEGAIS = JSON.parse(fs.readFileSync(new URL("./dados/site-legais.json", import.meta.url), "utf8"));
export const paginaPublica = (clinic, endereco) => sitePublico(clinic).paginas.find((p) => p.endereco && p.endereco === endereco) || LEGAIS.find((p) => p.endereco === endereco) || null;

const paraEditar = (clinic) => {
  const site = doBanco(clinic);
  const capa = site.paginas[0].blocos.find((b) => b.tipo === "capa");
  if (capa) for (const [k, col] of Object.entries(DA_CLINICA)) if (clinic[col]) capa.dados[k] = clinic[col];
  return { site, versao: versaoDe(clinic) };
};

const imagensDe = (s) => new Set(String(s || "").match(/\/midia\/[\w-]+\/img_[\w-]+\.(?:jpg|png|webp)/g) || []);

export function createSiteRouter(db, { midiaDir }) {
  ensureSiteSchema(db);
  const router = express.Router();
  router.use(createRequireAuth(db));
  router.use(createActiveClinicMiddleware(db));
  router.use((req, res, next) => (hasAccess(req) ? next() : res.status(403).json({ error: "Só a gestão muda o site.", code: "ROLE_FORBIDDEN" })));
  const ler = (id) => db.prepare("SELECT * FROM clinics WHERE id = ?").get(id);

  router.get("/", (req, res) => res.json(paraEditar(ler(req.clinic.id))));

  router.put("/", (req, res) => {
    const clinic = ler(req.clinic.id);
    if (req.body?.versao !== versaoDe(clinic)) return res.status(409).json({ error: "O site foi mudado em outra tela. Recarregue o editor para ver a versão nova antes de salvar.", code: "SITE_CHANGED" });
    let site;
    try {
      site = lerSite(req.body?.site, { pasta: clinic.id.replace(/[^\w-]/g, ""), atuais: new Set([clinic.hero_image].filter(Boolean)) });
    } catch (e) {
      if (e instanceof SiteError) return res.status(400).json({ error: e.message, code: e.code });
      throw e;
    }
    const col = Object.fromEntries(Object.values(DA_CLINICA).map((c) => [c, clinic[c]]));
    const capa = site.paginas[0].blocos.find((b) => b.tipo === "capa");
    if (capa) {
      for (const [k, c] of Object.entries(DA_CLINICA)) {
        // Sem o campo no pedido, a capa não foi mexida no editor: fica como está.
        if (capa.dados[k] !== undefined) col[c] = capa.dados[k];
        delete capa.dados[k];
      }
    }
    const json = JSON.stringify(site);
    if (json.length > 600_000) return res.status(400).json({ error: "O site ficou grande demais. Tire alguns textos.", code: "SITE_TOO_BIG" });
    db.prepare("UPDATE clinics SET site_json = ?, hero_headline = ?, hero_subheadline = ?, hero_image = ?, updated_at = ? WHERE id = ?")
      .run(json, col.hero_headline || "", col.hero_subheadline || "", col.hero_image || "", new Date().toISOString(), clinic.id);
    // Foto que saiu do site deixa de ficar acessível pelo endereço antigo.
    for (const url of new Set([...imagensDe(clinic.site_json), ...imagensDe(clinic.hero_image)])) apagarFoto(db, midiaDir, clinic.id, url);
    audit(db, req, "site.updated", { meta: { paginas: site.paginas.length } });
    return res.json(paraEditar(ler(clinic.id)));
  });

  return router;
}
