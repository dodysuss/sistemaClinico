/**
 * Aplicativo Android: diz ao Chrome que o aplicativo é desta clínica (sem isso ele abre com a barra de endereço) e à
 * tela Meu perfil onde baixar. A versão vem da última publicação no GitHub do repositório de onde o sistema foi instalado.
 */
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PACOTE = "app.atendimentoestetica";
const HORA = 3_600_000;

export function repositorioDe(config) {
  const origem = String(config || "").match(/\[remote "origin"\][^[]*?\burl\s*=\s*(\S+)/)?.[1] || "";
  return origem.match(/github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/)?.[1] || "";
}

function lerRepositorio() {
  try {
    return repositorioDe(fs.readFileSync(path.join(RAIZ, ".git", "config"), "utf8"));
  } catch {
    return "";
  }
}

export function createAplicativoRouter({ repositorio = lerRepositorio(), buscar = fetch } = {}) {
  const router = express.Router();
  let guardado = { dados: null, ate: 0 };
  let buscando = null;

  async function atual() {
    if (!repositorio) return null;
    if (Date.now() < guardado.ate) return guardado.dados;
    buscando ||= (async () => {
      try {
        const r = await buscar(`https://github.com/${repositorio}/releases/latest/download/aplicativo.json`, { signal: AbortSignal.timeout(8000), headers: { "User-Agent": "sistema-atendimento" } });
        if (r.status === 404) guardado = { dados: null, ate: Date.now() + HORA / 6 };
        else {
          const j = await r.json();
          if (!r.ok || !Number.isInteger(j.versao) || !/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(j.sha256)) throw new Error("resposta inesperada");
          guardado = { dados: { versao: j.versao, sha256: j.sha256 }, ate: Date.now() + 6 * HORA };
        }
      } catch {
        // Sem internet, vale o último que se sabe.
        guardado = { dados: guardado.dados, ate: Date.now() + HORA / 6 };
      } finally {
        buscando = null;
      }
    })();
    await buscando;
    return guardado.dados;
  }

  router.get("/.well-known/assetlinks.json", async (_req, res) => {
    const a = await atual();
    res.json(a ? [{ relation: ["delegate_permission/common.handle_all_urls"], target: { namespace: "android_app", package_name: PACOTE, sha256_cert_fingerprints: [a.sha256] } }] : []);
  });
  router.get("/api/public/aplicativo", async (_req, res) => {
    const a = await atual();
    res.json(a ? { versao: a.versao, link: `https://github.com/${repositorio}/releases/latest/download/atendimento-estetica.apk` } : { versao: null, link: "" });
  });
  return router;
}
