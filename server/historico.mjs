/**
 * Histórico de mudanças: quem mudou, quando e o que era antes, em agenda, vendas, fichas, contratos e dinheiro.
 *
 * Quem grava são gatilhos do banco, então vale para qualquer tela, link público, WhatsApp ou robô, sem depender de cada
 * rota lembrar de avisar. Os gatilhos são temporários: nascem com o servidor e não mudam o arquivo do banco.
 * Dado pessoal sensível (CPF, endereço, observação) aparece só como "mudou", sem guardar o conteúdo.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { makeId } from "./db.mjs";

const pedido = new AsyncLocalStorage();
/** Guarda de quem é o pedido, para o gatilho saber o autor. */
export const lembrarAutor = (req, _res, next) => pedido.run(req, next);

function autorAgora() {
  const req = pedido.getStore();
  if (!req) return "Sistema (automático)";
  if (req.user) return String(req.user.name || req.user.email || "Equipe").slice(0, 120);
  const url = String(req.originalUrl || "");
  return url.startsWith("/api/public/whatsapp") ? "WhatsApp" : url.startsWith("/api/v1") ? "Integração" : "Paciente, pelo link";
}

/** v: guarda o antes e o depois. s: só diz que mudou. */
const TABELAS = {
  appointments: { area: "agenda", v: ["starts_at", "duration_min", "professional_id", "service_id", "status", "price_cents"], s: ["notes", "patient_id"], cria: true, apaga: true },
  sales: { area: "venda", v: ["total_cents", "discount_cents", "undone_at"], s: [], cria: true, apaga: true },
  patient_plans: { area: "venda", v: ["name", "final_cents", "expires_on", "cancelled_at"], s: [], cria: true, apaga: true },
  proposals: { area: "venda", v: ["status", "final_cents", "valid_until"], s: ["title", "items_json"], cria: true, apaga: true },
  transactions: { area: "dinheiro", v: ["amount_cents", "status", "method", "due_date", "category"], s: ["description", "note"], cria: false, apaga: true },
  patients: { area: "ficha", eu: "id", v: ["name", "phone", "email", "tags_json", "archived_at"], s: ["cpf", "birth_date", "sex", "social_name", "address_json", "emergency_contact_json", "notes"], cria: true, apaga: true },
  stock_purchases: { area: "compra", v: ["total_cents", "cancelled_at"], s: ["note"], cria: true, apaga: true },
  contracts: { area: "contrato", v: ["status", "total_cents", "installments", "starts_on", "ends_on"], s: ["title", "terms", "client_name", "items_json", "notes"], cria: true, apaga: true },
  signature_requests: { area: "contrato", v: ["status", "title"], s: [], cria: true, apaga: true },
};

/** [[campo, antes, depois]]: null no lugar do valor quando o conteúdo não é guardado. */
function diferenca(tabela, antes, depois) {
  const t = TABELAS[tabela];
  const a = antes ? JSON.parse(antes) : {};
  const d = depois ? JSON.parse(depois) : {};
  const out = [];
  for (const c of t.v) if ((a[c] ?? null) !== (d[c] ?? null)) out.push([c, a[c] ?? null, d[c] ?? null]);
  if (antes && depois) for (const c of t.s) if ((a[c] ?? null) !== (d[c] ?? null)) out.push([c]);
  return JSON.stringify(out);
}

/** Chamar depois que todas as tabelas existirem. */
export function ensureHistorico(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS change_log (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL,
      area TEXT NOT NULL,
      tbl TEXT NOT NULL,
      ref TEXT NOT NULL,
      op TEXT NOT NULL,
      patient_id TEXT DEFAULT NULL,
      diff_json TEXT NOT NULL DEFAULT '[]',
      author TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_change_log ON change_log(clinic_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_change_log_ref ON change_log(ref);
    CREATE INDEX IF NOT EXISTS idx_change_log_patient ON change_log(patient_id) WHERE patient_id IS NOT NULL;
  `);
  db.function("pulso_id", () => makeId("mud"));
  db.function("pulso_autor", autorAgora);
  db.function("pulso_dif", { deterministic: true }, diferenca);
  const agora = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
  for (const [tabela, t] of Object.entries(TABELAS)) {
    const cols = [...t.v, ...t.s];
    const json = (x) => `json_object(${cols.map((c) => `'${c}', ${x}.${c}`).join(", ")})`;
    const grava = (x, op, dif) =>
      `INSERT INTO change_log (id, clinic_id, area, tbl, ref, op, patient_id, diff_json, author, created_at) VALUES (pulso_id(), ${x}.clinic_id, '${t.area}', '${tabela}', ${x}.id, '${op}', ${t.area === "compra" ? "NULL" : `${x}.${t.eu || "patient_id"}`}, ${dif}, pulso_autor(), ${agora});`;
    // Paciente apagado leva junto nome, telefone e e-mail que estavam no histórico.
    const limpa = tabela === "patients" ? "UPDATE change_log SET diff_json = '[]' WHERE patient_id = OLD.id;" : "";
    const apagado = tabela === "patients" ? "'[]'" : `pulso_dif('${tabela}', ${json("OLD")}, NULL)`;
    db.exec(`
      ${t.cria ? `CREATE TEMP TRIGGER IF NOT EXISTS mud_${tabela}_i AFTER INSERT ON main.${tabela} BEGIN ${grava("NEW", "criou", `pulso_dif('${tabela}', NULL, ${json("NEW")})`)} END;` : ""}
      CREATE TEMP TRIGGER IF NOT EXISTS mud_${tabela}_u AFTER UPDATE ON main.${tabela} WHEN ${cols.map((c) => `OLD.${c} IS NOT NEW.${c}`).join(" OR ")}
      BEGIN ${grava("NEW", "mudou", `pulso_dif('${tabela}', ${json("OLD")}, ${json("NEW")})`)} END;
      ${t.apaga ? `CREATE TEMP TRIGGER IF NOT EXISTS mud_${tabela}_d AFTER DELETE ON main.${tabela} BEGIN ${limpa} ${grava("OLD", "excluiu", apagado)} END;` : ""}
    `);
  }
}
