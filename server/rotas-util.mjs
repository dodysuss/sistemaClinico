/** Peças comuns dos módulos da estética: erros, textos, arquivos criptografados e acesso ao paciente. */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { podeVerPaciente } from "./routes-admin.mjs";
import { decryptBytes, encryptBytes } from "./secrets.mjs";

export const sha = (v) => crypto.createHash("sha256").update(v).digest("hex");
export const digitos = (v) => String(v || "").replace(/\D/g, "");
export const limpo = (v, max) => String(v ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max);
export const falha = (status, error, code) => Object.assign(new Error(error), { status, code });
export const agoraIso = () => new Date().toISOString();
export const ehData = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`)) && new Date(`${v}T12:00:00Z`).toISOString().slice(0, 10) === v;
/** Centavos inteiros dentro do limite, ou null. */
export const centavos = (v, max = 100_000_000) => {
  const n = Math.round(Number(v));
  return v !== null && v !== "" && Number.isFinite(n) && n >= 0 && n <= max ? n : null;
};

/** Embrulha a rota: erro com `status` vira resposta; o resto vira 500 sem detalhe. */
export const comErro = (nome) => (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (e) {
    if (!e.status || e.status >= 500) console.error(`[pulso] ${nome}:`, e?.message);
    res.status(e.status || 500).json({ error: e.status ? e.message : "Não foi possível concluir. Tente de novo.", code: e.code || "INTERNAL_ERROR" });
  }
};

/** Tudo ou nada: se `fn` falhar, nada do que ela gravou fica. */
export function transacao(db, fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const r = fn();
    db.exec("COMMIT");
    return r;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

/** Paciente da clínica da sessão, respeitando a carteira de quem só vê os próprios pacientes. */
export function pacienteDe(db, req, id) {
  const p = db.prepare("SELECT * FROM patients WHERE id = ? AND clinic_id = ?").get(String(id || ""), req.clinic.id);
  if (!p) throw falha(404, "Paciente não encontrado.", "NOT_FOUND");
  if (!podeVerPaciente(db, req, p.id)) throw falha(403, "Este paciente não é da sua carteira.", "PATIENT_FORBIDDEN");
  return p;
}

/** Conversa do WhatsApp do paciente, já ligada à ficha. Sem telefone válido, `numero` vem vazio. */
export function conversaDoPaciente(db, wa, clinicId, paciente) {
  const fone = digitos(paciente.phone);
  if (fone.length < 10 || fone.length > 15) return { numero: "", contato: () => null };
  const numero = fone.length <= 11 ? `55${fone}` : fone;
  return {
    numero,
    contato() {
      const c = wa.upsertContact(clinicId, { phone: numero, name: paciente.name });
      if (!c.patient_id) db.prepare("UPDATE wa_contacts SET patient_id = ? WHERE id = ?").run(paciente.id, c.id);
      return c;
    },
  };
}

/** Atendimento do paciente (opcional): id vazio devolve null; id errado é recusado. */
export function atendimentoDe(db, req, id, patientId) {
  if (!id) return null;
  const a = db.prepare("SELECT * FROM appointments WHERE id = ? AND clinic_id = ? AND patient_id = ?").get(String(id), req.clinic.id, patientId);
  if (!a) throw falha(400, "Este atendimento não é deste paciente.", "INVALID_APPOINTMENT");
  return a;
}

export const autorDe = (req) => limpo(req.user?.name || req.user?.email || "Equipe", 120);

/** Arquivos do paciente: criptografados no disco, fora da pasta pública. */
export function cofre(dir) {
  const seguro = (v) => String(v).replace(/[^\w-]/g, "");
  const arquivo = (clinicId, id, parte) => path.join(dir, seguro(clinicId), `${seguro(id)}.${parte}`);
  return {
    gravar(clinicId, id, parte, buf) {
      const fp = arquivo(clinicId, id, parte);
      fs.mkdirSync(path.dirname(fp), { recursive: true, mode: 0o700 });
      fs.writeFileSync(fp, encryptBytes(buf), { mode: 0o600 });
    },
    ler(clinicId, id, parte) {
      try {
        return decryptBytes(fs.readFileSync(arquivo(clinicId, id, parte)));
      } catch {
        return null;
      }
    },
    apagar(clinicId, id, parte) {
      fs.rmSync(arquivo(clinicId, id, parte), { force: true });
    },
  };
}

export function mandarArquivo(res, buf, mime) {
  if (!buf) throw falha(404, "Arquivo não encontrado.", "NOT_FOUND");
  res.setHeader("Content-Type", mime);
  res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, no-store");
  res.end(buf);
}

export const ehPdf = (b) => b.subarray(0, 5).toString("latin1") === "%PDF-";
export const ehPng = (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
export const ehJpg = (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
export const ehWebp = (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP";
