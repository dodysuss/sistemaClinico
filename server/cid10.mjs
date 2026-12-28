/**
 * CID-10 (edição brasileira, revisão 2008) guardada no próprio Pulso: a busca de
 * diagnóstico funciona sem internet e sem baixar nada.
 * cid10-tabela.json: [código sem ponto, descrição, restrição de sexo opcional (M/F)].
 */
import fs from "node:fs";
import express from "express";
import { createActiveClinicMiddleware, createRequireAuth, hasClinicalAccess } from "./auth.mjs";
import { searchCiap2 } from "./ciap2.mjs";

/** Códigos que a OMS criou depois da revisão 2008. */
const POSTERIORES = [
  ["U071", "COVID-19, vírus identificado"],
  ["U072", "COVID-19, vírus não identificado"],
  ["U099", "Condição de saúde posterior à COVID-19, não especificada"],
  ["U109", "Síndrome inflamatória multissistêmica associada à COVID-19, não especificada"],
];
const SEXO = { M: "Só masculino", F: "Só feminino" };
const norm = (v) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

let cache = null;
function tabela() {
  if (!cache) {
    const linhas = JSON.parse(fs.readFileSync(new URL("./cid10-tabela.json", import.meta.url), "utf8"));
    cache = [...linhas, ...POSTERIORES]
      .map(([codigo, descricao, sexo = ""]) => ({ codigo, descricao, sexo, busca: norm(descricao) }))
      .sort((a, b) => (a.codigo < b.codigo ? -1 : 1));
  }
  return cache;
}

const formatar = (c) => ({ codigo: c.codigo, descricao: c.descricao, restrSexo: c.sexo, sexoLabel: SEXO[c.sexo] || "Ambos os sexos" });
const limparCodigo = (v) => String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);

export function buscarCid10(q, limit = 8) {
  const max = Math.max(1, Math.min(50, Math.round(Number(limit)) || 8));
  const termo = norm(q);
  if (termo.length < 2) return [];
  if (/^[a-z]\s*\d/.test(termo)) {
    const codigo = limparCodigo(termo);
    return tabela().filter((c) => c.codigo.startsWith(codigo)).slice(0, max).map(formatar);
  }
  const palavras = termo.split(/\s+/).slice(0, 6);
  return tabela()
    .filter((c) => palavras.every((p) => c.busca.includes(p)))
    .map((c) => ({ c, peso: c.busca.startsWith(termo) ? 0 : 1 }))
    .sort((a, b) => a.peso - b.peso)
    .slice(0, max)
    .map(({ c }) => formatar(c));
}

/** Um CID com a categoria e os códigos do mesmo grupo. null se não existe. */
export function detalheCid10(valor) {
  const codigo = limparCodigo(valor);
  const cid = tabela().find((c) => c.codigo === codigo);
  if (!cid) return null;
  const categoria = codigo.slice(0, 3);
  return {
    ...formatar(cid),
    relacionados: tabela().filter((c) => c.codigo.startsWith(categoria) && c.codigo !== codigo).map(formatar),
  };
}

export function createCid10Router(db) {
  const router = express.Router();
  router.use(createRequireAuth(db), createActiveClinicMiddleware(db));
  router.use((req, res, next) => (hasClinicalAccess(req) ? next() : res.status(403).json({ error: "A consulta de CID é da equipe clínica.", code: "ROLE_FORBIDDEN" })));
  router.get("/busca", (req, res) => res.json({ cids: buscarCid10(req.query.q, req.query.limit) }));
  router.get("/ciap2", (req, res) => res.json({ items: searchCiap2(String(req.query.q || ""), Number(req.query.limit) || 20) }));
  router.get("/:codigo", (req, res) => {
    const cid = detalheCid10(req.params.codigo);
    return cid ? res.json(cid) : res.status(404).json({ error: "CID não encontrado.", code: "CID_NOT_FOUND" });
  });
  return router;
}
