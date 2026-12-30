import { createSiteRouter, ensureSiteSchema, paginaPublica } from "./site.mjs";
import { createMidiaRouter, createMidiaStatic, ensureMidiaSchema } from "./midia.mjs";
import { createGestaoRouter } from "./routes-gestao.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cors from "cors";
import express from "express";
import { createActiveClinicMiddleware, createAuthRouter, createRateLimiter, createRequireAuth, ensureEmpresasSchema, hardenInstallation } from "./auth.mjs";
import { createConviteRouter, createEmpresasRouter } from "./empresas.mjs";
import { createClinicalRedactor, createDiaRouter } from "./dia.mjs";
import { backfillClinicMembers, getDb, openDatabase } from "./db.mjs";
import { createAdminRouter } from "./routes-admin.mjs";
import { createGrowthAdminRouter, createPublicApiV1Router } from "./routes-growth.mjs";
import { createPublicRouter } from "./routes-public.mjs";
import { createAssinaturas } from "./assinaturas.mjs";
import { createRecibosRouter } from "./recibos.mjs";
import { createAutomacoes } from "./automacoes.mjs";
import { createConfiguracoesRouter, soltarSemSinal } from "./configuracoes.mjs";
import { usarPastaDaMidia } from "./aparencia-docs.mjs";
import { createFotos } from "./fotos.mjs";
import { createClientesRouter, sinaisDosPacientes } from "./clientes.mjs";
import { createEstoqueRouter } from "./estoque.mjs";
import { createLixeiraRouter } from "./lixeira.mjs";
import { createAplicativoRouter } from "./aplicativo.mjs";
import { createRecursosRouter } from "./recursos.mjs";
import { createInjetaveisRouter } from "./injetaveis.mjs";
import { createPlanejamento3d } from "./planejamento3d.mjs";
import { createModelosRouter } from "./modelos.mjs";
import { createCaixaRouter } from "./caixa.mjs";
import { createContasRouter } from "./contas.mjs";
import { createCadastrosRouter } from "./cadastros.mjs";
import { ensureHistorico, lembrarAutor } from "./historico.mjs";
import { createRelatoriosRouter } from "./relatorios.mjs";
import { createOrigensRouter } from "./origens.mjs";
import { createRepassesRouter } from "./repasses.mjs";
import { createLancamentosRouter } from "./lancamentos.mjs";
import { createPlanosRouter } from "./planos.mjs";
import { createWhatsAppAdminRouter, createWhatsAppWebhookRouter } from "./routes-whatsapp.mjs";
import { createWhatsAppService } from "./whatsapp.mjs";
import { createAiService } from "./ai.mjs";
import { createAtendimentoService } from "./atendimento.mjs";
import { seedDatabase } from "./seed.mjs";
import { isProduction } from "./security.mjs";
import { createPrimeiroAcessoRouter, ensurePrimeiroAcessoSchema } from "./primeiro-acesso.mjs";
import {
  buildAllowedOrigins,
  createAuditMiddleware,
  createCsrfGuard,
  getTrustProxySetting,
  isCorsOriginAllowed,
  isDemoEnabled,
  securityHeaders,
} from "./security.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.join(PROJECT_ROOT, "public");
const CLINICA_ASSETS_DIR = path.join(PUBLIC_DIR, "clinica");
const DIST_DIR = path.join(PROJECT_ROOT, "dist");

export function createApp({
  db: providedDb = null,
  dbPath = process.env.PULSO_DB_PATH,
  autoSeed = true,
  rateLimiter = createRateLimiter(),
  silent = false,
  whatsappDir = undefined,
  examesDir = process.env.PULSO_EXAMES_DIR || path.join(PROJECT_ROOT, "data", "exames"),
  automacoesPausaMs = undefined,
  midiaDir = process.env.PULSO_MIDIA_DIR || path.join(PROJECT_ROOT, "data", "midia"),
} = {}) {
  const db = providedDb || (dbPath ? openDatabase(dbPath) : getDb());
  if (autoSeed) {
    // A clinica de exemplo sempre e criada; o login demo (senha publica) so no modo demo.
    seedDatabase(db, { withDemoUser: isDemoEnabled() });
  }
  backfillClinicMembers(db);
  ensurePrimeiroAcessoSchema(db);
  ensureEmpresasSchema(db);
  ensureMidiaSchema(db);
  ensureSiteSchema(db);
  hardenInstallation(db, { log: silent ? {} : console });
  const wa = createWhatsAppService(db, { ...(whatsappDir ? { dataDir: whatsappDir } : {}), log: silent ? {} : console });
  const ai = createAiService(db, wa, { log: silent ? {} : console });
  const team = createAtendimentoService(db, wa, { ai });

  // Mesma raiz dos exames: entra no mesmo backup e no mesmo volume.
  const assinaturas = createAssinaturas(db, { dir: path.join(examesDir, "assinaturas"), wa, team });
  const fotos = createFotos(db, { dir: path.join(examesDir, "fotos") });
  const planejamento3d = createPlanejamento3d(db, { dir: path.join(examesDir, "rostos3d") });
  const automacoes = createAutomacoes(db, { wa, log: silent ? {} : console, ...(automacoesPausaMs === undefined ? {} : { pausaMs: automacoesPausaMs }) });

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", getTrustProxySetting());

  app.use(securityHeaders);

  const extraOrigins = buildAllowedOrigins();
  app.use(
    cors({
      origin(origin, callback) {
        return callback(null, isCorsOriginAllowed(origin, extraOrigins));
      },
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "X-Clinic-Id", "X-API-Key"],
    }),
  );

  // Resultado de exame vem com o arquivo (ate 8 MB) dentro do JSON: limite proprio so nesta rota.
  app.use("/api/admin/exames", express.json({ limit: "12mb" }));
  app.use("/api/admin/anexos", express.json({ limit: "12mb" }));
  app.use("/api/admin/assinaturas", express.json({ limit: "12mb" }));
  app.use("/api/admin/fotos", express.json({ limit: "12mb" }));
  app.use("/api/admin/injetaveis", express.json({ limit: "6mb" }));
  app.use("/api/admin/midia", express.json({ limit: "8mb" }));
  app.use("/api/admin/clientes/importar", express.json({ limit: "12mb" }));

  // So JSON: sem parser de formulario, um <form> de outro site nao consegue postar na API.
  app.use(
    express.json({
      limit: "2mb",
      // Corpo cru do webhook do WhatsApp: a assinatura da Meta e conferida sobre ele.
      verify: (req, _res, buf) => {
        if (req.originalUrl.startsWith("/api/public/whatsapp/")) req.rawBody = buf;
      },
    }),
  );

  // O histórico de mudanças precisa saber de quem é o pedido.
  app.use("/api", lembrarAutor);

  const csrfGuard = createCsrfGuard(extraOrigins);
  app.use("/api/auth", csrfGuard);
  app.use("/api/admin", csrfGuard);
  app.use("/api/admin", createAuditMiddleware(db));

  // Healthcheck
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "pulso", time: new Date().toISOString() });
  });

  // Rotas de autenticacao e rotas publicas
  app.use(createAplicativoRouter());
  app.use("/api/auth/convite", createConviteRouter(db));
  app.use("/api/auth", createAuthRouter(db, { rateLimiter }));
  app.use("/api/public/whatsapp", createWhatsAppWebhookRouter(db, wa));
  app.use("/api/public/assinar", assinaturas.publico);
  app.use("/api/public", createPublicRouter(db));
  app.use("/api/admin", createClinicalRedactor());
  // Antes das rotas de clínica: aqui vale quem administra o sistema, não a clínica aberta.
  app.use("/api/admin/empresas", createEmpresasRouter(db));
  app.use(
    "/api/admin",
    createDiaRouter(db, { requireAuth: createRequireAuth(db), activeClinic: createActiveClinicMiddleware(db), examesDir, ai, wa }),
  );
  app.use("/api/admin/assinaturas", assinaturas.admin);
  app.use("/api/admin/recibos", createRecibosRouter(db, { wa }));
  app.use("/api/admin/fotos", fotos.router);
  app.use("/api/admin/clientes", createClientesRouter(db));
  app.use("/api/admin/estoque", createEstoqueRouter(db));
  app.use("/api/admin/lixeira", createLixeiraRouter(db, { aoApagarDeVez: (_clinicId, linhas) => linhas.filter((x) => x.t === "signature_requests").forEach((x) => assinaturas.apagarDocumento(x.l)) }));
  app.use("/api/admin/recursos", createRecursosRouter(db));
  app.use("/api/admin/injetaveis", createInjetaveisRouter(db, { wa }));
  app.use("/api/admin/planejamento3d", planejamento3d.router);
  app.use("/api/admin/configuracoes", createConfiguracoesRouter(db));
  app.use("/api/admin/automacoes", automacoes.router);
  app.use("/api/admin/primeiro-acesso", createPrimeiroAcessoRouter(db));
  app.use("/api/admin/whatsapp", createWhatsAppAdminRouter(db, wa, ai, team));
  app.use("/api/admin", createAdminRouter(db, {
      sinaisDosPacientes: (clinicId) => sinaisDosPacientes(db, clinicId),
      aoApagarPaciente(clinicId, patientId) {
        assinaturas.apagarDoPaciente(clinicId, patientId);
        fotos.apagarDoPaciente(clinicId, patientId);
        planejamento3d.apagarDoPaciente(clinicId, patientId);
      },
    }));
  app.use("/api/admin", createGrowthAdminRouter(db));
  app.use("/api/admin", createGestaoRouter(db));
  app.use("/api/admin", createModelosRouter(db));
  app.use("/api/admin", createPlanosRouter(db));
  app.use("/api/admin", createCaixaRouter(db));
  app.use("/api/admin", createContasRouter(db));
  app.use("/api/admin", createRepassesRouter(db));
  app.use("/api/admin", createLancamentosRouter(db));
  app.use("/api/admin", createOrigensRouter(db));
  app.use("/api/admin", createCadastrosRouter(db));
  app.use("/api/admin", createRelatoriosRouter(db));
  ensureHistorico(db);
  app.use("/api/admin/midia", createMidiaRouter(db, { midiaDir }));
  app.use("/api/admin/site", createSiteRouter(db, { midiaDir }));
  app.use("/api/v1", createPublicApiV1Router(db));

  // 404 explicito para qualquer rota /api nao encontrada
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Endpoint nao encontrado.", code: "NOT_FOUND" });
  });

  // Fotos que a clínica sobe (logo, site, equipe): só imagem, servidas sem rodar nada.
  app.use("/midia", createMidiaStatic(midiaDir));
  usarPastaDaMidia(midiaDir);

  // Arquivos estaticos de /clinica e favicon
  if (fs.existsSync(CLINICA_ASSETS_DIR)) {
    app.use(
      "/clinica",
      express.static(CLINICA_ASSETS_DIR, {
        maxAge: "7d",
        etag: true,
      }),
    );
  }
  const faviconPath = path.join(PUBLIC_DIR, "favicon.svg");
  if (fs.existsSync(faviconPath)) {
    app.get("/favicon.svg", (_req, res) => {
      res.type("image/svg+xml").sendFile(faviconPath);
    });
  }

  // Build estatico do frontend (/dist) + SPA fallback
  if (fs.existsSync(DIST_DIR)) {
    app.use(
      express.static(DIST_DIR, {
        maxAge: "1h",
        index: false,
        // Página guardada de uma versão antiga pediria arquivos que a atualização já trocou.
        setHeaders: (res, arquivo) => arquivo.endsWith(".html") && res.setHeader("Cache-Control", "no-cache"),
      }),
    );
    const indexHtml = path.join(DIST_DIR, "index.html");
    if (fs.existsSync(indexHtml)) {
      // Página pública da clínica: o título e a prévia do link já saem com o nome da clínica
      // (não "Pulso"). O painel (/admin) continua com o nome do sistema.
      // Relê o index.html quando o build muda (sem reiniciar o servidor).
      let htmlCache = { mtime: 0, text: "" };
      const lerHtml = () => {
        const mtime = fs.statSync(indexHtml).mtimeMs;
        if (mtime !== htmlCache.mtime) htmlCache = { mtime, text: fs.readFileSync(indexHtml, "utf8") };
        return htmlCache.text;
      };
      const esc = (t) => String(t || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
      app.get(/^\/(?!api\/).*/, (req, res) => {
        const m = req.path.match(/^\/(?:c\/([^/]+)(?:\/([a-z0-9-]+))?\/?)?$/);
        if (!m) return res.sendFile(indexHtml);
        const clinic = m[1]
          ? db.prepare("SELECT * FROM clinics WHERE slug = ? AND suspensa_em IS NULL").get(decodeURIComponent(m[1]))
          : db.prepare("SELECT * FROM clinics WHERE suspensa_em IS NULL ORDER BY is_demo DESC, created_at ASC LIMIT 1").get();
        if (!clinic) return res.sendFile(indexHtml);
        const lugar = [clinic.city, clinic.state].filter(Boolean).join("/");
        const pagina = m[2] ? paginaPublica(clinic, m[2]) : null;
        if (m[2] && !pagina) res.status(404);
        const titulo = esc(pagina ? `${pagina.titulo} · ${clinic.name}` : lugar ? `${clinic.name} · ${lugar}` : clinic.name);
        const desc = esc(pagina?.descricao || clinic.tagline || clinic.specialty || `Agende sua consulta na ${clinic.name}.`);
        const html = lerHtml()
          .replace(/<title>[^<]*<\/title>/, `<title>${titulo}</title>\n    <meta property="og:title" content="${titulo}" />\n    <meta property="og:description" content="${desc}" />`)
          .replace(/<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${desc}" />`)
          .replace(/<link rel="icon"[^>]*\/>/, (tag) => (/^\/midia\/[\w-]+\/img_[\w-]+\.(png|jpg|webp)$/.test(clinic.logo_url || "") ? `<link rel="icon" href="${esc(clinic.logo_url)}" />` : tag));
        res.set("Cache-Control", "no-cache");
        return res.type("html").send(html);
      });
    }
  } else {
    app.get("/", (_req, res) => {
      res.status(200).type("text/html; charset=utf-8").send(`<!doctype html>
<html lang="pt-BR">
<head><meta charset="utf-8"><title>Sistema de Atendimento em Estética</title></head>
<body style="font-family:system-ui,sans-serif;max-width:600px;margin:48px auto;padding:0 20px;color:#111318;">
  <h1>Sistema de Atendimento em Estética · Servidor ativo</h1>
  <p>A API esta rodando na porta 4320. Compile a interface com <code>npm run build</code> ou rode <code>npm run dev</code>.</p>
  <p><a href="/api/health">/api/health</a> · <a href="/api/public/clinic/dra-helena-vilar">/api/public/clinic/dra-helena-vilar</a></p>
</body>
</html>`);
    });
  }

  // Tratamento global de erros
  app.use((err, req, res, _next) => {
    if (err && err.type === "entity.parse.failed") {
      return res.status(400).json({
        error: "JSON invalido no corpo da requisicao.",
        code: "INVALID_JSON",
      });
    }
    if (err?.message === "DUPLICATE_PATIENT_CPF") {
      return res.status(409).json({
        error: "Já existe um cadastro com este documento na clínica.",
        code: "DUPLICATE_PATIENT_IDENTIFIER",
      });
    }
    const status = Number(err?.status || err?.statusCode) || 500;
    const isProd = process.env.NODE_ENV === "production";
    if (req.path.startsWith("/api/")) {
      return res.status(status).json({
        error: status >= 500 && isProd ? "Erro interno no servidor." : String(err?.message || "Erro interno."),
        code: err?.code || "INTERNAL_ERROR",
      });
    }
    return res.status(status).type("text/plain").send("Erro interno no servidor.");
  });

  return { app, db, wa, ai, team, automacoes };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const port = Number(process.env.PORT || 4320);
  const host = process.env.HOST || "127.0.0.1";
  const { app, db, wa, automacoes } = createApp();
  app.listen(port, host, () => {
    console.log(`Sistema de Atendimento em Estética rodando em http://${host}:${port}`);
    // Avisos de configuração que mais pesam numa instalação de verdade.
    if (isProduction() && !String(process.env.PULSO_TRUST_PROXY || "").trim()) {
      console.warn("[pulso] Atenção: produção sem PULSO_TRUST_PROXY. Atrás de Traefik/Caddy/Dokploy, defina (ex.: PULSO_TRUST_PROXY=1) para o limite de login, a auditoria e o cookie Secure usarem o IP real.");
    }
    if (!isProduction() && host !== "127.0.0.1" && host !== "localhost") {
      console.warn("[pulso] Atenção: aberto na rede sem NODE_ENV=production. Para uso real, rode com NODE_ENV=production.");
    }
    wa.resumeSavedSessions().catch(() => {});
    automacoes.iniciar();
    // Horário marcado pelo site sem o sinal no prazo volta a ficar livre.
    setInterval(() => {
      try {
        soltarSemSinal(db);
      } catch (e) {
        console.error("[pulso] liberar horários sem sinal:", e?.message);
      }
    }, 60_000).unref();
  });
}
