/**
 * Listas da clínica: categorias (com subcategoria, para serviços e produtos), marcas de produto e etiquetas de paciente.
 *
 * O serviço, o produto e a ficha guardam o nome. Renomear na lista muda em todos; o que já é usado entra na lista
 * sozinho; o que está em uso não se apaga, só sai das opções.
 */
import express from "express";
import { createActiveClinicMiddleware, createRequireAuth, hasAccess } from "./auth.mjs";
import { ensureColumn, makeId, safeJsonParse } from "./db.mjs";
import { agoraIso, comErro, falha, limpo, transacao } from "./rotas-util.mjs";
import { audit } from "./security.mjs";

const TIPOS = { categoria: "categoria", marca: "marca", etiqueta: "etiqueta" };
const CORES = ["azul", "menta", "ambar", "lilas", "agua", "grafite", "rosa"];
const INICIAIS = ["Avaliação", "Facial", "Corporal", "Injetáveis", "Capilar", "Laser", "Depilação", "Massagem", "Produtos para casa"];
const chave = (v) => String(v || "").trim().toLowerCase();

/** Chamar depois do estoque: usa a tabela de produtos. */
export function ensureCadastrosSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS clinic_lists (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      name TEXT NOT NULL,
      parent_id TEXT DEFAULT NULL REFERENCES clinic_lists(id) ON DELETE SET NULL,
      color TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_clinic_lists ON clinic_lists(clinic_id, kind);
  `);
  ensureColumn(db, "stock_products", "category", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, "clinics", "listas_iniciais_at", "TEXT DEFAULT NULL");
}

/** Quantos usam cada nome: Map(chave → { nome, n }). */
function usos(db, clinicId, kind) {
  const m = new Map();
  const soma = (nome, n = 1) => {
    const k = chave(nome);
    if (k) m.set(k, { nome: String(nome).trim(), n: (m.get(k)?.n || 0) + n });
  };
  const contar = (sql) => db.prepare(sql).all(clinicId).forEach((r) => soma(r.nome, r.n));
  if (kind === "categoria") {
    contar("SELECT category AS nome, COUNT(*) AS n FROM services WHERE clinic_id = ? AND category != '' GROUP BY category");
    contar("SELECT category AS nome, COUNT(*) AS n FROM stock_products WHERE clinic_id = ? AND category != '' GROUP BY category");
  } else if (kind === "marca") contar("SELECT brand AS nome, COUNT(*) AS n FROM stock_products WHERE clinic_id = ? AND brand != '' GROUP BY brand");
  else for (const p of db.prepare("SELECT tags_json FROM patients WHERE clinic_id = ? AND archived_at IS NULL AND tags_json != '[]'").all(clinicId)) for (const t of safeJsonParse(p.tags_json, [])) soma(t);
  return m;
}

export function lista(db, clinicId, kind) {
  if (kind === "categoria" && db.prepare("UPDATE clinics SET listas_iniciais_at = ? WHERE id = ? AND listas_iniciais_at IS NULL").run(agoraIso(), clinicId).changes)
    for (const nome of INICIAIS) db.prepare("INSERT INTO clinic_lists (id, clinic_id, kind, name, created_at) VALUES (?, ?, 'categoria', ?, ?)").run(makeId("lst"), clinicId, nome, agoraIso());
  const ler = () => db.prepare("SELECT * FROM clinic_lists WHERE clinic_id = ? AND kind = ? ORDER BY name COLLATE NOCASE").all(clinicId, kind);
  const usados = usos(db, clinicId, kind);
  let linhas = ler();
  const tem = new Set(linhas.map((l) => chave(l.name)));
  const novos = [...usados].filter(([k]) => !tem.has(k));
  for (const [, u] of novos) db.prepare("INSERT INTO clinic_lists (id, clinic_id, kind, name, color, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(makeId("lst"), clinicId, kind, u.nome, kind === "etiqueta" ? "azul" : "", agoraIso());
  if (novos.length) linhas = ler();
  const nomes = new Map(linhas.map((l) => [l.id, l.name]));
  const itens = linhas.map((l) => ({ id: l.id, name: l.name, parentId: l.parent_id, mae: nomes.get(l.parent_id) || "", cor: l.color, active: l.active === 1, usos: usados.get(chave(l.name))?.n || 0 }));
  if (kind !== "categoria") return itens;
  return itens.filter((i) => !i.parentId).flatMap((m) => [m, ...itens.filter((i) => i.parentId === m.id)]);
}

/** Devolve a categoria de cima: "Botox" → "Injetáveis". */
export function maeDaCategoria(db, clinicId) {
  const m = new Map(lista(db, clinicId, "categoria").map((c) => [chave(c.name), c.mae || c.name]));
  return (nome) => (nome ? m.get(chave(nome)) || nome : "Sem categoria");
}

function renomear(db, clinicId, kind, de, para) {
  const troca = (tabela, coluna) => db.prepare(`UPDATE ${tabela} SET ${coluna} = ? WHERE clinic_id = ? AND lower(trim(${coluna})) = lower(?)`).run(para, clinicId, de);
  if (kind === "categoria") {
    troca("services", "category");
    troca("stock_products", "category");
  } else if (kind === "marca") troca("stock_products", "brand");
  else
    for (const p of db.prepare("SELECT id, tags_json FROM patients WHERE clinic_id = ? AND tags_json != '[]'").all(clinicId)) {
      const tags = safeJsonParse(p.tags_json, []);
      if (tags.some((t) => chave(t) === chave(de))) db.prepare("UPDATE patients SET tags_json = ? WHERE id = ?").run(JSON.stringify(tags.map((t) => (chave(t) === chave(de) ? para : t))), p.id);
    }
}

export function createCadastrosRouter(db) {
  ensureCadastrosSchema(db);
  const router = express.Router();
  router.use(createRequireAuth(db), createActiveClinicMiddleware(db));
  const rota = comErro("cadastros");
  const soGestao = (req) => {
    if (!hasAccess(req)) throw falha(403, "As listas são da gestão.", "ROLE_FORBIDDEN");
  };
  const tipoDe = (req) => {
    if (!Object.hasOwn(TIPOS, req.params.tipo)) throw falha(404, "Lista não encontrada.", "NOT_FOUND");
    return req.params.tipo;
  };
  const responder = (req, res, kind, status = 200) => res.status(status).json({ itens: lista(db, req.clinic.id, kind) });

  const conferir = (req, kind, b, atual) => {
    const itens = lista(db, req.clinic.id, kind);
    const name = b.name === undefined && atual ? atual.name : limpo(b.name, kind === "etiqueta" ? 40 : 60);
    if (name.length < 2) throw falha(400, "Escreva o nome.", "INVALID_NAME");
    if (kind === "etiqueta" && name.includes(",")) throw falha(400, "A etiqueta não pode ter vírgula.", "INVALID_NAME");
    if (itens.some((i) => i.id !== atual?.id && chave(i.name) === chave(name))) throw falha(409, "Já existe este nome na lista.", "DUPLICATE_NAME");
    let parent = b.parentId === undefined ? atual?.parentId || null : b.parentId || null;
    if (kind !== "categoria") parent = null;
    if (parent) {
      const mae = itens.find((i) => i.id === parent);
      if (!mae || mae.parentId || mae.id === atual?.id || itens.some((i) => atual && i.parentId === atual.id)) throw falha(400, "Escolha uma categoria principal.", "INVALID_PARENT");
    }
    const cor = kind !== "etiqueta" ? "" : CORES.includes(b.cor) ? b.cor : atual?.cor || "azul";
    return { name, parent, cor };
  };

  router.get("/cadastros/:tipo", rota((req, res) => {
    responder(req, res, tipoDe(req));
  }));

  router.post("/cadastros/:tipo", rota((req, res) => {
    soGestao(req);
    const kind = tipoDe(req);
    const v = conferir(req, kind, req.body || {}, null);
    const id = makeId("lst");
    db.prepare("INSERT INTO clinic_lists (id, clinic_id, kind, name, parent_id, color, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(id, req.clinic.id, kind, v.name, v.parent, v.cor, agoraIso());
    audit(db, req, "list.created", { meta: { tipo: kind, id } });
    responder(req, res, kind, 201);
  }));

  const itemDe = (req, kind) => {
    const i = lista(db, req.clinic.id, kind).find((x) => x.id === req.params.id);
    if (!i) throw falha(404, "Item não encontrado.", "NOT_FOUND");
    return i;
  };

  router.patch("/cadastros/:tipo/:id", rota((req, res) => {
    soGestao(req);
    const kind = tipoDe(req);
    const atual = itemDe(req, kind);
    const b = req.body || {};
    const v = conferir(req, kind, b, atual);
    if (kind === "marca" && v.name !== atual.name && db.prepare("SELECT 1 FROM stock_products a JOIN stock_products b ON b.clinic_id = a.clinic_id AND b.id != a.id AND lower(b.name) = lower(a.name) WHERE a.clinic_id = ? AND lower(a.brand) = lower(?) AND lower(b.brand) = lower(?)").get(req.clinic.id, atual.name, v.name))
      throw falha(409, "Um produto ficaria igual a outro com esta marca.", "PRODUCT_EXISTS");
    transacao(db, () => {
      db.prepare("UPDATE clinic_lists SET name = ?, parent_id = ?, color = ?, active = ? WHERE id = ?").run(v.name, v.parent, v.cor, (b.active === undefined ? atual.active : b.active !== false) ? 1 : 0, atual.id);
      if (v.name !== atual.name) renomear(db, req.clinic.id, kind, atual.name, v.name);
    });
    audit(db, req, "list.updated", { meta: { tipo: kind, id: atual.id } });
    responder(req, res, kind);
  }));

  router.delete("/cadastros/:tipo/:id", rota((req, res) => {
    soGestao(req);
    const kind = tipoDe(req);
    const i = itemDe(req, kind);
    if (i.usos) throw falha(409, `"${i.name}" está em uso. Tire de uso em vez de apagar.`, "IN_USE");
    if (db.prepare("SELECT 1 FROM clinic_lists WHERE parent_id = ?").get(i.id)) throw falha(409, "Apague ou mude antes as subcategorias.", "IN_USE");
    db.prepare("DELETE FROM clinic_lists WHERE id = ? AND clinic_id = ?").run(i.id, req.clinic.id);
    audit(db, req, "list.deleted", { meta: { tipo: kind, id: i.id } });
    responder(req, res, kind);
  }));

  return router;
}
