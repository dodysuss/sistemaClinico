import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Copy, Loader2, Palette, Pencil, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { api, type AreaEstetica, type CampoModelo, type CampoTipo, type Modelo, type ModeloKind } from "../lib/api";
import { AREA_LABEL, erroTexto } from "../lib/estetica";
import { CamposForm } from "../components/ficha/CamposForm";
import { PerguntasProntas } from "../components/ficha/PerguntasProntas";
import { Janela } from "../components/Janela";
import { comoItens, ListaClausulas, semId, type ItemClausula } from "../components/EditorClausulas";
import { navigate } from "../lib/router";
import { juntar, modeloNovo, separar } from "../lib/modelo-clausulas";

const ABAS: Array<{ id: ModeloKind; label: string; novo: string; dica: string }> = [
  { id: "anamnese", label: "Anamneses", novo: "Nova anamnese", dica: "O que a pessoa conta antes de começar: saúde, hábitos e queixa. A equipe preenche na aba Fichas ou o paciente responde pelo celular; o que for “Só a equipe responde” não vai para ele." },
  { id: "avaliacao", label: "Avaliações", novo: "Nova avaliação", dica: "O que o profissional observa e mede. Os números mostram ao lado o valor da avaliação anterior." },
  { id: "evolucao", label: "Evoluções", novo: "Nova evolução", dica: "O registro de cada sessão ou retorno. Começa sempre em branco." },
  { id: "tcle", label: "Termos de consentimento", novo: "Novo termo", dica: "O texto se completa sozinho com os dados do paciente. O envio para assinar fica na ficha, em Contratos e termos." },
  { id: "contrato", label: "Contratos", novo: "Novo contrato", dica: "O texto se completa sozinho com os dados do paciente. O envio para assinar fica na ficha, em Contratos e termos." },
];
const TIPOS: Array<[CampoTipo, string]> = [
  ["texto", "Texto curto"],
  ["paragrafo", "Texto longo"],
  ["sim_nao", "Sim ou não"],
  ["escolha", "Escolher uma opção"],
  ["multipla", "Marcar várias opções"],
  ["numero", "Número"],
  ["data", "Data"],
  ["titulo", "Título de seção"],
];
const DADOS: Array<[string, string]> = [
  ["paciente.nome", "Nome do paciente"],
  ["paciente.cpf", "CPF"],
  ["paciente.nascimento", "Nascimento"],
  ["paciente.telefone", "Telefone"],
  ["paciente.endereco", "Endereço"],
  ["profissional.nome", "Profissional"],
  ["profissional.registro", "Registro do profissional"],
  ["clinica.nome", "Clínica"],
  ["clinica.cnpj", "CNPJ"],
  ["clinica.endereco", "Endereço da clínica"],
  ["clinica.cidade", "Cidade da clínica"],
  ["clinica.razao_social", "Razão social"],
  ["clinica.responsavel", "Responsável pela clínica"],
  ["clinica.responsavel_registro", "Registro do responsável"],
  ["data.hoje", "Data de hoje"],
];

const DA_VENDA: Array<[string, string]> = [
  ["venda.itens", "O que foi vendido"],
  ["venda.valor", "Valor total"],
  ["venda.valor_sem_desconto", "Valor sem desconto"],
  ["venda.desconto", "Desconto"],
  ["venda.pagamento", "Pagamento"],
  ["venda.data", "Data da venda"],
  ["venda.validade", "Validade do plano"],
];

type CampoEd = CampoModelo & { uid: number; opcoesTexto: string };
let serie = 0;
const paraEditar = (c: CampoModelo): CampoEd => ({ ...c, uid: (serie += 1), opcoesTexto: (c.options || []).join("\n") });
const apelido = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 30);
const comOpcoes = (t: CampoTipo) => t === "escolha" || t === "multipla";

const Editor: React.FC<{ inicial: Partial<Modelo> & { kind: ModeloKind }; onClose: () => void; onSaved: () => void }> = ({ inicial, onClose, onSaved }) => {
  const [name, setName] = useState(inicial.name || "");
  const [area, setArea] = useState<AreaEstetica>((inicial.area || "clinica") as AreaEstetica);
  const [body, setBody] = useState(inicial.body || "");
  const [campos, setCampos] = useState<CampoEd[]>(() => (inicial.fields || []).map(paraEditar));
  // Contrato se escreve cláusula por cláusula; termo continua em um texto só.
  const contrato = inicial.kind === "contrato";
  const [partes] = useState(() => separar(contrato ? inicial.body || "" : ""));
  const [abertura, setAbertura] = useState(partes.abertura);
  const [fecho, setFecho] = useState(partes.fecho);
  const [itens, setItens] = useState<ItemClausula[]>(() => comoItens(partes.clausulas));
  const comecarDoPadrao = useCallback(async () => {
    try {
      const m = modeloNovo((await api.gestao.contratoPadrao()).clausulas);
      setAbertura(m.abertura);
      setFecho(m.fecho);
      setItens(comoItens(m.clausulas));
      setCampos((l) => [...l, ...m.fields.filter((f) => !l.some((x) => x.id === f.id)).map(paraEditar)]);
    } catch (e) {
      setErr(erroTexto(e, "Não foi possível trazer as cláusulas padrão. Escreva as suas ou tente de novo."));
    }
  }, []);
  const novoContrato = contrato && !inicial.id && !inicial.body;
  useEffect(() => { if (novoContrato) void comecarDoPadrao(); }, [novoContrato, comecarDoPadrao]);
  const [previa, setPrevia] = useState(false);
  const [respostas, setRespostas] = useState<Record<string, unknown>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const texto = useRef<HTMLTextAreaElement>(null);
  const doc = inicial.kind === "contrato" || inicial.kind === "tcle";

  const mudar = (uid: number, p: Partial<CampoEd>) => setCampos((l) => l.map((c) => (c.uid === uid ? { ...c, ...p } : c)));
  const mover = (i: number, d: -1 | 1) =>
    setCampos((l) => {
      const n = [...l];
      [n[i], n[i + d]] = [n[i + d], n[i]];
      return n;
    });
  // O código do campo nasce do nome e não muda mais: é ele que vai no texto do documento.
  const darId = (c: CampoEd) => {
    if (c.id || !c.label.trim()) return;
    const base = apelido(c.label) || "campo";
    let id = base;
    for (let n = 2; campos.some((x) => x.id === id); n += 1) id = `${base}_${n}`;
    mudar(c.uid, { id });
  };
  const inserir = (chave: string) => {
    const el = texto.current;
    const i = el?.selectionStart ?? body.length;
    const f = el?.selectionEnd ?? i;
    const t = `{{${chave}}}`;
    setBody(body.slice(0, i) + t + body.slice(f));
    window.setTimeout(() => {
      el?.focus();
      el?.setSelectionRange(i + t.length, i + t.length);
    }, 0);
  };
  const limpos = (): CampoModelo[] =>
    campos.map(({ uid: _uid, opcoesTexto, ...c }) => ({ ...c, ...(comOpcoes(c.type) ? { options: opcoesTexto.split("\n").map((o) => o.trim()).filter(Boolean) } : { options: undefined }) }));

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    const vazia = contrato ? itens.findIndex((x) => !x.titulo.trim() || !x.texto.trim()) : -1;
    if (vazia >= 0) return setErr(`Escreva o título e o texto da cláusula ${vazia + 1}.`);
    const corpo = contrato ? juntar({ abertura, clausulas: semId(itens), fecho }) : body;
    if (corpo.length > 30000) return setErr("O contrato passou de 30 mil letras. Encurte alguma cláusula.");
    setBusy(true);
    setErr("");
    const dados = { kind: inicial.kind, name, area: doc ? ("" as const) : area, body: doc ? corpo : "", fields: limpos(), active: inicial.active !== false };
    try {
      if (inicial.id) await api.modelos.salvar(inicial.id, dados);
      else await api.modelos.criar(dados);
      onSaved();
    } catch (e2) {
      setErr(erroTexto(e2, "Não foi possível salvar o modelo."));
      setBusy(false);
    }
  };

  return (
    <Janela larga titulo={inicial.id ? "Editar modelo" : ABAS.find((a) => a.id === inicial.kind)!.novo} onClose={onClose}>
      <form className="at-modal-body" onSubmit={salvar}>
        <div className="es-campos">
          <div className={`es-campo${doc ? " es-largo" : ""}`}>
            <label className="field-label" htmlFor="md-nome">Nome</label>
            <input id="md-nome" className="input" maxLength={140} required value={name} onChange={(e) => setName(e.target.value)} placeholder={contrato ? "Ex.: Contrato de harmonização facial" : doc ? "Ex.: Termo para toxina botulínica" : "Ex.: Depilação a laser"} />
          </div>
          {!doc && (
            <div className="es-campo">
              <label className="field-label" htmlFor="md-area">Área</label>
              <select id="md-area" className="select" value={area} onChange={(e) => setArea(e.target.value as AreaEstetica)}>
                {(Object.keys(AREA_LABEL) as AreaEstetica[]).map((a) => <option key={a} value={a}>{AREA_LABEL[a]}</option>)}
              </select>
            </div>
          )}
        </div>

        {contrato && (
          <div className="ct-form md-contrato">
            <label className="field-label" htmlFor="md-abertura">Abertura (título e dados das partes)</label>
            <textarea id="md-abertura" className="textarea" rows={5} maxLength={6000} value={abertura} onChange={(e) => setAbertura(e.target.value)} />
            <div className="ct-cla-topo">
              <span className="field-label">Cláusulas do contrato</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => { if (!itens.length || window.confirm("Trocar a abertura, as cláusulas e o fecho pelo texto padrão? O que foi escrito aqui se perde.")) void comecarDoPadrao(); }}><RotateCcw size={14} /> Texto padrão</button>
            </div>
            <p className="field-hint">Toque em uma cláusula para abrir e escrever. O que está entre {"{{ }}"} é preenchido sozinho na hora de enviar.</p>
            <ListaClausulas itens={itens} onMudar={setItens} recolhida campos={[...DADOS, ...DA_VENDA, ...campos.filter((c) => c.id && c.type !== "titulo").map((c) => [`campo.${c.id}`, `Campo: ${c.label}`] as const)]} />
            <label className="field-label" htmlFor="md-fecho">Fecho (cidade, data e assinatura)</label>
            <textarea id="md-fecho" className="textarea" rows={4} maxLength={3000} value={fecho} onChange={(e) => setFecho(e.target.value)} />
          </div>
        )}
        {doc && !contrato && (
          <>
            <label className="field-label" htmlFor="md-texto">Texto</label>
            <textarea id="md-texto" ref={texto} className="input" rows={12} maxLength={30000} value={body} onChange={(e) => setBody(e.target.value)} />
            <span className="field-hint">Clique para colocar no texto um dado que se preenche sozinho:</span>
            <div className="es-opcoes">
              {DADOS.map(([k, l]) => <button key={k} type="button" className="ex-chip" onClick={() => inserir(k)}>{l}</button>)}
            </div>
            <span className="field-hint">Da venda ou do plano, que você escolhe na hora de enviar:</span>
            <div className="es-opcoes">
              {DA_VENDA.map(([k, l]) => <button key={k} type="button" className="ex-chip" onClick={() => inserir(k)}>{l}</button>)}
            </div>
          </>
        )}

        <div className="es-linha-topo">
          <h3 className="es-sub">{doc ? "Campos para preencher ao enviar" : "Perguntas"}</h3>
          {campos.length > 0 && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPrevia((v) => !v)}>{previa ? "Voltar a editar" : "Ver como fica"}</button>}
        </div>
        {previa ? (
          <div className="es-caixa"><CamposForm campos={limpos().map((c, i) => ({ ...c, id: c.id || `p${i}` }))} valores={respostas} onChange={setRespostas} prefixo="pv" /></div>
        ) : (
          <>
            {campos.length === 0 && <p className="field-hint">{doc ? "Opcional. Ex.: procedimento, regiões tratadas, valor." : "Adicione a primeira pergunta."}</p>}
            {!doc && <PerguntasProntas usados={new Set(campos.map((c) => c.id))} vagas={120 - campos.length} onAdd={(l) => setCampos((x) => [...x, ...l.map(paraEditar)])} />}
            {campos.map((c, i) => (
              <div key={c.uid} className="es-caixa">
                <div className="es-pergunta">
                  <input className="input" aria-label={`Nome do campo ${i + 1}`} placeholder={c.type === "titulo" ? "Título da seção" : "Pergunta"} maxLength={200} value={c.label} onChange={(e) => mudar(c.uid, { label: e.target.value })} onBlur={() => darId(c)} />
                  <select className="select" aria-label={`Tipo do campo ${i + 1}`} value={c.type} onChange={(e) => mudar(c.uid, { type: e.target.value as CampoTipo })}>
                    {TIPOS.map(([t, l]) => <option key={t} value={t}>{l}</option>)}
                  </select>
                  <span className="es-pergunta-acoes">
                    <button type="button" className="pulso-icon-btn" aria-label="Subir" disabled={i === 0} onClick={() => mover(i, -1)}><ArrowUp size={16} /></button>
                    <button type="button" className="pulso-icon-btn" aria-label="Descer" disabled={i === campos.length - 1} onClick={() => mover(i, 1)}><ArrowDown size={16} /></button>
                    <button type="button" className="pulso-icon-btn" aria-label="Tirar o campo" onClick={() => setCampos((l) => l.filter((x) => x.uid !== c.uid))}><Trash2 size={16} /></button>
                  </span>
                </div>
                {comOpcoes(c.type) && (
                  <textarea className="input" rows={3} aria-label={`Opções do campo ${i + 1}`} placeholder="Uma opção por linha" value={c.opcoesTexto} onChange={(e) => mudar(c.uid, { opcoesTexto: e.target.value })} />
                )}
                {c.type !== "titulo" && (
                  <div className="asp-linha">
                    <label className="es-check"><input type="checkbox" checked={Boolean(c.required)} onChange={(e) => mudar(c.uid, { required: e.target.checked })} /> Obrigatório</label>
                    {inicial.kind === "anamnese" && <label className="es-check"><input type="checkbox" checked={Boolean(c.equipe)} onChange={(e) => mudar(c.uid, { equipe: e.target.checked })} /> Só a equipe responde</label>}
                    {!doc && (c.type === "sim_nao" || comOpcoes(c.type)) && (
                      <label className="es-check"><input type="checkbox" checked={Boolean(c.alerta)} onChange={(e) => mudar(c.uid, { alerta: e.target.checked })} /> Vira alerta na ficha</label>
                    )}
                    {doc && !contrato && c.id && <button type="button" className="btn btn-ghost btn-sm" onClick={() => inserir(`campo.${c.id}`)}><Plus size={14} /> Colocar no texto</button>}
                  </div>
                )}
              </div>
            ))}
            <div>
              <button type="button" className="btn btn-secondary btn-sm" disabled={campos.length >= 120} onClick={() => setCampos((l) => [...l, paraEditar({ id: "", label: "", type: "texto" })])}><Plus size={14} /> Adicionar campo</button>
            </div>
          </>
        )}
        {err && <p className="anx-err" role="alert">{err}</p>}
        <footer className="at-modal-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? <Loader2 size={16} className="wa-spin" /> : <Save size={16} />} Salvar</button>
        </footer>
      </form>
    </Janela>
  );
};

/** Modelos de anamnese, termos de consentimento e contratos, com campos da própria clínica. */
export const AdminModelos: React.FC = () => {
  const [aba, setAba] = useState<ModeloKind>("anamnese");
  const [lista, setLista] = useState<Modelo[] | null>(null);
  const [editor, setEditor] = useState<(Partial<Modelo> & { kind: ModeloKind }) | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    try {
      setLista((await api.modelos.listar({ todos: "1" })).modelos);
    } catch (e) {
      setErr(erroTexto(e, "Não foi possível carregar os modelos."));
      setLista((l) => l || []);
    }
  }, []);
  useEffect(() => void load(), [load]);

  const fazer = async (fn: () => Promise<unknown>) => {
    setErr("");
    try {
      await fn();
      await load();
    } catch (e) {
      setErr(erroTexto(e, "Não deu certo. Tente de novo."));
    }
  };
  const info = ABAS.find((a) => a.id === aba)!;
  const visiveis = (lista || []).filter((m) => m.kind === aba);

  return (
    <div className="page sv-page">
      <div className="page-head">
        <div className="page-head-copy">
          <h1 className="page-title">Modelos</h1>
          <p className="page-sub">Fichas, termos de consentimento e contratos com os campos que a clínica quiser.</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-ghost" onClick={() => navigate("/admin/configuracoes#documentos")}><Palette size={16} /> Aparência dos PDFs</button>
          <button type="button" className="btn btn-primary" onClick={() => setEditor({ kind: aba })}><Plus size={16} /> {info.novo}</button>
        </div>
      </div>
      <div className="seg-tabs" role="tablist" aria-label="Tipo de modelo">
        {ABAS.map((a) => <button key={a.id} type="button" role="tab" aria-selected={aba === a.id} className={`seg-tab${aba === a.id ? " is-active" : ""}`} onClick={() => setAba(a.id)}>{a.label}</button>)}
      </div>
      <section className="panel sv-panel">
        <p className="sv-tip">{info.dica}{(aba === "tcle" || aba === "contrato") && " Os modelos que já vêm prontos são um ponto de partida: peça para o seu jurídico e o responsável técnico revisarem."}</p>
        {err && <p className="anx-err" role="alert">{err}</p>}
        {lista === null ? (
          <p className="asp-vazio"><Loader2 size={14} className="wa-spin" /> Carregando…</p>
        ) : visiveis.length === 0 ? (
          <p className="asp-vazio">Nenhum modelo aqui ainda.</p>
        ) : (
          <ul className="sv-list">
            {visiveis.map((m) => (
              <li key={m.id} className={`es-item${m.active ? "" : " is-off"}`}>
                <div className="sv-main">
                  <strong>{m.name}</strong>
                  <div className="sv-meta">
                    {m.area && <span className="sv-cat">{AREA_LABEL[m.area]}</span>}
                    <span>{m.fields.filter((f) => f.type !== "titulo").length} {aba === "tcle" || aba === "contrato" ? "campos" : "perguntas"}</span>
                    {Boolean(m.usos) && <span>{m.usos === 1 ? "1 ficha preenchida" : `${m.usos} fichas preenchidas`}</span>}
                    {!m.active && <span>Desativado</span>}
                  </div>
                </div>
                <div className="asp-linha">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditor(m)}><Pencil size={14} /> Editar</button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditor({ kind: m.kind, area: m.area, name: `${m.name} (cópia)`.slice(0, 140), body: m.body, fields: m.fields })}><Copy size={14} /> Duplicar</button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void fazer(() => api.modelos.salvar(m.id, { kind: m.kind, area: m.area, name: m.name, body: m.body, fields: m.fields, active: !m.active }))}>{m.active ? "Desativar" : "Ativar"}</button>
                  <button type="button" className="btn btn-ghost btn-sm" aria-label={`Apagar ${m.name}`} onClick={() => { if (window.confirm(`Apagar "${m.name}"? O que já foi preenchido ou assinado continua na ficha dos pacientes.`)) void fazer(() => api.modelos.apagar(m.id)); }}><Trash2 size={14} /></button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      {editor && <Editor inicial={editor} onClose={() => setEditor(null)} onSaved={() => { setEditor(null); void load(); }} />}
    </div>
  );
};
