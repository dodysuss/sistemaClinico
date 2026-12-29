/*
 * Atualiza o programa pela branch main do GitHub antes de ligar (chamado pelo iniciar.bat).
 *
 * A versão nova é baixada e montada em .atualizacao/novo. Só depois de pronta ela troca de lugar com a
 * atual; se qualquer passo falhar, fica a que já estava. A pasta data e o .env nunca são trocados, e
 * nada da clínica é enviado: são só dois pedidos de leitura ao GitHub.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = "dodysuss/sistemaclinico";
const GITHUB = { api: `https://api.github.com/repos/${REPO}`, pacote: (sha) => `https://codeload.github.com/${REPO}/tar.gz/${sha}` };
const SEMPRE_FICA = (nome) => nome === "data" || nome.startsWith(".env") || nome === ".git" || nome === ".atualizacao";
const SHA = /^[0-9a-f]{40}$/;

const rodar = (cwd, cmd, args) => {
  const r = spawnSync(cmd, args, { cwd, stdio: "inherit", shell: process.platform === "win32" && cmd === "npm" });
  if (r.status !== 0) throw new Error(`${cmd} ${args[0]} não terminou`);
};
const montarDeVerdade = (dir, comPacotes) => {
  if (comPacotes) rodar(dir, "npm", ["install", "--no-audit", "--no-fund"]);
  rodar(dir, "npm", ["run", "build"]);
};
const ler = (f) => {
  try {
    return fs.readFileSync(f, "utf8");
  } catch {
    return "";
  }
};
const versaoDe = (raiz) => {
  const [sha = "", data = ""] = ler(path.join(raiz, "VERSAO")).trim().split(/\s+/);
  return SHA.test(sha) ? { sha, data: Date.parse(data) || 0 } : null;
};
async function pedir(url) {
  const r = await fetch(url, { headers: { "User-Agent": "atualizador", Accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(12_000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`GitHub respondeu ${r.status}`);
  return r.json();
}

/** Diz qual versão instalar, ou null se a daqui já é a mais nova (ou está à frente da main). */
export async function versaoNova(raiz, github = GITHUB) {
  const main = await pedir(`${github.api}/commits/main`);
  if (!SHA.test(main?.sha || "")) throw new Error("não achei a versão no GitHub");
  const daqui = versaoDe(raiz);
  if (!daqui) return main.sha;
  if (daqui.sha === main.sha) return null;
  const c = await pedir(`${github.api}/compare/${daqui.sha}...${main.sha}`);
  if (c?.status === "ahead") return main.sha;
  if (c?.status === "behind" || c?.status === "identical") return null;
  // Baixada de outra branch: só troca se a main for mais recente, para não voltar no tempo.
  return Date.parse(main.commit?.committer?.date) > daqui.data ? main.sha : null;
}

export async function instalar(raiz, sha, { github = GITHUB, montar = montarDeVerdade } = {}) {
  const base = path.join(raiz, ".atualizacao");
  const novo = path.join(base, "novo");
  const anterior = path.join(base, "anterior");
  fs.rmSync(novo, { recursive: true, force: true });
  fs.mkdirSync(novo, { recursive: true });
  try {
    const r = await fetch(github.pacote(sha), { headers: { "User-Agent": "atualizador" }, signal: AbortSignal.timeout(300_000) });
    if (!r.ok) throw new Error(`o download respondeu ${r.status}`);
    fs.writeFileSync(path.join(novo, "pacote.tgz"), Buffer.from(await r.arrayBuffer()));
    // No Windows, o tar do sistema; o de outros programas instalados não entende C:\.
    const doWindows = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe");
    rodar(novo, process.platform === "win32" && fs.existsSync(doWindows) ? doWindows : "tar", ["-xzf", "pacote.tgz", "--strip-components=1"]);
    fs.rmSync(path.join(novo, "pacote.tgz"));
    if (versaoDe(novo)?.sha !== sha || !fs.existsSync(path.join(novo, "server", "index.mjs"))) throw new Error("o pacote veio incompleto");

    const mesmos = fs.existsSync(path.join(raiz, "node_modules")) && ler(path.join(raiz, "package-lock.json")) === ler(path.join(novo, "package-lock.json"));
    const atalho = path.join(novo, "node_modules");
    if (mesmos) fs.symlinkSync(path.join(raiz, "node_modules"), atalho, "junction");
    montar(novo, !mesmos);
    if (!fs.existsSync(path.join(novo, "dist", "index.html"))) throw new Error("a versão nova não ficou pronta");
    if (mesmos) fs.unlinkSync(atalho);

    const dados = path.join(raiz, "data");
    const bancos = fs.existsSync(dados) ? fs.readdirSync(dados).filter((f) => /\.(sqlite|db)(-wal|-shm)?$/.test(f)) : [];
    if (bancos.length) {
      const copia = path.join(dados, "antes-da-atualizacao");
      fs.rmSync(copia, { recursive: true, force: true });
      fs.mkdirSync(copia, { recursive: true });
      for (const f of bancos) fs.copyFileSync(path.join(dados, f), path.join(copia, f));
    }

    fs.rmSync(anterior, { recursive: true, force: true });
    fs.mkdirSync(anterior);
    const feitos = [];
    try {
      for (const nome of fs.readdirSync(novo).filter((n) => !SEMPRE_FICA(n))) {
        const aqui = path.join(raiz, nome);
        const passo = { nome, tinha: fs.existsSync(aqui), entrou: false };
        if (passo.tinha) fs.renameSync(aqui, path.join(anterior, nome));
        feitos.push(passo);
        fs.renameSync(path.join(novo, nome), aqui);
        passo.entrou = true;
      }
    } catch (e) {
      for (const { nome, tinha, entrou } of feitos.reverse()) {
        if (entrou) fs.rmSync(path.join(raiz, nome), { recursive: true, force: true });
        if (tinha) fs.renameSync(path.join(anterior, nome), path.join(raiz, nome));
      }
      throw e;
    }
  } finally {
    fs.rmSync(novo, { recursive: true, force: true });
  }
}

async function principal() {
  const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const aberto = await fetch("http://127.0.0.1:4320/api/health", { signal: AbortSignal.timeout(1500) }).then((r) => r.ok, () => false);
  if (aberto) {
    console.log("\nO sistema já está aberto em outra janela. Para atualizar, feche aquela janela e abra o iniciar.bat de novo.\n");
    process.exit(1);
  }
  if (fs.existsSync(path.join(raiz, ".git"))) console.log("Esta pasta usa o git: atualize com git pull.");
  else {
    console.log("Procurando atualização…");
    try {
      const sha = await versaoNova(raiz);
      if (sha) {
        console.log("Há uma versão nova. Baixando e preparando (pode levar alguns minutos; não feche esta janela)…");
        await instalar(raiz, sha);
        console.log("Atualizado.");
      } else console.log("O sistema já está na versão mais nova.");
    } catch (e) {
      console.log(`Não deu para atualizar agora (${e.message}). Abrindo a versão que já está aqui.`);
    }
  }
  const pacotes = !fs.existsSync(path.join(raiz, "node_modules", "express"));
  if (pacotes || !fs.existsSync(path.join(raiz, "dist", "index.html"))) {
    console.log("Preparando o sistema para o primeiro uso…");
    montarDeVerdade(raiz, pacotes);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  principal().catch((e) => {
    console.error(`Não foi possível preparar o sistema: ${e.message}`);
    process.exit(1);
  });
}
