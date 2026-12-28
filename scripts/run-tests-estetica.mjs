#!/usr/bin/env node
/** Testes da estética: modelos e anamneses, fotos, mapa de injetáveis, planos, vouchers e mensagens automáticas. Só dados fictícios. */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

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
    assert.equal((await dono("POST", "/estoque/entradas", { ...ent, lote: "" })).code, "LOT_REQUIRED");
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
      await desliga("confirmacao");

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
    assert.equal(r.resultadoCents, r.receitaCents - r.despesaCents);
    assert.ok(r.servicos.find((s) => s.id === servico.id).cents >= 25000);
    assert.equal((await rec("GET", url)).status, 403);
    assert.equal((await dono("GET", `/finance/periodo?de=${hoje}&ate=2020-01-01`)).status, 400);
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
    assert.deepEqual((await rec("GET", `/appointments?date=${dia}`)).json.expediente[dia][prof], { inicio: 480, fim: 1140, almoco: [720, 780] });
    assert.equal((await rec("GET", "/appointments/dias?from=x&to=y")).status, 400);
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
