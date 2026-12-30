#!/usr/bin/env node
/** Testes da estética: modelos e anamneses, fotos, mapa de injetáveis, planos, vouchers e mensagens automáticas. Só dados fictícios. */
import { createModelosRouter } from "../server/modelos.mjs";
import { porExtenso } from "../server/recibos.mjs";
import { custoDeEstoque } from "../server/repasses.mjs";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pulso-est-"));
Object.assign(process.env, { PULSO_SECRET_KEY_FILE: path.join(dir, ".secret.key"), PULSO_DEMO: "1", PULSO_QUIET_SEED: "1", PULSO_PUBLIC_RATE_MAX: "100000" });
const { createApp } = await import("../server/index.mjs");
const { getSetupToken } = await import("../server/security.mjs");
const { seedDatabase } = await import("../server/seed.mjs");
const { addDaysToDateStr, getSaoPauloTodayDateStr, toSaoPauloIso } = await import("../server/routes-public.mjs");

const { app, db, automacoes } = createApp({ dbPath: path.join(dir, "t.sqlite"), silent: true, whatsappDir: dir, examesDir: path.join(dir, "exames"), midiaDir: path.join(dir, "midia"), automacoesPausaMs: 0 });
seedDatabase(db);
const server = app.listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const BASE = `http://127.0.0.1:${server.address().port}`;

let ok = 0;
const falhas = [];
async function test(nome, fn) {
  try {
    await fn();
    ok += 1;
    console.log(`  [OK] ${nome}`);
  } catch (e) {
    falhas.push(nome);
    console.error(`  [FALHOU] ${nome}\n`, e);
  }
}
async function entrar(as) {
  const r = await fetch(`${BASE}/api/auth/demo-login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(as ? { as } : {}) });
  assert.equal(r.status, 200);
  const cookie = r.headers.get("set-cookie").split(";")[0];
  return async (method, url, body) => {
    const x = await fetch(`${BASE}/api/admin${url}`, { method, headers: { "Content-Type": "application/json", Cookie: cookie, "X-Clinic-Id": "cli_helena" }, body: body ? JSON.stringify(body) : undefined });
    const buf = Buffer.from(await x.arrayBuffer());
    let json = null;
    try { json = JSON.parse(buf.toString()); } catch {}
    return { status: x.status, json, buf, code: json?.code };
  };
}

const C = "cli_helena";
const hoje = getSaoPauloTodayDateStr();
const agora = () => new Date().toISOString();
const dono = await entrar();
const rec = await entrar("recepcao");
const med = await entrar("medico");
const prof = db.prepare("SELECT id FROM professionals WHERE clinic_id = ? LIMIT 1").get(C).id;
const servico = db.prepare("SELECT * FROM services WHERE id = 'srv_limpeza_pele'").get();
let n = 0;
async function paciente(name, extra = {}) {
  n += 1;
  const r = await dono("POST", "/patients", { name, phone: `1190000${String(1000 + n)}`, ...extra });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json.patient.id;
}
function atendimento(patientId, { serviceId = servico.id, status = "waiting", quando = new Date(), preco = 20000, criado = agora(), fim = null } = {}) {
  const id = `apt_t_${crypto.randomUUID().slice(0, 8)}`;
  const ini = toSaoPauloIso(quando);
  db.prepare(`INSERT INTO appointments (id, clinic_id, patient_id, professional_id, service_id, kind, title, starts_at, ends_at, duration_min, status, price_cents, confirm_token, triage_token, finished_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'consulta', 'Teste', ?, ?, 30, ?, ?, ?, ?, ?, ?, ?)`).run(id, C, patientId, prof, serviceId, ini, toSaoPauloIso(new Date(quando.getTime() + 1800e3)), status, preco, `cnf_${id}`, `trg_${id}`, fim, criado, criado);
  return id;
}
const preco = (id) => db.prepare("SELECT price_cents FROM appointments WHERE id = ?").get(id).price_cents;

try {
  await test("Modelos: a clínica já começa com contrato, termos e as 4 anamneses; só a gestão muda", async () => {
    const { modelos } = (await rec("GET", "/modelos")).json;
    assert.deepEqual(modelos.filter((m) => m.kind === "anamnese").map((m) => m.area).sort(), ["capilar", "clinica", "corporal", "facial"]);
    assert.ok(modelos.some((m) => m.kind === "contrato") && modelos.filter((m) => m.kind === "tcle").length >= 4);
    const novo = { kind: "tcle", name: "Termo de teste", body: "Eu, {{paciente.nome}}, CPF {{paciente.cpf}}, aceito {{campo.obs}}. {{nao.existe}}", fields: [{ label: "Obs", id: "obs", type: "texto", required: true }] };
    assert.equal((await rec("POST", "/modelos", novo)).status, 403);
    assert.equal((await med("POST", "/modelos", novo)).status, 403);
    assert.equal((await dono("POST", "/modelos", { ...novo, fields: [{ label: "x", type: "escolha", options: ["só uma"] }] })).code, "INVALID_FIELD");
    const m = (await dono("POST", "/modelos", novo)).json.modelo;
    const pid = await paciente("Joana Modelo", { cpf: "74971312064" });
    assert.equal((await rec("POST", `/modelos/${m.id}/preparar`, { patientId: pid, valores: {} })).code, "REQUIRED_FIELD");
    const t = (await rec("POST", `/modelos/${m.id}/preparar`, { patientId: pid, valores: { obs: "a $& avaliação" } })).json.text;
    assert.equal(t, "Eu, Joana Modelo, CPF 749.713.120-64, aceito a $& avaliação. ____________________");
    assert.equal((await dono("DELETE", `/modelos/${m.id}`)).status, 200);
    // Apagar todos não faz os iniciais voltarem.
    for (const x of modelos.filter((x) => x.kind === "contrato")) await dono("DELETE", `/modelos/${x.id}`);
    assert.equal((await dono("GET", "/modelos?kind=contrato")).json.modelos.length, 0);
  });

  await test("Anamnese: campos personalizados, alertas, cópia imutável; recepção não vê", async () => {
    const pid = await paciente("Ana Mnese");
    const m = (await dono("POST", "/modelos", { kind: "anamnese", area: "capilar", name: "Capilar da casa", fields: [{ id: "a", label: "Alergia?", type: "sim_nao", alerta: true }, { id: "b", label: "Peso", type: "numero" }, { id: "c", label: "Sinais", type: "multipla", options: ["X", "Y"], alerta: true }] })).json.modelo;
    const base = { patientId: pid, templateId: m.id };
    assert.equal((await med("POST", "/anamneses", { ...base, answers: { b: "abc" } })).code, "INVALID_ANSWER");
    assert.equal((await med("POST", "/anamneses", { ...base, answers: { zzz: "1" } })).code, "EMPTY_ANSWERS");
    const r = await med("POST", "/anamneses", { ...base, answers: { a: "sim", b: "61,5", c: ["Y", "invasor"] } });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    assert.deepEqual(r.json.anamnese.answers, { a: "sim", b: "61.5", c: ["Y"] });
    assert.deepEqual(r.json.anamnese.alerts, ["Alergia", "Sinais: Y"]);
    await dono("PUT", `/modelos/${m.id}`, { name: "Mudou", fields: [{ id: "z", label: "Outro", type: "texto" }] });
    assert.equal((await med("GET", `/anamneses?patientId=${pid}`)).json.anamneses[0].fields.length, 3);
    assert.equal((await rec("GET", `/anamneses?patientId=${pid}`)).status, 403);
    assert.equal((await rec("POST", "/anamneses", base)).status, 403);
  });

  await test("Fotos: criptografadas, só equipe clínica, tipo conferido, remoção com motivo", async () => {
    const pid = await paciente("Foto Teste");
    const outro = await paciente("Outro Teste");
    const ap = atendimento(outro);
    const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("MARCA-SECRETA"), crypto.randomBytes(300)]);
    const f = { patientId: pid, momento: "antes", area: "facial", angulo: "Frente", dataBase64: jpg.toString("base64") };
    assert.equal((await rec("POST", "/fotos", f)).status, 403);
    assert.equal((await med("POST", "/fotos", { ...f, dataBase64: Buffer.from("<svg/>").toString("base64") })).code, "INVALID_FILE");
    assert.equal((await med("POST", "/fotos", { ...f, takenOn: addDaysToDateStr(hoje, 1) })).code, "INVALID_DATE");
    assert.equal((await med("POST", "/fotos", { ...f, appointmentId: ap })).code, "INVALID_APPOINTMENT");
    const id = (await med("POST", "/fotos", f)).json.foto.id;
    const disco = fs.readFileSync(path.join(dir, "exames", "fotos", C, `${id}.foto`));
    assert.ok(!disco.includes("MARCA-SECRETA"));
    assert.ok((await med("GET", `/fotos/${id}/arquivo`)).buf.equals(jpg));
    assert.equal((await rec("GET", `/fotos/${id}/arquivo`)).status, 403);
    assert.equal((await fetch(`${BASE}/api/admin/fotos/${id}/arquivo`)).status, 401);
    assert.ok(db.prepare("SELECT 1 FROM audit_log WHERE action = 'photo.viewed'").get());
    assert.equal((await med("POST", `/fotos/${id}/remover`, {})).code, "REASON_REQUIRED");
    assert.equal((await med("POST", `/fotos/${id}/remover`, { motivo: "paciente errado" })).status, 200);
    assert.equal((await med("GET", `/fotos/${id}/arquivo`)).status, 404);
    // Paciente com foto não some: é arquivado, com o arquivo guardado.
    assert.ok(fs.existsSync(path.join(dir, "exames", "fotos", C, `${id}.foto`)));
  });

  await test("Injetáveis: planeja, exige produto e dose, aplica e não muda mais; totais por produto", async () => {
    const pid = await paciente("Mapa Teste");
    const p = (x) => ({ x: 0.1, y: 1.6, z: 0.08, region: "frontal", label: "Testa", tipo: "toxina", unidade: "U", ...x });
    const b = { patientId: pid, area: "facial", title: "Terço superior", pontos: [p({ produto: "Toxina A", dose: "2,5" }), p({ produto: "Toxina A", dose: 4 }), p({})] };
    assert.equal((await rec("POST", "/injetaveis", b)).status, 403);
    assert.equal((await med("POST", "/injetaveis", { ...b, pontos: [{ x: "1", y: 1, z: 1, label: "a" }] })).code, "INVALID_POINT");
    assert.equal((await med("POST", "/injetaveis", { ...b, pontos: [p({ dose: -1 })] })).code, "INVALID_DOSE");
    const m = (await med("POST", "/injetaveis", b)).json.mapa;
    assert.equal((await med("POST", `/injetaveis/${m.id}/aplicar`)).code, "INCOMPLETE_POINT");
    await med("PUT", `/injetaveis/${m.id}`, { ...b, pontos: b.pontos.slice(0, 2) });
    const a = (await med("POST", `/injetaveis/${m.id}/aplicar`)).json.mapa;
    assert.equal(a.status, "aplicado");
    assert.ok(a.appliedBy);
    assert.deepEqual(a.totais.map((t) => [t.produto, t.total, t.pontos]), [["Toxina A", 6.5, 2]]);
    assert.equal((await med("PUT", `/injetaveis/${m.id}`, b)).code, "MAP_APPLIED");
    assert.equal((await dono("DELETE", `/injetaveis/${m.id}`)).code, "MAP_APPLIED");
  });

  await test("Estoque: cadastro, entrada com despesa, saldo por lote, saída, contagem e desfazer", async () => {
    const f = (await dono("POST", "/estoque/fornecedores", { name: "Fornecedor Teste", phone: "11 90000-0000" })).json;
    const cad = { name: "Toxina Estoque", brand: "Marca T", tipo: "toxina", unit: "U", packName: "frasco", packSize: 100, minimo: 100 };
    assert.equal((await rec("POST", "/estoque/produtos", cad)).status, 403);
    assert.equal((await med("POST", "/estoque/entradas", {})).status, 403);
    const produtoId = (await dono("POST", "/estoque/produtos", cad)).json.id;
    assert.equal((await dono("POST", "/estoque/produtos", { ...cad, name: "TOXINA ESTOQUE" })).code, "PRODUCT_EXISTS");
    const ent = { produtoId, embalagens: 2, lote: "L1", validade: `${Number(hoje.slice(0, 4)) + 2}-05`, fornecedorId: f.id };
    assert.equal((await dono("POST", "/estoque/entradas", { ...ent, embalagens: 0 })).code, "INVALID_QTY");
    assert.equal((await rec("POST", "/estoque/entradas", { ...ent, totalCents: 100 })).status, 403);
    const e1 = await dono("POST", "/estoque/entradas", { ...ent, totalCents: 150000, pagamento: { pago: false, vence: addDaysToDateStr(hoje, 10), method: "pix" } });
    assert.equal(e1.status, 201, JSON.stringify(e1.json));
    const ver = async (quem = dono) => (await quem("GET", "/estoque")).json.produtos.find((p) => p.id === produtoId);
    let p = await ver();
    assert.deepEqual([p.saldo, p.baixo, p.valorCents, p.lotes[0].lote], [200, false, 150000, "L1"]);
    const tx = db.prepare("SELECT * FROM transactions WHERE category = 'estoque' ORDER BY rowid DESC").get();
    assert.deepEqual([tx.type, tx.status, tx.amount_cents], ["expense", "pending", 150000]);
    // Quem não é da gestão vê o saldo, sem custo nem contato do fornecedor.
    for (const quem of [rec, med]) {
      const r = await quem("GET", "/estoque");
      assert.equal(r.json.produtos.find((x) => x.id === produtoId).saldo, 200);
      assert.ok(!/Cents|phone/.test(r.buf.toString()));
    }
    const loteId = p.lotes[0].id;
    assert.equal((await med("POST", "/estoque/saidas", { loteId, kind: "perda", qty: 10 })).code, "NOTE_REQUIRED");
    assert.equal((await med("POST", "/estoque/saidas", { loteId, kind: "uso", qty: 201 })).code, "INSUFFICIENT_STOCK");
    assert.equal((await med("POST", "/estoque/saidas", { loteId, kind: "perda", qty: "100,5", note: "Frasco quebrou" })).status, 201);
    p = await ver();
    assert.deepEqual([p.saldo, p.baixo, p.valorCents], [99.5, true, 74625]);
    assert.equal((await rec("POST", "/estoque/contagens", { loteId, contado: 90, note: "x" })).status, 403);
    assert.equal((await dono("POST", "/estoque/contagens", { loteId, contado: 90 })).code, "NOTE_REQUIRED");
    assert.equal((await dono("POST", "/estoque/contagens", { loteId, contado: 90, note: "Conferência" })).status, 201);
    assert.equal((await ver()).saldo, 90);
    const movs = async () => (await dono("GET", `/estoque/movimentos?loteId=${loteId}`)).json.movimentos;
    const desfaz = (id) => dono("POST", `/estoque/movimentos/${id}/desfazer`);
    let m = await movs();
    assert.deepEqual(m.map((x) => x.kind), ["contagem", "perda", "entrada"]);
    assert.equal((await desfaz(m[2].id)).code, "LOT_IN_USE");
    await desfaz(m[0].id);
    await desfaz(m[1].id);
    assert.equal((await ver()).saldo, 200);
    assert.equal((await desfaz(m[2].id)).status, 200);
    assert.equal((await ver()).saldo, 0);
    assert.equal(db.prepare("SELECT status FROM transactions WHERE id = ?").get(tx.id).status, "cancelled");
    assert.equal((await dono("PUT", `/estoque/produtos/${produtoId}`, { ...cad, unit: "mL" })).code, "UNIT_IN_USE");
  });

  await test("Injetáveis dão baixa no lote; vencido ou sem saldo pede confirmação; lote de outra clínica não entra", async () => {
    const pid = await paciente("Baixa Teste");
    const produtoId = (await dono("POST", "/estoque/produtos", { name: "Toxina Baixa", tipo: "toxina", unit: "U", packSize: 50 })).json.id;
    const entra = async (lote, validade) => (await dono("POST", "/estoque/entradas", { produtoId, embalagens: 1, lote, validade })).json.produtos.find((p) => p.id === produtoId).lotes.find((l) => l.lote === lote).id;
    const bom = await entra("BOM", `${Number(hoje.slice(0, 4)) + 1}-12`);
    const velho = await entra("VELHO", "2020-01");
    const ponto = (loteId, dose) => ({ x: 0.1, y: 1.6, z: 0.08, region: "frontal", label: "Testa", tipo: "fios", unidade: "mL", produto: "digitado", lote: "digitado", dose, loteId });
    const criar = (pontos) => med("POST", "/injetaveis", { patientId: pid, area: "facial", pontos });
    const saldo = async () => Object.fromEntries((await dono("GET", "/estoque")).json.produtos.find((p) => p.id === produtoId).lotes.map((l) => [l.lote, l.saldo]));
    const m = (await criar([ponto(bom, "2,5"), ponto(bom, 4)])).json.mapa;
    assert.deepEqual([m.pontos[0].produto, m.pontos[0].lote, m.pontos[0].unidade, m.pontos[0].tipo], ["Toxina Baixa", "BOM", "U", "toxina"], "vale o cadastro, não o digitado");
    assert.equal((await saldo()).BOM, 50, "planejar não dá baixa");
    assert.equal((await med("POST", `/injetaveis/${m.id}/aplicar`)).status, 200);
    assert.equal((await saldo()).BOM, 43.5);
    assert.equal((await med("POST", `/injetaveis/${m.id}/aplicar`)).code, "MAP_APPLIED");
    assert.equal((await saldo()).BOM, 43.5, "não baixa duas vezes");

    const n = (await criar([ponto(bom, 44), ponto(velho, 1)])).json.mapa;
    const r = await med("POST", `/injetaveis/${n.id}/aplicar`);
    assert.equal(r.code, "STOCK_CONFIRM");
    assert.match(r.json.error, /43,5 U[\s\S]*validade já passou/);
    assert.equal(db.prepare("SELECT status FROM injectable_maps WHERE id = ?").get(n.id).status, "planejado", "sem confirmar, nada muda");
    assert.equal((await med("POST", `/injetaveis/${n.id}/aplicar`, { confirmarEstoque: true })).status, 200);
    assert.deepEqual(await saldo(), { VELHO: 49, BOM: -0.5 });

    const mv = (await dono("GET", `/estoque/movimentos?loteId=${bom}`)).json.movimentos;
    assert.equal(mv[0].paciente, "Baixa Teste");
    assert.equal((await dono("POST", `/estoque/movimentos/${mv[0].id}/desfazer`)).code, "MAP_APPLIED");
    assert.ok(!(await rec("GET", `/estoque/movimentos?loteId=${bom}`)).buf.toString().includes("Baixa Teste"));
    const outra = db.prepare("SELECT id FROM clinics WHERE id != ? LIMIT 1").get(C).id;
    db.prepare("UPDATE stock_lots SET clinic_id = ? WHERE id = ?").run(outra, velho);
    assert.equal((await criar([ponto(velho, 1)])).code, "INVALID_LOT");
    db.prepare("UPDATE stock_lots SET clinic_id = ? WHERE id = ?").run(C, velho);
  });

  await test("Pacientes: importar planilha confere antes, pula repetidos, não perde dado estranho e é só da gestão", async () => {
    await paciente("Ivo Existente", { phone: "11955554444", cpf: "52998224725" });
    const linhas = [
      { nome: "Nara Importada", telefone: "(11) 97777-1234", nascimento: "05/03/1990", email: "NARA@EXEMPLO.COM", etiquetas: "VIP; noiva", bairro: "Centro", uf: "sp", desde: "10/01/2020" },
      { nome: "Outro Nome", telefone: "11 5555-4444" },
      { nome: "Ivo CPF", cpf: "529.982.247-25", telefone: "11 96666-0001" },
      { nome: "Nara Importada", telefone: "11977771234" },
      { nome: "", telefone: "11 96666-0002" },
      { nome: "Sem DDD", telefone: "96666-0003", nascimento: "33000" },
      { nome: "Dado Estranho", telefone: "123", cpf: "111.111.111-11", nascimento: "31/02/1990" },
      { nome: "Zero Comido", cpf: "1234567890", telefone: "11 96666-0004" },
    ];
    assert.equal((await rec("POST", "/clientes/importar", { linhas })).status, 403);
    assert.equal((await med("POST", "/clientes/importar", { linhas })).status, 403);
    assert.equal((await dono("POST", "/clientes/importar", { linhas: [] })).code, "EMPTY");
    const total = () => db.prepare("SELECT COUNT(*) AS n FROM patients WHERE clinic_id = ?").get(C).n;
    const antes = total();
    const ver = (await dono("POST", "/clientes/importar", { linhas, ddd: "11" })).json;
    assert.deepEqual([ver.simulado, ver.novos, ver.repetidos, ver.erros, ver.avisos, total()], [true, 4, 3, 1, 1, antes]);
    assert.equal((await dono("POST", "/clientes/importar", { linhas, ddd: "11", simular: false })).json.novos, 4);
    assert.equal(total(), antes + 4);
    const p = (nome) => db.prepare("SELECT * FROM patients WHERE clinic_id = ? AND name = ?").get(C, nome);
    const nara = p("Nara Importada");
    assert.deepEqual([nara.phone, nara.birth_date, nara.email, nara.tags_json, nara.created_at.slice(0, 10), JSON.parse(nara.address_json).state], ["5511977771234", "1990-03-05", "nara@exemplo.com", '["VIP","noiva"]', "2020-01-10", "SP"]);
    assert.deepEqual([p("Sem DDD").phone, p("Sem DDD").birth_date, p("Zero Comido").cpf], ["5511966660003", "1990-05-07", "01234567890"]);
    const estranho = p("Dado Estranho");
    assert.deepEqual([estranho.phone, estranho.cpf, estranho.birth_date], ["", "", ""]);
    for (const x of ["123", "111.111.111-11", "31/02/1990"]) assert.ok(estranho.notes.includes(x), x);
    assert.equal((await dono("PATCH", `/patients/${estranho.id}`, { email: "a@exemplo.com" })).status, 200, "sem telefone ainda dá para editar");
    assert.equal((await dono("POST", "/clientes/importar", { linhas, ddd: "11", simular: false })).json.novos, 0, "importar de novo não duplica");
  });

  await test("Pacientes: unir passa tudo para um cadastro, soma alergias, respeita pedidos e recusa CPFs diferentes", async () => {
    const a = await paciente("Rita Repetida", { allergies: "Nenhuma conhecida", tags: ["VIP"], notes: "Prefere manhã" });
    const b = await paciente("RITA  Repetida", { allergies: "Dipirona", tags: ["vip", "Noiva"], cpf: "11144477735", email: "rita@exemplo.com" });
    const foneB = db.prepare("SELECT phone FROM patients WHERE id = ?").get(b).phone;
    const apt = atendimento(b, { status: "completed" });
    db.prepare("INSERT INTO transactions (id, clinic_id, patient_id, type, category, description, amount_cents, status, due_date, created_at) VALUES ('tx_unir', ?, ?, 'income', 'consulta', 'Teste', 5000, 'pending', ?, ?)").run(C, b, hoje, agora());
    assert.equal((await rec("PUT", `/clientes/${b}/link`, { pode: false })).json.pode, false);
    assert.equal((await rec("PUT", `/automacoes/paciente/${b}`, { recebe: false })).status, 200);
    const lista = async (id) => (await dono("GET", "/patients")).json.patients.find((x) => x.id === id);
    assert.deepEqual([(await lista(b)).openCents, (await lista(b)).hasSigned, (await lista(b)).hasActivePlan], [5000, false, false]);
    assert.equal((await med("GET", "/patients")).json.patients.every((x) => x.openCents === 0), true);

    assert.equal((await rec("GET", "/clientes/repetidos")).status, 403);
    assert.equal((await rec("POST", "/clientes/unir", { manterId: a, outroId: b })).status, 403);
    const pares = (await dono("GET", "/clientes/repetidos")).json.pares;
    assert.ok(pares.some((x) => x.motivo === "nome" && x.a.id === a && x.b.id === b && x.b.atendimentos === 1));
    assert.equal((await dono("POST", "/clientes/unir", { manterId: a, outroId: a })).code, "SAME_PATIENT");
    const ivo = db.prepare("SELECT id FROM patients WHERE name = 'Ivo Existente'").get().id;
    assert.equal((await dono("POST", "/clientes/unir", { manterId: ivo, outroId: b })).code, "CPF_CONFLICT");
    const fora = db.prepare("SELECT id FROM patients WHERE clinic_id != ? LIMIT 1").get(C).id;
    assert.equal((await dono("POST", "/clientes/unir", { manterId: a, outroId: fora })).status, 404);

    assert.equal((await dono("POST", "/clientes/unir", { manterId: a, outroId: b })).status, 200);
    const p = db.prepare("SELECT * FROM patients WHERE id = ?").get(a);
    assert.equal(db.prepare("SELECT 1 FROM patients WHERE id = ?").get(b), undefined);
    assert.deepEqual([p.allergies, p.cpf, p.email, JSON.parse(p.tags_json).length], ["Dipirona", "11144477735", "rita@exemplo.com", 2]);
    assert.ok(p.notes.includes("Prefere manhã") && p.notes.includes(foneB), "o segundo telefone fica anotado");
    assert.ok(p.online_off_at && p.auto_msgs_off_at, "bloqueio do link e pedido de não receber continuam");
    assert.equal(db.prepare("SELECT patient_id AS v FROM appointments WHERE id = ?").get(apt).v, a);
    assert.equal((await lista(a)).openCents, 5000);
    const log = db.prepare("SELECT meta_json AS m FROM audit_log WHERE action = 'patient.merge' ORDER BY seq DESC LIMIT 1").get().m;
    assert.ok(log.includes(a) && log.includes(b) && !log.includes("Rita"));
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  });

  await test("Pacientes: quem está bloqueado não agenda pelo link, com ou sem o nono dígito; a equipe agenda", async () => {
    const id = await paciente("Link Bloqueado", { phone: "11988887777" });
    const { slug } = db.prepare("SELECT slug FROM clinics WHERE id = ?").get(C);
    const { json: h } = { json: await (await fetch(`${BASE}/api/public/clinic/dra-helena-vilar/slots?serviceId=${servico.id}&days=14`)).json() };
    const vago = JSON.stringify(h).match(/"startsAt":"([^"]+)"/)[1];
    const agendar = async (phone) => {
      const r = await fetch(`${BASE}/api/public/clinic/dra-helena-vilar/book`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ patient: { name: "Link Bloqueado", phone }, serviceId: servico.id, startsAt: vago }) });
      return { status: r.status, json: await r.json() };
    };
    assert.equal((await med("PUT", `/clientes/${id}/link`, { pode: false })).status, 403);
    assert.equal((await rec("PUT", `/clientes/${id}/link`, { pode: false })).status, 200);
    assert.equal((await rec("GET", `/patients/${id}`)).json.patient.onlineBooking, false);
    for (const f of ["(11) 98888-7777", "11 8888-7777"]) {
      const r = await agendar(f);
      assert.deepEqual([r.status, r.json.code], [403, "ONLINE_BOOKING_OFF"]);
      assert.ok(!/bloque/i.test(r.json.error));
    }
    assert.equal((await rec("PUT", `/clientes/${id}/link`, { pode: true })).status, 200);
    assert.equal((await agendar("11988887777")).status, 201);
  });

  let plano;
  await test("Planos: venda parcelada, sessões contadas, atendimento coberto não é cobrado de novo, desfazer devolve", async () => {
    const corpo = { name: "Pele em dia", items: [{ serviceId: servico.id, sessions: 2 }], priceCents: 100000, validityDays: 180, maxInstallments: 3 };
    assert.equal((await rec("POST", "/planos", corpo)).status, 403);
    plano = (await dono("POST", "/planos", corpo)).json.plano;
    const pid = await paciente("Paula Plano");
    assert.equal((await rec("POST", "/planos/vendas", { patientId: pid, planId: plano.id, installments: 4 })).code, "INVALID_INSTALLMENTS");
    const v = (await rec("POST", "/planos/vendas", { patientId: pid, planId: plano.id, installments: 3, firstPaid: true, method: "cartao_credito", firstDue: "2027-01-31" })).json.venda;
    assert.deepEqual(v.installments.map((t) => t.amountCents).sort(), [33333, 33333, 33334]);
    assert.equal(v.paidCents, 33334);
    assert.deepEqual(v.installments.filter((t) => t.status === "pending").map((t) => t.dueDate), ["2027-02-28", "2027-03-31"]);
    assert.equal(v.expiresOn, addDaysToDateStr(hoje, 180));

    const a1 = atendimento(pid);
    const naLista = async () => (await rec("GET", "/dia")).json.items.find((i) => i.id === a1);
    assert.equal((await naLista()).planoDisponivel.restantes, 2);
    const usar = (id) => rec("POST", `/planos/vendas/${v.id}/usar`, { itemId: v.items[0].id, appointmentId: id });
    const u = (await usar(a1)).json.venda;
    assert.equal(u.items[0].restantes, 1);
    assert.equal(preco(a1), 0);
    assert.equal((await naLista()).planoUsado.planName, "Pele em dia");
    assert.equal((await usar(a1)).code, "ALREADY_USED");
    await rec("POST", `/planos/vendas/${v.id}/sessoes/${u.sessions[0].id}/desfazer`);
    assert.equal(preco(a1), 20000);
    // Atendimento cancelado devolve a sessão.
    await usar(a1);
    db.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ?").run(a1);
    assert.equal((await rec("GET", `/planos/vendas?patientId=${pid}`)).json.vendas[0].items[0].restantes, 2);
    assert.equal((await usar(atendimento(pid))).status, 201);
    assert.equal((await usar(atendimento(pid))).status, 201);
    assert.equal((await usar(atendimento(pid))).code, "NO_SESSIONS");
    // Quem atende vê as sessões, não o dinheiro.
    const doMedico = (await med("GET", `/planos/vendas?patientId=${pid}`)).json.vendas[0];
    assert.equal(doMedico.finalCents, null);
    assert.equal(doMedico.installments.length, 0);
    assert.equal((await med("POST", "/planos/vendas", { patientId: pid, planId: plano.id })).status, 403);
    const t = v.installments.find((x) => x.status === "pending");
    assert.equal((await rec("POST", `/planos/vendas/${v.id}/parcelas/${t.id}/recebido`, { method: "pix" })).json.venda.paidCents, 66667);
    assert.equal((await rec("POST", `/planos/vendas/${v.id}/cancelar`, { motivo: "teste" })).status, 403);
    const c = (await dono("POST", `/planos/vendas/${v.id}/cancelar`, { motivo: "desistiu" })).json.venda;
    assert.equal(c.status, "cancelado");
    assert.equal(c.paidCents, 66667);
    assert.ok(!c.installments.some((x) => x.status === "pending"));
  });

  await test("Vouchers: desconto, procedimento e presente com saldo; validade, quantidade, limite por paciente e desfazer", async () => {
    const pid = await paciente("Vera Voucher");
    const pid2 = await paciente("Vitor Voucher");
    const pid3 = await paciente("Vania Voucher");
    const ate = addDaysToDateStr(hoje, 30);
    const criar = (b) => dono("POST", "/vouchers", { title: "Campanha", validUntil: ate, quantity: 1, ...b });
    assert.equal((await rec("POST", "/vouchers", {})).status, 403);
    assert.equal((await criar({ kind: "desconto_pct", percent: 120 })).code, "INVALID_PERCENT");
    assert.equal((await criar({ kind: "desconto_pct", percent: 10, validUntil: addDaysToDateStr(hoje, -1) })).code, "INVALID_DATE");
    assert.equal((await criar({ kind: "desconto_pct", percent: 10, code: "verao10", quantity: 2 })).status, 201);
    assert.equal((await criar({ kind: "desconto_pct", percent: 10, code: "VERAO10" })).code, "DUPLICATE_CODE");
    const usar = (code, patientId, appointmentId) => rec("POST", "/vouchers/usar", { code, patientId, appointmentId });
    const a = atendimento(pid);
    assert.equal((await rec("POST", "/vouchers/conferir", { code: "VERAO10", patientId: pid, appointmentId: a })).json.discountCents, 2000);
    assert.equal(preco(a), 20000);
    const u = await usar(" verao10 ", pid, a);
    assert.equal(u.json.priceCents, 18000);
    assert.equal((await usar("VERAO10", pid, atendimento(pid))).code, "VOUCHER_PATIENT_LIMIT");
    await usar("VERAO10", pid2, atendimento(pid2));
    assert.equal((await usar("VERAO10", pid3, atendimento(pid3))).code, "VOUCHER_UNAVAILABLE");
    await rec("POST", `/vouchers/usos/${u.json.usoId}/desfazer`);
    assert.equal(preco(a), 20000);
    assert.equal((await usar("VERAO10", pid3, atendimento(pid3))).status, 201);

    const proc = (await criar({ kind: "procedimento", serviceId: servico.id })).json.vouchers[0];
    assert.equal((await usar(proc.code, pid, atendimento(pid, { serviceId: "srv_toxina" }))).code, "VOUCHER_WRONG_SERVICE");
    assert.equal((await usar(proc.code, pid, a)).json.priceCents, 0);

    // Vale-presente: vários códigos, saldo que sobra, dinheiro entra na venda.
    const vales = (await criar({ kind: "presente", amountCents: 30000, quantity: 3, saleMethod: "pix", giftTo: "Amiga" })).json.vouchers;
    assert.equal(new Set(vales.map((v) => v.code)).size, 3);
    assert.equal(db.prepare("SELECT amount_cents AS v FROM transactions WHERE category = 'vale_presente'").get().v, 90000);
    assert.equal((await usar(vales[0].code, pid2, atendimento(pid2))).json.discountCents, 20000);
    assert.equal((await usar(vales[0].code, pid2, atendimento(pid2))).json.discountCents, 10000);
    assert.equal((await usar(vales[0].code, pid2, atendimento(pid2))).code, "VOUCHER_UNAVAILABLE");
    // Na venda de plano, junto com a venda (e volta se cancelar sem uso).
    const venda = (await rec("POST", "/planos/vendas", { patientId: pid3, planId: plano.id, voucherCode: vales[1].code })).json.venda;
    assert.equal(venda.finalCents, 70000);
    await dono("POST", `/planos/vendas/${venda.id}/cancelar`, { motivo: "desistiu" });
    assert.equal((await rec("GET", `/vouchers/${vales[1].id}`)).json.voucher.balanceCents, 30000);
    await dono("POST", `/vouchers/${vales[2].id}/ativo`, { active: false });
    assert.equal((await usar(vales[2].code, pid2, atendimento(pid2))).code, "VOUCHER_UNAVAILABLE");
    assert.equal((await med("GET", "/vouchers")).status, 403);
  });

  await test("Mensagens automáticas: nascem desligadas, mandam uma vez só, no horário, e respeitam SAIR e queda do WhatsApp", async () => {
    const recebidas = [];
    let quebrado = false;
    const gw = http.createServer((q, r) => {
      let b = "";
      q.on("data", (c) => (b += c));
      q.on("end", () => {
        if (!quebrado) recebidas.push(JSON.parse(b));
        r.writeHead(quebrado ? 500 : 201, { "Content-Type": "application/json" });
        r.end("{}");
      });
    });
    gw.listen(0, "127.0.0.1");
    await new Promise((r) => gw.once("listening", r));
    // Isola: só os pacientes criados aqui recebem.
    db.prepare("UPDATE patients SET auto_msgs_off_at = ? WHERE clinic_id = ?").run(agora(), C);
    const meioDia = new Date(`${hoje}T12:00:00-03:00`);
    const noite = new Date(`${hoje}T23:00:00-03:00`);
    const em = (ms) => new Date(meioDia.getTime() + ms);
    const DIA = 86400e3;
    const criadoAntes = new Date(meioDia.getTime() - 5 * DIA).toISOString();
    const textos = () => recebidas.splice(0).map((m) => m.text);
    const liga = async (kind, extra = {}) => assert.equal((await dono("PUT", `/automacoes/${kind}`, { enabled: true, ...extra })).status, 200);
    const desliga = (kind) => dono("PUT", `/automacoes/${kind}`, { enabled: false });
    const retro = (kind) => db.prepare("UPDATE message_automations SET enabled_at = ? WHERE kind = ?").run(new Date(meioDia.getTime() - 30 * DIA).toISOString(), kind);
    try {
      assert.equal((await rec("GET", "/automacoes")).status, 403);
      assert.ok((await dono("GET", "/automacoes")).json.automacoes.every((a) => !a.enabled));
      const pid = await paciente("Maria Auto", { birthDate: `1990-${hoje.slice(5)}` });

      const futuro = atendimento(pid, { status: "scheduled", quando: em(20 * 3600e3), criado: criadoAntes });
      assert.equal(await automacoes.rodar(meioDia), 0);
      await liga("confirmacao");
      assert.equal(await automacoes.rodar(meioDia), 0, "WhatsApp desligado: espera");
      await dono("PUT", "/whatsapp/config", { provider: "waha", fields: { url: `http://127.0.0.1:${gw.address().port}`, apiKey: "k" } });
      await dono("POST", "/whatsapp/provider", { provider: "waha" });
      assert.equal(await automacoes.rodar(noite), 0, "fora do horário");
      assert.equal(await automacoes.rodar(meioDia), 1);
      const [t] = textos();
      assert.ok(t.includes("Olá, Maria!") && t.includes(`/confirmar/cnf_${futuro}`) && !t.includes("{{"), t);
      assert.equal(await automacoes.rodar(meioDia), 0, "não repete");
      // Remarcou: confirma o horário novo.
      db.prepare("UPDATE appointments SET starts_at = ? WHERE id = ?").run(toSaoPauloIso(em(22 * 3600e3)), futuro);
      assert.equal(await automacoes.rodar(meioDia), 1);
      // Visita com dois serviços: uma mensagem só, com os dois nomes. Repetição: um aviso de agendamento, não um por data.
      const daVisita = [atendimento(pid, { status: "scheduled", quando: em(10 * 3600e3), criado: criadoAntes }), atendimento(pid, { status: "scheduled", quando: em(11 * 3600e3), criado: criadoAntes })];
      for (const id of daVisita) db.prepare("UPDATE appointments SET visit_id = 'vis_t' WHERE id = ?").run(id);
      textos();
      assert.equal(await automacoes.rodar(meioDia), 1);
      const [doPar] = textos();
      assert.ok(doPar.includes(`cnf_${daVisita[0]}`), doPar);
      await desliga("confirmacao");
      db.prepare("UPDATE appointments SET status = 'cancelled' WHERE visit_id = 'vis_t'").run();
      await liga("agendamento");
      retro("agendamento");
      const daSerie = [2, 9, 16].map((n) => atendimento(pid, { status: "scheduled", quando: em(n * DIA), criado: em(-3600e3).toISOString() }));
      for (const id of daSerie) db.prepare("UPDATE appointments SET series_id = 'ser_t' WHERE id = ?").run(id);
      assert.equal(await automacoes.rodar(meioDia), 1);
      assert.ok(textos()[0].includes(`cnf_${daSerie[0]}`));
      assert.equal(await automacoes.rodar(meioDia), 0);
      db.prepare("DELETE FROM appointments WHERE series_id = 'ser_t' OR visit_id = 'vis_t'").run();
      await desliga("agendamento");

      // Agendamento: só o que foi marcado depois de ligar.
      textos();
      await liga("agendamento");
      assert.equal(await automacoes.rodar(meioDia), 0);
      db.prepare("UPDATE message_automations SET enabled_at = ? WHERE kind = 'agendamento'").run(new Date(meioDia.getTime() - 3600e3).toISOString());
      atendimento(pid, { status: "scheduled", quando: em(5 * DIA), criado: meioDia.toISOString() });
      assert.equal(await automacoes.rodar(meioDia), 1);
      await desliga("agendamento");

      // Aniversário: só para quem já foi atendido.
      await liga("aniversario");
      assert.equal(await automacoes.rodar(meioDia), 0);
      const feito = atendimento(pid, { status: "completed", quando: em(-1 * DIA), criado: criadoAntes, fim: em(-1 * DIA).toISOString() });
      textos();
      assert.equal(await automacoes.rodar(meioDia), 1);
      assert.ok(textos()[0].includes("Feliz aniversário, Maria"));
      await desliga("aniversario");

      await liga("pos", { prazo: 1 });
      assert.equal(await automacoes.rodar(meioDia), 0, "atendimento de antes de ligar não conta");
      retro("pos");
      // Falha do WhatsApp: tenta de novo depois, no máximo 3 vezes.
      quebrado = true;
      assert.equal(await automacoes.rodar(meioDia), 0);
      quebrado = false;
      const envio = () => db.prepare("SELECT status, attempts FROM automation_sends WHERE kind = 'pos' AND ref = ?").get(feito);
      assert.deepEqual({ ...envio() }, { status: "falhou", attempts: 1 });
      db.prepare("UPDATE automation_sends SET created_at = '2020-01-01' WHERE kind = 'pos'").run();
      assert.equal(await automacoes.rodar(meioDia), 1);
      assert.equal(envio().attempts, 2);
      await desliga("pos");

      // Retorno: venceu o ciclo e não tem nada marcado.
      const pr = await paciente("Rita Retorno");
      atendimento(pr, { status: "completed", quando: em(-servico.return_cycle_days * DIA), criado: criadoAntes });
      await liga("retorno");
      retro("retorno");
      textos();
      assert.equal(await automacoes.rodar(meioDia), 1);
      assert.ok(textos()[0].includes(servico.name));
      await desliga("retorno");

      // Cobrança com Pix; pago não recebe.
      db.prepare("UPDATE clinics SET pix_key = 'teste@exemplo.com', pix_key_type = 'email' WHERE id = ?").run(C);
      const venda = (await rec("POST", "/planos/vendas", { patientId: pr, planId: plano.id })).json.venda;
      await liga("cobranca");
      assert.equal(await automacoes.rodar(meioDia), 1);
      const [cob] = textos();
      assert.ok(cob.includes("R$") && cob.includes("000201") && !cob.includes("Rita Retorno"), cob);
      assert.equal(await automacoes.rodar(em(4 * DIA)), 1, "atrasada: uma vez");
      assert.equal(await automacoes.rodar(em(5 * DIA)), 0);
      assert.equal(venda.finalCents, 100000);

      // SAIR: para de receber; a recepção pode religar.
      await rec("POST", "/planos/vendas", { patientId: pr, planId: plano.id });
      const contato = db.prepare("SELECT id FROM wa_contacts WHERE patient_id = ?").get(pr).id;
      db.prepare("INSERT INTO wa_messages (id, clinic_id, contact_id, direction, body, status, created_at) VALUES ('m_sair', ?, ?, 'in', 'Sair.', 'received', ?)").run(C, contato, agora());
      assert.equal(await automacoes.rodar(meioDia), 0);
      assert.equal((await rec("GET", `/patients/${pr}`)).status, 200);
      assert.ok(db.prepare("SELECT auto_msgs_off_at AS v FROM patients WHERE id = ?").get(pr).v);
      assert.equal((await rec("PUT", `/automacoes/paciente/${pr}`, { recebe: true })).json.recebe, true);
      assert.equal((await med("PUT", `/automacoes/paciente/${pr}`, { recebe: true })).status, 403);
    } finally {
      gw.close();
    }
  });

  await test("Caixa: abre, conta só dinheiro na gaveta, lança, desfaz e fecha com motivo se não bater", async () => {
    assert.equal((await med("GET", "/caixa")).status, 403);
    assert.equal((await rec("POST", "/caixa/movimentos", { kind: "entrada", amountCents: 100, description: "x" })).code, "CASH_CLOSED");
    assert.equal((await rec("POST", "/caixa/abrir", { openingCents: "abc" })).status, 400);
    const ab = await rec("POST", "/caixa/abrir", { openingCents: 10000 });
    assert.equal(ab.status, 201, JSON.stringify(ab.json));
    assert.equal(ab.json.caixa.gavetaCents, 10000);
    assert.equal((await dono("POST", "/caixa/abrir", { openingCents: 0 })).code, "CASH_ALREADY_OPEN");

    // Atendimento pago aparece sozinho; Pix não entra na gaveta.
    const p = await paciente("Carla Caixa");
    for (const [method, amountCents] of [["dinheiro", 20000], ["pix", 5000]]) {
      const r = await rec("POST", `/dia/${atendimento(p)}/pagamento`, { method, amountCents });
      assert.equal(r.status, 201, JSON.stringify(r.json));
    }
    const lanca = (kind, amountCents, extra = {}) => rec("POST", "/caixa/movimentos", { kind, amountCents, description: "Teste", ...extra });
    assert.equal((await lanca("sangria", 9999999)).code, "INSUFFICIENT_CASH");
    assert.equal((await lanca("sangria", 0)).code, "INVALID_AMOUNT");
    assert.equal((await lanca("roubo", 100)).code, "INVALID_KIND");
    await lanca("sangria", 5000);
    await lanca("reforco", 1000);
    await lanca("despesa", 3000);
    await lanca("despesa", 700, { method: "pix" });
    let cx = (await lanca("entrada", 2500)).json.caixa;
    assert.equal(cx.gavetaCents, 10000 + 20000 - 5000 + 1000 - 3000 + 2500);
    assert.equal(cx.entradasCents, 27500);
    assert.equal(cx.despesaCents, 3700);

    const avulsa = cx.itens.find((i) => i.kind === "entrada" && i.moveId);
    cx = (await rec("POST", `/caixa/movimentos/${avulsa.moveId}/desfazer`)).json.caixa;
    assert.equal(cx.gavetaCents, 23000);
    assert.equal(db.prepare("SELECT status FROM transactions WHERE id = ?").get(avulsa.id).status, "cancelled");
    assert.equal((await rec("POST", `/caixa/movimentos/${avulsa.moveId}/desfazer`)).status, 404);

    // Despesa que a gestão lança no Financeiro não aparece para a recepção.
    await dono("POST", "/finance/transactions", { type: "expense", description: "Despesa da gestão", amountCents: 4000, method: "dinheiro", status: "paid" });
    const visto = await rec("GET", "/caixa");
    assert.equal(visto.json.caixa.gavetaCents, 23000);
    assert.ok(!visto.buf.toString().includes("Despesa da gestão"));

    assert.equal((await rec("POST", "/caixa/fechar", { countedCents: 22000 })).code, "NOTE_REQUIRED");
    const f = await rec("POST", "/caixa/fechar", { countedCents: 22000, note: "Troco errado" });
    assert.equal(f.json.fechamento.diferencaCents, -1000);
    assert.equal(f.json.caixa, null);
    assert.equal(f.json.ultimoContadoCents, 22000);
    assert.deepEqual(f.json.historico, [], "conferência antiga é da gestão");
    assert.equal((await dono("GET", "/caixa")).json.historico[0].note, "Troco errado");
    assert.equal((await rec("POST", "/caixa/abrir", { openingCents: 0 })).json.caixa.entradasCents, 0, "caixa novo começa do zero");
  });

  await test("Financeiro por período: bruto, despesas, líquido e serviços; só a gestão", async () => {
    const url = `/finance/periodo?de=${hoje}&ate=${hoje}`;
    const r = (await dono("GET", url)).json;
    const total = (tipo) => db.prepare("SELECT amount_cents AS v, paid_at FROM transactions WHERE clinic_id = ? AND type = ? AND status = 'paid'").all(C, tipo).filter((t) => t.paid_at && toSaoPauloIso(t.paid_at).slice(0, 10) === hoje).reduce((s, t) => s + t.v, 0);
    assert.equal(r.receitaCents, total("income"));
    assert.equal(r.despesaCents, total("expense"));
    assert.equal(r.resultadoCents, r.receitaCents - r.despesaCents - r.taxasCents);
    assert.ok(r.servicos.find((s) => s.id === servico.id).cents >= 25000);
    assert.equal((await rec("GET", url)).status, 403);
    assert.equal((await dono("GET", `/finance/periodo?de=${hoje}&ate=2020-01-01`)).status, 400);
  });

  await test("Venda no caixa: produto e kit, desconto, pagamento dividido, lote que vence antes e desfazer tudo", async () => {
    const ano = Number(hoje.slice(0, 4));
    const cad = (name, extra = {}) => dono("POST", "/estoque/produtos", { name, unit: "un", packSize: 1, ...extra });
    assert.equal((await cad("Ampola à venda", { tipo: "toxina", precoVenda: 100 })).code, "NOT_SELLABLE");
    const creme = (await cad("Creme Venda", { precoVenda: 5000, codigo: "789000001" })).json.id;
    const gel = (await cad("Gel Venda", { precoVenda: 3000 })).json.id;
    assert.equal((await cad("Outro Creme", { codigo: "789000001" })).code, "BARCODE_EXISTS");
    const entrada = (produtoId, embalagens, lote, validade) => dono("POST", "/estoque/entradas", { produtoId, embalagens, lote, validade });
    await entrada(creme, 5, "NOVO", `${ano + 2}-01`);
    await entrada(creme, 2, "VELHO", `${ano + 1}-01`);
    await entrada(creme, 9, "VENCIDO", `${ano - 1}-01`);
    await entrada(gel, 4, "", "");
    const kitBase = { name: "Kit Venda", preco: 7000, itens: [{ produtoId: creme, qty: 1 }, { produtoId: gel, qty: 2 }] };
    assert.equal((await rec("POST", "/estoque/kits", kitBase)).status, 403);
    assert.equal((await dono("POST", "/estoque/kits", { ...kitBase, itens: [] })).code, "INVALID_ITEMS");
    const kit = (await dono("POST", "/estoque/kits", kitBase)).json.id;

    assert.equal((await med("GET", "/caixa/catalogo")).status, 403);
    const cat = (await rec("GET", "/caixa/catalogo")).json;
    assert.deepEqual([cat.produtos.find((p) => p.id === creme).tem, cat.kits.find((k) => k.id === kit).tem], [7, 2], "vencido não conta");
    const saldo = async (id) => Object.fromEntries((await dono("GET", "/estoque")).json.produtos.find((p) => p.id === id).lotes.map((l) => [l.lote, l.saldo]));
    const pid = await paciente("Compra Teste");
    assert.deepEqual((await rec("GET", "/patients?q=compra%20tes&limit=6")).json.patients.map((p) => p.id), [pid], "a busca filtra pelo texto digitado");
    // 3 cremes + 1 kit = 220,00; menos 20,00.
    const itens = [{ kind: "produto", id: creme, qty: 3 }, { kind: "kit", id: kit, qty: 1 }];
    const venda = { itens, discountCents: 2000, totalCents: 20000, patientId: pid, pagamentos: [{ method: "dinheiro", amountCents: 5000 }, { method: "pix", amountCents: 15000 }] };
    const conta = () => ["sales", "transactions", "cash_moves", "stock_moves"].map((x) => db.prepare(`SELECT COUNT(*) AS n FROM ${x}`).get().n).join();
    const antes = conta();
    const caixaAntes = (await rec("GET", "/caixa")).json.caixa;
    for (const [muda, code] of [
      [{ totalCents: 19000 }, "PRICE_CHANGED"],
      [{ pagamentos: [{ method: "pix", amountCents: 19999 }] }, "PAYMENT_MISMATCH"],
      [{ pagamentos: [{ method: "fiado", amountCents: 20000 }] }, "INVALID_METHOD"],
      [{ discountCents: 22000 }, "INVALID_DISCOUNT"],
      [{ itens: [{ kind: "produto", id: creme, qty: 1.5 }] }, "INVALID_QTY"],
      [{ itens: [{ kind: "produto", id: "nao_existe", qty: 1 }] }, "ITEM_UNAVAILABLE"],
      [{ itens: [{ kind: "produto", id: creme, qty: 7 }, { kind: "kit", id: kit, qty: 1 }], discountCents: 0, totalCents: 42000, pagamentos: [{ method: "pix", amountCents: 42000 }] }, "INSUFFICIENT_STOCK"],
    ]) assert.equal((await rec("POST", "/caixa/vendas", { ...venda, ...muda })).code, code);
    assert.equal(conta(), antes, "venda recusada não grava nada");
    assert.equal((await med("POST", "/caixa/vendas", venda)).status, 403);

    const r = await rec("POST", "/caixa/vendas", venda);
    assert.equal(r.status, 201, JSON.stringify(r.json));
    assert.deepEqual(await saldo(creme), { NOVO: 3, VENCIDO: 9 }, "sai primeiro o que vence antes");
    assert.deepEqual(await saldo(gel), { "": 2 });
    assert.equal(r.json.caixa.gavetaCents - caixaAntes.gavetaCents, 5000);
    assert.equal(r.json.caixa.entradasCents - caixaAntes.entradasCents, 20000);
    const linha = r.json.caixa.itens.find((i) => i.vendaId === r.json.venda.id && i.method === "pix");
    assert.deepEqual([linha.texto, linha.detalhe], ["Compra Teste", "3x Creme Venda, Kit Venda"]);
    const doDia = async () => (await dono("GET", `/finance/periodo?de=${hoje}&ate=${hoje}`)).json.produtos.filter((p) => [creme, kit].includes(p.id));
    assert.deepEqual((await doDia()).map((p) => [p.name, p.n, p.cents]), [["Creme Venda", 3, 13636], ["Kit Venda", 1, 6364]], "desconto dividido, sem perder centavo");

    // Pelo Estoque não se desfaz só a metade.
    const mov = (await dono("GET", `/estoque/movimentos?produtoId=${gel}`)).json.movimentos.find((m) => m.kind === "venda");
    assert.equal(mov.podeDesfazer, false);
    assert.equal((await dono("POST", `/estoque/movimentos/${mov.id}/desfazer`)).code, "SALE_MOVE");
    const volta = await rec("POST", `/caixa/movimentos/${linha.moveId}/desfazer`);
    assert.equal(volta.json.caixa.gavetaCents, caixaAntes.gavetaCents);
    assert.equal(volta.json.caixa.entradasCents, caixaAntes.entradasCents);
    assert.deepEqual(await saldo(creme), { NOVO: 5, VELHO: 2, VENCIDO: 9 });
    assert.deepEqual(await saldo(gel), { "": 4 });
    assert.deepEqual(await doDia(), []);

    // Fora de uso sai da venda, sozinho e dentro do kit.
    await dono("PUT", `/estoque/produtos/${gel}`, { name: "Gel Venda", unit: "un", packSize: 1, active: false });
    const depois = (await rec("GET", "/caixa/catalogo")).json;
    assert.ok(!depois.kits.some((k) => k.id === kit) && !depois.produtos.some((p) => p.id === gel));
  });

  await test("Materiais do serviço: concluir baixa uma vez, reabrir devolve, falta de saldo não segura o atendimento", async () => {
    const produto = async (name, extra = {}) => (await dono("POST", "/estoque/produtos", { name, unit: "un", packSize: 1, ...extra })).json.id;
    const gaze = await produto("Gaze Serviço");
    const cera = await produto("Cera Serviço", { unit: "mg" });
    const toxina = await produto("Toxina Serviço", { tipo: "toxina", unit: "U" });
    await dono("POST", "/estoque/entradas", { produtoId: gaze, embalagens: 5 });
    const base = { name: "Serviço com material", category: "Facial", durationMin: 30, priceCents: 10000 };
    assert.equal((await dono("POST", "/studio/services", { ...base, materiais: [{ produtoId: gaze, qty: 1, custoCents: -1 }] })).code, "INVALID_COST");
    assert.ok(!db.prepare("SELECT 1 FROM services WHERE name = ?").get(base.name), "erro no material não cria o serviço");
    const srv = (await dono("POST", "/studio/services", { ...base, materiais: [{ produtoId: gaze, qty: 2 }, { produtoId: cera, qty: "1,5" }, { produtoId: toxina, qty: 20, custoCents: 900 }] })).json.service;
    assert.deepEqual(srv.materiais, [{ produtoId: gaze, qty: 2 }, { produtoId: cera, qty: 1.5 }, { produtoId: toxina, qty: 20, custoCents: 900 }]);
    assert.ok(!(await rec("GET", "/studio/services")).buf.toString().includes("materiais"));
    await dono("PATCH", `/studio/services/${srv.id}`, { featured: false });
    const saldo = async (id) => (await dono("GET", "/estoque")).json.produtos.find((p) => p.id === id).saldo;
    const pid = await paciente("Material Teste");
    const marcar = () => {
      const id = `apt_mat_${Math.random().toString(36).slice(2)}`;
      db.prepare("INSERT INTO appointments (id, clinic_id, patient_id, professional_id, service_id, kind, title, starts_at, ends_at, duration_min, status, confirm_token, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'consultation', 'Serviço com material', ?, ?, 30, 'in_progress', ?, ?, ?)").run(id, C, pid, prof, srv.id, toSaoPauloIso(agora()), toSaoPauloIso(new Date(Date.now() + 30 * 60e3)), id, agora(), agora());
      return id;
    };
    const a = marcar();
    assert.equal((await med("POST", `/dia/${a}/finalizar`, { tipo: "liberar" })).status, 200);
    assert.deepEqual([await saldo(gaze), await saldo(cera)], [3, -1.5], "sem saldo fica negativo para contar");
    assert.equal(await saldo(toxina), 0, "injetável entra no custo, mas a baixa é pelo mapa");
    assert.equal((await rec("PATCH", `/appointments/${a}`, { notes: "Só uma observação" })).status, 200);
    assert.equal((await rec("POST", `/appointments/${a}/status`, { status: "completed" })).status, 200);
    assert.equal(await saldo(gaze), 3, "não baixa duas vezes");
    await rec("POST", `/appointments/${a}/status`, { status: "in_progress" });
    assert.deepEqual([await saldo(gaze), await saldo(cera)], [5, 0]);
    await rec("PATCH", `/appointments/${a}`, { status: "completed" });
    await rec("POST", `/appointments/${marcar()}/status`, { status: "completed" });
    await rec("POST", `/appointments/${marcar()}/status`, { status: "completed" });
    assert.deepEqual([await saldo(gaze), await saldo(cera)], [-1, -4.5]);
    const m = (await dono("GET", `/estoque/movimentos?produtoId=${gaze}`)).json.movimentos[0];
    assert.deepEqual([m.kind, m.paciente, m.note], ["servico", "Material Teste", "Serviço com material"]);
  });

  await test("Contas: forma de pagamento escolhe a conta, a taxa e o dia em que cai; transferência, acerto e extrato; só a gestão", async () => {
    for (const [m, u] of [["GET", "/finance/contas"], ["POST", "/finance/contas"], ["PUT", "/finance/formas"], ["GET", "/finance/repasses"], ["POST", "/finance/repasses"]]) {
      assert.equal((await rec(m, u, m === "GET" ? undefined : {})).status, 403);
      assert.equal((await med(m, u, m === "GET" ? undefined : {})).status, 403);
    }
    const criar = (name, saldoCents, kind = "banco") => dono("POST", "/finance/contas", { name, kind, saldoCents });
    assert.equal((await criar("", 0)).code, "MISSING_NAME");
    assert.equal((await criar("Banco T", "")).code, "INVALID_AMOUNT");
    await criar("Banco T", 100000);
    assert.equal((await criar("banco t", 0)).code, "ACCOUNT_EXISTS");
    const achar = (r, nome) => r.json.contas.find((c) => c.name === nome);
    let r = await criar("Gaveta T", 0, "dinheiro");
    const [banco, gaveta] = [achar(r, "Banco T").id, achar(r, "Gaveta T").id];
    const outra = db.prepare("SELECT id FROM clinics WHERE id != ? LIMIT 1").get(C).id;
    db.prepare("INSERT INTO finance_accounts (id, clinic_id, name, since, created_at) VALUES ('cta_outra', ?, 'De outra clínica', ?, ?)").run(outra, agora(), agora());
    assert.equal((await dono("PUT", "/finance/formas", { formas: [{ method: "pix", accountId: "cta_outra" }] })).code, "INVALID_ACCOUNT");
    assert.equal((await dono("PUT", "/finance/formas", { formas: [{ method: "pix", accountId: banco, feePct: 31 }] })).code, "INVALID_FEE");
    assert.equal((await dono("GET", "/finance/contas/cta_outra/extrato?de=2026-01-01&ate=2026-01-02")).status, 404);
    const formas = [{ method: "pix", accountId: banco }, { method: "dinheiro", accountId: gaveta }, { method: "cartao_credito", accountId: banco, feePct: 3.5, days: 30 }, { method: "cartao_debito", accountId: null, feePct: 0, days: 0 }];
    assert.equal((await dono("PUT", "/finance/formas", { formas })).status, 200);
    assert.equal((await dono("PUT", `/finance/contas/${banco}`, { active: false })).code, "ACCOUNT_IN_USE");

    const p = await paciente("Conta Teste");
    const pagar = async (method, amountCents) => (await rec("POST", `/dia/${atendimento(p)}/pagamento`, { method, amountCents })).json.transactionId;
    const cartao = await pagar("cartao_credito", 10000);
    await pagar("pix", 5000);
    await pagar("dinheiro", 2000);
    const despesa = await dono("POST", "/finance/transactions", { type: "expense", category: "aluguel", description: "Aluguel T", amountCents: 3000, method: "pix", status: "paid", accountId: gaveta });
    assert.equal(despesa.status, 201);
    const saldos = async () => { const e = await dono("GET", "/finance/contas"); return [achar(e, "Banco T"), achar(e, "Gaveta T")].flatMap((c) => [c.saldoCents, c.aCairCents]); };
    assert.deepEqual(await saldos(), [105000, 9650, -1000, 0], "crédito desconta 3,5% e só cai em 30 dias; a despesa sai da conta escolhida");

    assert.equal((await dono("POST", "/finance/contas/transferir", { deId: banco, paraId: banco, amountCents: 1 })).code, "INVALID_ACCOUNT");
    await dono("POST", "/finance/contas/transferir", { deId: banco, paraId: gaveta, amountCents: 4000 });
    assert.deepEqual(await saldos(), [101000, 9650, 3000, 0]);
    assert.equal((await dono("POST", `/finance/contas/${gaveta}/acertar`, { saldoCents: 2500 })).json.diferencaCents, -500);
    const ext = async (id, de = hoje, ate = hoje) => (await dono("GET", `/finance/contas/${id}/extrato?de=${de}&ate=${ate}`)).json;
    let e = await ext(gaveta);
    assert.deepEqual([e.inicioCents, e.fimCents, e.linhas.map((l) => l.valorCents)], [0, 2500, [-500, 4000, -3000, 2000]]);
    assert.equal((await dono("POST", `/finance/contas/movimentos/${e.linhas[0].id}/desfazer`)).status, 200);
    assert.equal((await saldos())[2], 3000);

    // Mudar a regra não mexe no que já foi pago; o lançamento se corrige um a um.
    await dono("PUT", "/finance/formas", { formas: [{ method: "cartao_credito", accountId: gaveta, feePct: 10, days: 0 }] });
    assert.deepEqual(await saldos(), [101000, 9650, 3000, 0]);
    assert.ok(!(await ext(banco)).linhas.some((l) => l.id === cartao), "ainda não caiu");
    assert.equal((await dono("PUT", `/finance/contas/lancamentos/${cartao}`, { feeCents: 10001 })).code, "INVALID_FEE");
    await dono("PUT", `/finance/contas/lancamentos/${cartao}`, { feeCents: 500, dia: hoje });
    assert.deepEqual(await saldos(), [110500, 0, 3000, 0]);
    assert.ok((await ext(banco)).linhas.some((l) => l.id === cartao && l.taxaCents === 500));

    // Trocar a forma refaz conta e taxa; voltar para pendente limpa.
    await dono("PATCH", `/finance/transactions/${cartao}`, { method: "cartao_debito" });
    const tx = () => ({ ...db.prepare("SELECT account_id, fee_cents, settle_on FROM transactions WHERE id = ?").get(cartao) });
    assert.deepEqual(tx(), { account_id: null, fee_cents: 0, settle_on: null });
    assert.ok((await ext("sem")).linhas.some((l) => l.id === cartao));
    await dono("PATCH", `/finance/transactions/${cartao}`, { method: "cartao_credito" });
    assert.deepEqual(tx(), { account_id: gaveta, fee_cents: 1000, settle_on: null });
    await dono("PATCH", `/finance/transactions/${cartao}`, { status: "pending" });
    assert.deepEqual(tx(), { account_id: null, fee_cents: 0, settle_on: null });
    await dono("DELETE", `/finance/transactions/${cartao}`);
  });

  await test("Repasse: desconta taxa e custo uma vez por atendimento, paga, trava o que foi pago e desfaz", async () => {
    const quem = (await dono("POST", "/studio/professionals", { name: "Dra. Repasse Teste", role: "Esteticista", cboCode: "322130", commissionPct: 40 })).json.professional.id;
    const srv = (await dono("POST", "/studio/services", { name: "Serviço Repasse", category: "Facial", durationMin: 30, priceCents: 30000, costCents: 6000 })).json.service.id;
    const pid = await paciente("Paga Repasse");
    const apt = (status) => { const id = atendimento(pid, { serviceId: srv, status, preco: 30000 }); db.prepare("UPDATE appointments SET professional_id = ? WHERE id = ?").run(quem, id); return id; };
    await dono("PUT", "/finance/formas", { formas: [{ method: "cartao_credito", feePct: 5, days: 0 }, { method: "pix" }] });
    const a = apt("completed");
    const pagar = async (id, method, amountCents) => { const r = await rec("POST", `/dia/${id}/pagamento`, { method, amountCents }); assert.equal(r.status, 201, JSON.stringify(r.json)); return r.json.transactionId; };
    const t1 = await pagar(a, "pix", 5000);
    const t2 = await pagar(a, "cartao_credito", 20000);
    const url = `/finance/repasses?de=${hoje}&ate=${hoje}`;
    const meu = async () => (await dono("GET", url)).json.profissionais.find((x) => x.id === quem);
    const nums = (x) => [x.bruto, x.taxa, x.custo, x.repasse];
    const cfg = (descontaTaxa, custo) => dono("PUT", "/finance/repasses/config", { descontaTaxa, custo });
    assert.deepEqual(nums(await meu()), [25000, 0, 0, 10000], "sem configurar, é o percentual sobre o recebido");
    assert.equal((await cfg(true, "outro")).code, "INVALID_COST_MODE");
    await cfg(true, "cadastro");
    // Custo de 60,00: 50,00 no primeiro pagamento e 10,00 no segundo. Base: 250 - 10 - 60 = 180.
    assert.deepEqual(nums(await meu()), [25000, 1000, 6000, 7200]);
    const falta = await pagar(apt("no_show"), "pix", 1000);
    assert.deepEqual(nums(await meu()), [26000, 1000, 6000, 7600], "falta não tem custo");

    const pedido = { professionalId: quem, de: hoje, ate: hoje, method: "pix", totalCents: 7600 };
    assert.equal((await dono("POST", "/finance/repasses", { ...pedido, totalCents: 7000 })).code, "AMOUNT_CHANGED");
    assert.equal((await dono("POST", "/finance/repasses", { ...pedido, method: "fiado" })).code, "INVALID_METHOD");
    assert.equal((await dono("POST", "/finance/transactions", { type: "expense", category: "repasse", description: "x", amountCents: 1, status: "paid" })).code, "INVALID_CATEGORY");
    const mes = hoje.slice(0, 7);
    const doMes = async () => (await dono("GET", `/reports/month?month=${mes}`)).json;
    const m0 = await doMes();
    const s0 = (await dono("GET", `/finance/summary?from=${hoje}&to=${hoje}`)).json.summary;
    const pg = await dono("POST", "/finance/repasses", pedido);
    assert.equal(pg.status, 201, JSON.stringify(pg.json));
    const id = pg.json.repasseId;
    const m1 = await doMes();
    assert.deepEqual([m1.summary.resultCents, m1.summary.payoutCents], [m0.summary.resultCents, m0.summary.payoutCents], "pagar não desconta duas vezes do resultado");
    const s1 = (await dono("GET", `/finance/summary?from=${hoje}&to=${hoje}`)).json.summary;
    assert.deepEqual([s1.expensesCents - s0.expensesCents, s1.netAfterPayoutsCents], [7600, s0.netAfterPayoutsCents]);
    const srvMes = m1.byService.find((x) => x.serviceId === srv);
    assert.deepEqual([srvMes.producedCents, srvMes.costCents, srvMes.commissionCents], [30000, 6000, 9600]);

    assert.deepEqual(nums(await meu()), [0, 0, 0, 0]);
    assert.equal((await dono("POST", "/finance/repasses", { ...pedido, totalCents: 0 })).code, "NOTHING_TO_PAY");
    const saida = db.prepare("SELECT transaction_id AS t FROM payouts WHERE id = ?").get(id).t;
    for (const [m, u, b] of [["DELETE", t1], ["PATCH", t2, { amountCents: 1 }], ["DELETE", saida], ["PATCH", saida, { category: "aluguel" }]]) assert.equal((await dono(m, `/finance/transactions/${u}`, b)).code, "PAYOUT_LOCKED");
    assert.equal((await dono("PUT", `/finance/contas/lancamentos/${t2}`, { feeCents: 1 })).code, "PAYOUT_LOCKED");
    assert.equal((await dono("PATCH", `/finance/transactions/${t2}`, { description: "Só o texto" })).status, 200);

    // Mudar percentual e desconto depois não altera o que foi pago; o custo já descontado não volta.
    await dono("PATCH", `/studio/professionals/${quem}`, { commissionPct: 50 });
    const t3 = await pagar(a, "pix", 5000);
    assert.deepEqual(nums(await meu()), [5000, 0, 0, 2500]);
    const comp = (await dono("GET", `/finance/repasses/${id}`)).json;
    assert.deepEqual([comp.repasse, comp.itens.length, comp.itens.find((i) => i.id === t1).custo, comp.itens.find((i) => i.id === t2).custo], [7600, 3, 5000, 1000]);
    assert.equal((await rec("GET", `/finance/repasses/${id}`)).status, 403);

    assert.equal((await dono("POST", `/finance/repasses/${id}/desfazer`)).status, 200);
    assert.equal(db.prepare("SELECT status FROM transactions WHERE id = ?").get(saida).status, "cancelled");
    assert.deepEqual(nums(await meu()), [31000, 1000, 6000, 12000]);
    // Acerto feito por fora: marca como pago sem lançar despesa.
    const fora = await dono("POST", "/finance/repasses", { professionalId: quem, de: hoje, ate: hoje, totalCents: 12000, lancar: false });
    assert.equal(fora.json.pagos[0].lancado, false);
    assert.equal(db.prepare("SELECT transaction_id AS t FROM payouts WHERE id = ?").get(fora.json.repasseId).t, null);
    assert.ok(t3 && falta);

    // Custo pelo estoque: preço de compra do lote, só do que saiu.
    const creme = (await dono("POST", "/estoque/produtos", { name: "Creme Repasse", unit: "un", packSize: 1 })).json.id;
    await dono("POST", "/estoque/entradas", { produtoId: creme, embalagens: 10, totalCents: 5000 });
    const usa = (await dono("POST", "/studio/services", { name: "Usa creme", category: "Facial", durationMin: 30, priceCents: 10000, costCents: 9999, materiais: [{ produtoId: creme, qty: 3 }] })).json.service.id;
    await cfg(false, "estoque");
    const b = atendimento(pid, { serviceId: usa, status: "in_progress" });
    db.prepare("UPDATE appointments SET professional_id = ? WHERE id = ?").run(quem, b);
    await rec("POST", `/appointments/${b}/status`, { status: "completed" });
    await pagar(b, "pix", 10000);
    assert.deepEqual(nums(await meu()), [10000, 0, 1500, 4250]);
    // Entrada sem valor: vale o preço de custo informado no serviço, inclusive de material criado ali mesmo.
    const luva = { novo: { nome: "Luva Criada no Serviço", unidade: "un" }, qty: 2, custoCents: 35.5 };
    const s2 = (await dono("POST", "/studio/services", { name: "Usa luva", category: "Facial", durationMin: 30, priceCents: 10000, costCents: 571, materiais: [luva] })).json.service;
    assert.deepEqual([s2.costCents, s2.materiais[0].custoCents], [571, 35.5]);
    const np = (await dono("GET", "/estoque")).json.produtos.find((p) => p.id === s2.materiais[0].produtoId);
    assert.deepEqual([np.name, np.unit, np.tipo, np.saldo], ["Luva Criada no Serviço", "un", "", 0]);
    assert.equal((await dono("POST", "/studio/services", { name: "Repete luva", category: "Facial", durationMin: 30, materiais: [luva] })).code, "PRODUCT_EXISTS");
    const c = atendimento(pid, { serviceId: s2.id, status: "in_progress" });
    await rec("POST", `/appointments/${c}/status`, { status: "completed" });
    assert.equal(custoDeEstoque(db, C).get(c), 71);
    await cfg(false, "nao");
  });

  await test("Venda completa: serviço, atendimento e produto juntos, comissão por item, parcelas com taxa própria e valor em aberto", async () => {
    const q = (sql, ...a) => db.prepare(sql).get(...a);
    const formas = (await dono("GET", "/finance/contas")).json.formas;
    const credito = formas.find((f) => f.method === "cartao_credito");
    const banco = (await dono("POST", "/finance/contas", { name: "Banco do parcelado", kind: "banco", saldoCents: 0 })).json.contas.find((c) => c.name === "Banco do parcelado").id;
    const poe = (x) => dono("PUT", "/finance/formas", { formas: [{ ...credito, ...x }] });
    assert.equal((await poe({ taxas: { 13: 5 } })).code, "INVALID_INSTALLMENTS");
    assert.equal((await poe({ taxas: { 3: 31 } })).code, "INVALID_FEE");
    assert.equal((await poe({ accountId: banco, feePct: 3, days: 30, taxas: { 3: 4.5 }, mensal: true })).status, 200);
    const creme = (await dono("POST", "/estoque/produtos", { name: "Serum Completa", unit: "un", packSize: 1, precoVenda: 10000 })).json.id;
    await dono("POST", "/estoque/entradas", { produtoId: creme, embalagens: 5 });
    db.prepare("UPDATE services SET commission_pct = NULL, cost_cents = 2000 WHERE id = ?").run(servico.id);
    db.prepare("UPDATE professionals SET commission_pct = 40 WHERE id = ?").run(prof);
    await dono("PUT", "/finance/repasses/config", { descontaTaxa: true, custo: "cadastro", produtoPct: 10 });
    const pid = await paciente("Venda Completa");
    const apt = atendimento(pid, { preco: 30000 });

    const cat = (await rec("GET", "/caixa/catalogo")).json;
    const lista = cat.servicos.find((s) => s.id === servico.id).preco;
    assert.deepEqual([cat.gestao, cat.taxas], [false, {}], "taxa é da gestão");
    assert.equal((await dono("GET", "/caixa/catalogo")).json.taxas.cartao_credito[3], 4.5);
    const doPac = async () => (await rec("GET", `/caixa/atendimentos?patientId=${pid}`)).json.atendimentos;
    assert.deepEqual((await doPac()).map((a) => [a.id, a.preco]), [[apt, 30000]]);
    assert.equal((await med("GET", `/caixa/atendimentos?patientId=${pid}`)).status, 403);

    // Atendimento 300 (com 50 de desconto), serviço avulso com profissional e produto com profissional.
    const itens = [
      { kind: "atendimento", id: apt, qty: 1, descontoCents: 5000 },
      { kind: "servico", id: servico.id, qty: 1, professionalId: prof },
      { kind: "produto", id: creme, qty: 1, professionalId: prof },
    ];
    const total = 25000 + lista + 10000;
    const base = { itens, discountCents: 0, totalCents: total, patientId: pid, pagamentos: [{ method: "cartao_credito", amountCents: 15000, parcelas: 3 }], emAberto: true, vence: addDaysToDateStr(hoje, 10) };
    const conta = () => ["sales", "transactions", "cash_moves", "stock_moves"].map((x) => q(`SELECT COUNT(*) AS n FROM ${x}`).n).join();
    const antes = conta();
    for (const [muda, code] of [
      [{ emAberto: false }, "PAYMENT_MISMATCH"],
      [{ patientId: undefined, itens: itens.slice(1), totalCents: undefined }, "PATIENT_REQUIRED"],
      [{ pagamentos: [{ method: "pix", amountCents: 15000, parcelas: 2 }] }, "INVALID_INSTALLMENTS"],
      [{ pagamentos: [{ method: "pix", amountCents: 100, pagoEm: addDaysToDateStr(hoje, 1) }] }, "INVALID_DATE"],
      [{ vence: addDaysToDateStr(hoje, -1) }, "INVALID_DATE"],
      [{ itens: [{ ...itens[1], precoCents: 100 }], totalCents: 100 }, "PRICE_FORBIDDEN"],
      [{ itens: [itens[0], itens[0]] }, "DUPLICATE_ITEM"],
      [{ itens: [{ ...itens[1], professionalId: "outro" }] }, "INVALID_PROFESSIONAL"],
      [{ itens: [{ kind: "atendimento", id: "apt_x", qty: 1 }] }, "ITEM_UNAVAILABLE"],
    ]) assert.equal((await rec("POST", "/caixa/vendas", { ...base, ...muda })).code, code);
    assert.equal(conta(), antes, "venda recusada não grava nada");

    const r = await rec("POST", "/caixa/vendas", base);
    assert.equal(r.status, 201, JSON.stringify(r.json));
    const vid = r.json.venda.id;
    assert.equal(r.json.venda.faltaCents, total - 15000);
    assert.equal("taxasCents" in r.json.caixa, false, "taxa não aparece para a recepção");
    assert.equal(r.json.caixa.itens.filter((i) => i.vendaId === vid).length, 1, "uma linha por forma, mesmo com três itens");
    assert.equal(preco(apt), 25000, "o atendimento passa a valer o cobrado");
    assert.deepEqual(await doPac(), [], "em aberto numa venda, não entra em outra");
    const txs = db.prepare("SELECT * FROM transactions WHERE sale_id = ?").all(vid);
    const soma = (f) => txs.filter(f).reduce((n, t) => n + t.amount_cents, 0);
    assert.deepEqual([soma((t) => t.status === "paid"), soma((t) => t.status === "pending"), soma((t) => t.appointment_id === apt)], [15000, total - 15000, 25000]);
    assert.ok(txs.filter((t) => t.status === "paid").every((t) => t.fee_cents === Math.round(t.amount_cents * 0.045) && t.settle_parts === 3 && t.settle_on === addDaysToDateStr(hoje, 30)));

    // O dinheiro do cartão cai em três vezes, uma a cada 30 dias, e as partes somam o líquido.
    const cta = txs.find((t) => t.status === "paid").account_id;
    const cai = (await dono("GET", `/finance/contas/${cta}/extrato?de=${addDaysToDateStr(hoje, 1)}&ate=${addDaysToDateStr(hoje, 100)}`)).json.linhas.filter((l) => txs.some((t) => t.id === l.id));
    assert.deepEqual([...new Set(cai.map((l) => l.dia))].sort(), [30, 60, 90].map((d) => addDaysToDateStr(hoje, d)));
    assert.equal(cai.reduce((n, l) => n + l.valorCents, 0), txs.filter((t) => t.status === "paid").reduce((n, t) => n + t.amount_cents - t.fee_cents, 0));

    // Só se recebe e se muda pela venda.
    assert.equal((await rec("POST", `/dia/${apt}/pagamento`, { method: "pix", amountCents: 100 })).code, "SALE_OPEN");
    const pend = txs.find((t) => t.status === "pending").id;
    assert.equal((await dono("DELETE", `/finance/transactions/${pend}`)).code, "SALE_LOCKED");
    assert.equal((await dono("PATCH", `/finance/transactions/${pend}`, { status: "cancelled" })).code, "SALE_LOCKED");

    const falta = total - 15000;
    assert.ok((await rec("GET", "/caixa/vendas?abertas=1")).json.vendas.some((v) => v.id === vid && v.faltaCents === falta && v.vence === base.vence));
    const receber = (body) => rec("POST", `/caixa/vendas/${vid}/receber`, body);
    assert.equal((await receber({ pagamentos: [{ method: "pix", amountCents: falta + 1 }] })).code, "PAYMENT_MISMATCH");
    const parte = await receber({ pagamentos: [{ method: "dinheiro", amountCents: 7001 }] });
    assert.equal(parte.json.venda.faltaCents, falta - 7001);
    const linha = parte.json.caixa.itens.find((i) => i.recebimento && i.vendaId === vid);
    assert.equal(linha.amountCents, 7001);
    const volta = await rec("POST", `/caixa/movimentos/${linha.moveId}/desfazer`);
    assert.equal(volta.status, 200);
    let det = (await rec("GET", `/caixa/vendas/${vid}`)).json.venda;
    assert.deepEqual([det.faltaCents, det.pagamentos.length, det.pagamentos[0].parcelas, det.podeDesfazer], [falta, 1, 3, true], "desfazer o recebimento só volta aquela parte");
    assert.equal((await receber({ pagamentos: [{ method: "pix", amountCents: falta }] })).json.venda.faltaCents, 0);
    assert.equal((await receber({ pagamentos: [{ method: "pix", amountCents: 1 }] })).code, "PAYMENT_MISMATCH");
    det = (await rec("GET", `/caixa/vendas/${vid}`)).json.venda;
    assert.deepEqual([det.descontoCents, det.itens.map((i) => i.netCents)], [5000, [25000, lista, 10000]]);

    // Comissão: 40% do atendimento e do serviço, com taxa e custo; 10% do produto.
    const rp = async () => (await dono("GET", `/finance/repasses?de=${hoje}&ate=${hoje}`)).json.profissionais.find((p) => p.id === prof).itens.filter((i) => txs.some((t) => t.id === i.id) || db.prepare("SELECT 1 FROM transactions WHERE id = ? AND sale_id = ?").get(i.id, vid));
    const linhas = await rp();
    const de = (t) => linhas.filter((i) => i.texto.includes(t));
    assert.deepEqual([...new Set(de("Serum Completa").map((i) => i.pct))], [10]);
    assert.equal(de("Serum Completa").reduce((n, i) => n + i.custo, 0), 0);
    assert.equal(linhas.reduce((n, i) => n + i.custo, 0), 4000, "um custo do atendimento e um do serviço avulso");
    assert.equal(linhas.reduce((n, i) => n + i.bruto, 0), total);

    // Venda que entrou em repasse pago não se desfaz; sem o repasse, volta tudo.
    db.prepare("INSERT INTO payouts (id, clinic_id, professional_name, date_from, date_to, gross_cents, fee_cents, cost_cents, amount_cents, created_at) VALUES ('rep_x', ?, 'T', ?, ?, 0, 0, 0, 0, ?)").run(C, hoje, hoje, agora());
    db.prepare("INSERT INTO payout_items (transaction_id, payout_id, day, gross_cents, fee_cents, cost_cents, pct, amount_cents) VALUES (?, 'rep_x', ?, 0, 0, 0, 0, 0)").run(linhas[0].id, hoje);
    assert.equal((await rec("POST", `/caixa/vendas/${vid}/desfazer`)).code, "PAYOUT_LOCKED");
    assert.equal((await rec("GET", `/caixa/vendas/${vid}`)).json.venda.desfeita, false, "nada pela metade");
    db.prepare("DELETE FROM payouts WHERE id = 'rep_x'").run();
    assert.equal((await med("POST", `/caixa/vendas/${vid}/desfazer`)).status, 403);
    assert.equal((await rec("POST", `/caixa/vendas/${vid}/desfazer`)).status, 200);
    assert.equal((await rec("POST", `/caixa/vendas/${vid}/desfazer`)).code, "SALE_UNDONE");
    assert.equal(preco(apt), 30000);
    assert.equal(q("SELECT COUNT(*) AS n FROM transactions WHERE sale_id = ? AND status != 'cancelled'", vid).n, 0);
    assert.deepEqual((await doPac()).map((a) => a.preco), [30000]);
    assert.equal((await dono("GET", "/estoque")).json.produtos.find((p) => p.id === creme).lotes[0].saldo, 5);

    // A gestão muda o preço; recebimento de outro dia não entra no caixa de hoje.
    const cx = (await dono("GET", "/caixa")).json.caixa;
    const ontem = addDaysToDateStr(hoje, -5);
    const v2 = await dono("POST", "/caixa/vendas", { itens: [{ kind: "servico", id: servico.id, qty: 2, precoCents: 12345 }], totalCents: 24690, pagamentos: [{ method: "dinheiro", amountCents: 24690, pagoEm: ontem }] });
    assert.equal(v2.status, 201, JSON.stringify(v2.json));
    assert.equal(v2.json.caixa.gavetaCents, cx.gavetaCents);
    assert.deepEqual((await dono("GET", `/caixa/vendas/${v2.json.venda.id}`)).json.venda.itens.map((i) => [i.preco, i.lista]), [[12345, lista]]);
    await dono("POST", `/caixa/vendas/${v2.json.venda.id}/desfazer`);
    await dono("PUT", "/finance/repasses/config", { descontaTaxa: false, custo: "nao", produtoPct: 0 });
    await poe({});
  });

  await test("Campos da venda e limite de desconto: tipos, obrigatório, cópia na venda e só a gestão muda", async () => {
    assert.equal((await rec("GET", "/caixa/ajustes")).status, 403);
    assert.equal((await rec("PUT", "/caixa/ajustes", { limiteDesconto: 100, campos: [] })).status, 403);
    const salvar = (campos, limiteDesconto = 10) => dono("PUT", "/caixa/ajustes", { limiteDesconto, campos });
    assert.equal((await salvar([{ name: "X", type: "lista", options: [] }])).code, "INVALID_FIELD");
    assert.equal((await salvar([{ name: "X", type: "texto" }, { name: "x", type: "texto" }])).code, "DUPLICATE_FIELD");
    assert.equal((await salvar([], 101)).code, "INVALID_LIMIT");
    const { campos } = (await salvar([{ name: "Comanda", type: "numero", required: true }, { name: "Turno", type: "lista", options: ["Manhã", "Tarde"] }, { name: "Retirada", type: "data" }])).json;
    const [com, turno, ret] = campos.map((c) => c.id);
    const vende = (extra) => rec("POST", "/caixa/vendas", { itens: [{ kind: "servico", id: servico.id, qty: 1 }], ...extra });
    const valor = (await rec("GET", "/caixa/catalogo")).json.servicos.find((s) => s.id === servico.id).preco;
    const pago = { pagamentos: [{ method: "pix", amountCents: valor }] };
    assert.equal((await vende(pago)).code, "FIELD_REQUIRED");
    for (const c of [{ [com]: "abc" }, { [com]: "1", [turno]: "Noite" }, { [com]: "1", [ret]: "31/12" }]) assert.equal((await vende({ ...pago, campos: c })).code, "INVALID_FIELD_VALUE");
    const d = Math.floor(valor * 0.1) + 1;
    const comDesc = (x) => ({ discountCents: x, pagamentos: [{ method: "pix", amountCents: valor - x }], campos: { [com]: "12,5", [turno]: "Tarde" } });
    assert.equal((await vende(comDesc(d))).code, "DISCOUNT_LIMIT");
    const r = await vende(comDesc(d - 1));
    assert.equal(r.status, 201, JSON.stringify(r.json));
    await salvar([{ ...campos[0], name: "Número da comanda", active: false }, campos[1], campos[2]], 100);
    const v = (await rec("GET", `/caixa/vendas/${r.json.venda.id}`)).json.venda;
    assert.deepEqual(v.campos.map((c) => [c.name, c.value]), [["Comanda", "12,5"], ["Turno", "Tarde"]], "a venda antiga não muda");
    assert.equal((await vende(pago)).status, 201, "campo fora de uso não é pedido");
  });

  await test("Caixa: a gestão reabre só o último fechado e vê o resumo dos anteriores", async () => {
    const cx = (await dono("GET", "/caixa")).json.caixa;
    assert.ok(cx.nVendas > 0 && cx.ticketCents > 0);
    assert.equal((await dono("POST", "/caixa/reabrir")).code, "CASH_ALREADY_OPEN");
    assert.equal((await rec("POST", "/caixa/fechar", { countedCents: cx.gavetaCents })).status, 200);
    assert.equal((await rec("POST", "/caixa/reabrir")).status, 403);
    const h = (await dono("GET", "/caixa")).json.historico[0];
    assert.equal((await rec("GET", `/caixa/anteriores/${h.id}`)).status, 403);
    const res = (await dono("GET", `/caixa/anteriores/${h.id}`)).json.caixa;
    assert.deepEqual([res.gavetaCents, res.itens.length], [cx.gavetaCents, cx.itens.length]);
    const de = (await dono("POST", "/caixa/reabrir")).json.caixa;
    assert.deepEqual([de.id, de.gavetaCents], [cx.id, cx.gavetaCents]);
  });

  await test("Como conheceu: lista da clínica, renomear muda quem já tem, tirar não apaga, e relatório só da gestão", async () => {
    const l = (await rec("GET", "/origens")).json.opcoes;
    const insta = l.find((o) => o.name === "Instagram");
    assert.ok(insta && l.length >= 11);
    assert.equal((await rec("POST", "/origens", { name: "Feira" })).status, 403);
    assert.equal((await dono("POST", "/origens", { name: "instagram" })).code, "OPTION_EXISTS");
    const nova = (await dono("POST", "/origens", { name: "Instagram", campanha: "Verão" })).json.opcoes.find((o) => o.campanha === "Verão");
    const pid = await paciente("Origem Teste");
    const poe = (body, quem = rec) => quem("PUT", `/origens/paciente/${pid}`, body);
    assert.equal((await poe({ optionId: "outra" })).status, 404);
    assert.equal((await poe({ optionId: nova.id }, med)).status, 403);
    assert.deepEqual((await poe({ optionId: nova.id, por: "Pessoa Fictícia" })).json.resposta, { optionId: nova.id, rotulo: "Instagram · Verão", por: "Pessoa Fictícia" });
    await dono("PUT", `/origens/${nova.id}`, { name: "Instagram", campanha: "Verão 2" });
    const ver = async () => (await rec("GET", `/origens/paciente/${pid}`)).json;
    assert.equal((await ver()).resposta.rotulo, "Instagram · Verão 2");
    assert.equal((await dono("DELETE", `/origens/${nova.id}`)).status, 200);
    const v = await ver();
    assert.equal(v.resposta.rotulo, "Instagram · Verão 2");
    assert.ok(!v.opcoes.some((o) => o.id === nova.id));
    assert.equal((await poe({ optionId: nova.id, por: "" })).status, 200, "quem já tem pode ficar com ela");
    assert.equal((await rec("GET", `/origens/relatorio?de=${hoje}&ate=${hoje}`)).status, 403);
    const rel = (await dono("GET", `/origens/relatorio?de=${hoje}&ate=${hoje}`)).json.linhas;
    assert.deepEqual(rel.find((x) => x.nome === "Instagram · Verão 2"), { nome: "Instagram · Verão 2", pacientes: 1, atendidos: 0, pagoCents: 0 });
    assert.ok(rel.some((x) => x.nome === "Não informado"));
  });

  await test("Contas a pagar e a receber: repetição, parcelas, pagamento em partes, juros, desfazer e só gestão", async () => {
    const L = "/finance/lancamentos";
    assert.equal((await rec("GET", L)).status, 403);
    assert.equal((await med("POST", L, {})).status, 403);
    assert.equal((await rec("GET", "/finance/categorias")).status, 403);
    // Categorias próprias, com subcategoria; as do sistema não saem de uso.
    const novaCat = await dono("POST", "/finance/categorias", { type: "expense", name: "Anúncios", parentId: "marketing" });
    assert.equal(novaCat.status, 201, JSON.stringify(novaCat.json));
    assert.equal((await dono("POST", "/finance/categorias", { type: "expense", name: "anúncios", parentId: "marketing" })).code, "DUPLICATE_NAME");
    assert.equal((await dono("POST", "/finance/categorias", { type: "expense", name: "X y", parentId: novaCat.json.id })).code, "INVALID_PARENT");
    assert.equal((await dono("PATCH", "/finance/categorias/estoque", { active: false })).code, "FIXED_CATEGORY");
    assert.equal((await dono("DELETE", "/finance/categorias/marketing")).code, "CATEGORY_IN_USE");

    const base = { type: "expense", description: "Conta fictícia", amountCents: 10000, vence: "2031-01-31", categoria: novaCat.json.id };
    assert.equal((await dono("POST", L, { ...base, categoria: "repasse" })).code, "INVALID_CATEGORY");
    assert.equal((await dono("POST", L, { ...base, categoria: "consulta" })).code, "INVALID_CATEGORY");
    assert.equal((await dono("POST", L, { ...base, amountCents: 0 })).code, "INVALID_AMOUNT");
    assert.equal((await dono("POST", L, { ...base, modo: "repetir", freq: "mensal", vezes: 61 })).code, "INVALID_COUNT");
    assert.equal((await dono("POST", L, { ...base, modo: "repetir", freq: "toString", vezes: 3 })).code, "INVALID_FREQUENCY");
    // Dia 31 vira 28 em fevereiro e volta ao 31 em março.
    assert.equal((await dono("POST", L, { ...base, modo: "repetir", freq: "mensal", vezes: 4 })).json.criadas, 4);
    const ver = async (q = "") => (await dono("GET", `${L}?type=expense&q=ficticia${q}`)).json.lancamentos;
    assert.deepEqual((await ver()).map((x) => x.vence), ["2031-01-31", "2031-02-28", "2031-03-31", "2031-04-30"]);
    assert.equal((await ver("&categoria=marketing")).length, 4);
    assert.equal((await ver("&categoria=aluguel")).length, 0);
    assert.equal((await ver("&de=2031-02-01&ate=2031-03-31")).length, 2);
    // Muda esta e as próximas; as anteriores ficam.
    const [, seg] = await ver();
    assert.equal((await dono("PATCH", `${L}/${seg.id}`, { amountCents: 12000, vence: "2031-02-10", abrangencia: "proximas" })).json.mudadas, 3);
    assert.deepEqual((await ver()).map((x) => [x.vence, x.amountCents]), [["2031-01-31", 10000], ["2031-02-10", 12000], ["2031-03-10", 12000], ["2031-04-10", 12000]]);

    // Parte do valor + juros: a conta fecha com o que saiu, e o resto continua em aberto.
    assert.equal((await dono("POST", `${L}/${seg.id}/pagar`, { principalCents: 12001 })).code, "INVALID_AMOUNT");
    assert.equal((await dono("POST", `${L}/${seg.id}/pagar`, { pagoEm: addDaysToDateStr(hoje, 1) })).code, "INVALID_DATE");
    const pg = (await dono("POST", `${L}/${seg.id}/pagar`, { principalCents: 5000, jurosCents: 300, descontoCents: 100, method: "pix", pagoEm: addDaysToDateStr(hoje, -2), venceResto: "2031-05-05" })).json;
    assert.deepEqual([pg.lancamento.amountCents, pg.lancamento.pagoEm, pg.resto.amountCents, pg.resto.vence], [5200, addDaysToDateStr(hoje, -2), 7000, "2031-05-05"]);
    assert.equal((await dono("POST", `${L}/${seg.id}/pagar`, {})).code, "ALREADY_PAID");
    assert.equal((await dono("DELETE", `${L}/${seg.id}`)).code, "ALREADY_PAID");
    assert.equal((await dono("PATCH", `${L}/${seg.id}`, { note: "x" })).code, "ALREADY_PAID");
    const volta = (await dono("POST", `${L}/${seg.id}/desfazer`)).json.lancamento;
    assert.deepEqual([volta.status, volta.amountCents, volta.jurosCents], ["pending", 12000, 0]);
    assert.equal((await ver()).length, 4);
    assert.equal((await dono("DELETE", `${L}/${seg.id}?abrangencia=proximas`)).json.apagadas, 3);
    assert.equal((await ver()).length, 1);

    // Parcelas somam o total exato.
    const pac = await paciente("Parcela Teste");
    await dono("POST", L, { type: "income", description: "Parceria xyzw", amountCents: 10000, vence: hoje, modo: "parcelar", vezes: 3, categoria: "avulso", pacienteId: pac, pago: true, method: "dinheiro" });
    const par = (await dono("GET", `${L}?type=income&q=xyzw`)).json;
    assert.deepEqual(par.lancamentos.map((x) => [x.amountCents, x.status]), [[3334, "paid"], [3333, "pending"], [3333, "pending"]]);
    assert.equal(par.totais.receita.abertas.cents, 6666);
    assert.equal(par.lancamentos[0].paciente, "Parcela Teste");

    // O que veio de outra tela não muda de valor aqui.
    const tx = `tx_t_${crypto.randomUUID().slice(0, 8)}`;
    db.prepare("INSERT INTO transactions (id, clinic_id, patient_id, patient_plan_id, type, category, description, amount_cents, status, due_date, created_at) VALUES (?, ?, ?, 'plano_x', 'income', 'plano', 'Plano teste', 5000, 'pending', ?, ?)").run(tx, C, pac, hoje, agora());
    assert.equal((await dono("PATCH", `${L}/${tx}`, { amountCents: 1 })).code, "ORIGIN_LOCKED");
    assert.equal((await dono("PATCH", `${L}/${tx}`, { vence: "2031-01-01" })).status, 200);
    assert.equal((await dono("DELETE", `${L}/${tx}`)).code, "ORIGIN_LOCKED");
    // Nomes das categorias chegam ao relatório do mês, inclusive os antigos.
    await dono("PATCH", "/finance/categorias/aluguel", { name: "Aluguel da sala" });
    await dono("POST", "/finance/transactions", { type: "expense", description: "Aluguel", amountCents: 100, method: "pix", status: "paid", category: "aluguel" });
    const rel = (await dono("GET", `/reports/month?month=${hoje.slice(0, 7)}`)).json;
    assert.ok(rel.byExpense.some((x) => x.name === "Aluguel da sala"), JSON.stringify(rel.byExpense));
  });

  await test("Listas da clínica: categorias com subcategoria, marcas e etiquetas; renomear muda em todos", async () => {
    const L = "/cadastros";
    assert.equal((await rec("GET", `${L}/etiqueta`)).status, 200);
    assert.equal((await rec("POST", `${L}/etiqueta`, { name: "Teste" })).status, 403);
    assert.equal((await rec("PATCH", `${L}/etiqueta/x`, {})).status, 403);
    assert.equal((await dono("GET", `${L}/toString`)).status, 404);
    // O que os serviços já usavam entra na lista sozinho.
    const cats = (await dono("GET", `${L}/categoria`)).json.itens;
    const facial = cats.find((c) => c.name === "Facial");
    assert.ok(facial.usos > 0);
    const r = await dono("POST", `${L}/categoria`, { name: "Peeling teste", parentId: facial.id });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    const sub = r.json.itens.find((c) => c.name === "Peeling teste");
    assert.equal(sub.mae, "Facial");
    assert.equal((await dono("POST", `${L}/categoria`, { name: "peeling TESTE" })).code, "DUPLICATE_NAME");
    assert.equal((await dono("POST", `${L}/categoria`, { name: "Neta", parentId: sub.id })).code, "INVALID_PARENT");
    assert.equal((await dono("DELETE", `${L}/categoria/${facial.id}`)).code, "IN_USE");

    const p = (await dono("POST", "/estoque/produtos", { name: "Creme fictício", brand: "Marca Um", categoria: "Peeling teste", unit: "un", packSize: 1, precoVenda: 5000 })).json;
    const marca = (await dono("GET", `${L}/marca`)).json.itens.find((m) => m.name === "Marca Um");
    assert.equal(marca.usos, 1);
    await dono("PATCH", `${L}/marca/${marca.id}`, { name: "Marca Nova" });
    await dono("PATCH", `${L}/categoria/${sub.id}`, { name: "Peeling novo", active: false });
    assert.deepEqual({ ...db.prepare("SELECT brand, category FROM stock_products WHERE id = ?").get(p.id) }, { brand: "Marca Nova", category: "Peeling novo" });

    const pid = await paciente("Etiqueta Teste", { tags: ["Noiva 2031"] });
    const tag = (await rec("GET", `${L}/etiqueta`)).json.itens.find((t) => t.name === "Noiva 2031");
    assert.equal((await dono("PATCH", `${L}/etiqueta/${tag.id}`, { name: "Noivas, sim" })).code, "INVALID_NAME");
    const t2 = (await dono("PATCH", `${L}/etiqueta/${tag.id}`, { name: "Noivas", cor: "lilas" })).json.itens.find((t) => t.id === tag.id);
    assert.deepEqual([t2.name, t2.cor, t2.usos], ["Noivas", "lilas", 1]);
    assert.deepEqual(JSON.parse(db.prepare("SELECT tags_json FROM patients WHERE id = ?").get(pid).tags_json), ["Noivas"]);
    assert.equal((await dono("DELETE", `${L}/etiqueta/${tag.id}`)).code, "IN_USE");
  });

  await test("Orçamento vira venda com o sinal já pago, e desfazer volta tudo ao orçamento", async () => {
    if (!(await rec("GET", "/caixa")).json.caixa) assert.equal((await rec("POST", "/caixa/abrir", { openingCents: 0 })).status, 201);
    const pid = await paciente("Orça Teste");
    const novo = async () => (await dono("POST", `/patients/${pid}/proposals`, { title: "Cuidado fictício", items: [{ name: servico.name, qty: 2, unitCents: 20000 }, { name: "Item livre", qty: 1, unitCents: 10000 }], discountCents: 5000, depositCents: 9000 })).json.proposal;
    const o = await novo();
    await dono("PATCH", `/proposals/${o.id}`, { status: "accepted" });
    const sinal = db.prepare("SELECT * FROM transactions WHERE proposal_id = ?").get(o.id);
    assert.equal(sinal.amount_cents, 9000);
    await dono("POST", `/finance/lancamentos/${sinal.id}/pagar`, { principalCents: 9000, method: "pix" });
    const antes = (await rec("GET", `/caixa/orcamentos/${o.id}`)).json;
    assert.deepEqual([antes.totalCents, antes.jaPagoCents, antes.itens.length], [45000, 9000, 2]);
    assert.equal((await med("GET", `/caixa/orcamentos/${o.id}`)).status, 403);
    assert.equal((await rec("POST", `/caixa/orcamentos/${o.id}/vender`, { pagamentos: [{ method: "pix", amountCents: 45000 }] })).code, "PAYMENT_MISMATCH");
    const v = await rec("POST", `/caixa/orcamentos/${o.id}/vender`, { pagamentos: [{ method: "pix", amountCents: 16000 }], emAberto: true });
    assert.equal(v.status, 201, JSON.stringify(v.json));
    assert.equal(v.json.venda.faltaCents, 20000);
    const d = (await rec("GET", `/caixa/vendas/${v.json.venda.id}`)).json;
    const venda = d.venda || d;
    assert.deepEqual([venda.totalCents, venda.recebidoCents, venda.itens.map((i) => i.netCents)], [45000, 25000, [36000, 9000]]);
    assert.equal((await rec("POST", `/caixa/orcamentos/${o.id}/vender`, { pagamentos: [] })).code, "ALREADY_SOLD");
    assert.equal((await dono("PATCH", `/proposals/${o.id}`, { status: "declined" })).code, "ALREADY_SOLD");
    assert.equal((await rec("POST", `/caixa/vendas/${v.json.venda.id}/desfazer`, {})).status, 200);
    const volta = db.prepare("SELECT status, sale_id FROM transactions WHERE id = ?").get(sinal.id);
    assert.deepEqual({ ...volta }, { status: "paid", sale_id: null });
    assert.equal(db.prepare("SELECT sale_id FROM proposals WHERE id = ?").get(o.id).sale_id, null);
    // Sem sinal pago: a cobrança em aberto dá lugar à venda e volta quando se desfaz.
    const o2 = await novo();
    await dono("PATCH", `/proposals/${o2.id}`, { status: "accepted" });
    const v2 = await rec("POST", `/caixa/orcamentos/${o2.id}/vender`, { pagamentos: [{ method: "dinheiro", amountCents: 45000 }] });
    assert.equal(v2.json.venda.faltaCents, 0);
    const cobranca = () => db.prepare("SELECT status FROM transactions WHERE proposal_id = ?").get(o2.id).status;
    assert.equal(cobranca(), "cancelled");
    await rec("POST", `/caixa/vendas/${v2.json.venda.id}/desfazer`, {});
    assert.equal(cobranca(), "pending");
  });

  await test("Relatórios e painéis: números, listas que os formam, filtros e só gestão", async () => {
    const R = "/relatorios";
    const p = "de=2032-03-01&ate=2032-03-31";
    for (const u of ["vendas", "clientes", "agenda", "demonstrativo", "comparar", "estoque", "pacotes", "retornos", "orcamentos", "relacionamento", "auditoria", "painel", "painel/lista", "opcoes"]) {
      assert.equal((await rec("GET", `${R}/${u}?${p}`)).status, 403, u);
      assert.equal((await med("GET", `${R}/${u}?${p}`)).status, 403, u);
    }
    assert.equal((await dono("GET", `${R}/vendas?de=2032-03-31&ate=2032-03-01`)).code, "INVALID_RANGE");
    const pid = await paciente("Relata Teste");
    // Um mês só de dados fictícios: venda com produto e serviço, desconto, parte em aberto e horários em cada situação.
    const em = "2032-03-10T15:00:00.000Z";
    db.prepare("INSERT INTO sales (id, clinic_id, patient_id, gross_cents, discount_cents, total_cents, created_by, created_at) VALUES ('ven_rel', ?, ?, 40000, 4000, 36000, 'Teste', ?)").run(C, pid, em);
    db.prepare("INSERT INTO sale_items (id, sale_id, kind, ref_id, name, qty, unit_cents, net_cents, professional_id) VALUES ('vei_rel1', 'ven_rel', 'servico', ?, ?, 1, 30000, 27000, ?), ('vei_rel2', 'ven_rel', 'produto', 'prd_x', 'Creme', 2, 5000, 9000, NULL)").run(servico.id, servico.name, prof);
    const tx = db.prepare("INSERT INTO transactions (id, clinic_id, patient_id, sale_id, type, category, description, amount_cents, method, status, due_date, paid_at, created_at) VALUES (?, ?, ?, ?, ?, ?, 'Teste', ?, 'pix', ?, ?, ?, ?)");
    tx.run("tx_rel1", C, pid, "ven_rel", "income", "venda", 26000, "paid", "2032-03-10", em, em);
    tx.run("tx_rel2", C, pid, "ven_rel", "income", "venda", 10000, "pending", "2032-03-30", null, em);
    tx.run("tx_rel3", C, null, null, "expense", "marketing", 6000, "paid", "2032-02-28", "2032-03-05T12:00:00.000Z", em);
    const quando = (d) => new Date(`2032-03-${d}T10:00:00-03:00`);
    atendimento(pid, { status: "completed", quando: quando(11), preco: 20000 });
    atendimento(pid, { status: "no_show", quando: quando(12), preco: 20000 });
    atendimento(pid, { status: "cancelled", quando: quando(13), preco: 20000 });
    atendimento(pid, { status: "scheduled", quando: quando(14), preco: 15000 });

    const val = (r, id) => r.cartoes.find((c) => c.id === id).valor;
    const v = (await dono("GET", `${R}/vendas?${p}`)).json;
    assert.deepEqual(["bruto", "desconto", "total", "recebido", "aberto"].map((k) => val(v, k)), [40000, 4000, 36000, 26000, 10000]);
    assert.equal((await dono("GET", `${R}/vendas?${p}&situacao=paga`)).json.tabelas[4].linhas.length, 0);
    assert.equal((await dono("GET", `${R}/vendas?${p}&situacao=parcial&forma=pix&profissional=${prof}`)).json.tabelas[4].linhas.length, 1);
    const cl = (await dono("GET", `${R}/clientes?${p}`)).json;
    assert.deepEqual([val(cl, "clientes"), cl.tabelas[0].linhas[0].paciente], [1, pid]);

    const a = (await dono("GET", `${R}/agenda?${p}`)).json;
    assert.deepEqual(["marcados", "feitos", "faltas", "cancelados", "previsto"].map((k) => val(a, k)), [4, 1, 1, 1, 35000]);
    assert.equal(a.tabelas[0].linhas.reduce((n, l) => n + l.c[2], 0), 100);

    // Demonstrativo: a despesa vencida em fevereiro e paga em março muda de mês conforme a escolha.
    const linha = async (por) => (await dono("GET", `${R}/demonstrativo?mes=2032-03&meses=3&por=${por}`)).json.tabelas[0].linhas.find((l) => l.c[0] === "Marketing").c.slice(1, 4);
    assert.deepEqual(await linha("pagamento"), [0, 0, 6000]);
    assert.deepEqual(await linha("vencimento"), [0, 6000, 0]);
    assert.equal((await dono("GET", `${R}/demonstrativo?mes=2032-03&meses=5`)).code, "INVALID_RANGE");

    const c = (await dono("GET", `${R}/comparar?${p}&de2=2031-03-01&ate2=2031-03-31`)).json;
    assert.deepEqual(c.tabelas[0].linhas.find((l) => l.c[0] === "Vendido").c, ["Vendido", 36000, 0, null]);

    const pn = (await dono("GET", `${R}/painel?${p}`)).json;
    assert.deepEqual(pn.periodoAntes, { de: "2032-02-01", ate: "2032-02-29" });
    assert.deepEqual(pn.periodoAno, { de: "2031-03-01", ate: "2031-03-31" });
    assert.deepEqual([pn.atual.agendados, pn.atual.atendidos, pn.atual.vendido, pn.atual.recebido, pn.atual.despesas, pn.atual.resultado], [2, 1, 36000, 26000, 6000, 20000]);
    assert.equal(pn.dias.length, 31);
    assert.equal(pn.dias.find((d) => d.dia === "2032-03-10").vendido, 36000);
    // Cada número abre a lista que o forma, com a mesma soma.
    const total = async (q) => (await dono("GET", `${R}/painel/lista?${p}&qual=${encodeURIComponent(q)}`)).json.tabelas[0];
    assert.equal((await total("agendados")).linhas.length, 2);
    assert.equal((await total("vendas")).total[4], 36000);
    assert.equal((await total("recebido")).total[4], 26000);
    assert.equal((await total("categoria:marketing")).total[4], 6000);
    assert.equal((await total("receber")).total[4], 10000);
    assert.equal((await total("item:produto:prd_x")).linhas.length, 1);
    assert.equal((await dono("GET", `${R}/painel/lista?${p}&qual=constructor`)).code, "INVALID_LIST");

    // Na ficha, a recepção vê as compras, sem custo nem lucro; quem só atende não vê.
    const h = await rec("GET", `${R}/paciente/${pid}`);
    assert.deepEqual([h.json.compras, h.json.totalCents, h.json.abertoCents], [1, 36000, 10000]);
    assert.ok(!/custo|lucro|comissao/.test(JSON.stringify(h.json)));
    assert.equal((await med("GET", `${R}/paciente/${pid}`)).status, 403);
    for (const u of ["estoque", "pacotes", "retornos?dias=90", `orcamentos?${p}`, `relacionamento?${p}&mes=03`]) assert.equal((await dono("GET", `${R}/${u}`)).status, 200, u);
    assert.ok((await dono("GET", `${R}/estoque?marca=${encodeURIComponent("Marca Nova")}&situacao=sem`)).json.tabelas[0].linhas.some((l) => l.c[0] === "Creme fictício"));
  });

  await test("Auditoria: mostra quem mudou, o antes e o depois, sem guardar dado sensível", async () => {
    const pid = await paciente("Audita Teste");
    const ap = atendimento(pid, { status: "scheduled", quando: new Date("2033-05-10T10:00:00-03:00"), preco: 20000 });
    { const r = await rec("PATCH", `/appointments/${ap}`, { date: "2033-05-11", time: "11:00" }); assert.equal(r.status, 200, JSON.stringify(r.json)); }
    assert.equal((await rec("PATCH", `/patients/${pid}`, { name: "Audita Mudou", cpf: "123.456.789-09" })).status, 200);
    const ver = async (q) => (await dono("GET", `/relatorios/auditoria?de=${hoje}&ate=${hoje}&q=audita${q}`)).json.tabelas[0].linhas.map((l) => l.c);
    const ag = (await ver("&area=agenda")).find((l) => l[3] === "Mudou");
    assert.match(ag[5], /Horário: 10\/05\/2033 10:00/);
    assert.match(ag[6], /Horário: 11\/05\/2033 11:00/);
    assert.notEqual(ag[1], "Sistema (automático)");
    const fi = (await ver("&area=ficha")).find((l) => l[3] === "Mudou");
    assert.match(fi[6], /Nome: Audita Mudou.*Também mudou:.*CPF/);
    assert.ok(!JSON.stringify(db.prepare("SELECT diff_json FROM change_log WHERE patient_id = ?").all(pid)).includes("789"));
    assert.equal((await ver("&area=agenda&excluidos=1")).length, 0);
    assert.equal((await rec("POST", `/appointments/${ap}/status`, { status: "cancelled" })).status, 200);
    assert.equal((await ver("&area=agenda&excluidos=1")).length, 1);
    // Paciente apagado de verdade: o histórico perde o nome e o telefone.
    const some = await paciente("Some Teste");
    await dono("PATCH", `/patients/${some}`, { name: "Some Mudou" });
    await dono("DELETE", `/patients/${some}`);
    assert.ok(!/Some|1190000/.test(JSON.stringify(db.prepare("SELECT * FROM change_log WHERE patient_id = ?").all(some))));
  });

  await test("Compras: nota com vários itens, custo rateado, parcelas, repetida, preços e cancelamento", async () => {
    const { normalizarCnpj } = await import("../server/documentos-br.mjs");
    const { dividir } = await import("../server/compras.mjs");
    assert.equal(normalizarCnpj("11.222.333/0001-81"), "11222333000181");
    assert.equal(normalizarCnpj("12.ABC.345/01DE-35"), "12ABC34501DE35");
    assert.equal(normalizarCnpj("11222333000182"), null);
    assert.deepEqual(dividir(100, [1, 1, 1]), [34, 33, 33]);
    assert.deepEqual(dividir(10, [0, 0]), [5, 5]);
    assert.equal((await dono("POST", "/estoque/fornecedores", { name: "Doc ruim", doc: "123" })).code, "INVALID_DOC");
    const fornecedorId = (await dono("POST", "/estoque/fornecedores", { name: "Fornecedor Compra", doc: "11.222.333/0001-81", razao: "Compra Ltda", endereco: { cep: "00000-000", rua: "Rua Teste", uf: "sp" } })).json.id;
    assert.equal((await dono("POST", "/estoque/fornecedores", { name: "Outro", doc: "11222333000181" })).code, "SUPPLIER_EXISTS");
    const creme = (await dono("POST", "/estoque/produtos", { name: "Creme Compra", unit: "un", packSize: 1, precoVenda: 5000, codigo: "7890000000017" })).json.id;
    const toxina = (await dono("POST", "/estoque/produtos", { name: "Toxina Compra", tipo: "toxina", unit: "U", packName: "frasco", packSize: 100 })).json.id;
    const compra = {
      fornecedorId, nota: "555", serie: "1", chave: "3".repeat(44), freteCents: 1000, impostoCents: 500, descontoCents: 300,
      itens: [{ produtoId: creme, embalagens: 10, valorCents: 20000, codigo: "C-1", fator: 10 }, { produtoId: toxina, embalagens: 2, valorCents: 100000, lote: "TX1", validade: "2099-01" }],
      pagamento: { method: "pix", parcelas: [{ vence: addDaysToDateStr(hoje, 30), valorCents: 60600 }, { vence: addDaysToDateStr(hoje, 60), valorCents: 60600 }] },
    };
    assert.equal((await rec("POST", "/estoque/compras", compra)).status, 403);
    assert.equal((await rec("GET", "/estoque/compras")).status, 403);
    assert.equal((await dono("POST", "/estoque/compras", { ...compra, itens: [] })).code, "NO_ITEMS");
    assert.equal((await dono("POST", "/estoque/compras", { ...compra, descontoCents: 0 })).code, "INSTALLMENTS_MISMATCH");
    assert.equal((await dono("POST", "/estoque/compras", { ...compra, emitidaEm: addDaysToDateStr(hoje, 1) })).code, "INVALID_DATE");
    const r = await dono("POST", "/estoque/compras", compra);
    assert.equal(r.status, 201, JSON.stringify(r.json));
    const c = r.json.compra;
    assert.equal(c.totalCents, 121200);
    assert.deepEqual(c.linhas.map((l) => l.custoCents), [20200, 101000]);
    assert.equal(c.abertoCents, 121200);
    assert.deepEqual(r.json.precos, [{ produtoId: creme, name: "Creme Compra", custoAntes: 0, custo: 2020, preco: 5000 }]);
    const prod = async (id) => (await dono("GET", "/estoque")).json.produtos.find((p) => p.id === id);
    assert.deepEqual([(await prod(creme)).saldo, (await prod(toxina)).saldo, (await prod(toxina)).custoUn], [10, 200, 505]);
    assert.equal((await rec("GET", "/estoque")).json.produtos.find((p) => p.id === creme).custoUn, undefined);
    assert.equal((await dono("POST", "/estoque/compras", compra)).code, "DUPLICATE_INVOICE");
    // A próxima nota do mesmo fornecedor já vem reconhecida, pelo código dele ou pelo código de barras.
    const conf = (await dono("POST", "/estoque/compras/conferir", { doc: "11222333000181", chave: "3".repeat(44), itens: [{ codigo: "C-1" }, { ean: "7890000000017" }, { codigo: "nunca visto" }] })).json;
    assert.deepEqual([conf.fornecedorId, conf.repetida, conf.itens], [fornecedorId, c.n, [{ produtoId: creme, fator: 10 }, { produtoId: creme, fator: 1 }, null]]);
    // Entrada de compra não se desfaz sozinha; a conta não muda de valor pelo Financeiro.
    const mov = (await dono("GET", `/estoque/movimentos?produtoId=${creme}`)).json.movimentos[0];
    assert.equal(mov.podeDesfazer, false);
    assert.equal((await dono("POST", `/estoque/movimentos/${mov.id}/desfazer`)).code, "PURCHASE_MOVE");
    const conta = c.parcelas[0].id;
    assert.equal((await dono("PATCH", `/finance/lancamentos/${conta}`, { amountCents: 1 })).code, "ORIGIN_LOCKED");
    assert.equal((await dono("POST", `/finance/lancamentos/${conta}/pagar`, { principalCents: 10000, method: "pix" })).status, 200);
    const depois = (await dono("GET", `/estoque/compras/${c.id}`)).json.compra;
    assert.equal(depois.parcelas.length, 3);
    assert.equal(depois.abertoCents, 111200);
    // Preços revistos.
    assert.equal((await dono("PUT", "/estoque/precos", { acrescimo: 150, precos: [{ produtoId: toxina, precoCents: 10 }] })).code, "NOT_SELLABLE");
    assert.equal((await dono("PUT", "/estoque/precos", { acrescimo: 150, precos: [{ produtoId: creme, precoCents: 5050 }] })).json.acrescimo, 150);
    assert.equal((await prod(creme)).precoVenda, 5050);
    // Cancelar.
    const lote = (await prod(creme)).lotes[0].id;
    const saida = await dono("POST", "/estoque/saidas", { loteId: lote, kind: "uso", qty: 1 });
    assert.equal(saida.status, 201);
    assert.equal((await dono("POST", `/estoque/compras/${c.id}/cancelar`)).code, "LOT_IN_USE");
    await dono("POST", `/estoque/movimentos/${(await dono("GET", `/estoque/movimentos?loteId=${lote}`)).json.movimentos[0].id}/desfazer`);
    assert.equal((await dono("POST", `/estoque/compras/${c.id}/cancelar`)).code, "HAS_PAYMENTS");
    assert.equal((await dono("POST", `/estoque/compras/${c.id}/cancelar`, { cancelarPagas: true })).status, 200);
    assert.equal((await dono("POST", `/estoque/compras/${c.id}/cancelar`)).code, "ALREADY_CANCELLED");
    assert.deepEqual([(await prod(creme)).saldo, (await prod(creme)).custoUn], [0, 0]);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE purchase_id = ? AND status != 'cancelled'").get(c.id).n, 0);
    // Cancelada, a mesma nota pode ser lançada de novo, agora já paga.
    const r2 = await dono("POST", "/estoque/compras", { ...compra, pagamento: { method: "pix", pago: true } });
    assert.equal(r2.status, 201);
    assert.equal(r2.json.compra.parcelas[0].pagaEm, hoje);
    const lista = (await dono("GET", `/estoque/compras?fornecedor=${fornecedorId}`)).json;
    assert.deepEqual([lista.compras.length, lista.totalCents, lista.abertoCents], [2, 121200, 0]);
    const aud = (await dono("GET", `/relatorios/auditoria?de=${hoje}&ate=${hoje}&area=compra`)).json;
    assert.ok(aud.tabelas[0].linhas.length >= 3);
  });

  await test("Configurações: empresa com endereço por campos, só a gestão, e o texto sai certo no site", async () => {
    for (const quem of [rec, med]) assert.equal((await quem("GET", "/configuracoes")).status, 403);
    const { empresa } = (await dono("GET", "/configuracoes")).json;
    assert.ok(empresa.enderecoAntigo, "o endereço antigo aparece para separar");
    const base = { ...empresa, razaoSocial: "Clínica Teste Ltda", cnpj: "11.222.333/0001-81", responsavelNome: "Responsável Fictícia", responsavelRegistro: "CRBM 0000", responsavelCpf: "390.533.447-05", inscricaoMunicipal: "INSC-INTERNA-9", endereco: { cep: "01000-000", rua: "Rua das Flores", numero: "10", complemento: "Sala 2", bairro: "Centro", cidade: "São Paulo", uf: "SP" } };
    for (const [troca, code] of [[{ cnpj: "11.222.333/0001-80" }, "INVALID_CNPJ"], [{ responsavelCpf: "111.111.111-11" }, "INVALID_CPF"], [{ email: "x" }, "INVALID_EMAIL"], [{ nome: "" }, "INVALID_NAME"], [{ endereco: { ...base.endereco, cep: "123" } }, "INVALID_CEP"]]) assert.equal((await dono("PUT", "/configuracoes/empresa", { ...base, ...troca })).code, code);
    const ok = await dono("PUT", "/configuracoes/empresa", base);
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.equal(ok.json.empresa.endereco.bairro, "Centro");
    assert.equal(ok.json.empresa.enderecoAntigo, "");
    const slug = db.prepare("SELECT slug FROM clinics WHERE id = ?").get(C).slug;
    const site = await (await fetch(`${BASE}/api/public/clinic/dra-helena-vilar`)).json();
    assert.equal(site.clinic.address, "Rua das Flores, 10 · Sala 2 · Centro · CEP 01000-000");
    const texto = JSON.stringify(site);
    // Razão social, CNPJ e responsável técnico identificam a empresa nas páginas legais. O resto do cadastro fica dentro.
    assert.deepEqual(site.clinic.empresa, { razaoSocial: "Clínica Teste Ltda", cnpj: "11222333000181", responsavel: "Responsável Fictícia", registro: "CRBM 0000" });
    assert.ok(!texto.includes("39053344705") && !texto.includes("390.533.447-05") && !texto.includes("INSC-INTERNA-9"), "dado interno não vai para o site");
    // Trocar o texto pela tela do site: os campos separados deixam de valer.
    await dono("PATCH", "/studio/clinic", { address: base.nome });
    assert.equal((await dono("GET", "/configuracoes")).json.empresa.enderecoAntigo, base.nome);
  });

  await test("Expediente: vários períodos por dia, férias, folga, data especial e quem ficou fora", async () => {
    const guardado = db.prepare("SELECT opening_hours_json AS h FROM clinics WHERE id = ?").get(C).h;
    const propria = db.prepare("SELECT schedule_json AS h FROM professionals WHERE id = ?").get(prof).h;
    const horas = async (dia) => (await rec("GET", `/appointments/livres?date=${dia}&professionalId=${prof}&durationMin=30`)).json.horarios;
    let dia = addDaysToDateStr(hoje, 60);
    while (new Date(`${dia}T12:00:00Z`).getUTCDay() !== 2) dia = addDaysToDateStr(dia, 1);
    const p = (...l) => l.map(([start, end]) => ({ start, end }));
    const semana = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, d ? p(["08:00", "12:00"], ["13:00", "16:00"], ["17:00", "19:00"]) : []]));
    assert.equal((await rec("PUT", "/configuracoes/expediente", { semana })).status, 403);
    assert.equal((await dono("PUT", "/configuracoes/expediente", { semana: { ...semana, 1: p(["08:00", "12:00"], ["11:00", "15:00"]) } })).code, "INVALID_PERIODS");
    assert.equal((await dono("PUT", "/configuracoes/expediente", { semana: {} })).code, "INVALID_PERIODS");
    assert.equal((await dono("PUT", "/configuracoes/expediente", { semana })).status, 200);
    assert.equal((await dono("PUT", "/configuracoes/expediente", { professionalId: prof, semana: null })).status, 200);
    const h = await horas(dia);
    assert.ok(h.includes("15:30") && h.includes("17:00") && !h.includes("12:00") && !h.includes("16:00") && !h.includes("16:30"), h.join());
    assert.deepEqual((await rec("GET", `/appointments?date=${dia}`)).json.expediente[dia][prof].pausas, [[720, 780], [960, 1020]]);
    // Outra tela que salva o horário no formato antigo não perde o segundo intervalo.
    await dono("PATCH", "/studio/clinic", { openingHours: JSON.parse(db.prepare("SELECT opening_hours_json AS h FROM clinics WHERE id = ?").get(C).h) });
    assert.ok(!(await horas(dia)).includes("16:00"));

    const marcado = await rec("POST", "/appointments", { professionalId: prof, date: dia, time: "10:00", durationMin: 30, serviceId: servico.id, patientName: "Fora Fictícia", patientPhone: "11900006601" });
    assert.equal(marcado.status, 201);
    const ferias = await dono("POST", "/configuracoes/excecoes", { tipo: "ferias", de: addDaysToDateStr(dia, -2), ate: addDaysToDateStr(dia, 9), professionalId: prof });
    assert.equal(ferias.status, 201, JSON.stringify(ferias.json));
    assert.ok(ferias.json.marcados.lista.some((m) => m.id === marcado.json.appointment.id), "avisa quem já estava marcado");
    assert.deepEqual(await horas(dia), []);
    const simular = await rec("POST", "/appointments/serie", { simular: true, professionalId: prof, serviceId: servico.id, durationMin: 30, ocorrencias: [{ date: dia, time: "14:00" }] });
    assert.match(simular.json.datas[0].aviso, /férias/);
    // A da pessoa ganha da que é de todos; a mais curta ganha da mais longa.
    const especial = await dono("POST", "/configuracoes/excecoes", { tipo: "especial", de: dia, periodos: p(["09:00", "11:00"], ["14:00", "15:00"]), professionalId: prof });
    await dono("POST", "/configuracoes/excecoes", { tipo: "feriado", de: dia, titulo: "Feriado" });
    assert.deepEqual((await horas(dia)).filter((x) => x >= "14"), ["14:00", "14:30"]);
    const outro = db.prepare("SELECT id FROM professionals WHERE clinic_id = ? AND active = 1 AND id != ?").get(C, prof).id;
    assert.deepEqual((await rec("GET", `/appointments/livres?date=${dia}&professionalId=${outro}&durationMin=30`)).json.horarios, []);
    assert.equal((await dono("POST", "/configuracoes/excecoes", { tipo: "especial", de: dia, periodos: [] })).code, "INVALID_PERIODS");
    assert.equal((await dono("POST", "/configuracoes/excecoes", { tipo: "folga", de: dia, ate: hoje })).code, "INVALID_DATE");
    for (const e of especial.json.excecoes) await dono("DELETE", `/configuracoes/excecoes/${e.id}`);
    const resto = (await dono("GET", "/configuracoes")).json.excecoes;
    for (const e of resto) assert.equal((await dono("DELETE", `/configuracoes/excecoes/${e.id}`)).status, 200);

    // Horário próprio e volta a seguir a clínica.
    await dono("PUT", "/configuracoes/expediente", { professionalId: prof, semana: { 2: p(["10:00", "11:00"]) } });
    assert.deepEqual(await horas(addDaysToDateStr(dia, 7)), ["10:00", "10:30"]);
    await dono("PUT", "/configuracoes/expediente", { professionalId: prof, semana: null });
    assert.ok((await horas(addDaysToDateStr(dia, 7))).length > 5);
    db.prepare("UPDATE clinics SET opening_hours_json = ? WHERE id = ?").run(guardado, C);
    db.prepare("UPDATE professionals SET schedule_json = ? WHERE id = ?").run(propria, prof);
  });

  await test("Site: antecedência, link desligado, sem cancelar e horário liberado quando o sinal não vem", async () => {
    const slug = db.prepare("SELECT slug FROM clinics WHERE id = ?").get(C).slug;
    db.prepare("UPDATE clinics SET deposit_required = 1 WHERE id = ?").run(C);
    const s = db.prepare("SELECT id FROM services WHERE clinic_id = ? AND active = 1 AND featured = 1 AND deposit_cents > 0 LIMIT 1").get(C);
    const pub = async (url, body) => {
      const r = await fetch(`${BASE}/api/public${url}`, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
      return { status: r.status, json: await r.json() };
    };
    const livres = async (extra = "") => (await pub(`/clinic/dra-helena-vilar/slots?date=${hoje}&days=14&serviceId=${s.id}${extra}`)).json.slots;
    const marcar = async (fone, slot) => pub(`/clinic/dra-helena-vilar/book`, { serviceId: s.id, startsAt: slot.startsAt, professionalId: slot.professionalIds[0], patient: { name: "Site Fictícia", phone: fone } });

    assert.equal((await dono("PUT", "/configuracoes/online", { antecedenciaMin: 7 })).code, "INVALID_NOTICE");
    assert.equal((await dono("PUT", "/configuracoes/online", { aviso: "x".repeat(201) })).code, "NOTICE_TOO_LONG");
    const cedo = (await livres())[0];
    await dono("PUT", "/configuracoes/online", { antecedenciaMin: 4320, aviso: "Chegue 10 minutos antes." });
    assert.ok((await livres()).every((x) => Date.parse(x.startsAt) >= Date.now() + 4319 * 60_000));
    if (Date.parse(cedo.startsAt) < Date.now() + 70 * 3_600_000) assert.equal((await marcar("11900006611", cedo)).status, 409, "não dá para furar a antecedência");
    assert.equal((await pub(`/clinic/dra-helena-vilar`)).json.clinic.online.aviso, "Chegue 10 minutos antes.");

    const longe = (await livres()).slice(-6);
    const antigo = await marcar("11900006612", longe[0]);
    assert.equal(antigo.status, 201, JSON.stringify(antigo.json));
    await dono("PUT", "/configuracoes/online", { sinalHoras: 2, cancelar: false });
    const novo = await marcar("11900006613", longe[2]);
    const avisou = await marcar("11900006614", longe[4]);
    const token = novo.json.appointment.confirmToken;
    assert.ok(novo.json.appointment.sinalAte, "a pessoa vê o prazo");
    assert.equal((await pub(`/confirm/${token}`)).json.clinic.podeCancelar, false);
    assert.equal((await pub(`/confirm/${token}`, { action: "cancel" })).json.code, "CANCEL_OFF");
    await pub(`/confirm/${avisou.json.appointment.confirmToken}`, { action: "declare_pix" });
    const { soltarSemSinal } = await import("../server/configuracoes.mjs");
    assert.deepEqual(soltarSemSinal(db), [], "no prazo, ninguém perde o horário");
    const depois = Date.now() + 3 * 3_600_000;
    assert.deepEqual(soltarSemSinal(db, { agora: depois }), [novo.json.appointment.id], "quem marcou antes da regra e quem avisou que pagou ficam");
    const st = (id) => db.prepare("SELECT status FROM appointments WHERE id = ?").get(id).status;
    assert.equal(st(novo.json.appointment.id), "cancelled");
    assert.equal(db.prepare("SELECT status FROM transactions WHERE appointment_id = ?").get(novo.json.appointment.id).status, "cancelled");
    // A equipe reabriu: não cai de novo.
    await rec("POST", `/appointments/${novo.json.appointment.id}/status`, { status: "confirmed" });
    assert.deepEqual(soltarSemSinal(db, { agora: depois }), []);
    assert.equal(st(novo.json.appointment.id), "confirmed");

    const r = await dono("PUT", "/configuracoes/online", { ativo: false });
    assert.ok(r.json.site.site >= 3);
    assert.deepEqual(await livres(), []);
    assert.equal((await marcar("11900006615", longe[5])).json.code, "ONLINE_OFF");
    assert.ok((await livres(`&token=${token}`)).length, "quem já tem horário ainda remarca");
    await dono("PUT", "/configuracoes/online", { ativo: true, cancelar: true, sinalHoras: 0, antecedenciaMin: 15, aviso: "" });
  });

  await test("Preferências: telefone opcional, cadastro parecido e aparelhos conectados", async () => {
    assert.equal((await rec("POST", "/patients", { name: "Sem Fone Um" })).code, "INVALID_PHONE");
    await dono("PUT", "/configuracoes/preferencias", { telefoneObrigatorio: false, agendaVisao: "week", esconderCaixa: true });
    assert.deepEqual((await rec("GET", "/context")).json.clinic.preferencias, { agendaVisao: "week", telefoneObrigatorio: false, avisoParecido: true, esconderCaixa: true });
    for (const nome of ["Sem Fone Um", "Sem Fone Dois"]) assert.equal((await rec("POST", "/patients", { name: nome })).status, 201, "dois sem telefone não são a mesma pessoa");
    assert.equal((await rec("POST", "/patients", { name: "Fone Torto", phone: "123" })).code, "INVALID_PHONE");
    const parecidos = async (q) => (await rec("GET", `/configuracoes/parecidos?${new URLSearchParams(q)}`)).json.parecidos.map((x) => x.motivo);
    await paciente("Beatriz Helena Parecida", { phone: "11955550101" });
    assert.deepEqual(await parecidos({ nome: "beatriz parecida" }), ["nome parecido"]);
    assert.deepEqual(await parecidos({ nome: "Outra Pessoa", telefone: "(11) 95555-0101" }), ["mesmo telefone"]);
    assert.deepEqual(await parecidos({ nome: "Beatriz" }), []);
    await dono("PUT", "/configuracoes/preferencias", { avisoParecido: false });
    assert.deepEqual(await parecidos({ nome: "beatriz parecida" }), []);
    await dono("PUT", "/configuracoes/preferencias", { telefoneObrigatorio: true, avisoParecido: true, agendaVisao: "", esconderCaixa: false });

    const cookies = [];
    for (let i = 0; i < 2; i += 1) {
      const r = await fetch(`${BASE}/api/auth/demo-login`, { method: "POST", headers: { "Content-Type": "application/json", "User-Agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/140.0" }, body: JSON.stringify({ as: "recepcao" }) });
      cookies.push(r.headers.get("set-cookie").split(";")[0]);
    }
    const auth = async (i, method, url) => {
      const r = await fetch(`${BASE}/api/auth${url}`, { method, headers: { Cookie: cookies[i] } });
      return { status: r.status, json: await r.json() };
    };
    const lista = (await auth(0, "GET", "/sessions")).json.sessions;
    const este = lista.find((x) => x.este);
    const outra = (await auth(1, "GET", "/sessions")).json.sessions.find((x) => x.este);
    assert.equal(este.nome, "Chrome no Windows");
    assert.ok(!JSON.stringify(lista).includes("token"));
    assert.equal((await auth(0, "DELETE", `/sessions/${este.id}`)).status, 400);
    const doDono = db.prepare("SELECT s.id FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.id != (SELECT user_id FROM sessions WHERE id = ?) LIMIT 1").get(este.id).id;
    assert.equal((await auth(0, "DELETE", `/sessions/${doDono}`)).status, 404, "aparelho de outra pessoa não se encerra");
    assert.equal((await auth(0, "DELETE", `/sessions/${outra.id}`)).status, 200);
    assert.equal((await auth(1, "GET", "/sessions")).status, 401);
  });

  await test("Agenda: expediente por dia, pontos na faixa de dias e horários livres sugeridos", async () => {
    let dia = addDaysToDateStr(hoje, 30);
    while (new Date(`${dia}T12:00:00Z`).getUTCDay() !== 3) dia = addDaysToDateStr(dia, 1);
    const antes = (await rec("GET", `/appointments/livres?date=${dia}&professionalId=${prof}&durationMin=30`)).json.horarios;
    assert.ok(antes.includes("10:00") && !antes.includes("12:00"), antes.join());
    const r = await rec("POST", "/appointments", { professionalId: prof, date: dia, time: "10:00", durationMin: 30, serviceId: servico.id, patientName: "Livia Livre", patientPhone: "11900007777", status: "confirmed" });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    assert.equal(r.json.appointment.status, "confirmed");
    assert.ok(!(await rec("GET", `/appointments/livres?date=${dia}&professionalId=${prof}&durationMin=30`)).json.horarios.includes("10:00"));
    assert.equal((await rec("GET", `/appointments/dias?from=${dia}&to=${dia}&professionalId=${prof}`)).json.dias[dia].n, 1);
    assert.deepEqual((await rec("GET", `/appointments?date=${dia}`)).json.expediente[dia][prof], { inicio: 480, fim: 1140, pausas: [[720, 780]] });
    assert.equal((await rec("GET", "/appointments/dias?from=x&to=y")).status, 400);
  });

  await test("Serviços: sala e equipamento um por vez valem na agenda, no link e na remarcação do paciente", async () => {
    const slug = db.prepare("SELECT slug FROM clinics WHERE id = ?").get(C).slug;
    const pub = async (url, body, method = body ? "POST" : "GET") => {
      const x = await fetch(`${BASE}/api/public${url}`, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
      return { status: x.status, json: await x.json() };
    };
    const [p1, p2] = db.prepare("SELECT id FROM professionals WHERE clinic_id = ? AND active = 1 ORDER BY created_at LIMIT 2").all(C).map((p) => p.id);
    let dia = addDaysToDateStr(hoje, 21);
    while (new Date(`${dia}T12:00:00Z`).getUTCDay() !== 3) dia = addDaysToDateStr(dia, 1);
    db.prepare("DELETE FROM appointments WHERE clinic_id = ? AND substr(starts_at, 1, 10) = ?").run(C, dia);

    assert.equal((await rec("POST", "/recursos", { kind: "sala", name: "Sala 1" })).status, 403);
    assert.equal((await dono("POST", "/recursos", { kind: "carro", name: "x" })).code, "INVALID_KIND");
    const sala = (await dono("POST", "/recursos", { kind: "sala", name: "Sala 1" })).json.id;
    const laser = (await dono("POST", "/recursos", { kind: "equipamento", name: "Laser" })).json.id;
    assert.equal((await dono("POST", "/recursos", { kind: "sala", name: "sala 1" })).code, "NAME_EXISTS");
    assert.equal((await rec("GET", "/recursos")).json.recursos.length, 2);

    const base = { name: "Laser teste", category: "Laser", durationMin: 60, priceCents: 30000 };
    assert.equal((await dono("POST", "/studio/services", { ...base, roomId: laser })).code, "INVALID_RESOURCE");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM services WHERE name = 'Laser teste'").get().n, 0, "erro não deixa serviço pela metade");
    const s = (await dono("POST", "/studio/services", { ...base, color: "#0f8a55", roomId: sala, equipmentId: laser, costCents: 5000, commissionPct: 10 })).json.service;
    const marcar = (extra) => rec("POST", "/appointments", { date: dia, durationMin: 60, serviceId: s.id, patientName: "Rita Recurso", patientPhone: "11900008801", ...extra });
    const a = await marcar({ professionalId: p1, time: "09:00" });
    assert.equal(a.status, 201, JSON.stringify(a.json));
    assert.deepEqual([a.json.appointment.roomId, a.json.appointment.equipmentId], [sala, laser]);

    // Outro profissional, mesma sala: não pode, a não ser que force ou não use.
    const b = await marcar({ professionalId: p2, time: "09:30" });
    assert.equal(b.code, "RESOURCE_CONFLICT");
    assert.match(b.json.error, /Sala 1 já está em uso das 09:00 às 10:00/);
    const livres = async (q) => (await rec("GET", `/appointments/livres?date=${dia}&professionalId=${p2}&durationMin=60${q}`)).json.horarios;
    assert.ok((await livres("")).includes("09:00"));
    assert.ok(!(await livres(`&roomId=${sala}`)).includes("09:00"));
    const c = await marcar({ professionalId: p2, time: "09:30", roomId: null, equipmentId: null });
    assert.equal(c.status, 201, JSON.stringify(c.json));
    const cid = c.json.appointment.id;
    assert.equal((await rec("PATCH", `/appointments/${cid}`, { equipmentId: laser })).code, "RESOURCE_CONFLICT");
    assert.equal((await rec("PATCH", `/appointments/${cid}`, { equipmentId: laser, allowOverlap: true })).json.appointment.equipmentId, laser);
    assert.equal((await rec("PATCH", `/appointments/${cid}`, { equipmentId: null })).json.appointment.equipmentId, null);

    // Link: some da lista e é recusado se tentar direto.
    const nove = `${dia}T09:00:00-03:00`;
    const slots = async (q) => (await pub(`/clinic/dra-helena-vilar/slots?date=${dia}&days=1&${q}`)).json.slots.map((x) => x.startsAt).join();
    assert.ok(!(await slots(`serviceId=${s.id}`)).includes("T09:00"));
    const pessoa = { name: "Lia Link", phone: "11900008802", lgpdConsent: true, consent: true };
    const terceiro = db.prepare("SELECT id FROM professionals WHERE clinic_id = ? AND active = 1 AND id NOT IN (?, ?) LIMIT 1").get(C, p1, p2)?.id || p2;
    assert.equal((await pub(`/clinic/dra-helena-vilar/book`, { serviceId: s.id, professionalId: terceiro, startsAt: nove, patient: pessoa, ...pessoa })).status, 409);
    const ok = await pub(`/clinic/dra-helena-vilar/book`, { serviceId: s.id, professionalId: p1, startsAt: `${dia}T14:00:00-03:00`, patient: pessoa, ...pessoa });
    assert.equal(ok.status, 201, JSON.stringify(ok.json));
    const linha = db.prepare("SELECT * FROM appointments WHERE service_id = ? AND substr(starts_at, 12, 5) = '14:00'").get(s.id);
    assert.equal(linha.room_id, sala);
    // Remarcando, o próprio horário não conta contra ele; o da outra pessoa conta.
    const doPaciente = await slots(`token=${linha.confirm_token}&professionalId=${p1}`);
    assert.ok(doPaciente.includes("T14:00") && !doPaciente.includes("T09:00"));

    // Sala compartilhada deixa de travar; fora de uso sai do serviço e fica no histórico.
    await dono("PUT", `/recursos/${sala}`, { exclusive: false });
    assert.equal((await marcar({ professionalId: p2, time: "14:00", equipmentId: null })).status, 201);
    await dono("PUT", `/recursos/${sala}`, { active: false });
    const depois = db.prepare("SELECT room_id, equipment_id FROM services WHERE id = ?").get(s.id);
    assert.deepEqual([depois.room_id, depois.equipment_id], [null, laser]);
    assert.equal(db.prepare("SELECT room_id FROM appointments WHERE id = ?").get(linha.id).room_id, sala);

    // Trocar o equipamento do serviço leva os horários futuros e avisa quem ficou em disputa.
    const novo = (await dono("POST", "/recursos", { kind: "equipamento", name: "Ultrassom" })).json.id;
    await rec("PATCH", `/appointments/${cid}`, { equipmentId: novo });
    const troca = await dono("PUT", `/studio/services/${s.id}`, { equipmentId: novo });
    assert.equal(db.prepare("SELECT equipment_id FROM appointments WHERE id = ?").get(linha.id).equipment_id, novo);
    assert.ok(troca.json.disputas >= 1);
  });

  await test("Serviços: link respeita quem aparece, quem atende e o preço escondido", async () => {
    const slug = db.prepare("SELECT slug FROM clinics WHERE id = ?").get(C).slug;
    const pagina = async () => (await fetch(`${BASE}/api/public/clinic/dra-helena-vilar`)).json();
    const s = (await dono("POST", "/studio/services", { name: "Serviço discreto", category: "Facial", durationMin: 30, priceCents: 45678, hidePrice: true, onlineProfessionalIds: [prof] })).json.service;
    const dado = JSON.stringify(await pagina());
    assert.ok(dado.includes("Serviço discreto") && !dado.includes("45678"));
    let dia = addDaysToDateStr(hoje, 14);
    while (new Date(`${dia}T12:00:00Z`).getUTCDay() !== 3) dia = addDaysToDateStr(dia, 1);
    const outro = db.prepare("SELECT id FROM professionals WHERE clinic_id = ? AND active = 1 AND id != ? LIMIT 1").get(C, prof).id;
    const slots = async (q) => (await (await fetch(`${BASE}/api/public/clinic/dra-helena-vilar/slots?date=${dia}&days=1&serviceId=${s.id}${q}`)).json()).slots;
    assert.ok((await slots("")).length > 0);
    assert.equal((await slots(`&professionalId=${outro}`)).length, 0);
    const book = (professionalId, hora) => fetch(`${BASE}/api/public/clinic/dra-helena-vilar/book`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ serviceId: s.id, professionalId, startsAt: `${dia}T${hora}:00-03:00`, name: "Dora Discreta", phone: "11900008803", lgpdConsent: true, consent: true, patient: { name: "Dora Discreta", phone: "11900008803", lgpdConsent: true } }) });
    assert.ok((await book(outro, "16:00")).status >= 400);
    const r = await book(prof, "16:00");
    const corpo = await r.text();
    assert.equal(r.status, 201, corpo);
    assert.ok(!corpo.includes("45678"));
    const apt = db.prepare("SELECT * FROM appointments WHERE service_id = ?").get(s.id);
    assert.equal(apt.price_cents, 45678, "por dentro, o valor existe");
    assert.ok(!(await (await fetch(`${BASE}/api/public/confirm/${apt.confirm_token}`)).text()).includes("45678"));
    await dono("PUT", `/studio/services/${s.id}`, { featured: false });
    assert.ok(!JSON.stringify(await pagina()).includes("Serviço discreto"));
    assert.ok((await book(prof, "17:00")).status >= 400, "fora do link não agenda nem com o endereço direto");
  });

  await test("Serviços: custo e comissão só para a gestão, comissão própria no repasse e alteração em massa", async () => {
    const s = (await dono("POST", "/studio/services", { name: "Com comissão", category: "Corporal", durationMin: 30, priceCents: 10000, costCents: 1234, commissionPct: 7.5 })).json.service;
    assert.deepEqual([s.costCents, s.commissionPct], [1234, 7.5]);
    assert.equal((await dono("POST", "/studio/services", { name: "x", commissionPct: 120 })).code, "INVALID_COMMISSION");
    const daRec = (await rec("GET", "/studio/services")).json.services.find((x) => x.id === s.id);
    assert.ok(!("costCents" in daRec) && !("commissionPct" in daRec));
    const agendaTxt = (await rec("GET", `/appointments?date=${hoje}`)).json.services.find((x) => x.id === s.id);
    assert.ok(!("costCents" in agendaTxt) && !("commissionPct" in agendaTxt));

    const mes = hoje.slice(0, 7);
    const doMes = async () => {
      const rel = (await dono("GET", `/reports/month?month=${mes}`)).json;
      return rel.byProfessional.find((x) => x.id === prof || x.professionalId === prof);
    };
    const resumo = async () => (await dono("GET", `/finance/summary?from=${hoje}&to=${hoje}`)).json.professionalPayouts.find((x) => x.professionalId === prof || x.id === prof);
    const [m0, f0] = [await doMes(), await resumo()];
    const apt = atendimento(await paciente("Caio Comissão"), { serviceId: s.id, preco: 10000 });
    db.prepare("INSERT INTO transactions (id, clinic_id, appointment_id, professional_id, type, category, description, amount_cents, method, status, due_date, paid_at, created_at) VALUES ('tx_com', ?, ?, ?, 'income', 'consulta', 'Teste', 10000, 'pix', 'paid', ?, ?, ?)").run(C, apt, prof, hoje, agora(), agora());
    const [m1, f1] = [await doMes(), await resumo()];
    assert.equal(m1.payoutCents - (m0?.payoutCents || 0), 750);
    assert.equal(m1.commissionVaries, true);
    assert.equal(f1.payoutCents - (f0?.payoutCents || 0), 750);

    const ids = [s.id];
    assert.equal((await rec("POST", "/studio/services/massa", { ids, acao: "preco", valor: 10 })).status, 403);
    assert.equal((await dono("POST", "/studio/services/massa", { ids: [...ids, "nao_existe"], acao: "preco", valor: 10 })).status, 404);
    assert.equal((await dono("POST", "/studio/services/massa", { ids, acao: "preco", valor: 10 })).json.alterados, 1);
    await dono("POST", "/studio/services/massa", { ids, acao: "categoria", valor: "Verão" });
    await dono("POST", "/studio/services/massa", { ids, acao: "link", valor: false });
    const f = db.prepare("SELECT * FROM services WHERE id = ?").get(s.id);
    assert.deepEqual([f.price_cents, f.category, f.featured, f.cost_cents], [11000, "Verão", 0, 1234]);
    assert.equal(preco(apt), 10000, "o que já estava marcado não muda de preço");
  });

  await test("Agenda: vários serviços seguidos viram uma visita, com uma resposta só do paciente", async () => {
    const [p1, p2] = db.prepare("SELECT id FROM professionals WHERE clinic_id = ? AND active = 1 ORDER BY created_at LIMIT 2").all(C).map((p) => p.id);
    let dia = addDaysToDateStr(hoje, 35);
    while (new Date(`${dia}T12:00:00Z`).getUTCDay() !== 3) dia = addDaysToDateStr(dia, 1);
    const base = { patientName: "Vera Visita", patientPhone: "11900009901", ocorrencias: [{ date: dia, time: "09:00" }], depositCents: 5000 };
    const servicos = [
      { serviceId: servico.id, professionalId: p1, durationMin: 45, priceCents: 20000 },
      { serviceId: servico.id, professionalId: p2, durationMin: 30, priceCents: 10000 },
    ];
    assert.equal((await med("POST", "/appointments/serie", { ...base, servicos })).status, 403);
    assert.equal((await rec("POST", "/appointments/serie", { ...base, servicos, depositCents: 25000 })).code, "INVALID_DEPOSIT");
    const r = await rec("POST", "/appointments/serie", { ...base, servicos });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    assert.equal(r.json.criados, 2);
    const linhas = db.prepare("SELECT * FROM appointments WHERE visit_id = ? ORDER BY starts_at").all(r.json.appointment.visitId);
    assert.deepEqual(linhas.map((a) => [a.starts_at.slice(11, 16), a.professional_id, a.price_cents, a.deposit_cents, a.series_id]), [["09:00", p1, 20000, 5000, null], ["09:45", p2, 10000, 0, null]]);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM patients WHERE phone LIKE '%11900009901'").get().n, 1);

    // O segundo serviço ocupado impede tudo: nada fica pela metade.
    const antes = db.prepare("SELECT COUNT(*) AS n FROM appointments").get().n;
    const x = await rec("POST", "/appointments/serie", { ...base, patientPhone: "11900009902", ocorrencias: [{ date: dia, time: "08:30" }], servicos: [{ ...servicos[0], professionalId: p2 }, { ...servicos[0], professionalId: p2 }], });
    assert.equal(x.status, 409);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM appointments").get().n, antes);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM patients WHERE phone LIKE '%11900009902'").get().n, 0);

    const link = `${BASE}/api/public/confirm/${linhas[0].confirm_token}`;
    const responder = (body) => fetch(link, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    assert.deepEqual((await (await fetch(link)).json()).appointment.visita.map((v) => v.startsAt.slice(11, 16)), ["09:45"]);
    assert.equal((await responder({ action: "reschedule", startsAt: `${dia}T15:00:00-03:00` })).status, 409);
    const status = () => db.prepare("SELECT status FROM appointments WHERE visit_id = ? ORDER BY starts_at").all(linhas[0].visit_id).map((a) => a.status);
    assert.equal((await responder({ action: "confirm" })).status, 200);
    assert.deepEqual(status(), ["confirmed", "confirmed"]);
    assert.equal((await rec("GET", `/appointments/${linhas[1].id}/grupo`)).json.visita.length, 2);
    assert.equal((await rec("POST", `/appointments/${linhas[1].id}/cancelar`, { alcance: "proximos" })).code, "INVALID_SCOPE");
    assert.equal((await responder({ action: "cancel" })).status, 200);
    assert.deepEqual(status(), ["cancelled", "cancelled"]);
  });

  await test("Agenda: repetição confere cada data, sugere outra hora, grava tudo ou nada e cancela os próximos", async () => {
    let dia = addDaysToDateStr(hoje, 60);
    while (new Date(`${dia}T12:00:00Z`).getUTCDay() !== 3) dia = addDaysToDateStr(dia, 1);
    const datas = [0, 7, 14, 21].map((n) => ({ date: addDaysToDateStr(dia, n), time: "10:00" }));
    const outro = await rec("POST", "/appointments", { professionalId: prof, date: datas[2].date, time: "10:15", durationMin: 30, serviceId: servico.id, patientName: "Otto Ocupado", patientPhone: "11900009903" });
    assert.equal(outro.status, 201);
    const base = { patientName: "Rosa Repete", patientPhone: "11900009904", servicos: [{ serviceId: servico.id, professionalId: prof, durationMin: 30, priceCents: 9000 }], depositCents: 2000, status: "confirmed" };
    const total = () => db.prepare("SELECT COUNT(*) AS n FROM appointments").get().n;
    const antes = total();
    const domingo = { date: addDaysToDateStr(dia, 4), time: "10:00" };
    const sim = (await rec("POST", "/appointments/serie", { ...base, simular: true, ocorrencias: [...datas, domingo, datas[0]] })).json.datas;
    assert.equal(total(), antes, "conferir não grava");
    assert.deepEqual(sim.map((d) => d.livre), [true, true, false, true, true, false]);
    assert.match(sim[2].motivo, /10:15 às 10:45/);
    assert.ok(sim[2].sugestao && sim[2].sugestao !== "10:00");
    assert.match(sim[4].aviso, /não atende neste dia/);
    const recusa = await rec("POST", "/appointments/serie", { ...base, ocorrencias: datas });
    assert.equal(recusa.status, 409);
    assert.equal(total(), antes, "uma data ocupada: nada é gravado");
    assert.equal((await rec("POST", "/appointments/serie", { ...base, ocorrencias: [datas[0], datas[0]] })).status, 409, "a mesma hora duas vezes na lista");
    assert.equal(total(), antes);
    for (const ruim of [[], [{ date: "2027-02-30", time: "10:00" }], [{ date: dia, time: "25:00" }], Array(61).fill(datas[0])]) {
      assert.equal((await rec("POST", "/appointments/serie", { ...base, ocorrencias: ruim })).status, 400);
    }
    datas[2].time = sim[2].sugestao;
    const r = await rec("POST", "/appointments/serie", { ...base, ocorrencias: datas });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    const linhas = db.prepare("SELECT * FROM appointments WHERE series_id = ? ORDER BY starts_at").all(r.json.appointment.seriesId);
    assert.deepEqual(linhas.map((a) => [a.status, a.deposit_cents]), [["confirmed", 2000], ["scheduled", 0], ["scheduled", 0], ["scheduled", 0]]);
    assert.deepEqual((await rec("GET", `/appointments/${linhas[1].id}/grupo`)).json.serie, { posicao: 2, total: 4, proximas: 3 });
    assert.equal((await rec("POST", `/appointments/${linhas[1].id}/cancelar`, { alcance: "proximos" })).json.cancelados, 3);
    assert.equal(db.prepare("SELECT status FROM appointments WHERE id = ?").get(linhas[0].id).status, "confirmed");

    // Bloqueio também repete, e cancelar os próximos apaga.
    const b = await rec("POST", "/appointments/serie", { kind: "block", title: "Curso", servicos: [{ professionalId: prof, durationMin: 60 }], ocorrencias: datas.map((d) => ({ ...d, time: "17:00" })) });
    assert.equal(b.json.criados, 4, JSON.stringify(b.json));
    assert.equal((await rec("POST", `/appointments/${b.json.appointment.id}/cancelar`, { alcance: "proximos" })).json.cancelados, 4);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM appointments WHERE title = 'Curso'").get().n, 0);

    // Remarcar arrastando é o PATCH com dia, hora e profissional.
    const p = await rec("PATCH", `/appointments/${linhas[0].id}`, { date: datas[1].date, time: "11:15", professionalId: prof });
    assert.deepEqual([p.json.appointment.date, p.json.appointment.time, p.json.appointment.durationMin], [datas[1].date, "11:15", 30]);
  });

  await test("Depois da demo, o npm start deixa criar a conta dona, só com o código do terminal", async () => {
    const meta = async () => (await fetch(`${BASE}/api/auth/me`)).json();
    const criar = (body) => fetch(`${BASE}/api/auth/setup`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Dona Teste", email: "dona@exemplo.test", password: "SenhaFicticia!2026", ...body }) });
    assert.equal((await meta()).needsSetup, false, "com a demo ligada, nada muda");
    assert.equal((await criar({})).status, 409);
    process.env.PULSO_DEMO = "0";
    try {
      const m = await meta();
      assert.deepEqual([m.needsSetup, m.setupTokenRequired, m.contaExemplo], [true, true, true]);
      assert.equal((await criar({})).status, 403);
      assert.equal((await criar({ setupToken: "errado" })).status, 403);
      const setupToken = getSetupToken();
      assert.equal((await criar({ setupToken, email: "admin@pulso.clinic" })).status, 409);
      const r = await criar({ setupToken });
      assert.equal(r.status, 201);
      assert.equal((await r.json()).user.role, "owner");
      assert.equal((await meta()).needsSetup, false);
      assert.equal((await criar({ setupToken, email: "outra@exemplo.test" })).status, 409);
    } finally {
      process.env.PULSO_DEMO = "1";
    }
  });

  await test("Fichas: avaliação e evolução na ficha, um pacote só por clínica e nada para a recepção", async () => {
    const { modelos } = (await dono("GET", "/modelos?todos=1")).json;
    const m = modelos.find((x) => x.kind === "evolucao" && x.name === "Evolução da sessão");
    assert.ok(m && modelos.filter((x) => x.kind === "avaliacao").length >= 2);
    const pid = await paciente("Eva Evolucao");
    assert.equal((await med("POST", "/anamneses", { patientId: pid, templateId: m.id, answers: { sessao: "2" } })).code, "REQUIRED_FIELD");
    const r = await med("POST", "/anamneses", { patientId: pid, templateId: m.id, answers: { sessao: "2", procedimento: "Peeling", intercorrencia: "sim" } });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    assert.equal(r.json.anamnese.kind, "evolucao");
    assert.deepEqual(r.json.anamnese.alerts, ["Houve intercorrência"]);
    assert.equal((await dono("GET", "/modelos?todos=1")).json.modelos.find((x) => x.id === m.id).usos, 1);
    assert.equal((await rec("POST", `/modelos/${m.id}/preparar`, { patientId: pid })).code, "INVALID_KIND");
    assert.equal((await rec("POST", "/anamneses", { patientId: pid, templateId: m.id, answers: { procedimento: "x" } })).status, 403);
    // Clínica antiga, que já tinha o primeiro pacote, ganha só o novo, e uma vez.
    const n = () => db.prepare("SELECT kind, COUNT(*) AS n FROM document_templates WHERE clinic_id = (SELECT clinic_id FROM patients WHERE id = ?) GROUP BY kind ORDER BY kind").all(pid).map((x) => `${x.kind}:${x.n}`).join();
    const antes = n();
    db.prepare("UPDATE clinics SET modelos_fichas_at = NULL WHERE id = (SELECT clinic_id FROM patients WHERE id = ?)").run(pid);
    await dono("GET", "/modelos");
    await dono("GET", "/modelos");
    const conta = (t) => Object.fromEntries(t.split(",").map((x) => x.split(":")).map(([k, v]) => [k, Number(v)]));
    const [a, b] = [conta(antes), conta(n())];
    assert.deepEqual([b.anamnese - a.anamnese, b.tcle - a.tcle, b.avaliacao - a.avaliacao, b.evolucao - a.evolucao, b.contrato - (a.contrato || 0)], [0, 0, 2, 2, 1]);
  });

  await test("Contrato: os dados da venda e do plano entram no texto; venda de outra pessoa não", async () => {
    const pid = await paciente("Vera Contrato");
    const outra = await paciente("Outra Pessoa");
    const m = (await dono("POST", "/modelos", { kind: "contrato", name: "Contrato da venda", body: "{{venda.itens}}|{{venda.valor}}|{{venda.desconto}}|{{venda.pagamento}}|{{venda.data}}|{{venda.validade}}", fields: [] })).json.modelo;
    const preparar = (quem, venda, patientId = pid) => quem("POST", `/modelos/${m.id}/preparar`, { patientId, venda });
    assert.ok((await preparar(rec)).json.text.startsWith("____________________|____________________|"));

    const plano = (await dono("POST", "/planos", { name: "Pacote contrato", items: [{ name: "Drenagem", sessions: 10 }], priceCents: 100000, validityDays: 90, maxInstallments: 2 })).json.plano;
    const v = await rec("POST", "/planos/vendas", { patientId: pid, planId: plano.id, installments: 2, firstPaid: true, discountCents: 10000, method: "pix" });
    assert.equal(v.status, 201, JSON.stringify(v.json));
    const { vendas } = (await rec("GET", `/modelos/vendas?patientId=${pid}`)).json;
    assert.deepEqual(vendas.map((x) => [x.tipo, x.nome, x.totalCents]), [["plano", "Pacote contrato", 90000]]);
    const br = (d) => d.split("-").reverse().join("/");
    const hoje = getSaoPauloTodayDateStr();
    const t = (await preparar(rec, vendas[0].id)).json.text.split("|");
    assert.deepEqual([t[0], t[1], t[2], t[4], t[5]], ["Pacote contrato:\n- 10x Drenagem", "R$ 900,00", "R$ 100,00", br(hoje), br(addDaysToDateStr(hoje, 90))]);
    assert.match(t[3], /^R\$ 450,00 no Pix \(pago\); R\$ 450,00 a pagar até \d\d\/\d\d\/\d{4}$/);

    // Venda do caixa: pagamento em duas formas, repartido em vários lançamentos, sai somado.
    const clinica = db.prepare("SELECT clinic_id AS id FROM patients WHERE id = ?").get(pid).id;
    const em = new Date().toISOString();
    db.prepare("INSERT INTO sales (id, clinic_id, patient_id, gross_cents, discount_cents, total_cents, created_at) VALUES ('ven_ct', ?, ?, 50000, 0, 50000, ?)").run(clinica, pid, em);
    db.prepare("INSERT INTO sale_items (id, sale_id, kind, ref_id, name, qty, unit_cents, net_cents) VALUES ('vei_ct', 'ven_ct', 'produto', 'x', 'Creme', 2, 25000, 50000)").run();
    for (const [i, cents, metodo, vezes] of [[1, 10000, "pix", 1], [2, 5000, "pix", 1], [3, 35000, "cartao_credito", 3]])
      db.prepare("INSERT INTO transactions (id, clinic_id, patient_id, sale_id, type, description, amount_cents, method, installments, status, due_date, paid_at, created_at) VALUES (?, ?, ?, 'ven_ct', 'income', 'x', ?, ?, ?, 'paid', ?, ?, ?)").run(`tx_ct${i}`, clinica, pid, cents, metodo, vezes, hoje, em, em);
    const c = (await preparar(rec, "venda:ven_ct")).json.text.split("|");
    assert.deepEqual([c[0], c[2], c[3]], ["- 2x Creme: R$ 500,00", "sem desconto", "R$ 150,00 no Pix (pago); R$ 350,00 no cartão de crédito em 3 vezes (pago)"]);

    assert.equal((await preparar(rec, "venda:ven_ct", outra)).code, "SALE_NOT_FOUND");
    assert.equal((await med("GET", `/modelos/vendas?patientId=${pid}`)).status, 403);
    assert.equal((await preparar(med, "venda:ven_ct")).code, "SALE_NOT_FOUND", "quem só atende não puxa valores");
    db.prepare("UPDATE sales SET undone_at = ? WHERE id = 'ven_ct'").run(em);
    assert.equal((await preparar(rec, "venda:ven_ct")).code, "SALE_NOT_FOUND", "venda desfeita não vira contrato");
    db.prepare("DELETE FROM transactions WHERE sale_id = 'ven_ct'").run();
    db.prepare("DELETE FROM sales WHERE id = 'ven_ct'").run();
  });

  await test("Anamnese pelo celular: só perguntas do paciente, respostas assinadas na ficha e recepção não lê", async () => {
    const pid = await paciente("Lia Celular", { cpf: "12345045612", phone: "11900450077" });
    const m = (await dono("POST", "/modelos", { kind: "anamnese", area: "facial", name: "Anamnese do link", fields: [
      { id: "t", label: "Saúde", type: "titulo" }, { id: "a", label: "Alergia?", type: "sim_nao", alerta: true, required: true }, { id: "q", label: "Copos de água", type: "numero" },
      { id: "t2", label: "Da equipe", type: "titulo" }, { id: "x", label: "Avaliação interna", type: "paragrafo", equipe: true, required: true }] })).json.modelo;
    const contrato = (await dono("POST", "/modelos", { kind: "contrato", name: "Não é ficha", body: "Texto qualquer do contrato.", fields: [] })).json.modelo;
    assert.equal((await rec("POST", "/assinaturas", { patientId: pid, templateId: contrato.id })).code, "INVALID_KIND");
    const env = await rec("POST", "/assinaturas", { patientId: pid, templateId: m.id, days: 3 });
    assert.equal(env.status, 201, JSON.stringify(env.json));
    const id = env.json.assinatura.id;
    const token = env.json.link.split("/assinar/")[1];
    const pub = async (acao, body, chave = "") => {
      const r = await fetch(`${BASE}/api/public/assinar/${token}${acao}`, { method: "POST", headers: { "Content-Type": "application/json", "X-Assinatura-Chave": chave }, body: JSON.stringify(body) });
      const json = await r.json();
      return { status: r.status, json, code: json.code };
    };
    const ent = (await pub("/entrar", { cpf: "12345045612" })).json;
    assert.deepEqual(ent.documento.campos.map((c) => c.id), ["t", "a", "q"], "pergunta da equipe não vai");
    assert.ok(!JSON.stringify(ent).includes("interna") && !JSON.stringify(ent).includes("alerta"));
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(400, 7)]).toString("base64");
    const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(1500, 7)]).toString("base64");
    const ok = { nome: "Lia Celular", cpf: "12345045612", relacao: "paciente", assinatura: png, selfie: jpg, aceiteDocumento: true, aceiteSelfie: true };
    assert.equal((await pub("/assinar", ok, ent.chave)).code, "REQUIRED_FIELD");
    assert.equal((await pub("/assinar", { ...ok, respostas: { a: "sim", q: "muitos" } }, ent.chave)).code, "INVALID_ANSWER");
    assert.equal((await med("GET", `/anamneses?patientId=${pid}`)).json.anamneses.length, 0, "recusada não grava");
    const r = await pub("/assinar", { ...ok, respostas: { a: "sim", q: "6", x: "invasor" } }, ent.chave);
    assert.equal(r.status, 201, JSON.stringify(r.json));
    assert.equal((await pub("/assinar", { ...ok, respostas: { a: "nao" } }, ent.chave)).code, "ALREADY_CLOSED");
    const [ficha, ...resto] = (await med("GET", `/anamneses?patientId=${pid}`)).json.anamneses;
    assert.equal(resto.length, 0);
    assert.deepEqual([ficha.answers, ficha.alerts, ficha.peloPaciente, ficha.createdBy, ficha.templateId], [{ a: "sim", q: "6" }, ["Alergia"], true, "Lia Celular (pelo celular)", m.id]);
    const comp = (await med("GET", `/assinaturas/${id}/comprovante`)).json;
    assert.equal(comp.integro, true);
    assert.match(comp.text, /Alergia\? Sim\nCopos de água: 6/);
    // Quem mandou foi a recepção, mas resposta de saúde é da equipe clínica.
    assert.equal((await rec("GET", `/assinaturas?patientId=${pid}`)).json.assinaturas[0].canOpen, false);
    assert.equal((await rec("GET", `/assinaturas/${id}/documento`)).status, 403);
    // Atualização: modelo pronto antigo ganha a marca; os da clínica ficam como estão.
    const facial = (await dono("GET", "/modelos?kind=anamnese&todos=1")).json.modelos.find((x) => x.name === "Anamnese facial");
    assert.deepEqual(facial.fields.filter((f) => f.equipe).map((f) => f.id), ["fototipo", "alteracoes", "avaliacao"]);
    db.exec("ALTER TABLE patient_anamneses DROP COLUMN signature_id");
    db.prepare("UPDATE document_templates SET fields_json = ? WHERE id = ?").run(JSON.stringify(facial.fields.map(({ equipe: _e, ...f }) => f)), facial.id);
    createModelosRouter(db);
    const depois = (await dono("GET", "/modelos?kind=anamnese&todos=1")).json.modelos;
    assert.deepEqual(depois.find((x) => x.id === facial.id).fields, facial.fields);
    assert.deepEqual(depois.find((x) => x.id === m.id).fields, m.fields);
  });

  await test("Orçamento da ficha: o que a tela envia soma os itens, e sem valor é recusado", async () => {
    const pid = await paciente("Otto Orçamento", { cpf: "", phone: "11900470099" });
    const criar = (items) => dono("POST", `/patients/${pid}/proposals`, { title: "Pacote facial", notes: "", items });
    for (const chave of ["name", "title"]) {
      const r = await criar([{ [chave]: "Sessão", qty: 2, unitCents: 30000 }]);
      assert.equal(r.status, 201, JSON.stringify(r.json));
      assert.equal(r.json.proposal.finalCents, 60000);
      assert.deepEqual([r.json.proposal.installmentsLabel, r.json.proposal.guaranteeText], ["", ""], "sem condição marcada, nada é prometido");
    }
    const com = await dono("POST", `/patients/${pid}/proposals`, { title: "Pacote facial", items: [{ name: "Sessão", qty: 1, unitCents: 100 }], installmentsLabel: "Até 3x sem juros" });
    assert.deepEqual([com.json.proposal.installmentsLabel, com.json.proposal.guaranteeText], ["Até 3x sem juros", ""]);
    assert.equal((await criar([{ name: "Sessão", qty: 1, unitCents: 0 }])).code, "INVALID_AMOUNT");
  });

  await test("Termos LGPD pelo WhatsApp: uma resposta por termo, assinada, vira registro e respeita o não", async () => {
    const pid = await paciente("Tina Termo", { cpf: "98765432100", phone: "11900460088" });
    const todos = (await rec("GET", "/assinaturas/termos")).json.termos;
    assert.equal(todos.length, 6);
    const mandar = (termos) => rec("POST", "/assinaturas", { patientId: pid, days: 3, termos });
    assert.equal((await mandar([])).code, "EMPTY_TERMS");
    assert.equal((await mandar([{ category: "constructor" }])).code, "INVALID_CONSENT_CATEGORY");
    assert.equal((await mandar([{ category: "ai_processing" }, { category: "ai_processing" }])).code, "INVALID_CONSENT_CATEGORY");
    assert.equal((await mandar([{ category: "procedure" }])).code, "SCOPE_DETAIL_REQUIRED");
    const env = await mandar([{ category: "privacy_notice" }, { category: "procedure", detalhe: "Limpeza de pele" }, { category: "communication_whatsapp" }]);
    assert.equal(env.status, 201, JSON.stringify(env.json));
    const id = env.json.assinatura.id;
    const pub = async (token, acao, body, chave = "") => {
      const r = await fetch(`${BASE}/api/public/assinar/${token}${acao}`, { method: "POST", headers: { "Content-Type": "application/json", "X-Assinatura-Chave": chave }, body: JSON.stringify(body) });
      const json = await r.json();
      return { status: r.status, json, code: json.code };
    };
    const token = env.json.link.split("/assinar/")[1];
    const ent = (await pub(token, "/entrar", { cpf: "98765432100" })).json;
    assert.deepEqual(ent.documento.termos.map((t) => [t.category, t.ciencia]), [["privacy_notice", true], ["procedure", false], ["communication_whatsapp", false]]);
    assert.match(ent.documento.termos[1].texto, /Limpeza de pele/);
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(400, 7)]).toString("base64");
    const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(1500, 7)]).toString("base64");
    const ok = { nome: "Rui Responsável", cpf: "52998224725", relacao: "responsavel", assinatura: png, selfie: jpg, aceiteDocumento: true, aceiteSelfie: true };
    const consentimentos = async () => (await dono("GET", `/patients/${pid}/consents`)).json;
    assert.equal((await pub(token, "/assinar", { ...ok, respostas: { privacy_notice: "sim", procedure: "sim" } }, ent.chave)).code, "REQUIRED_FIELD", "nada é presumido");
    assert.equal((await pub(token, "/assinar", { ...ok, respostas: { privacy_notice: "nao", procedure: "sim", communication_whatsapp: "nao" } }, ent.chave)).code, "REQUIRED_FIELD");
    assert.equal((await consentimentos()).items.length, 0);
    const r = await pub(token, "/assinar", { ...ok, respostas: { privacy_notice: "sim", procedure: "sim", communication_whatsapp: "nao", ai_processing: "sim" } }, ent.chave);
    assert.equal(r.status, 201, JSON.stringify(r.json));
    const { items, latestByCategory: atual } = await consentimentos();
    assert.equal(items.length, 3, "só o que foi enviado");
    assert.deepEqual([atual.privacy_notice.status, atual.procedure.status, atual.communication_whatsapp.status], ["granted", "granted", "declined"]);
    assert.deepEqual([atual.procedure.scopeDetail, atual.procedure.evidenceChannel, atual.procedure.guardianName, atual.procedure.guardianDocument, atual.procedure.signatureId], ["Limpeza de pele", "whatsapp", "Rui Responsável", "52998224725", id]);
    const desligado = () => db.prepare("SELECT auto_msgs_off_at AS v FROM patients WHERE id = ?").get(pid).v;
    assert.ok(desligado(), "recusou WhatsApp: as mensagens automáticas param");
    assert.equal((await rec("GET", `/patients/${pid}/consents`)).status, 403);
    assert.equal((await rec("GET", `/assinaturas/${id}/documento`)).status, 403, "a recepção manda, mas não lê as respostas");
    const comp = (await med("GET", `/assinaturas/${id}/comprovante`)).json;
    assert.equal(comp.integro, true);
    assert.match(comp.text, /COMUNICAÇÃO VIA WHATSAPP[\s\S]+Resposta: Não concordo/);
    // Mudou de ideia: novo link, agora aceita. O registro antigo continua no histórico.
    const t2 = (await mandar([{ category: "communication_whatsapp" }])).json.link.split("/assinar/")[1];
    const e2 = (await pub(t2, "/entrar", { cpf: "98765432100" })).json;
    assert.equal((await pub(t2, "/assinar", { ...ok, respostas: { communication_whatsapp: "sim" } }, e2.chave)).status, 201);
    assert.equal(desligado(), null);
    assert.equal((await consentimentos()).items.length, 4);
    // Não quis assinar: nada é registrado.
    const t3 = (await mandar([{ category: "ai_processing" }])).json.link.split("/assinar/")[1];
    const e3 = (await pub(t3, "/entrar", { cpf: "98765432100" })).json;
    assert.equal((await pub(t3, "/recusar", {}, e3.chave)).status, 200);
    assert.equal((await consentimentos()).latestByCategory.ai_processing, undefined);
    assert.equal((await dono("POST", `/patients/${pid}/consents`, { category: "communication_whatsapp", status: "revoked" })).status, 201);
    assert.ok(desligado(), "revogado à mão também para");
  });

  await test("Recibo: PDF só de pagamento recebido, com valor por extenso, para recepção e gestão", async () => {
    for (const [c, t] of [[1, "um centavo"], [100, "um real"], [10000, "cem reais"], [100000, "mil reais"], [120000, "mil e duzentos reais"], [123456, "mil duzentos e trinta e quatro reais e cinquenta e seis centavos"], [201500, "dois mil e quinze reais"], [100000000, "um milhão de reais"]]) assert.equal(porExtenso(c), t);
    const pid = await paciente("Rute Recibo", { cpf: "", phone: "11900480011" });
    const clinica = db.prepare("SELECT clinic_id AS c FROM patients WHERE id = ?").get(pid).c;
    const ins = db.prepare("INSERT INTO transactions (id, clinic_id, patient_id, type, description, amount_cents, method, status, due_date, paid_at, created_at) VALUES (?, ?, ?, 'income', 'Limpeza de pele (Rute Recibo)', 22050, 'dinheiro', ?, '2026-12-20', ?, '2026-12-20T10:00:00.000Z')");
    ins.run("tx_recibopago", clinica, pid, "paid", "2026-12-21T01:30:00.000Z");
    ins.run("tx_recibopendente", clinica, pid, "pending", null);
    const r = await rec("GET", "/recibos/tx_recibopago/pdf");
    assert.equal(r.status, 200);
    const pdf = r.buf.toString("latin1");
    assert.ok(pdf.startsWith("%PDF-"));
    for (const x of ["Rute Recibo", "Limpeza de pele", "duzentos e vinte reais", "Dinheiro", "20/12/2026"]) assert.ok(pdf.includes(x), x);
    assert.ok(!pdf.includes("pele (Rute"), "o nome não se repete no serviço");
    assert.equal((await rec("GET", "/recibos/tx_recibopendente/pdf")).code, "NOT_PAID");
    assert.equal((await rec("GET", "/recibos/tx_naoexiste/pdf")).status, 404);
    assert.equal((await med("GET", "/recibos/tx_recibopago/pdf")).status, 403);
    const env = await rec("POST", "/recibos/tx_recibopago/whatsapp", {});
    assert.equal(env.json.enviado, false);
    assert.match(env.json.whatsappUrl, /^https:\/\/wa\.me\/5511900480011/);
  });

  await test("Planejamento 3D: salva na ficha, protege o rosto e avisa quando mudou em outra tela", async () => {
    const pid = await paciente("Plano Tresde");
    const marca = { id: "m1", tipo: "punto", producto: "toxina", cantidad: 4, zona: "frente", puntos: [0.1, 0.4, 0.5], normales: [0, 0, 1], espejo: true, extra: "x" };
    const plano = { datos: { paciente: "Plano Tresde", profesional: "Dra. Teste", fecha: "2026-12-20", notas: "Rever em 15 dias" }, marcas: [marca], envases: { toxina: 50 } };
    const { planejamento: a } = (await med("POST", "/planejamento3d", { patientId: pid, title: "Terço superior" })).json;
    const s1 = await med("PUT", `/planejamento3d/${a.id}`, { version: a.version, plano });
    assert.equal(s1.status, 200, JSON.stringify(s1.json));
    assert.equal(s1.json.planejamento.marcas, 1);
    const lido = (await med("GET", `/planejamento3d/${a.id}`)).json;
    assert.equal(lido.plano.datos.notas, "Rever em 15 dias");
    assert.ok(!("paciente" in lido.plano.datos) && !("extra" in lido.plano.marcas[0]), "só guarda o que a ferramenta usa");
    assert.equal((await med("PUT", `/planejamento3d/${a.id}`, { version: a.version, plano })).code, "PLAN_CHANGED");
    for (const ruim of [{ marcas: [{ ...marca, puntos: ["a", 1, 2] }] }, { marcas: [{ ...marca, cantidad: -1 }] }, { marcas: "x" }])
      assert.equal((await med("PUT", `/planejamento3d/${a.id}`, { version: s1.json.planejamento.version, plano: ruim })).status, 400);
    for (const [m, u] of [["GET", `/planejamento3d?patientId=${pid}`], ["GET", `/planejamento3d/${a.id}`], ["GET", `/planejamento3d/rosto/${pid}`], ["DELETE", `/planejamento3d/${a.id}`]]) assert.equal((await rec(m, u)).status, 403, `recepção ${m} ${u}`);

    const cookie = (await fetch(`${BASE}/api/auth/demo-login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).headers.get("set-cookie").split(";")[0];
    const enviar = (corpo) => fetch(`${BASE}/api/admin/planejamento3d/rosto/${pid}`, { method: "PUT", headers: { Cookie: cookie, "X-Clinic-Id": C, "Content-Type": "application/octet-stream" }, body: corpo });
    assert.equal((await enviar(Buffer.alloc(500, 1))).status, 400, "outro arquivo não entra");
    const rosto = Buffer.concat([Buffer.from("BUS1"), Buffer.alloc(3_000_000, "ROSTO-CLARO")]);
    assert.equal((await enviar(rosto)).status, 201);
    assert.equal((await enviar(rosto)).status, 201);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM face_models WHERE patient_id = ?").get(pid).n, 1, "um rosto por paciente");
    assert.ok((await med("GET", `/planejamento3d/rosto/${pid}`)).buf.equals(rosto));
    const guardados = () => fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, String(f))).filter((f) => f.includes("rostos3d") && fs.statSync(f).isFile());
    assert.equal(guardados().length, 1);
    assert.ok(!fs.readFileSync(guardados()[0]).includes("ROSTO-CLARO"), "criptografado no disco");
    const ex = JSON.stringify((await dono("GET", `/patients/${pid}/export`)).json);
    assert.ok(ex.includes("planejamentos_3d") && ex.includes("rosto_3d"));
    assert.equal((await med("DELETE", `/planejamento3d/${a.id}`)).status, 200);
    await dono("DELETE", `/patients/${pid}`);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM patients WHERE id = ?").get(pid).n, 0, "nunca atendido: apaga de vez");
    assert.equal(guardados().length, 0, "o rosto sai do disco junto");
  });

  await test("Planejamento 3D → Injetáveis: cada ponto no lado e na região certos, produto e lote de uma vez, baixa no estoque", async () => {
    const { ZONAS } = await import("../server/plano-para-injetaveis.mjs");
    for (const [z, [, c]] of Object.entries(ZONAS)) {
      assert.ok(c.every(Number.isFinite) && c[0] >= 0, `${z}: o centro é o do lado esquerdo`);
    }
    const pid = await paciente("Leva Tresde");
    const m = (x) => ({ id: crypto.randomUUID().slice(0, 8), tipo: "punto", producto: "toxina", cantidad: 4, zona: "frente", puntos: [0.2, 0.62, 0.44], normales: [0, 0, 1], espejo: false, ...x });
    const criar = async (marcas) => {
      const p = (await med("POST", "/planejamento3d", { patientId: pid, title: "Rosto todo" })).json.planejamento;
      assert.equal((await med("PUT", `/planejamento3d/${p.id}`, { version: 1, plano: { datos: { notas: "Rever" }, marcas, envases: {} } })).status, 200);
      return p.id;
    };
    const plano = await criar([
      m({ espejo: true }),
      m({ zona: "maseteros", tipo: "zona", cantidad: 15, puntos: [], normales: [] }),
      m({ zona: "labios", producto: "hialuronico", tipo: "linea", cantidad: 0.3, puntos: [-0.08, 0, 0.45, 0, 0, 0.48, 0.08, 0, 0.45], normales: [] }),
      m({ producto: "laser", cantidad: null }),
    ]);
    assert.equal((await rec("POST", `/planejamento3d/${plano}/injetaveis`, {})).status, 403);
    const l = await med("POST", `/planejamento3d/${plano}/injetaveis`, {});
    assert.equal(l.status, 201, JSON.stringify(l.json));
    assert.deepEqual([l.json.pontos, l.json.fora], [5, 1]);
    const achar = async () => (await med("GET", `/injetaveis?patientId=${pid}`)).json.mapas.find((x) => x.id === l.json.mapaId);
    const mapa = await achar();
    assert.deepEqual(mapa.pontos.map((p) => [p.label, p.dose, p.unidade]), [
      ["Testa · lado esquerdo", 4, "U"], ["Testa · lado direito", 4, "U"],
      ["Masseter · lado esquerdo", 7.5, "U"], ["Masseter · lado direito", 7.5, "U"], ["Lábios", 0.3, "mL"],
    ]);
    assert.ok(mapa.pontos[0].x > 0 && mapa.pontos[1].x < 0);
    assert.equal(mapa.notes, "Rever");
    assert.equal(mapa.modelo, "rosto", "mesma cabeça do planejamento");
    assert.deepEqual([mapa.pontos[0].x, mapa.pontos[0].y, mapa.pontos[0].z], [0.2, 0.62, 0.44], "no mesmo lugar");
    assert.equal((await med("POST", `/planejamento3d/${plano}/injetaveis`, {})).code, "PLAN_LINKED");
    assert.equal((await med("POST", `/injetaveis/${mapa.id}/aplicar`, {})).code, "INCOMPLETE_POINT", "sem marca não aplica");
    const lotes = db.prepare("SELECT l.id, p.tipo FROM stock_lots l JOIN stock_products p ON p.id = l.product_id WHERE l.clinic_id = ? AND p.name LIKE '%(exemplo)'").all(C);
    const usado = (id) => db.prepare("SELECT COALESCE(SUM(qty_milli), 0) AS n FROM stock_moves WHERE lot_id = ?").get(id).n;
    const tox = lotes.find((x) => x.tipo === "toxina").id;
    const antes = usado(tox);
    const pontos = mapa.pontos.map((p) => ({ ...p, loteId: lotes.find((x) => x.tipo === p.tipo).id }));
    assert.equal((await med("PUT", `/injetaveis/${mapa.id}`, { title: mapa.title, notes: "", pontos })).status, 200);
    const ap = await med("POST", `/injetaveis/${mapa.id}/aplicar`, { confirmarEstoque: true });
    assert.equal(ap.status, 200, JSON.stringify(ap.json));
    assert.equal(antes - usado(tox), 23000, "4 + 4 + 15 U");
    assert.equal((await med("GET", `/planejamento3d?patientId=${pid}`)).json.planejamentos[0].mapa.status, "aplicado");
    assert.equal((await med("POST", `/planejamento3d/${plano}/injetaveis`, { outro: true })).status, 201, "nova sessão do mesmo plano");
    const soLaser = await criar([m({ producto: "laser", cantidad: null })]);
    assert.equal((await med("POST", `/planejamento3d/${soLaser}/injetaveis`, {})).code, "EMPTY_MAP");
  });

  await test("Lote e validade são opcionais: entra, aplica e baixa sem eles", async () => {
    const produtoId = (await dono("POST", "/estoque/produtos", { name: "Toxina Sem Lote", tipo: "toxina", unit: "U", packName: "frasco", packSize: 100 })).json.id;
    const e = await dono("POST", "/estoque/entradas", { produtoId, embalagens: 1, lote: "", validade: "" });
    assert.equal(e.status, 201, JSON.stringify(e.json));
    assert.equal((await dono("POST", "/estoque/entradas", { produtoId, embalagens: 1, validade: "2027-13" })).code, "INVALID_EXPIRY", "se preencher, precisa estar certo");
    const c = await dono("POST", "/estoque/compras", { fornecedorId: (await dono("POST", "/estoque/fornecedores", { name: "Forn Sem Lote" })).json.id, itens: [{ produtoId, embalagens: 1, valorCents: 1000 }], pagamento: null });
    assert.equal(c.status, 201, JSON.stringify(c.json));
    const l = e.json.produtos.find((p) => p.id === produtoId).lotes[0];
    const pid = await paciente("Sem Lote Teste");
    const ponto = { x: 0, y: 0.8, z: 0.08, label: "Testa", tipo: "toxina", produto: "Toxina X", dose: 4, unidade: "U" };
    const m = (await med("POST", "/injetaveis", { patientId: pid, area: "facial", pontos: [ponto, { ...ponto, loteId: l.id }] })).json.mapa;
    const ap = await med("POST", `/injetaveis/${m.id}/aplicar`, {});
    assert.equal(ap.status, 200, JSON.stringify(ap.json));
    assert.equal((await dono("GET", "/estoque")).json.produtos.find((p) => p.id === produtoId).lotes.find((x) => x.id === l.id).saldo, 96);
  });

  await test("Planejamento 3D: todos os serviços ativos são opção; o tipo vem do nome ou do cadastro", async () => {
    const base = { category: "Facial", durationMin: 30, priceCents: 0 };
    const novo = async (name, extra = {}) => { const r = await dono("POST", "/studio/services", { ...base, name, ...extra }); assert.ok(r.status < 300, JSON.stringify(r.json)); return db.prepare("SELECT id FROM services WHERE clinic_id = ? AND name = ?").get(C, name).id; };
    const harmo = await novo("Harmonização Full Face Teste", { planTipo: "preenchedor" });
    const botox = await novo("Botox Testa Teste");
    const drena = await novo("Drenagem Teste");
    assert.equal((await dono("PUT", `/studio/services/${drena}`, { planTipo: "xx" })).code, "INVALID_PLAN_TYPE");
    const pid = await paciente("Servico Tresde");
    const { id } = (await med("POST", "/planejamento3d", { patientId: pid, title: "S" })).json.planejamento;
    const ver = async () => (await med("GET", `/planejamento3d/${id}`)).json;
    const lista = (await ver()).servicos;
    const ativos = db.prepare("SELECT id FROM services WHERE clinic_id = ? AND active = 1").all(C).map((s) => s.id);
    assert.deepEqual(lista.map((s) => s.id).sort(), ativos.sort());
    const b = (x) => lista.find((s) => s.id === x).base;
    assert.deepEqual([b(harmo), b(botox), b(drena)], ["hialuronico", "toxina", null]);
    const m = (producto, cantidad) => ({ id: producto.slice(-8), tipo: "punto", producto, cantidad, zona: "frente", puntos: [0.2, 0.62, 0.44], normales: [0, 0, 1], espejo: false });
    const salvar = (version, marcas) => med("PUT", `/planejamento3d/${id}`, { version, plano: { datos: {}, marcas, envases: {} } });
    assert.equal((await salvar(1, [m("srv_de_outra_clinica", 1)])).code, "INVALID_SERVICE");
    const marcas = [m(harmo, 1), m(botox, 8), m(drena, null)];
    assert.equal((await salvar(1, marcas)).status, 200);
    // Renomear, desativar ou mudar o tipo depois não reescreve nem quebra o que já foi planejado.
    db.prepare("UPDATE services SET name = 'Outro nome', active = 0, plan_tipo = 'nenhum' WHERE id = ?").run(botox);
    assert.equal((await salvar(2, marcas)).status, 200);
    const depois = (await ver()).servicos.find((s) => s.id === botox);
    assert.deepEqual([depois.nome, depois.base, depois.ativo], ["Botox Testa Teste", "toxina", false]);
    const l = (await med("POST", `/planejamento3d/${id}/injetaveis`, {})).json;
    assert.deepEqual([l.pontos, l.fora], [2, 1]);
    const mapa = (await med("GET", `/injetaveis?patientId=${pid}`)).json.mapas[0];
    assert.deepEqual(mapa.pontos.map((p) => [p.previsto, p.tipo, p.dose, p.unidade]), [["Harmonização Full Face Teste", "preenchedor", 1, "mL"], ["Botox Testa Teste", "toxina", 8, "U"]]);
  });

  await test("Mapa de injetáveis: PDF com ou sem fotos, WhatsApp pede telefone e só a equipe clínica envia", async () => {
    const pid = await paciente("Mapa Enviado");
    const ponto = { tipo: "toxina", label: "Testa", region: "frente", dose: 4, unidade: "U", x: 0.1, y: 0.6, z: 0.4, nota: "SEGREDO DA EQUIPE" };
    const m = (await med("POST", "/injetaveis", { patientId: pid, area: "facial", modelo: "rosto", title: "Terço superior", notes: "", pontos: [ponto] })).json.mapa;
    assert.equal(m.modelo, "rosto");
    const corpo = (await med("POST", "/injetaveis", { patientId: pid, area: "corporal", modelo: "rosto", title: "", notes: "", pontos: [ponto] })).json.mapa;
    assert.equal(corpo.modelo, "", "o corpo continua no modelo de corpo inteiro");
    const jpeg = Buffer.from("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=", "base64").toString("base64");
    for (const imagens of [[], [{ titulo: "Frente", jpeg }]]) {
      const r = await med("POST", `/injetaveis/${m.id}/pdf`, { imagens, observacoes: false });
      assert.equal(r.status, 200, JSON.stringify(r.json));
      assert.equal(r.buf.subarray(0, 4).toString(), "%PDF");
    }
    assert.equal((await med("POST", `/injetaveis/${m.id}/pdf`, { imagens: [{ titulo: "x", jpeg: "AAAA" }] })).code, "INVALID_IMAGE");
    assert.equal((await rec("POST", `/injetaveis/${m.id}/pdf`, {})).status, 403);
    const w = await med("POST", `/injetaveis/${m.id}/whatsapp`, { imagens: [] });
    assert.equal(w.status, 200, JSON.stringify(w.json));
    assert.ok(w.json.enviado || w.json.whatsappUrl.startsWith("https://wa.me/"), "sem WhatsApp ligado, sobra o link");
    db.prepare("UPDATE patients SET phone = '' WHERE id = ?").run(pid);
    assert.equal((await med("POST", `/injetaveis/${m.id}/whatsapp`, {})).code, "INVALID_PHONE");
  });

  await test("Venda cria o contrato na ficha: plano, serviço e orçamento com pacote; desfazer cancela junto", async () => {
    if (!(await rec("GET", "/caixa")).json.caixa) await rec("POST", "/caixa/abrir", { openingCents: 0 });
    const pid = await paciente("Contrato Automatico");
    const item = { serviceId: servico.id, name: servico.name, sessions: 5 };
    const base = { description: "", items: [item], priceCents: 50000, validityDays: 90, maxInstallments: 3 };
    const plano = (await dono("POST", "/planos", { ...base, name: "Plano Contrato" })).json.plano;
    const pacote = (await dono("POST", "/planos", { ...base, kind: "pacote", name: "Combo Contrato" })).json.plano;
    assert.deepEqual([plano.kind, pacote.kind], ["plano", "pacote"]);
    assert.equal((await dono("PUT", `/planos/${pacote.id}`, { ...base, name: "Combo Contrato" })).json.plano.kind, "pacote", "sem dizer, não muda de cadastro");
    const ler = async () => (await rec("GET", `/contracts?patientId=${pid}`)).json;

    const pv = (await rec("POST", "/planos/vendas", { patientId: pid, planId: plano.id, installments: 2, firstPaid: true, method: "pix" })).json.venda;
    let [ct] = (await ler()).contracts;
    assert.match(ct.title, /^Contrato – .+ – \d{2}\/\d{2}\/\d{4}$/);
    assert.deepEqual([ct.descricao, ct.status, ct.totalCents, ct.paidCents, ct.origem, ct.sessions.total], ["Plano Contrato", "rascunho", 50000, 25000, "plano", 5]);
    // Nasce em rascunho: só a gestão aprova.
    const aprovar = async (id) => { const r = await dono("POST", `/contracts/${id}/status`, { status: "ativo" }); assert.equal(r.status, 200, JSON.stringify(r.json)); return r.json; };
    assert.equal((await rec("GET", "/contracts/pendentes")).status, 403);
    assert.equal((await rec("POST", `/contracts/${ct.id}/status`, { status: "ativo" })).status, 403);
    assert.ok((await dono("GET", "/contracts/pendentes")).json.contracts.some((c) => c.id === ct.id));
    const lancados = () => db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE patient_id = ?").get(pid).n;
    const antes = lancados();
    assert.equal((await aprovar(ct.id)).contract.status, "ativo");
    assert.equal(lancados(), antes, "a venda já tinha as parcelas: aprovar não repete");
    assert.ok(!(await dono("GET", "/contracts/pendentes")).json.contracts.some((c) => c.id === ct.id));
    const det = (await rec("GET", `/contracts/${ct.id}`)).json.contract;
    assert.deepEqual(det.schedule.map((t) => [t.status, t.amountCents]), [["paid", 25000], ["pending", 25000]]);
    assert.equal((await rec("POST", `/contracts/${ct.id}/status`, { status: "cancelado" })).code, "CONTRACT_FROM_SALE");
    await dono("PUT", `/contracts/${ct.id}`, { totalCents: 1, terms: "Texto extra" });
    [ct] = (await ler()).contracts;
    assert.deepEqual([ct.totalCents, ct.terms], [50000, "Texto extra"], "o valor é o da venda");
    await dono("POST", `/planos/vendas/${pv.id}/cancelar`, { motivo: "teste" });
    assert.equal((await ler()).contracts[0].status, "cancelado");

    const s = await rec("POST", "/caixa/vendas", { patientId: pid, itens: [{ kind: "servico", id: servico.id, qty: 1 }], pagamentos: [], emAberto: true });
    assert.equal(s.status, 201, JSON.stringify(s.json));
    assert.equal((await ler()).contracts.find((c) => c.status === "rascunho").origem, "venda");
    await rec("POST", `/caixa/vendas/${s.json.venda.id}/desfazer`, {});
    assert.equal((await ler()).contracts.filter((c) => c.status !== "cancelado").length, 0);

    const o = (await dono("POST", `/patients/${pid}/proposals`, { title: "Orçamento com pacote", items: [{ name: pacote.name, qty: 2, unitCents: 50000, planId: pacote.id }, { name: servico.name, qty: 1, unitCents: 10000, serviceId: servico.id }, { name: "Alheio", qty: 1, unitCents: 0, planId: "nao-existe" }], depositCents: 0 })).json.proposal;
    const v = await rec("POST", `/caixa/orcamentos/${o.id}/vender`, { pagamentos: [{ method: "pix", amountCents: 55000 }], emAberto: true });
    assert.equal(v.status, 201, JSON.stringify(v.json));
    const doPacote = (await rec("GET", `/planos/vendas?patientId=${pid}`)).json.vendas.find((x) => x.status === "ativo");
    assert.deepEqual([doPacote.kind, doPacote.naVenda, doPacote.items[0].sessions, doPacote.finalCents, doPacote.paidCents], ["pacote", true, 10, 100000, 50000]);
    const ativo = (await ler()).contracts.filter((c) => c.status === "rascunho");
    assert.equal(ativo.length, 1, "um contrato só para o orçamento todo");
    assert.equal(ativo[0].items.reduce((n, i) => n + i.totalCents, 0), 110000);
    await rec("POST", `/planos/vendas/${doPacote.id}/usar`, { itemId: doPacote.items[0].id });
    assert.equal((await rec("POST", `/caixa/vendas/${v.json.venda.id}/desfazer`, {})).code, "PLAN_IN_USE");
    const uso = (await rec("GET", `/planos/vendas?patientId=${pid}`)).json.vendas.find((x) => x.id === doPacote.id).sessions[0];
    await rec("POST", `/planos/vendas/${doPacote.id}/sessoes/${uso.id}/desfazer`);
    assert.equal((await rec("POST", `/caixa/vendas/${v.json.venda.id}/desfazer`, {})).status, 200);
    assert.ok((await ler()).contracts.every((c) => c.status === "cancelado"));
    assert.equal((await med("GET", `/contracts?patientId=${pid}`)).status, 403, "preço é do balcão e da gestão");

    // Venda de antes: sem contrato até alguém pedir.
    const p2 = (await rec("POST", "/planos/vendas", { patientId: pid, planId: plano.id })).json.venda;
    db.prepare("DELETE FROM contracts WHERE patient_plan_id = ?").run(p2.id);
    const [falta] = (await ler()).semContrato;
    assert.equal(falta.patientPlanId, p2.id);
    assert.equal((await rec("POST", "/contracts/da-venda", { patientPlanId: p2.id })).status, 201);
    assert.equal((await ler()).semContrato.length, 0);
  });

  await test("Orçamento assinado fica em rascunho; a gestão aprova e nascem a venda parcelada e o contrato", async () => {
    const pid = await paciente("Olga Orçamento", { cpf: "", birthDate: "1988-04-12" });
    const criar = async () => (await dono("POST", `/patients/${pid}/proposals`, { title: "Protocolo fictício", items: [{ name: servico.name, qty: 2, unitCents: 50000, serviceId: servico.id }] })).json.proposal;
    const quantos = () => ["sales", "contracts", "transactions"].map((t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE patient_id = ?`).get(pid).n);
    const pagamento = { method: "pix", parcelas: 3, entradaCents: 10000, primeira: "" };
    const o = await criar();
    assert.equal((await med("POST", `/assinaturas/orcamento/${o.id}/previa`, pagamento)).status, 403);
    for (const [ruim, code] of [[{ parcelas: 0 }, "INVALID_INSTALLMENTS"], [{ method: "fiado" }, "INVALID_METHOD"], [{ entradaCents: 100000 }, "INVALID_AMOUNT"], [{ primeira: "2020-01-01" }, "INVALID_DATE"]]) {
      assert.equal((await rec("POST", `/assinaturas/orcamento/${o.id}/previa`, { ...pagamento, ...ruim })).code, code);
    }
    const previa = await rec("POST", `/assinaturas/orcamento/${o.id}/previa`, pagamento);
    assert.equal(previa.status, 200, JSON.stringify(previa.json));
    assert.deepEqual(previa.json.contract.schedule.map((x) => x.amountCents), [10000, 30000, 30000, 30000]);
    assert.deepEqual(quantos(), [0, 0, 0], "a prévia não grava nada");

    const mandar = async (prop, pg = pagamento) => {
      const r = await rec("POST", "/assinaturas", { patientId: pid, title: "Orçamento e contrato", days: 7, text: "Orçamento, contrato e termos.", proposalId: prop.id, pagamento: pg });
      assert.equal(r.status, 201, JSON.stringify(r.json));
      return { id: r.json.assinatura.id, token: r.json.link.split("/assinar/")[1] };
    };
    const pub = async (token, acao, body, chave = "") => {
      const r = await fetch(`${BASE}/api/public/assinar/${token}${acao}`, { method: "POST", headers: { "Content-Type": "application/json", "X-Assinatura-Chave": chave }, body: JSON.stringify(body) });
      const json = await r.json();
      return { status: r.status, json, code: json.code };
    };
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(400, 7)]).toString("base64");
    const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(1500, 7)]).toString("base64");
    const dados = { nome: "Olga Orçamento", cpf: "39053344705", relacao: "paciente", assinatura: png, selfie: jpg, aceiteDocumento: true, aceiteSelfie: true };
    const entrar = async (token) => (await pub(token, "/entrar", { nascimento: "1988-04-12" })).json.chave;
    const situacao = (id) => db.prepare("SELECT status, sale_id FROM proposals WHERE id = ?").get(id);

    const velho = await mandar(o, { ...pagamento, parcelas: 1 });
    const novo = await mandar(o);
    assert.equal((await pub(velho.token, "/entrar", { nascimento: "1988-04-12" })).status, 409, "o link antigo não vale mais");
    const curto = await mandar(await criar(), { ...pagamento, primeira: addDaysToDateStr(new Date().toISOString().slice(0, 10), 2) });
    const prazo = () => (Date.parse(db.prepare("SELECT expires_at AS e FROM signature_requests WHERE id = ?").get(curto.id).e) - Date.now()) / 86400000;
    assert.ok(prazo() <= 3, "o link não passa do 1º vencimento");
    assert.equal((await rec("POST", `/assinaturas/${curto.id}/reenviar`, { days: 7 })).status, 200);
    assert.ok(prazo() <= 3, "nem ao reenviar");
    const chave = await entrar(novo.token);
    assert.equal(situacao(o.id).status, "viewed");
    assert.deepEqual(quantos(), [0, 0, 0], "só ler não cria venda");
    const ok = await pub(novo.token, "/assinar", dados, chave);
    assert.equal(ok.status, 201, JSON.stringify(ok.json));
    assert.deepEqual(quantos(), [0, 1, 0], "assinado: só o contrato em rascunho, sem venda nem cobrança");
    assert.deepEqual({ ...situacao(o.id) }, { status: "accepted", sale_id: null });
    const doDia = async () => (await dono("GET", "/contracts/pendentes")).json.contracts.filter((c) => c.patientId === pid && c.esperaVenda);
    const [rasc] = await doDia();
    assert.deepEqual([rasc.status, rasc.esperaVenda, rasc.totalCents, rasc.assinaturaId], ["rascunho", true, 100000, novo.id]);
    const previsto = (await dono("GET", `/contracts/${rasc.id}`)).json.contract;
    assert.deepEqual([previsto.schedule.map((x) => x.amountCents), previsto.combinado], [[10000, 30000, 30000, 30000], pagamento]);
    if (!(await rec("GET", "/caixa")).json.caixa) await rec("POST", "/caixa/abrir", { openingCents: 0 });
    assert.equal((await rec("POST", `/caixa/orcamentos/${o.id}/vender`, { pagamentos: [], emAberto: true })).code, "AWAITING_APPROVAL");
    assert.equal((await rec("POST", "/assinaturas", { patientId: pid, title: "Orçamento e contrato", days: 7, text: "Orçamento, contrato e termos.", proposalId: o.id, pagamento })).code, "ALREADY_SIGNED");
    assert.equal((await dono("DELETE", `/contracts/${rasc.id}`)).code, "CONTRACT_SIGNED");
    assert.equal((await rec("POST", `/contracts/${rasc.id}/status`, { status: "ativo" })).status, 403);
    // Aprovado 5 dias depois: as datas são as do documento, contadas da assinatura.
    const assinou = new Date(Date.now() - 5 * 86400000).toISOString();
    const hora = db.prepare("SELECT signed_at AS v FROM signature_requests WHERE id = ?").get(novo.id).v;
    db.prepare("UPDATE signature_requests SET signed_at = ? WHERE id = ?").run(assinou, novo.id);
    const aprovado = await dono("POST", `/contracts/${rasc.id}/status`, { status: "ativo" });
    db.prepare("UPDATE signature_requests SET signed_at = ? WHERE id = ?").run(hora, novo.id);
    assert.equal(aprovado.status, 200, JSON.stringify(aprovado.json));
    assert.deepEqual(quantos(), [1, 1, 4]);
    assert.equal((await doDia()).length, 0);
    assert.equal(aprovado.json.contract.schedule[0].dueDate, new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(assinou)));
    assert.equal(situacao(o.id).status, "accepted");
    const saleId = situacao(o.id).sale_id;
    const [ct] = (await rec("GET", `/contracts?patientId=${pid}`)).json.contracts;
    assert.deepEqual([ct.status, ct.totalCents, ct.paidCents, ct.installments, Boolean(ct.assinadoEm)], ["ativo", 100000, 0, 4, true]);
    assert.equal((await dono("GET", `/patients/${pid}`)).json.patient.stage, "em_tratamento");
    assert.equal(ct.assinaturaId, novo.id);
    const prova = (await dono("GET", `/assinaturas/${novo.id}/comprovante`)).json;
    assert.deepEqual([prova.rubrica, prova.integro], [true, true]);
    assert.match(prova.consent[0], /rubrica em todas as páginas/);
    // Quem assinou com o texto antigo não aceitou a rubrica: ela não aparece no documento dele.
    db.prepare("UPDATE signature_requests SET consent_version = '2026-12' WHERE id = ?").run(novo.id);
    const antiga = (await dono("GET", `/assinaturas/${novo.id}/comprovante`)).json;
    assert.equal(antiga.rubrica, false);
    assert.ok(antiga.consent[0].startsWith("Li o orçamento") && !/rubrica/.test(antiga.consent[0]));
    db.prepare("UPDATE signature_requests SET consent_version = '2026-12-30' WHERE id = ?").run(novo.id);
    const det = (await rec("GET", `/contracts/${ct.id}`)).json.contract;
    assert.deepEqual(det.combinado, pagamento);
    const dias = det.schedule.map((x) => x.dueDate);
    assert.equal(new Set(dias.map((d) => d.slice(0, 7))).size, 4, "uma por mês");
    assert.equal((await dono("PUT", `/contracts/${ct.id}`, { terms: "Mudei" })).code, "CONTRACT_SIGNED");
    assert.equal((await pub(novo.token, "/assinar", dados, chave)).code, "ALREADY_CLOSED", "assinar duas vezes não cria outra venda");
    assert.deepEqual(quantos(), [1, 1, 4]);
    const naFicha = (await dono("GET", `/patients/${pid}`)).json.proposals.find((x) => x.id === o.id);
    assert.ok(naFicha.saleId && naFicha.assinadoEm && naFicha.enviadoEm);

    // Receber quita primeiro o que vence antes.
    if (!(await rec("GET", "/caixa")).json.caixa) await rec("POST", "/caixa/abrir", { openingCents: 0 });
    assert.equal((await rec("POST", `/caixa/vendas/${saleId}/receber`, { pagamentos: [{ method: "pix", amountCents: 25000 }] })).status, 201);
    const pend = db.prepare("SELECT amount_cents AS v FROM transactions WHERE sale_id = ? AND status = 'pending' ORDER BY due_date").all(saleId).map((x) => x.v);
    assert.deepEqual(pend, [15000, 30000, 30000]);

    // Recusou: não vende. A clínica pode mandar de novo.
    const o2 = await criar();
    const l2 = await mandar(o2);
    await pub(l2.token, "/recusar", { motivo: "Vou pensar" }, await entrar(l2.token));
    assert.deepEqual({ ...situacao(o2.id) }, { status: "declined", sale_id: null });
    assert.equal(quantos()[0], 1);
    const l3 = await mandar(o2, { method: "cartao_credito", parcelas: 10, entradaCents: 0, primeira: "" });
    const c3 = await entrar(l3.token);
    // Vendido no balcão enquanto o link estava aberto: a assinatura não cria outra venda.
    assert.equal((await rec("POST", `/caixa/orcamentos/${o2.id}/vender`, { pagamentos: [], emAberto: true })).status, 201);
    assert.equal((await pub(l3.token, "/assinar", dados, c3)).code, "PROPOSAL_CLOSED");
    assert.equal(quantos()[0], 2);

    // No cartão é uma cobrança só, em N vezes.
    const o3 = await criar();
    const l4 = await mandar(o3, { method: "cartao_credito", parcelas: 10, entradaCents: 0, primeira: "" });
    assert.equal((await pub(l4.token, "/assinar", dados, await entrar(l4.token))).status, 201);
    const [r3] = await doDia();
    assert.equal((await dono("POST", `/contracts/${r3.id}/status`, { status: "ativo" })).status, 200);
    const cartao = db.prepare("SELECT amount_cents AS v, installments AS n, method AS m FROM transactions WHERE sale_id = ?").all(situacao(o3.id).sale_id);
    assert.deepEqual(cartao.map((x) => ({ ...x })), [{ v: 100000, n: 10, m: "cartao_credito" }]);

    // Desfazer a venda cancela o contrato junto. Recusar o rascunho não cria venda.
    assert.equal((await rec("POST", `/caixa/vendas/${situacao(o3.id).sale_id}/desfazer`, {})).status, 200);
    assert.equal(db.prepare("SELECT status FROM contracts WHERE id = ?").get(r3.id).status, "cancelado");
    const o5 = await criar();
    const l6 = await mandar(o5);
    assert.equal((await pub(l6.token, "/assinar", dados, await entrar(l6.token))).status, 201);
    const [r5] = await doDia();
    assert.equal((await dono("POST", `/contracts/${r5.id}/status`, { status: "cancelado" })).status, 200);
    assert.deepEqual({ ...situacao(o5.id) }, { status: "declined", sale_id: null });
    assert.equal((await doDia()).length, 0);

    // Se a venda não puder nascer, a assinatura fica guardada e a equipe vende pela ficha.
    const o4 = await criar();
    const l5 = await mandar(o4);
    const c5 = await entrar(l5.token);
    db.exec("CREATE TRIGGER teste_falha BEFORE INSERT ON sales BEGIN SELECT RAISE(ABORT, 'falha de teste'); END");
    const antes = quantos();
    try {
      assert.equal((await pub(l5.token, "/assinar", dados, c5)).status, 201);
    } finally {
      db.exec("DROP TRIGGER teste_falha");
    }
    assert.deepEqual(quantos(), antes, "nada pela metade");
    assert.deepEqual({ ...situacao(o4.id) }, { status: "accepted", sale_id: null });
    assert.equal(db.prepare("SELECT status FROM signature_requests WHERE id = ?").get(l5.id).status, "assinado");
  });

  await test("Site: privacidade, termos, cancelamento e contato sempre no ar, com os dados da empresa e sem CPF", async () => {
    const url = `${BASE}/c/dra-helena-vilar`;
    for (const [p, titulo] of [["politica-de-privacidade", "Política de Privacidade"], ["termos-de-uso", "Termos de Uso"], ["cancelamento-e-reembolso", "Cancelamento e Reembolso"], ["quem-somos-e-contato", "Quem Somos e Contato"]]) {
      const r = await fetch(`${url}/${p}`, { headers: { "User-Agent": "AdsBot-Google (+http://www.google.com/adsbot.html)" } });
      assert.equal(r.status, 200, p);
      assert.ok(!/noindex/i.test(r.headers.get("x-robots-tag") || ""));
      const html = await r.text();
      // Sem o build da tela o servidor devolve outra página: aí só o endereço é conferido.
      if (/og:title/.test(html)) assert.ok(html.includes(`<title>${titulo} · `), p);
    }
    const antes = db.prepare("SELECT cnpj, razao_social, responsavel_nome, responsavel_registro FROM clinics WHERE id = ?").get(C);
    const por = (cnpj) => db.prepare("UPDATE clinics SET cnpj = ?, razao_social = 'Clínica Fictícia Ltda', responsavel_nome = 'Ana Teste', responsavel_registro = 'CRBM 123' WHERE id = ?").run(cnpj, C);
    const empresa = async () => (await (await fetch(`${BASE}/api/public/clinic/dra-helena-vilar`)).json()).clinic.empresa;
    try {
      por("11.222.333/0001-81");
      assert.deepEqual(await empresa(), { razaoSocial: "Clínica Fictícia Ltda", cnpj: "11222333000181", responsavel: "Ana Teste", registro: "CRBM 123" });
      por("111.444.777-35");
      assert.equal((await empresa()).cnpj, "", "CPF no lugar do CNPJ não aparece no site");
    } finally {
      db.prepare("UPDATE clinics SET cnpj = ?, razao_social = ?, responsavel_nome = ?, responsavel_registro = ? WHERE id = ?").run(antes.cnpj, antes.razao_social, antes.responsavel_nome, antes.responsavel_registro, C);
    }
  });

  await test("Contrato: um termo por procedimento, do modelo da clínica, e a assinatura da clínica cifrada", async () => {
    const pid = await paciente("Tania Termos", { cpf: "", birthDate: "1990-05-10" });
    const fazer = async (nomes) => {
      const c = (await rec("POST", "/contracts", { kind: "paciente", patientId: pid, title: "Protocolo", items: nomes.map((name) => ({ name, qty: 1, unitCents: 10000 })) })).json.contract;
      return (await rec("GET", `/contracts/${c.id}`)).json;
    };
    const a = await fazer(["Toxina botulínica 3 regiões", "Botox retoque", "Peeling químico", "Massagem relaxante"]);
    assert.deepEqual(a.contract.termos.map((t) => t.titulo), ["Toxina botulínica", "Peeling"], "um por procedimento, sem repetir");
    assert.deepEqual(a.contract.semTermo, ["Massagem relaxante"]);
    for (const t of a.contract.termos) {
      assert.ok(t.texto.includes("Tania Termos") && t.texto.includes("O que pode acontecer"));
      assert.ok(!/\{\{|____|CPF|TERMO DE CONSENTIMENTO/.test(t.texto), t.texto);
    }
    const meu = (await dono("POST", "/modelos", { kind: "tcle", name: "Termo de consentimento para massagem", body: "Texto da casa para {{paciente.nome}}, com cuidado.", fields: [] })).json.modelo;
    const b = await fazer(["Massagem relaxante"]);
    assert.deepEqual([b.contract.termos, b.contract.semTermo], [[{ titulo: "massagem", texto: "Texto da casa para Tania Termos, com cuidado." }], []]);
    await dono("DELETE", `/modelos/${meu.id}`);
    assert.equal(b.clinic.assinatura, "");

    const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    assert.equal((await rec("PUT", "/configuracoes/assinatura", { png })).status, 403);
    assert.equal((await dono("PUT", "/configuracoes/assinatura", { png: "data:image/png;base64,AAAA" })).code, "INVALID_SIGNATURE");
    assert.equal((await dono("PUT", "/configuracoes/assinatura", { png })).json.assinatura, png);
    assert.ok(!db.prepare("SELECT assinatura_secret AS s FROM clinics WHERE id = ?").get(C).s.includes("iVBOR"), "cifrada no banco");
    assert.ok(!JSON.stringify((await rec("GET", "/context")).json).includes("iVBOR"));
    const c = await fazer(["Peeling"]);
    assert.equal(c.clinic.assinatura, png);
    assert.equal(c.clinic.assinatura_secret, undefined);
    const env = await rec("POST", "/assinaturas", { patientId: pid, title: "Contrato assinado", days: 3, text: `Contrato grande. ${"x".repeat(60000)} FIM`, assinadoPelaClinica: true });
    assert.equal(env.status, 201);
    const doc = await rec("GET", `/assinaturas/${env.json.assinatura.id}/documento`);
    assert.ok(doc.buf.toString("utf8").endsWith("FIM"), "contrato com muitos termos não é cortado");
    await dono("PUT", "/configuracoes/assinatura", { png: "" });
    const { clinic_sign_secret: guardada } = db.prepare("SELECT clinic_sign_secret FROM signature_requests WHERE id = ?").get(env.json.assinatura.id);
    assert.ok(guardada && !guardada.includes("iVBOR"), "o contrato enviado guarda a assinatura do dia");
  });

  await test("Aparência dos documentos: só a gestão muda, confere as opções e o recibo aceita todas", async () => {
    const { documentos: padrao } = (await dono("GET", "/configuracoes")).json;
    assert.equal(padrao.caixas, "antigo");
    assert.equal((await rec("PUT", "/configuracoes/documentos", { cor: "#112233" })).status, 403);
    assert.equal((await dono("PUT", "/configuracoes/documentos", { cor: "red;}" })).code, "INVALID_COLOR");
    assert.equal((await dono("PUT", "/configuracoes/documentos", { topo: "outro" })).code, "INVALID_OPTION");
    for (const logo of ["esquerda", "centro", "direita", "nao"]) for (const topo of ["linha", "faixa", "simples"]) {
      const d = (await dono("PUT", "/configuracoes/documentos", { logo, topo, cor: "#F2C94C", letra: "classica", rodape: "Rodapé da casa" })).json.documentos;
      assert.deepEqual([d.logo, d.topo, d.cor, d.tamanhoCaixa], [logo, topo, "#f2c94c", padrao.tamanhoCaixa]);
      const r = await rec("GET", "/recibos/tx_recibopago/pdf");
      assert.ok(r.status === 200 && r.buf.toString("latin1").includes("Rodap"));
    }
    assert.equal((await rec("GET", "/context")).json.clinic.aparenciaDocs.rodape, "Rodapé da casa");
    await dono("PUT", "/configuracoes/documentos", padrao);
  });

  await test("Site: destaca a parcela e informa o total junto; contrato de paciente tem nome padrão", async () => {
    const noSite = async (id) => (await (await fetch(`${BASE}/api/public/clinic/dra-helena-vilar`)).json()).services.find((x) => x.id === id);
    const s = (await dono("POST", "/studio/services", { name: "Pacote parcelado", durationMin: 30, priceCents: 98765 })).json.service;
    const um = await noSite(s.id);
    assert.deepEqual([um.parcelas, um.priceCents], [0, 98765], "sem parcelas, o preço à vista");
    assert.equal((await dono("POST", "/studio/services/massa", { ids: [s.id], acao: "parcelas", valor: 6 })).json.alterados, 1);
    const p = await noSite(s.id);
    assert.deepEqual([p.parcelas, p.parcelaCents, p.priceCents], [6, 16461, 98765]);
    assert.equal((await dono("PUT", `/studio/services/${s.id}`, { siteParcelas: 60 })).code, "INVALID_INSTALLMENTS");
    const pid = await paciente("Nina Nome");
    const ct = (await rec("POST", "/contracts", { kind: "paciente", patientId: pid, items: [{ serviceId: s.id, name: s.name, qty: 1, unitCents: 98765 }] })).json.contract;
    assert.match(ct.title, /^Contrato – Nina Nome – \d{2}\/\d{2}\/\d{4}$/);
    assert.equal(ct.descricao, "Pacote parcelado");
    assert.equal((await dono("POST", "/contracts", { kind: "convenio", clientName: "Empresa X", items: [{ name: "Peeling", unitCents: 100 }] })).code, "INVALID_TITLE");
  });

  await test("Contrato: validade de cada procedimento, nunca sem fim, e o parcelamento do cartão aparece", async () => {
    const pid = await paciente("Vitor Validade", { cpf: "168.995.350-09", birthDate: "1988-03-02" });
    const svc = async (name, validDays) => (await dono("POST", "/studio/services", { name, durationMin: 30, priceCents: 60000, validDays })).json.service;
    const [a, b, c] = [await svc("Procedimento noventa", 90), await svc("Procedimento cento e vinte", 120), await svc("Procedimento sem prazo", 0)];
    assert.deepEqual([a.validDays, c.validDays], [90, 0]);
    assert.equal((await dono("PUT", `/studio/services/${a.id}`, { ...a, validDays: 4000 })).code, "INVALID_VALIDITY");
    const fazer = async (l, extra = {}) => (await rec("POST", "/contracts", { kind: "paciente", patientId: pid, title: "Validade", startsOn: "2027-01-10", items: l.map((x) => ({ serviceId: x.id, name: x.name, qty: 1, unitCents: 60000 })), ...extra })).json.contract;
    const ct = await fazer([a, b]);
    assert.deepEqual([ct.endsOn, ct.items.map((i) => i.validDays)], [addDaysToDateStr("2027-01-10", 120), [90, 120]]);
    assert.deepEqual([ct.patient.cpf, ct.patient.birthDate], ["16899535009", "1988-03-02"]);
    assert.equal((await fazer([c])).endsOn, addDaysToDateStr("2027-01-10", 180), "sem prazo no cadastro: 180 dias");
    assert.equal((await fazer([a], { endsOn: "2027-02-01" })).endsOn, "2027-02-01");
    db.prepare("UPDATE contracts SET ends_on = NULL WHERE id = ?").run(ct.id);
    assert.equal((await rec("PUT", `/contracts/${ct.id}`, { title: "Validade" })).json.contract.endsOn, null, "mexer em outra coisa não muda o prazo");
    assert.equal((await rec("PUT", `/contracts/${ct.id}`, { endsOn: null })).json.contract.endsOn, addDaysToDateStr("2027-01-10", 120));
  });

  await test("Texto do contrato: cláusula por cláusula, padrão da clínica só nos próximos e contrato fechado não muda", async () => {
    const pid = await paciente("Clausula Teste");
    const novo = async () => (await rec("POST", "/contracts", { kind: "paciente", patientId: pid, title: "Contrato de texto", items: [{ name: "Item", qty: 1, unitCents: 10000 }] })).json.contract;
    const a = await novo();
    assert.equal(a.clausulas.length, 20);
    for (const t of ["Consentimento", "Riscos", "Desistência", "Uso de Imagem"]) assert.ok(a.clausulas.some((c) => c.titulo.includes(t)), t);
    assert.ok(a.clausulas[0].texto.includes("{{servicos}}"));
    const minha = [{ titulo: "Do Teste", texto: "Primeiro.\n\nSegundo." }, a.clausulas[1]];
    const b = await rec("PUT", `/contracts/${a.id}`, { clausulas: minha });
    assert.deepEqual(b.json.contract.clausulas, minha);
    assert.equal(b.json.contract.totalCents, 10000);
    for (const ruim of [[], [{ titulo: "", texto: "x" }], [{ titulo: "x", texto: "" }], "texto"]) assert.equal((await rec("PUT", `/contracts/${a.id}`, { clausulas: ruim })).code, "INVALID_CLAUSES");
    // Já nasce com o texto escrito no formulário; texto ruim não cria nada.
    const base = { kind: "paciente", patientId: pid, title: "Escrito antes", items: [{ name: "Item", qty: 1, unitCents: 10000 }] };
    assert.deepEqual((await rec("POST", "/contracts", { ...base, clausulas: minha })).json.contract.clausulas, minha);
    const quantos = () => db.prepare("SELECT COUNT(*) AS n FROM contracts WHERE patient_id = ?").get(pid).n;
    const antes = quantos();
    assert.equal((await rec("POST", "/contracts", { ...base, clausulas: [{ titulo: "Só título", texto: "" }] })).code, "INVALID_CLAUSES");
    assert.equal(quantos(), antes);
    const conv = (await dono("GET", "/contracts/padrao")).json.convenio;
    const emp = await dono("POST", "/contracts", { kind: "convenio", clientType: "empresa", clientName: "Empresa Teste", title: "Convênio", items: [{ name: "Item", qty: 1, unitCents: 5000 }], clausulas: conv.slice(0, 3) });
    assert.equal(emp.json.contract?.clausulas.length, 3, JSON.stringify(emp.json));
    assert.equal((await rec("PUT", "/contracts/padrao", { clausulas: minha })).status, 403);
    assert.equal((await dono("PUT", "/contracts/padrao", { clausulas: [minha[0]] })).json.proprio, true);
    assert.equal((await novo()).clausulas.length, 1);
    assert.equal((await rec("GET", `/contracts/${a.id}`)).json.contract.clausulas.length, 2, "o que já existe não muda");
    assert.equal((await dono("PUT", "/contracts/padrao", { clausulas: null })).json.proprio, false);
    assert.equal((await novo()).clausulas.length, 20);
    await rec("POST", `/contracts/${a.id}/status`, { status: "cancelado" });
    assert.equal((await rec("PUT", `/contracts/${a.id}`, { clausulas: minha })).code, "CONTRACT_CLOSED");
  });

  await test("Documento com escolha: sem marcar não assina, e a resposta fica no texto assinado", async () => {
    const pid = await paciente("Escolha Teste", { cpf: "39053344705" });
    const env = await rec("POST", "/assinaturas", { patientId: pid, title: "Contrato com escolha", days: 3, text: "Texto do contrato.\n\n( ) Autorizo, sem rosto ( ) Autorizo ( ) Não autorizo\n\n( ) isto é texto comum" });
    const token = env.json.link.split("/assinar/")[1];
    const pub = async (acao, body, chave = "") => {
      const r = await fetch(`${BASE}/api/public/assinar/${token}${acao}`, { method: "POST", headers: { "Content-Type": "application/json", "X-Assinatura-Chave": chave }, body: JSON.stringify(body) });
      const json = await r.json();
      return { status: r.status, json, code: json.code };
    };
    const ent = (await pub("/entrar", { cpf: "39053344705" })).json;
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(400, 7)]).toString("base64");
    const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(1500, 7)]).toString("base64");
    const ok = { nome: "Escolha Teste", cpf: "39053344705", relacao: "paciente", assinatura: png, selfie: jpg, aceiteDocumento: true, aceiteSelfie: true };
    for (const escolhas of [undefined, [], [3], ["1"]]) assert.equal((await pub("/assinar", { ...ok, escolhas }, ent.chave)).code, "REQUIRED_FIELD");
    const r = await pub("/assinar", { ...ok, escolhas: [2] }, ent.chave);
    assert.equal(r.status, 201, JSON.stringify(r.json));
    const comp = (await med("GET", `/assinaturas/${env.json.assinatura.id}/comprovante`)).json;
    assert.equal(comp.integro, true);
    assert.match(comp.text, /\( \) Autorizo, sem rosto \( \) Autorizo \(X\) Não autorizo\n\n\( \) isto é texto comum/);
  });

  await test("Site: partes, páginas, rascunho, fotos e conflito", async () => {
    const pub = async () => (await fetch(`${BASE}/api/public/clinic/dra-helena-vilar`)).json();
    const antes = await pub();
    assert.deepEqual(antes.site.paginas.map((p) => p.endereco), [""]);
    assert.deepEqual(antes.site.paginas[0].blocos.map((b) => b.tipo).slice(0, 3), ["capa", "faixa", "servicos"]);
    assert.equal((await rec("GET", "/site")).status, 403);
    assert.equal((await med("PUT", "/site", {})).status, 403);
    const g = (await dono("GET", "/site")).json;
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64").toString("base64");
    const foto = (await dono("POST", "/midia", { alvo: "site", file: { name: "a.png", mime: "image/png", dataBase64: png } })).json.url;
    const site = structuredClone(g.site);
    const capa = site.paginas[0].blocos[0];
    delete capa.dados.imagem; delete capa.dados.apoio;
    capa.dados.titulo = "Título pelo editor";
    site.paginas[0].blocos[1].oculto = true;
    site.paginas[0].blocos[1].dados = { linhas: "Segredo escondido" };
    const nova = (id, titulo, publicada, dados) => ({ id, titulo, endereco: "", publicada, noMenu: true, blocos: [{ id: `b${id}`, tipo: "foto_texto", dados }, { id: "capa_x", tipo: "inventado", dados: {} }] });
    site.paginas.push(nova("p_um", "Ação & Beleza", true, { titulo: "<b>oi</b>", imagem: foto, extra: 1, botao: { texto: "Ir", acao: "link", destino: "https://exemplo.com/a" } }), nova("p_dois", "Rascunho", false, { titulo: "Ainda não" }));
    const put = (x, versao = g.versao) => dono("PUT", "/site", { site: x, versao });
    const com = (fn) => { const x = structuredClone(site); fn(x); return x; };
    assert.equal((await put(com((x) => { x.paginas[1].blocos[0].dados.botao.destino = "javascript:alert(1)"; }))).code, "INVALID_LINK");
    assert.equal((await put(com((x) => { x.paginas[1].blocos[0].dados.imagem = "/midia/outra/img_a.png"; }))).code, "INVALID_IMAGE");
    assert.equal((await put(com((x) => { x.paginas[2].titulo = "acao beleza"; }))).code, "ADDRESS_IN_USE");
    assert.equal((await put(com((x) => { x.paginas.shift(); }))).code, "HOME_REQUIRED");
    const ok = await put(site);
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.equal((await put(site)).code, "SITE_CHANGED");
    const d = await pub();
    assert.equal(d.clinic.heroHeadline, "Título pelo editor");
    assert.equal(d.clinic.heroImage, antes.clinic.heroImage, "foto da capa não mexida fica");
    assert.ok(!JSON.stringify(d).includes("Segredo escondido") && !JSON.stringify(d).includes("Ainda não"));
    assert.deepEqual(d.site.paginas.map((p) => p.endereco), ["", "acao-beleza"]);
    assert.deepEqual(d.site.paginas[1].blocos.map((b) => [b.tipo, Object.keys(b.dados).sort().join()]), [["foto_texto", "botao,imagem,titulo"]]);
    assert.equal((await fetch(BASE + foto)).status, 200);
    const s2 = structuredClone(ok.json.site);
    s2.paginas.length = 1;
    s2.paginas[0].blocos[1] = { ...s2.paginas[0].blocos[1], oculto: false, dados: {} };
    s2.paginas[0].blocos[0].dados.titulo = antes.clinic.heroHeadline;
    assert.equal((await put(s2, ok.json.versao)).status, 200);
    assert.equal((await fetch(BASE + foto)).status, 404, "foto que saiu do site sai do ar");
    assert.deepEqual((await pub()).site, antes.site);
  });

  await test("Atualizador: só vai para a frente, preserva os dados e desfaz se falhar", async () => {
    const { versaoNova, instalar } = await import("./atualizar.mjs");
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "atualiza-"));
    const [A, N] = ["a".repeat(40), "b".repeat(40)];
    const por = (dir, arqs) => { for (const [f, t] of Object.entries(arqs)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), t); } };
    const app = path.join(tmp, "app");
    por(app, { VERSAO: `${A} 2026-12-01T00:00:00Z`, "server/index.mjs": "velho", "package-lock.json": "1", "node_modules/express/x": "1", "dist/index.html": "velho", "data/pulso.sqlite": "dados", "data/chave": "k", ".env": "S=1", "meu.txt": "meu" });
    por(path.join(tmp, "pac", "repo"), { VERSAO: `${N} 2026-12-20T00:00:00Z`, "server/index.mjs": "novo", "package-lock.json": "1", "data/pulso.sqlite": "NÃO", ".env": "NÃO" });
    spawnSync("tar", ["-czf", path.join(tmp, "p.tgz"), "-C", path.join(tmp, "pac"), "repo"]);
    let status = "ahead";
    const srv = http.createServer((q, r) => {
      if (q.url.startsWith("/commits")) return r.end(JSON.stringify({ sha: N, commit: { committer: { date: "2026-12-20T00:00:00Z" } } }));
      if (q.url.startsWith("/compare")) return r.end(JSON.stringify({ status }));
      return r.end(fs.readFileSync(path.join(tmp, "p.tgz")));
    });
    await new Promise((f) => srv.listen(0, "127.0.0.1", f));
    const u = `http://127.0.0.1:${srv.address().port}`;
    const github = { api: u, pacote: () => `${u}/p` };
    const le = (f) => fs.readFileSync(path.join(app, f), "utf8");
    try {
      assert.equal(await versaoNova(app, github), N);
      status = "behind"; assert.equal(await versaoNova(app, github), null);
      status = "diverged"; assert.equal(await versaoNova(app, github), N);
      por(app, { VERSAO: `${A} 2026-12-25T00:00:00Z` }); assert.equal(await versaoNova(app, github), null, "não volta no tempo");
      await assert.rejects(instalar(app, N, { github, montar: () => { throw new Error("quebrou"); } }), /quebrou/);
      assert.equal(le("server/index.mjs"), "velho");
      assert.equal(le("node_modules/express/x"), "1");
      await instalar(app, N, { github, montar: (dir, pacotes) => { assert.equal(pacotes, false); por(dir, { "dist/index.html": "novo" }); } });
      assert.deepEqual(["server/index.mjs", "dist/index.html", "data/pulso.sqlite", "data/chave", ".env", "meu.txt", "node_modules/express/x", "data/antes-da-atualizacao/pulso.sqlite", ".atualizacao/anterior/server/index.mjs"].map(le), ["novo", "novo", "dados", "k", "S=1", "meu", "1", "dados", "velho"]);
      assert.equal(await versaoNova(app, github), null);
    } finally {
      srv.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await test("Empresas: cadastro vazio com convite; quem administra não vê os dados; suspender tira do ar", async () => {
    const http1 = async (method, url, { cookie = "", clinic, body } = {}) => {
      const r = await fetch(`${BASE}${url}`, { method, headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}), ...(clinic ? { "X-Clinic-Id": clinic } : {}) }, body: body ? JSON.stringify(body) : undefined });
      return { status: r.status, json: await r.json().catch(() => null), cookie: (r.headers.get("set-cookie") || "").split(";")[0] };
    };
    db.prepare("UPDATE users SET dono_sistema = (id = 'usr_admin')").run();
    // Equipe não chega perto.
    for (const quem of [rec, med]) assert.equal((await quem("GET", "/empresas")).code, "SYSTEM_OWNER_ONLY");
    assert.equal((await http1("GET", "/api/admin/empresas")).status, 401);
    assert.equal((await dono("POST", "/empresas", { nome: "Bela Pele" })).code, "INVALID_NAME");
    const r = await dono("POST", "/empresas", { nome: "Bela Pele", cidade: "Recife", uf: "PE", responsavel: "Marta Teste", email: "Marta@Bela.test" });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    const id = r.json.id;
    const linha = r.json.empresas.find((e) => e.id === id);
    assert.equal(linha.situacao, "aguardando");
    assert.ok(!r.json.empresas.some((e) => e.id === C), "clínica de exemplo fora da lista");
    const nova = db.prepare("SELECT * FROM clinics WHERE id = ?").get(id);
    assert.deepEqual([nova.pix_key, nova.whatsapp, nova.deposit_required, nova.is_demo, nova.empresa, nova.testimonials_json], ["", "", 0, 0, 1, "[]"], "nada copiado da outra clínica");
    for (const t of ["patients", "services", "professionals", "clinic_members"]) assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE clinic_id = ?`).get(id).n, 0, t);
    // Quem cadastrou não entra nela.
    const donoCookie = (await http1("POST", "/api/auth/demo-login", { body: {} })).cookie;
    assert.equal((await http1("GET", "/api/admin/patients", { cookie: donoCookie, clinic: id })).json.code, "CLINIC_FORBIDDEN");
    // Convite novo anula o anterior; o banco não guarda o link.
    const t1 = r.json.convite.link.split("/convite/")[1];
    const t2 = (await dono("POST", `/empresas/${id}/convite`, { responsavel: "Marta Teste", email: "marta@bela.test" })).json.convite.link.split("/convite/")[1];
    assert.ok(!JSON.stringify(db.prepare("SELECT * FROM empresa_convites").all()).includes(t2));
    assert.equal((await http1("GET", `/api/auth/convite/${t1}`)).status, 404);
    const info = (await http1("GET", `/api/auth/convite/${t2}`)).json;
    assert.deepEqual([info.empresa, info.email, info.temConta], ["Bela Pele", "marta@bela.test", false]);
    assert.equal((await http1("POST", `/api/auth/convite/${t2}`, { body: { senha: "curta" } })).json.code, "WEAK_PASSWORD");
    const ac = await http1("POST", `/api/auth/convite/${t2}`, { body: { nome: "Marta T.", senha: "senha-da-marta-1" } });
    assert.equal(ac.status, 201, JSON.stringify(ac.json));
    assert.equal((await http1("POST", `/api/auth/convite/${t2}`, { body: { senha: "senha-da-marta-1" } })).status, 404, "convite vale uma vez");
    const M = { cookie: ac.cookie };
    const me = (await http1("GET", "/api/auth/me", M)).json;
    assert.deepEqual([me.activeClinicId, me.clinics.length, me.clinics[0].role, me.user.donoSistema], [id, 1, "owner", false]);
    assert.equal((await http1("GET", "/api/admin/primeiro-acesso", M)).json.modo, "completar");
    assert.equal((await http1("GET", "/api/admin/patients", { ...M, clinic: C })).json.code, "CLINIC_FORBIDDEN");
    assert.equal((await http1("GET", "/api/admin/empresas", M)).json.code, "SYSTEM_OWNER_ONLY");
    assert.equal((await http1("POST", "/api/admin/agency/clinics", { ...M, body: { name: "Outra" } })).json.code, "SYSTEM_OWNER_ONLY");
    assert.equal((await http1("POST", "/api/admin/patients", { ...M, body: { name: "Paciente da Marta", phone: "81999990000" } })).status, 201);
    // Depois de aceito: nem convite novo nem apagar. A lista não traz paciente nenhum.
    assert.equal((await dono("POST", `/empresas/${id}/convite`, { responsavel: "Eu Mesmo", email: "eu@x.test" })).code, "ALREADY_ACCEPTED");
    assert.equal((await dono("DELETE", `/empresas/${id}`)).code, "IN_USE");
    assert.ok(!(await dono("GET", "/empresas")).buf.toString().includes("Paciente da Marta"));
    // Suspender: equipe fora, site fora, automático parado, dados guardados. Reativar devolve tudo.
    assert.equal((await http1("GET", `/api/public/clinic/${nova.slug}`)).status, 200);
    assert.equal((await dono("PUT", `/empresas/${id}/suspensao`, { suspensa: true })).status, 200);
    assert.equal((await http1("GET", "/api/admin/patients", M)).json.code, "CLINIC_SUSPENDED");
    assert.equal((await http1("GET", "/api/admin/patients", { ...M, clinic: id })).json.code, "CLINIC_SUSPENDED");
    assert.equal((await http1("GET", `/api/public/clinic/${nova.slug}`)).status, 404);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM patients WHERE clinic_id = ?").get(id).n, 1);
    await dono("PUT", `/empresas/${id}/suspensao`, { suspensa: false });
    assert.equal((await http1("GET", "/api/admin/patients", M)).json.patients.length, 1);
    // Segunda empresa para quem já tem conta: confirma a senha dela, sem trocar e sem abrir sessão.
    const r2 = await dono("POST", "/empresas", { nome: "Bela Pele Sul", responsavel: "Marta Teste", email: "marta@bela.test" });
    const t3 = r2.json.convite.link.split("/convite/")[1];
    assert.equal((await http1("GET", `/api/auth/convite/${t3}`)).json.temConta, true);
    assert.equal((await http1("POST", `/api/auth/convite/${t3}`, { body: { senha: "outra-senha-qualquer" } })).status, 401);
    const ac2 = await http1("POST", `/api/auth/convite/${t3}`, { body: { senha: "senha-da-marta-1" } });
    assert.deepEqual([ac2.status, ac2.json.entrou, ac2.cookie], [201, false, ""]);
    // Com uma suspensa e outra aberta, entra na aberta.
    await dono("PUT", `/empresas/${id}/suspensao`, { suspensa: true });
    assert.equal((await http1("GET", "/api/auth/me", M)).json.activeClinicId, r2.json.id);
    assert.equal((await http1("GET", "/api/admin/patients", M)).json.patients.length, 0);
    // Convite vencido não vale; cadastro nunca usado pode sair.
    const r3 = await dono("POST", "/empresas", { nome: "Engano", responsavel: "Ana Teste", email: "ana@engano.test" });
    db.prepare("UPDATE empresa_convites SET expires_at = '2020-01-01' WHERE clinic_id = ?").run(r3.json.id);
    assert.equal((await http1("GET", `/api/auth/convite/${r3.json.convite.link.split("/convite/")[1]}`)).status, 404);
    assert.equal((await dono("DELETE", `/empresas/${r3.json.id}`)).status, 200);
    // Empresa própria: entra direto e não dá para suspender a si mesmo.
    const r4 = await dono("POST", "/empresas", { nome: "Minha Filial", minha: true });
    assert.equal(r4.json.convite, null);
    assert.equal((await dono("PUT", `/empresas/${r4.json.id}/suspensao`, { suspensa: true })).code, "OWN_CLINIC");
    for (const x of [id, r2.json.id, r4.json.id]) db.prepare("DELETE FROM clinics WHERE id = ?").run(x);
  });

  await test("Cores do site: paleta pronta, cores próprias e só cor de verdade", async () => {
    const antes = db.prepare("SELECT palette, primary_color FROM clinics WHERE id = ?").get(C);
    const minhas = "propria:#8e6276:#402c35:#fdf8fa";
    assert.equal((await dono("PATCH", "/studio/clinic", { palette: minhas })).status, 200);
    const site = await (await fetch(`${BASE}/api/public/clinic/dra-helena-vilar`)).json();
    assert.equal(site.clinic.palette, minhas);
    assert.equal(site.clinic.primaryColor, "#8e6276");
    assert.equal((await dono("PATCH", "/studio/clinic", { palette: "propria:red;}:#402c35:#fdf8fa" })).code, "INVALID_COLORS");
    await dono("PATCH", "/studio/clinic", { palette: "esmeralda", primaryColor: "#8e6276" });
    assert.equal(db.prepare("SELECT primary_color AS v FROM clinics WHERE id = ?").get(C).v, "#0f766e", "a cor acompanha a paleta");
    db.prepare("UPDATE clinics SET palette = ?, primary_color = ? WHERE id = ?").run(antes.palette, antes.primary_color, C);
  });

  await test("Lixeira: apagar e restaurar qualquer tipo devolve o banco igual, sem nada solto", async () => {
    const { TIPOS } = await import("../server/lixeira.mjs");
    const FORA = new Set(["audit_log", "change_log", "lixeira", "sessions"]);
    const tabelas = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((t) => t.name).filter((t) => !FORA.has(t));
    // Só a data da última mudança pode ser outra depois de ir e voltar.
    const retrato = () => new Map(tabelas.map((t) => [t, db.prepare(`SELECT * FROM ${t}`).all().map(({ updated_at, ...l }) => JSON.stringify(l)).sort().join("\n")]));
    const contas = {};
    const pl = await paciente("Lixeira Exemplos");
    const al = atendimento(pl);
    const põe = (t, o) => db.prepare(`INSERT INTO ${t} (${Object.keys(o).join(", ")}) VALUES (${Object.keys(o).map(() => "?").join(", ")})`).run(...Object.values(o));
    const comum = (id) => ({ id, clinic_id: C, patient_id: pl });
    põe("recepcao_tarefas", { ...comum("trf_lix"), appointment_id: al, kind: "avisar", title: "Ligar", created_at: agora() });
    põe("patient_photos", { ...comum("fot_lix"), appointment_id: al, momento: "antes", area: "facial", angulo: "frente", taken_on: hoje, mime: "image/jpeg", size_bytes: 1, sha256: "x", created_at: agora() });
    põe("anexos", { ...comum("anx_lix"), appointment_id: al, title: "Anexo", file_name: "a.pdf", file_path: "x", file_mime: "application/pdf", created_at: agora() });
    põe("exames", { ...comum("exa_lix"), appointment_id: al, name: "Exame", status: "pedido", requested_at: agora() });
    põe("patient_allergies", { ...comum("alg_ex"), substance: "Fictícia", verified_at: agora(), updated_at: agora() });
    põe("patient_medications", { ...comum("med_ex"), name: "Fictício", verified_at: agora(), updated_at: agora() });
    const foi = retrato();
    for (const [tipo, d] of Object.entries(TIPOS)) {
      const linhas = db.prepare(`SELECT r.id FROM ${d.tabela} r WHERE r.clinic_id = ? ${d.onde ? `AND ${d.onde}` : ""} ORDER BY r.rowid`).all(C).filter((_x, i, l) => i < 6 || i >= l.length - 8);
      contas[tipo] = [0, 0];
      for (const { id } of linhas) {
        const previa = await dono("GET", `/lixeira/previa?tipo=${tipo}&id=${encodeURIComponent(id)}`);
        assert.equal(previa.status, 200, `${tipo} ${JSON.stringify(previa.json)}`);
        const r = await dono("POST", "/lixeira", { tipo, id, motivo: "teste" });
        if (previa.json.impedimento) {
          assert.deepEqual([r.status, r.code], [409, "DELETE_BLOCKED"], tipo);
          contas[tipo][1] += 1;
          continue;
        }
        assert.equal(r.status, 201, `${tipo} ${JSON.stringify(r.json)}`);
        assert.equal(db.prepare(`SELECT 1 FROM ${d.tabela} WHERE id = ?`).get(id), undefined);
        assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), [], tipo);
        const v = await dono("POST", `/lixeira/${r.json.id}/restaurar`);
        assert.equal(v.status, 200, `${tipo} ${JSON.stringify(v.json)}`);
        const ficou = retrato();
        for (const t of tabelas) if (ficou.get(t) !== foi.get(t)) {
          const a = new Set(foi.get(t).split("\n"));
          assert.fail(`${tipo} mudou ${t}: ${ficou.get(t).split("\n").filter((x) => !a.has(x)).slice(0, 2).join("\n")}\nantes: ${[...a].filter((x) => !ficou.get(t).includes(x)).slice(0, 2).join("\n")}`);
        }
        contas[tipo][0] += 1;
      }
    }
    const vazios = Object.entries(contas).filter(([, [f, b]]) => !f && !b).map(([t]) => t);
    if (process.env.VERBOSO) console.log(contas);
    assert.deepEqual(vazios, [], "todo tipo precisa de um exemplo");
  });

  await test("Lixeira: só a gestão, venda leva o dinheiro junto, prontuário fica guardado e o horário ocupado não volta", async () => {
    if (!(await rec("GET", "/caixa")).json.caixa) await rec("POST", "/caixa/abrir", { openingCents: 0 });
    const pid = await paciente("Lixeira Têste");
    const s = (await rec("POST", "/caixa/vendas", { patientId: pid, itens: [{ kind: "servico", id: servico.id, qty: 1 }], pagamentos: [{ method: "pix", amountCents: servico.price_cents }] })).json.venda;
    const venda = { tipo: "venda", id: s.id };
    for (const quem of [rec, med]) {
      assert.equal((await quem("POST", "/lixeira", venda)).status, 403);
      assert.equal((await quem("GET", "/lixeira/registros?tipo=nota")).status, 403);
    }
    assert.equal((await dono("GET", "/lixeira/registros?tipo=__proto__")).code, "INVALID_TYPE");
    assert.equal((await dono("GET", "/lixeira/registros?tipo=venda&q=teste")).json.itens.filter((x) => x.id === s.id).length, 1, "busca sem acento");
    const tx = db.prepare("SELECT id FROM transactions WHERE sale_id = ? AND status = 'paid'").get(s.id).id;
    assert.match((await dono("POST", "/lixeira", { tipo: "lancamento", id: tx })).json.error, /Apague a venda/);
    const pv = (await dono("GET", `/lixeira/previa?tipo=venda&id=${s.id}`)).json;
    assert.equal(pv.protegido, false);
    assert.equal(pv.junto.reduce((t, x) => t + x.pagoCents, 0), servico.price_cents);
    const numero = db.prepare("SELECT number FROM contracts WHERE sale_id = ?").get(s.id).number;
    const lix = (await dono("POST", "/lixeira", venda)).json.id;
    assert.equal(db.prepare("SELECT 1 FROM transactions WHERE id = ?").get(tx), undefined);
    const outro = (await rec("POST", "/contracts", { kind: "paciente", patientId: pid, title: "Depois", items: [{ name: "Item", qty: 1, unitCents: 1000 }] })).json.contract;
    assert.notEqual(outro.number, numero, "número na lixeira não se repete");
    assert.equal((await rec("DELETE", `/lixeira/${lix}`)).status, 403);
    assert.equal((await dono("DELETE", `/lixeira/${lix}`)).status, 200);
    assert.equal((await dono("POST", `/lixeira/${lix}/restaurar`)).status, 404);

    // Prontuário: pede motivo, restaura, mas não se apaga de vez nem deixa apagar o paciente.
    const al = db.prepare("INSERT INTO patient_allergies (id, clinic_id, patient_id, substance, verified_at, updated_at) VALUES ('alg_lix', ?, ?, 'Fictícia', ?, ?) RETURNING id").get(C, pid, agora(), agora()).id;
    assert.equal((await dono("POST", "/lixeira", { tipo: "alergia", id: al })).code, "REASON_REQUIRED");
    const guardada = (await dono("POST", "/lixeira", { tipo: "alergia", id: al, motivo: "paciente errado" })).json.id;
    assert.equal((await dono("DELETE", `/lixeira/${guardada}`)).code, "RETENTION");
    assert.ok(JSON.stringify((await dono("GET", `/patients/${pid}/export`)).json.registros_na_lixeira).includes("Fictícia"));
    assert.equal((await dono("DELETE", `/patients/${pid}`)).json.archived, true);
    assert.equal((await dono("POST", `/lixeira/${guardada}/restaurar`)).status, 200);

    // Horário futuro que outro atendimento ocupou: nada volta pela metade.
    const cria = (id) => db.prepare("INSERT INTO appointments (id, clinic_id, patient_id, professional_id, kind, title, starts_at, ends_at, duration_min, status, confirm_token, triage_token, created_at, updated_at) VALUES (?, ?, ?, ?, 'consultation', 'x', '2031-01-01T12:00:00.000Z', '2031-01-01T13:00:00.000Z', 60, 'scheduled', ?, ?, ?, ?)").run(id, C, pid, prof, `c${id}`, `t${id}`, agora(), agora());
    cria("apt_lix1");
    const h = (await dono("POST", "/lixeira", { tipo: "atendimento", id: "apt_lix1" })).json.id;
    cria("apt_lix2");
    assert.equal((await dono("POST", `/lixeira/${h}/restaurar`)).code, "SLOT_TAKEN");
    assert.equal(db.prepare("SELECT 1 FROM appointments WHERE id = 'apt_lix1'").get(), undefined);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM lixeira WHERE id = ?").get(h).n, 1);
  });

  await test("Aplicativo Android: vínculo só com digital válida, guarda a resposta e aguenta o GitHub fora do ar", async () => {
    const { createAplicativoRouter, repositorioDe } = await import("../server/aplicativo.mjs");
    const { default: express } = await import("express");
    for (const u of ["https://github.com/dono/repo.git", "git@github.com:dono/repo.git", "https://github.com/dono/repo"]) assert.equal(repositorioDe(`[core]\n\tbare = false\n[remote "origin"]\n\turl = ${u}\n\tfetch = x\n`), "dono/repo");
    assert.equal(repositorioDe('[remote "origin"]\n\turl = /outra/pasta\n'), "");
    const sha256 = Array(32).fill("AB").join(":");
    const ver = async (buscar, repositorio = "dono/repo") => {
      const a = express().use(createAplicativoRouter({ repositorio, buscar })).listen(0, "127.0.0.1");
      await new Promise((r) => a.once("listening", r));
      const le = async (u) => (await fetch(`http://127.0.0.1:${a.address().port}${u}`)).json();
      const r = [await le("/.well-known/assetlinks.json"), await le("/api/public/aplicativo")];
      a.close();
      return r;
    };
    let vezes = 0;
    const [v, p] = await ver(async () => { vezes += 1; return Response.json({ versao: 7, sha256 }); });
    assert.equal(v[0].target.package_name, "app.atendimentoestetica");
    assert.deepEqual(v[0].target.sha256_cert_fingerprints, [sha256]);
    assert.deepEqual([p.versao, vezes], [7, 1], "uma busca só");
    for (const ruim of [async () => Response.json({ versao: 7, sha256: "x" }), async () => new Response("", { status: 404 }), async () => { throw new Error("sem rede"); }]) assert.deepEqual(await ver(ruim), [[], { versao: null, link: "" }]);
    assert.deepEqual((await ver(() => assert.fail("não busca"), ""))[0], []);
  });

  await test("WhatsApp: a primeira mensagem abre a ficha na coluna Contato do funil, uma vez só", async () => {
    const { createWhatsAppService } = await import("../server/whatsapp.mjs");
    const wa = createWhatsAppService(db, { dataDir: path.join(dir, "wa-funil") });
    const chega = (phone, text, extra = {}) => wa.handleInbound(C, { phone, name: "Lia Contato", text, ...extra });
    const fichas = (fone) => db.prepare("SELECT id, name, stage, source, phone FROM patients WHERE clinic_id = ? AND substr(phone, -8) = ?").all(C, fone.slice(-8));
    chega("5511900001234", "Oi, quanto custa?");
    const [f] = fichas("5511900001234");
    assert.deepEqual([f.name, f.stage, f.source], ["Lia Contato", "contato", "whatsapp"]);
    const etapas = (await dono("GET", "/patients")).json;
    assert.ok(JSON.stringify(etapas.stages || (await dono("GET", "/context")).json).includes('"contato"'), "a coluna existe");
    assert.equal((await dono("POST", `/patients/${f.id}/stage`, { stage: "avaliado" })).status, 200);
    chega("5511900001234", "Voltei");
    assert.deepEqual(fichas("5511900001234").map((x) => x.stage), ["avaliado"], "não duplica nem volta de etapa");
    // Quem já tem ficha só é ligado à conversa.
    const antigo = await paciente("Nina Antiga", { phone: "11900005678", stage: "retorno_vip" });
    const r = chega("5511900005678", "Olá");
    assert.deepEqual(fichas("5511900005678").map((x) => [x.id, x.stage]), [[antigo, "retorno_vip"]]);
    assert.equal(db.prepare("SELECT patient_id AS p FROM wa_contacts WHERE id = ?").get(r.contactId).p, antigo);
    // Sem o número real, a ficha nasce com o telefone vazio.
    const l = chega("98765432109876", "Oi", { jid: "98765432109876@lid" });
    assert.equal(db.prepare("SELECT p.phone FROM patients p JOIN wa_contacts c ON c.patient_id = p.id WHERE c.id = ?").get(l.contactId).phone, "");
  });

  await test("Procedimento e pacote: formas de pagamento no site e receita padrão só no painel", async () => {
    const receita = [{ medication: "Creme fictício", dosage: "camada fina", instructions: "À noite", notificationNumber: "123" }, { medication: " " }];
    const s = await dono("POST", "/studio/services", { name: "Peeling fictício", priceCents: 30000, formas: ["cartao_credito", "pix", "fiado"], receita });
    assert.equal(s.status, 201, JSON.stringify(s.json));
    assert.deepEqual(s.json.service.formas, ["pix", "cartao_credito"]);
    assert.deepEqual(s.json.service.receita.map((x) => [x.medication, x.notificationNumber]), [["Creme fictício", ""]]);
    const r = await dono("PUT", `/studio/services/${s.json.service.id}`, { name: "Peeling fictício 2" });
    assert.deepEqual([r.json.service.formas.length, r.json.service.receita.length], [2, 1], "salvar sem mexer mantém");
    const slug = db.prepare("SELECT slug FROM clinics WHERE id = ?").get(C).slug;
    const site = await (await fetch(`${BASE}/api/public/clinic/${slug}`)).json();
    const no = JSON.stringify(site);
    assert.ok(no.includes('"formas":["pix","cartao_credito"]'), no.slice(0, 200));
    assert.ok(!no.includes("Creme fictício"), "a receita não vai para o site");
    const pl = await dono("POST", "/planos", { kind: "pacote", name: "Pacote fictício", items: [{ serviceId: s.json.service.id, sessions: 2 }], priceCents: 50000, receita });
    assert.equal(pl.json.plano.receita.length, 1, JSON.stringify(pl.json));
  });

  await test("Página do orçamento: mostra as parcelas e leva direto para assinar enquanto o link vale", async () => {
    const pid = await paciente("Pedro Página", { cpf: "", birthDate: "1990-01-02" });
    const o = (await dono("POST", `/patients/${pid}/proposals`, { title: "Orçamento fictício", items: [{ name: servico.name, qty: 1, unitCents: 120000, serviceId: servico.id }] })).json.proposal;
    const abrir = async () => (await fetch(`${BASE}/api/public/proposal/${o.token}`)).json();
    assert.equal((await abrir()).links.assinarPath, "");
    const env = await rec("POST", "/assinaturas", { patientId: pid, title: "Orçamento", days: 7, text: "Orçamento, contrato e termos.", proposalId: o.id, pagamento: { method: "cartao_credito", parcelas: 6, entradaCents: 0, primeira: "" } });
    assert.equal(env.status, 201, JSON.stringify(env.json));
    const v = await abrir();
    assert.equal(v.proposal.combinado.parcelas, 6);
    assert.equal(v.links.assinarPath, `/assinar/${env.json.link.split("/assinar/")[1]}`);
    assert.ok(!db.prepare("SELECT link_secret AS s FROM signature_requests WHERE id = ?").get(env.json.assinatura.id).s.includes(v.links.assinarPath.slice(9)), "guardado cifrado");
    db.prepare("UPDATE signature_requests SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?").run(env.json.assinatura.id);
    assert.equal((await abrir()).links.assinarPath, "", "vencido não aparece");
  });

  await test("LGPD: a exportação leva tudo e apagar limpa só quem nunca foi atendido", async () => {
    const pid = db.prepare("SELECT id FROM patients WHERE name = 'Paula Plano'").get().id;
    const ex = (await dono("GET", `/patients/${pid}/export`)).json;
    const texto = JSON.stringify(ex);
    for (const k of ["anamneses", "fotos", "injetaveis", "planos", "sessoes_de_planos", "vouchers_usados", "mensagens_automaticas"]) assert.ok(texto.includes(`"${k}"`), k);
    const foto = db.prepare("SELECT id FROM patients WHERE name = 'Foto Teste'").get().id;
    await dono("DELETE", `/patients/${foto}`);
    assert.ok(db.prepare("SELECT archived_at AS v FROM patients WHERE id = ?").get(foto)?.v, "com foto: arquiva");
  });
} finally {
  server.close();
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log(`\nEstética: ${ok} passou, ${falhas.length} falhou.`);
process.exit(falhas.length ? 1 : 0);
