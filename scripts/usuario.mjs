#!/usr/bin/env node
/**
 * Cria ou atualiza um usuario do painel direto no banco (resetar senha, conta de teste).
 *
 *   node scripts/usuario.mjs --email voce@clinica.com --senha 'SenhaForte!2026' [--nome "Dra. Ana"]
 *
 * Conta nova vira dona das clinicas da instalacao (use --clinica <id> para uma so). As empresas
 * cadastradas por convite ficam de fora: elas tem dono proprio.
 * Conta que ja existe so troca a senha e o nome; as clinicas dela nao mudam (a nao ser com --clinica).
 * --dono-do-sistema passa para esta conta a administracao do sistema (tela Empresas).
 * Senhas com menos de 10 caracteres so sao aceitas fora de producao (conta de teste local).
 */
import { ensureEmpresasSchema } from "../server/auth.mjs";
import { backfillClinicMembers, getDb, hashPassword, makeId, openDatabase } from "../server/db.mjs";

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

const email = String(arg("email") || "").trim().toLowerCase();
const password = String(arg("senha") || "");
const name = String(arg("nome") || email);
const onlyClinic = arg("clinica");

if (!email || !password) {
  console.error("Uso: node scripts/usuario.mjs --email <login> --senha <senha> [--nome <nome>] [--clinica <id>]");
  process.exit(1);
}
if (password.length < 10) {
  if (process.env.NODE_ENV === "production") {
    console.error("Recusado: em producao a senha precisa ter pelo menos 10 caracteres.");
    process.exit(1);
  }
  console.warn("AVISO: senha fraca. Use so para teste local, nunca num servidor publicado.");
}

const db = process.env.PULSO_DB_PATH ? openDatabase(process.env.PULSO_DB_PATH) : getDb();
backfillClinicMembers(db);
ensureEmpresasSchema(db);

const clinics = onlyClinic
  ? db.prepare("SELECT id FROM clinics WHERE id = ? OR slug = ?").all(onlyClinic, onlyClinic)
  : db.prepare("SELECT id FROM clinics WHERE empresa = 0 ORDER BY created_at ASC").all();
if (!clinics.length) {
  console.error("Nenhuma clinica encontrada. Rode o servidor uma vez (npm start) para criar a base.");
  process.exit(1);
}

const now = new Date().toISOString();
const existing = db.prepare("SELECT id FROM users WHERE lower(email) = ?").get(email);
let userId = existing?.id;
if (existing) {
  db.prepare("UPDATE users SET password_hash = ?, active = 1, name = COALESCE(?, name) WHERE id = ?").run(
    hashPassword(password),
    arg("nome") || null,
    userId,
  );
  db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
} else {
  userId = makeId("usr");
  db.prepare(`
    INSERT INTO users (id, name, email, password_hash, role, default_clinic_id, active, created_at)
    VALUES (?, ?, ?, ?, 'owner', ?, 1, ?)
  `).run(userId, name, email, hashPassword(password), clinics[0].id, now);
}

const member = db.prepare(
  "INSERT OR IGNORE INTO clinic_members (user_id, clinic_id, role, created_at) VALUES (?, ?, 'owner', ?)",
);
if (!existing || onlyClinic) for (const c of clinics) member.run(userId, c.id, now);
if (process.argv.includes("--dono-do-sistema")) {
  db.prepare("UPDATE users SET dono_sistema = (id = ?)").run(userId);
}
const total = db.prepare("SELECT COUNT(*) AS n FROM clinic_members WHERE user_id = ?").get(userId).n;

console.log(`${existing ? "Atualizado" : "Criado"}: ${email} (${total} clinica(s)).`);
