/**
 * Empresas: várias clínicas no mesmo sistema, cada uma com os próprios dados.
 *
 * Quem administra o sistema (dono do sistema) cadastra a empresa vazia e manda um convite.
 * A pessoa responsável cria a própria senha pelo link e vira dona da empresa.
 * O dono do sistema nunca vira membro da empresa: vê só o cadastro dela, nunca os pacientes.
 */
import express from "express";
import { addClinicMember, createRateLimiter, createRequireAuth, createSession, ehDonoDoSistema, setSessionCookie } from "./auth.mjs";
import { hashPassword, hashSecret, makeId, makeToken, verifyPasswordAsync } from "./db.mjs";
import { audit, getClientIp, origemDoPainel } from "./security.mjs";
import { criarClinicaVazia } from "./routes-growth.mjs";
import { transacao } from "./rotas-util.mjs";

const CONVITE_DIAS = 7;
const SENHA_MIN = 10;
const limpo = (v, max) => String(v ?? "").trim().slice(0, max);
const emailDe = (v) => limpo(v, 160).toLowerCase();
const emailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const agoraIso = () => new Date().toISOString();
const falha = (res, status, error, code) => res.status(status).json({ error, code });

/** Endereço que só abre dentro da rede da clínica: quem está fora não consegue usar o convite. */
export function soNaRede(origem) {
  let host = "";
  try {
    host = new URL(origem).hostname;
  } catch {
    return true;
  }
  return /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) || !host.includes(".") || host.endsWith(".local");
}

export function createEmpresasRouter(db) {
  const router = express.Router();
  router.use(createRequireAuth(db));
  router.use((req, res, next) => {
    if (!ehDonoDoSistema(db, req.user.id)) return falha(res, 403, "Só quem administra o sistema cuida das empresas.", "SYSTEM_OWNER_ONLY");
    if (req.headers["x-pulso-ver-como"] && req.method !== "GET") return falha(res, 403, "Saia do modo visitante para fazer alterações.", "VISITOR_READ_ONLY");
    return next();
  });

  const linha = (req, c) => {
    const membros = db
      .prepare("SELECT u.id, u.name, u.email, m.role FROM clinic_members m JOIN users u ON u.id = m.user_id WHERE m.clinic_id = ? ORDER BY (m.role = 'owner') DESC, m.created_at ASC")
      .all(c.id);
    const convite = db.prepare("SELECT name, email, expires_at FROM empresa_convites WHERE clinic_id = ? AND used_at IS NULL").get(c.id);
    const dono = membros.find((m) => m.role === "owner") || null;
    return {
      id: c.id,
      slug: c.slug,
      nome: c.name,
      cidade: c.city || "",
      uf: c.state || "",
      criadaEm: c.created_at,
      minha: membros.some((m) => m.id === req.user.id),
      equipe: membros.length,
      suspensaEm: c.suspensa_em || null,
      responsavel: dono ? { nome: dono.name, email: dono.email } : convite ? { nome: convite.name, email: convite.email } : null,
      convite: !membros.length ? { expiraEm: convite?.expires_at || null, vencido: !convite || convite.expires_at <= agoraIso() } : null,
      situacao: c.suspensa_em ? "suspensa" : membros.length ? "ativa" : "aguardando",
    };
  };
  const lista = (req) =>
    db
      .prepare("SELECT * FROM clinics WHERE COALESCE(exemplo, 0) = 0 AND COALESCE(is_demo, 0) = 0 ORDER BY created_at ASC")
      .all()
      .map((c) => linha(req, c));
  const achar = (req, res) => {
    const c = db.prepare("SELECT * FROM clinics WHERE id = ? AND COALESCE(exemplo, 0) = 0 AND COALESCE(is_demo, 0) = 0").get(req.params.id);
    if (!c) falha(res, 404, "Empresa não encontrada.", "NOT_FOUND");
    return c || null;
  };
  const temEquipe = (id) => Boolean(db.prepare("SELECT 1 FROM clinic_members WHERE clinic_id = ? LIMIT 1").get(id));

  /** O link só existe nesta resposta: no banco fica o hash. Um convite novo anula o anterior. */
  function convidar(req, clinicId, nome, email) {
    const token = makeToken(32);
    const expiraEm = new Date(Date.now() + CONVITE_DIAS * 86400e3).toISOString();
    db.prepare("DELETE FROM empresa_convites WHERE clinic_id = ? AND used_at IS NULL").run(clinicId);
    db.prepare("INSERT INTO empresa_convites (id, clinic_id, name, email, token_hash, expires_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(
      makeId("conv"),
      clinicId,
      nome,
      email,
      hashSecret(token),
      expiraEm,
      req.user.id,
      agoraIso(),
    );
    const origem = origemDoPainel(req);
    return { link: `${origem}/convite/${token}`, expiraEm, soNaRede: soNaRede(origem) };
  }
  const pessoa = (req, res) => {
    const nome = limpo(req.body?.responsavel, 120);
    const email = emailDe(req.body?.email);
    if (nome.length < 2) return falha(res, 400, "Informe o nome da pessoa responsável.", "INVALID_NAME"), null;
    if (!emailOk(email)) return falha(res, 400, "Informe um e-mail válido.", "INVALID_EMAIL"), null;
    return { nome, email };
  };

  router.get("/", (req, res) => res.json({ empresas: lista(req) }));

  router.post("/", (req, res) => {
    const nome = limpo(req.body?.nome, 140);
    if (nome.length < 2) return falha(res, 400, "Informe o nome da empresa.", "MISSING_NAME");
    const minha = req.body?.minha === true;
    const p = minha ? null : pessoa(req, res);
    if (!minha && !p) return;
    if (p && p.email === String(req.user.email).toLowerCase()) {
      return falha(res, 400, "Este é o seu e-mail. Se a empresa é sua, marque \"Esta empresa é minha\".", "OWN_EMAIL");
    }
    const out = transacao(db, () => {
      const id = criarClinicaVazia(db, {
        name: nome,
        specialty: "Clínica de Estética",
        city: limpo(req.body?.cidade, 80) || " ",
        state: limpo(req.body?.uf, 2) || " ",
      });
      // Sem chave Pix ainda: o site da empresa nova não pode exigir sinal.
      db.prepare("UPDATE clinics SET deposit_required = 0, deposit_policy = '', tagline = '', hero_subheadline = '', empresa = ? WHERE id = ?").run(minha ? 0 : 1, id);
      if (minha) addClinicMember(db, req.user.id, id, "owner");
      return { id, convite: minha ? null : convidar(req, id, p.nome, p.email) };
    });
    audit(db, req, "empresa.criada", { clinicId: out.id, status: 201 });
    return res.status(201).json({ id: out.id, convite: out.convite, empresas: lista(req) });
  });

  // Convite novo só enquanto ninguém entrou: depois disso, seria uma porta para os dados da empresa.
  router.post("/:id/convite", (req, res) => {
    const c = achar(req, res);
    if (!c) return;
    if (temEquipe(c.id)) return falha(res, 409, "A pessoa responsável já entrou. Quem cuida da equipe agora é ela.", "ALREADY_ACCEPTED");
    if (c.suspensa_em) return falha(res, 409, "Reative a empresa antes de convidar.", "CLINIC_SUSPENDED");
    const p = pessoa(req, res);
    if (!p) return;
    const convite = transacao(db, () => convidar(req, c.id, p.nome, p.email));
    audit(db, req, "empresa.convite", { clinicId: c.id, status: 201 });
    return res.status(201).json({ convite, empresas: lista(req) });
  });

  router.put("/:id/suspensao", (req, res) => {
    const c = achar(req, res);
    if (!c) return;
    const suspender = req.body?.suspensa === true;
    if (suspender && db.prepare("SELECT 1 FROM clinic_members WHERE clinic_id = ? AND user_id = ?").get(c.id, req.user.id)) {
      return falha(res, 400, "Você trabalha nesta empresa. Suspender aqui tiraria o seu próprio acesso.", "OWN_CLINIC");
    }
    db.prepare("UPDATE clinics SET suspensa_em = ? WHERE id = ?").run(suspender ? c.suspensa_em || agoraIso() : null, c.id);
    audit(db, req, suspender ? "empresa.suspensa" : "empresa.reativada", { clinicId: c.id, status: 200 });
    return res.json({ empresas: lista(req) });
  });

  // Só apaga cadastro que nunca foi usado. Empresa com equipe tem dados: suspenda.
  router.delete("/:id", (req, res) => {
    const c = achar(req, res);
    if (!c) return;
    const usada = temEquipe(c.id) || db.prepare("SELECT 1 FROM patients WHERE clinic_id = ? LIMIT 1").get(c.id) || db.prepare("SELECT 1 FROM empresa_convites WHERE clinic_id = ? AND used_at IS NOT NULL").get(c.id);
    if (usada) return falha(res, 409, "Esta empresa já foi usada e tem dados guardados. Você pode suspender.", "IN_USE");
    db.prepare("DELETE FROM clinics WHERE id = ?").run(c.id);
    audit(db, req, "empresa.convite_cancelado", { clinicId: c.id, status: 200 });
    return res.json({ empresas: lista(req) });
  });

  return router;
}

/** Página do convite (sem login): /api/auth/convite/:token */
export function createConviteRouter(db) {
  const router = express.Router();
  const erros = createRateLimiter({ maxAttempts: 8 });
  const porIp = createRateLimiter({ maxAttempts: 60 });
  const invalido = (res) => falha(res, 404, "Este convite não vale mais. Peça um novo a quem te enviou.", "INVITE_INVALID");
  const valido = (token) =>
    db
      .prepare(`
        SELECT v.*, c.name AS empresa, c.slug FROM empresa_convites v JOIN clinics c ON c.id = v.clinic_id
        WHERE v.token_hash = ? AND v.used_at IS NULL AND v.expires_at > ? AND c.suspensa_em IS NULL
          AND NOT EXISTS (SELECT 1 FROM clinic_members m WHERE m.clinic_id = c.id)
      `)
      .get(hashSecret(String(token || "")), agoraIso());
  const contaDe = (email) => db.prepare("SELECT * FROM users WHERE lower(email) = ?").get(email);

  router.use((req, res, next) => {
    const k = `convite:${getClientIp(req)}`;
    const g = porIp.check(k);
    if (!g.allowed) return falha(res, 429, "Muitas tentativas. Espere alguns minutos.", "RATE_LIMITED");
    porIp.hit(k);
    res.set("Cache-Control", "no-store");
    return next();
  });

  router.get("/:token", (req, res) => {
    const v = valido(req.params.token);
    if (!v) return invalido(res);
    return res.json({ empresa: v.empresa, nome: v.name, email: v.email, temConta: Boolean(contaDe(v.email)), expiraEm: v.expires_at });
  });

  router.post("/:token", async (req, res, next) => {
    try {
      const v = valido(req.params.token);
      if (!v) return invalido(res);
      const senha = typeof req.body?.senha === "string" ? req.body.senha : "";
      const conta = contaDe(v.email);
      if (conta) {
        // Já usa o sistema em outra clínica: confirma a senha dela e só ganha mais esta.
        const g = erros.check(v.id);
        if (!g.allowed) return falha(res, 429, "Muitas tentativas. Espere alguns minutos.", "RATE_LIMITED");
        if (!conta.active) return falha(res, 409, "Este e-mail é de uma conta desativada. Peça um convite com outro e-mail.", "INACTIVE");
        if (!(await verifyPasswordAsync(senha.slice(0, 256), conta.password_hash))) {
          erros.hit(v.id);
          audit(db, req, "empresa.convite_senha_errada", { userId: conta.id, clinicId: v.clinic_id, status: 401 });
          return falha(res, 401, "Senha incorreta. Use a senha que você já usa no sistema.", "INVALID_CREDENTIALS");
        }
      } else if (senha.length < SENHA_MIN || senha.length > 256) {
        return falha(res, 400, `A senha precisa ter pelo menos ${SENHA_MIN} caracteres.`, "WEAK_PASSWORD");
      }
      const nome = limpo(req.body?.nome, 120) || v.name;
      const hash = conta ? null : hashPassword(senha);
      const userId = transacao(db, () => {
        // Revalida depois da espera da senha: dois cliques não aceitam o mesmo convite.
        if (!valido(req.params.token)) return null;
        const id = conta?.id || makeId("usr");
        if (!conta) {
          db.prepare("INSERT INTO users (id, name, email, password_hash, role, default_clinic_id, active, created_at) VALUES (?, ?, ?, ?, 'owner', ?, 1, ?)").run(id, nome, v.email, hash, v.clinic_id, agoraIso());
        }
        db.prepare("UPDATE empresa_convites SET used_at = ?, used_by = ? WHERE id = ?").run(agoraIso(), id, v.id);
        addClinicMember(db, id, v.clinic_id, "owner");
        return id;
      });
      if (!userId) return invalido(res);
      audit(db, req, "empresa.convite_aceito", { userId, clinicId: v.clinic_id, status: 201 });
      // Conta nova já entra. Quem tinha conta passa pelo login de sempre (com a verificação em duas etapas, se usar).
      if (!conta) setSessionCookie(req, res, createSession(db, userId, req).rawToken);
      return res.status(201).json({ ok: true, entrou: !conta, clinicId: v.clinic_id });
    } catch (e) {
      return next(e);
    }
  });

  return router;
}
