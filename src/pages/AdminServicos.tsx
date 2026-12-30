import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ReceitaPadrao } from "../components/ReceitaPadrao";
import { nomeDaForma } from "../lib/pagamento";
import type { ReceitaItem } from "../lib/api";
import { Cadastros, EscolherDaLista } from "../components/Cadastros";
import { AlertCircle, Archive, Clock, DoorOpen, Download, EyeOff, Globe, Loader2, Pencil, Plus, Save, Search, Tags, Trash2 } from "lucide-react";
import { api, ApiError, formatCurrency, precoPublico, type AdminContextResponse, type EstoqueProduto, type MaterialDoServico, type Recurso } from "../lib/api";
import { PONTO_TIPOS, deCentavos, erroTexto, paraCentavos } from "../lib/estetica";
import { Janela } from "../components/Janela";
import { MateriaisDoServico, linhasDe, materiaisParaSalvar, somaDosMateriais } from "../components/MateriaisDoServico";
import "../styles/equipes.css";
import "../styles/whatsapp.css";
import "../styles/estoque.css";
import "../styles/servicos.css";

/** Serviço como o servidor devolve para a gestão (/api/admin/studio/services). */
interface Servico {
  id: string;
  name: string;
  category: string;
  description: string;
  durationMin: number;
  priceCents: number;
  depositCents: number;
  returnCycleDays: number;
  featured: boolean;
  active: boolean;
  color: string;
  costCents: number;
  /** null = vale a comissão de cada profissional. */
  commissionPct: number | null;
  roomId: string | null;
  equipmentId: string | null;
  hidePrice: boolean;
  /** Tipo no planejamento 3D: vazio = pelo nome. */
  planTipo: string;
  validDays: number;
  siteParcelas: number;
  formas: string[];
  receita: ReceitaItem[];
  onlineProfessionalIds: string[];
  /** O que cada atendimento gasta do estoque. */
  materiais: MaterialDoServico[];
}

const FORMAS_DO_SERVICO = ["pix", "cartao_credito", "cartao_debito", "dinheiro", "transferencia"];
const DURACOES = [30, 45, 60, 90];
const CORES = ["#2f6bff", "#0891b2", "#0f8a55", "#84a312", "#e0a100", "#e2622b", "#d6336c", "#7c3aed", "#8a5a44", "#4c566b"];
/** O mesmo que o site mostra. */
const precoNoSite = (cents: number, n: number) => precoPublico({ priceCents: cents, ...(n > 1 ? { parcelas: n, parcelaCents: Math.ceil(cents / n) } : {}) });
const minutos = (n: number) => (n < 60 ? `${n} min` : `${Math.floor(n / 60)}h${n % 60 ? String(n % 60).padStart(2, "0") : ""}`);
const simples = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const soDigitos = (v: string) => v.replace(/\D/g, "").slice(0, 5);

const NOVO: Servico = {
  id: "", name: "", category: "", description: "", durationMin: 60, priceCents: 0, depositCents: 0, returnCycleDays: 180, featured: true, active: true,
  color: "", costCents: 0, commissionPct: null, roomId: null, equipmentId: null, hidePrice: false, planTipo: "", validDays: 0, siteParcelas: 0, formas: [], receita: [], onlineProfessionalIds: [], materiais: [],
};

const Campo: React.FC<{ id: string; label: string; dica?: string; largo?: boolean; children: React.ReactNode }> = ({ id, label, dica, largo, children }) => (
  <div className={`es-campo${largo ? " es-largo" : ""}`}>
    <label className="field-label" htmlFor={id}>{label}</label>
    {children}
    {dica && <span className="field-hint">{dica}</span>}
  </div>
);

const ServicoModal: React.FC<{
  inicial: Servico;
  recursos: Recurso[];
  profissionais: { id: string; name: string }[];
  /** null = o estoque não carregou. */
  produtos: EstoqueProduto[] | null;
  onClose: () => void;
  onSaved: (msg: string) => void;
}> = ({ inicial, recursos, profissionais, produtos, onClose, onSaved }) => {
  const [f, setF] = useState(inicial);
  const [dur, setDur] = useState(String(inicial.durationMin));
  const [preco, setPreco] = useState(inicial.priceCents ? deCentavos(inicial.priceCents) : "");
  const [sinal, setSinal] = useState(inicial.depositCents ? deCentavos(inicial.depositCents) : "");
  const [comissao, setComissao] = useState(inicial.commissionPct === null ? "" : String(inicial.commissionPct).replace(".", ","));
  const [retorno, setRetorno] = useState(String(inicial.returnCycleDays));
  const [todos, setTodos] = useState(!inicial.onlineProfessionalIds.length);
  const [materiais, setMateriais] = useState(() => linhasDe(inicial.materiais));
  // Outros custos = o custo gravado menos os materiais. Fica nulo até alguém mexer, para abrir e salvar não mudar o total.
  const [outrosDigitado, setOutros] = useState<string | null>(null);
  const estoque = produtos || [];
  const materiaisCents = somaDosMateriais(materiais, estoque);
  const outros = outrosDigitado ?? deCentavos(Math.max(0, inicial.costCents - somaDosMateriais(linhasDe(inicial.materiais), estoque)));
  const custoCents = materiaisCents + (paraCentavos(outros) || 0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = <K extends keyof Servico>(k: K, v: Servico[K]) => setF((x) => ({ ...x, [k]: v }));

  const pct = comissao.trim() ? Number(comissao.replace(",", ".")) : null;
  const precoCents = paraCentavos(preco) || 0;
  const noSite = f.hidePrice ? "O preço está escondido: no site aparece “Consulte”."
    : f.siteParcelas > 1 ? `No site aparece em destaque: ${precoNoSite(precoCents, f.siteParcelas)}. O total vai pequeno, embaixo, como a lei pede.`
    : `Escolha em quantas vezes. Sem isso, no site aparece ${precoNoSite(precoCents, 0)}.`;
  const sobra = precoCents - custoCents - Math.round((precoCents * (pct || 0)) / 100);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!f.name.trim()) return setErr("Dê um nome ao serviço.");
    if (!f.category.trim()) return setErr("Informe a categoria.");
    if (f.receita.some((r) => !r.medication.trim() && (r.dosage || r.instructions || r.frequency))) return setErr("Há um item da receita padrão sem o nome do medicamento.");
    if ((Number(dur) || 0) < 10) return setErr("A duração mínima é de 10 minutos.");
    if (!todos && !f.onlineProfessionalIds.length) return setErr("Escolha quem atende pelo link ou marque todos.");
    const body = {
      name: f.name.trim(),
      category: f.category.trim(),
      description: f.description,
      durationMin: Number(dur),
      priceCents: precoCents,
      ...(produtos ? { costCents: custoCents } : {}),
      depositCents: paraCentavos(sinal) || 0,
      commissionPct: pct,
      returnCycleDays: Number(retorno) || 180,
      color: f.color,
      roomId: f.roomId,
      equipmentId: f.equipmentId,
      hidePrice: f.hidePrice,
      planTipo: f.planTipo,
      validDays: f.validDays,
      siteParcelas: f.siteParcelas,
      formas: f.formas,
      receita: f.receita.filter((r) => r.medication.trim()),
      onlineProfessionalIds: todos ? [] : f.onlineProfessionalIds,
      featured: f.featured,
      active: f.active,
      // Se a lista do estoque não carregou, não mexe no que já estava gravado.
      ...(produtos ? { materiais: materiaisParaSalvar(materiais, estoque) } : {}),
    };
    setBusy(true);
    setErr("");
    try {
      const r = (f.id ? await api.growth.updateService(f.id, body) : await api.growth.createService(body)) as { disputas?: number };
      onSaved(
        r.disputas
          ? `Serviço salvo. Atenção: ${r.disputas === 1 ? "1 horário já marcado disputa" : `${r.disputas} horários já marcados disputam`} a mesma sala ou equipamento. Confira na agenda.`
          : f.id ? "Serviço salvo." : "Serviço criado. Já dá para marcar na agenda.",
      );
    } catch (e2) {
      setErr(erroTexto(e2, "Não foi possível salvar."));
      setBusy(false);
    }
  }

  const recurso = (kind: Recurso["kind"], campo: "roomId" | "equipmentId", label: string) => (
    <Campo id={`sv-${kind}`} label={label}>
      <select id={`sv-${kind}`} className="input" value={f[campo] || ""} onChange={(e) => set(campo, e.target.value || null)}>
        <option value="">Não precisa</option>
        {recursos.filter((r) => r.kind === kind && r.active).map((r) => <option key={r.id} value={r.id}>{r.name}{r.exclusive ? " (um por vez)" : ""}</option>)}
      </select>
    </Campo>
  );

  return (
    <Janela titulo={f.id ? "Editar serviço" : "Novo serviço"} larga onClose={onClose}>
      <form className="at-modal-body" onSubmit={submit}>
        <div className="es-campos">
          <Campo id="sv-name" label="Nome">
            <input id="sv-name" className="input" value={f.name} onChange={(e) => set("name", e.target.value)} maxLength={120} autoFocus />
          </Campo>
          <Campo id="sv-cat" label="Categoria" dica="Escolha uma ou escreva a sua.">
            <EscolherDaLista id="sv-cat" tipo="categoria" valor={f.category} onChange={(v) => set("category", v)} />
          </Campo>
          <div className="es-campo es-largo" role="group" aria-labelledby="sv-cor-t">
            <span className="field-label" id="sv-cor-t">Cor na agenda</span>
            <div className="sv-cores">
              <button type="button" className={`sv-cor is-sem${f.color ? "" : " is-on"}`} aria-pressed={!f.color} onClick={() => set("color", "")}>Sem cor</button>
              {CORES.map((c, i) => <button key={c} type="button" className={`sv-cor${f.color === c ? " is-on" : ""}`} style={{ background: c }} aria-label={`Cor ${i + 1}`} aria-pressed={f.color === c} onClick={() => set("color", c)} />)}
              <label className={`sv-cor is-outra${f.color && !CORES.includes(f.color) ? " is-on" : ""}`} style={f.color && !CORES.includes(f.color) ? { background: f.color } : undefined}>
                <span>Outra</span>
                <input type="color" className="sr-only" value={f.color || "#2f6bff"} onChange={(e) => set("color", e.target.value)} />
              </label>
            </div>
          </div>
        </div>

        <h3 className="sv-secao">Duração e valores</h3>
        <div className="es-campos">
          <Campo id="sv-dur" label="Duração (min)" largo>
            <div className="sv-duracao">
              <input id="sv-dur" className="input mono" inputMode="numeric" value={dur} onChange={(e) => setDur(e.target.value.replace(/\D/g, "").slice(0, 3))} />
              {DURACOES.map((d) => <button key={d} type="button" className={`ex-chip${Number(dur) === d ? " is-on" : ""}`} aria-pressed={Number(dur) === d} onClick={() => setDur(String(d))}>{minutos(d)}</button>)}
            </div>
          </Campo>
          <Campo id="sv-price" label="Preço (R$)" dica="O valor total do procedimento.">
            <input id="sv-price" className="input mono" inputMode="decimal" placeholder="0,00" value={preco} onChange={(e) => setPreco(e.target.value)} />
          </Campo>
          <Campo id="sv-dep" label="Sinal no agendamento (R$)">
            <input id="sv-dep" className="input mono" inputMode="decimal" placeholder="0,00" value={sinal} onChange={(e) => setSinal(e.target.value)} />
          </Campo>
          <Campo id="sv-com" label="Comissão deste serviço (%)" dica="Vazio usa a comissão de cada profissional.">
            <input id="sv-com" className="input mono" inputMode="decimal" placeholder="Padrão" value={comissao} onChange={(e) => setComissao(e.target.value.replace(/[^\d.,]/g, "").slice(0, 5))} />
          </Campo>
          <Campo id="sv-parcelas" label="Parcelas no site" dica={noSite} largo>
            <div className="sv-duracao">
              <input id="sv-parcelas" className="input mono" inputMode="numeric" placeholder="12" value={f.siteParcelas || ""} onChange={(e) => set("siteParcelas", Math.min(48, Number(e.target.value.replace(/\D/g, "").slice(0, 2))))} />
              {[1, 3, 6, 10, 12].map((n) => <button key={n} type="button" className={`ex-chip${f.siteParcelas === n ? " is-on" : ""}`} aria-pressed={f.siteParcelas === n} onClick={() => set("siteParcelas", n)}>{n === 1 ? "À vista" : `${n}x`}</button>)}
            </div>
          </Campo>
          <div className="es-campo es-largo" role="group" aria-labelledby="sv-formas-t">
            <span className="field-label" id="sv-formas-t">Formas de pagamento aceitas</span>
            <div className="sv-duracao">
              {FORMAS_DO_SERVICO.map((id) => {
                const on = f.formas.includes(id);
                return <button key={id} type="button" className={`ex-chip${on ? " is-on" : ""}`} aria-pressed={on} onClick={() => set("formas", on ? f.formas.filter((x) => x !== id) : [...f.formas, id])}>{nomeDaForma(id)}</button>;
              })}
            </div>
            <span className="field-hint">Aparecem no site, no cartão deste procedimento, e na hora de enviar o orçamento. Nada marcado, nada aparece.</span>
          </div>
          <Campo id="sv-validade" label="Validade no contrato (dias)" dica="Prazo para fazer as sessões. Vazio, o contrato usa 180 dias." largo>
            <div className="sv-duracao">
              <input id="sv-validade" className="input mono" inputMode="numeric" placeholder="180" value={f.validDays || ""} onChange={(e) => set("validDays", Number(e.target.value.replace(/\D/g, "").slice(0, 4)))} />
              {[30, 90, 180, 365].map((d) => <button key={d} type="button" className={`ex-chip${f.validDays === d ? " is-on" : ""}`} aria-pressed={f.validDays === d} onClick={() => set("validDays", d)}>{d} dias</button>)}
            </div>
          </Campo>
        </div>

        <h3 className="sv-secao">Materiais e custo</h3>
        {produtos ? (
          <>
            <MateriaisDoServico linhas={materiais} produtos={produtos} onMudar={setMateriais} />
            <div className="es-campos mt-custo">
              <Campo id="sv-custo" label="Outros custos (R$)" dica="Ex.: aluguel de aparelho. Não some os materiais aqui.">
                <input id="sv-custo" className="input mono" inputMode="decimal" placeholder="0,00" value={outros} onChange={(e) => setOutros(e.target.value)} />
              </Campo>
              <Campo id="sv-custo-total" label="Preço de custo do serviço" dica={`Materiais ${formatCurrency(materiaisCents)} + outros ${formatCurrency(custoCents - materiaisCents)}`}>
                <output id="sv-custo-total">{formatCurrency(custoCents)}</output>
              </Campo>
            </div>
          </>
        ) : (
          <p className="field-hint">Os materiais não carregaram. Feche e abra de novo para mudar os materiais e o custo; o resto pode ser salvo.</p>
        )}
        {precoCents > 0 && (
          <p className={`sv-sobra${sobra < 0 ? " is-neg" : ""}`}>
            Sobra para a clínica: <strong>{formatCurrency(sobra)}</strong>
            {pct === null && <span> antes da comissão do profissional</span>}
          </p>
        )}

        <h3 className="sv-secao">Receita padrão</h3>
        <ReceitaPadrao itens={f.receita} onMudar={(l) => set("receita", l)} />

        <h3 className="sv-secao">Planejamento 3D</h3>
        <div className="es-campos">
          <Campo id="sv-plano" label="No planejamento 3D" dica="Todo serviço ativo aparece lá. O tipo define a unidade e se ele vai para Injetáveis." largo>
            <select id="sv-plano" className="input" value={f.planTipo} onChange={(e) => set("planTipo", e.target.value)}>
              <option value="">Descobrir pelo nome</option>
              <option value="nenhum">Não é injetável (marca só o lugar)</option>
              {PONTO_TIPOS.map((t) => <option key={t.id} value={t.id}>{t.id === "outro" ? "Outro injetável" : t.label} ({t.unidade})</option>)}
            </select>
          </Campo>
        </div>

        <h3 className="sv-secao">Sala e equipamento</h3>
        {recursos.some((r) => r.active) ? (
          <div className="es-campos">
            {recurso("sala", "roomId", "Sala")}
            {recurso("equipamento", "equipmentId", "Equipamento")}
          </div>
        ) : (
          <p className="field-hint">Cadastre em “Salas e equipamentos”, na tela de Serviços, para a agenda não marcar dois atendimentos no mesmo lugar.</p>
        )}

        <h3 className="sv-secao">Link de agendamento</h3>
        <div className="sv-checks">
          <label className="wa-check"><input type="checkbox" checked={f.featured} onChange={(e) => set("featured", e.target.checked)} /> Aparece no link</label>
          <label className="wa-check"><input type="checkbox" checked={f.hidePrice} disabled={!f.featured} onChange={(e) => set("hidePrice", e.target.checked)} /> Esconder o preço</label>
          <label className="wa-check"><input type="checkbox" checked={todos} disabled={!f.featured} onChange={(e) => setTodos(e.target.checked)} /> Todos os profissionais atendem</label>
        </div>
        {f.featured && !todos && (
          <div className="sv-checks" role="group" aria-label="Quem atende pelo link">
            {profissionais.map((p) => (
              <label key={p.id} className="wa-check">
                <input type="checkbox" checked={f.onlineProfessionalIds.includes(p.id)} onChange={(e) => set("onlineProfessionalIds", e.target.checked ? [...f.onlineProfessionalIds, p.id] : f.onlineProfessionalIds.filter((x) => x !== p.id))} /> {p.name}
              </label>
            ))}
          </div>
        )}
        <label className="field-label" htmlFor="sv-desc">Descrição no link</label>
        <textarea id="sv-desc" className="input" rows={2} maxLength={400} value={f.description} onChange={(e) => set("description", e.target.value)} />

        <h3 className="sv-secao">Depois do atendimento</h3>
        <Campo id="sv-ret" label="Chamar para voltar depois de (dias)">
          <div className="sv-duracao">
            <input id="sv-ret" className="input mono" inputMode="numeric" value={retorno} onChange={(e) => setRetorno(soDigitos(e.target.value))} />
            {[15, 30, 60, 180].map((d) => <button key={d} type="button" className={`ex-chip${Number(retorno) === d ? " is-on" : ""}`} aria-pressed={Number(retorno) === d} onClick={() => setRetorno(String(d))}>{d}</button>)}
          </div>
        </Campo>
        <div className="sv-checks">
          <label className="wa-check"><input type="checkbox" checked={f.active} onChange={(e) => set("active", e.target.checked)} /> Serviço ativo (aparece na agenda)</label>
        </div>

        {err && <p className="sv-err" role="alert"><AlertCircle size={14} /> {err}</p>}
        <footer className="at-modal-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? <Loader2 size={16} className="wa-spin" /> : <Save size={16} />} {f.id ? "Salvar" : "Criar serviço"}</button>
        </footer>
      </form>
    </Janela>
  );
};

const RecursosModal: React.FC<{ recursos: Recurso[]; onMudou: (r: Recurso[]) => void; onClose: () => void }> = ({ recursos, onMudou, onClose }) => {
  const [kind, setKind] = useState<Recurso["kind"]>("sala");
  const [name, setName] = useState("");
  const [unico, setUnico] = useState(true);
  const [err, setErr] = useState("");
  const salvar = async (body: Parameters<typeof api.recursos.salvar>[0]) => {
    setErr("");
    try {
      onMudou((await api.recursos.salvar(body)).recursos);
      return true;
    } catch (e) {
      setErr(erroTexto(e, "Não foi possível salvar."));
      return false;
    }
  };
  return (
    <Janela titulo="Salas e equipamentos" sub="Marcado como “um por vez”, só recebe um atendimento por horário." onClose={onClose}>
      <div className="at-modal-body">
        <form className="sv-novo-rec" onSubmit={async (e) => { e.preventDefault(); if (await salvar({ kind, name, exclusive: unico })) setName(""); }}>
          <select className="input" aria-label="Tipo" value={kind} onChange={(e) => setKind(e.target.value as Recurso["kind"])}>
            <option value="sala">Sala</option>
            <option value="equipamento">Equipamento</option>
          </select>
          <input id="rec-nome" className="input" aria-label="Nome" placeholder={kind === "sala" ? "Ex.: Sala 1" : "Ex.: Laser"} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="btn btn-primary" disabled={!name.trim()}><Plus size={16} /> Adicionar</button>
          <label className="wa-check"><input type="checkbox" checked={unico} onChange={(e) => setUnico(e.target.checked)} /> Um por vez</label>
        </form>
        {(["sala", "equipamento"] as const).map((k) => {
          const lista = recursos.filter((r) => r.kind === k);
          return lista.length > 0 && (
            <div key={k}>
              <h3 className="sv-secao">{k === "sala" ? "Salas" : "Equipamentos"}</h3>
              <ul className="sv-recursos">
                {lista.map((r) => (
                  <li key={r.id} className={r.active ? "" : "is-off"}>
                    <input
                      className="input"
                      aria-label={`Nome de ${r.name}`}
                      defaultValue={r.name}
                      maxLength={80}
                      onBlur={async (e) => {
                        const campo = e.currentTarget;
                        if (campo.value.trim() !== r.name && !(await salvar({ id: r.id, name: campo.value }))) campo.value = r.name;
                      }}
                    />
                    <label className="wa-check"><input type="checkbox" checked={r.exclusive} disabled={!r.active} onChange={(e) => void salvar({ id: r.id, exclusive: e.target.checked })} /> Um por vez</label>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => (!r.active || window.confirm(`Tirar "${r.name}" de uso? Os serviços deixam de usar, e o histórico fica.`)) && void salvar({ id: r.id, active: !r.active })}>{r.active ? "Tirar de uso" : "Voltar a usar"}</button>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
        {err && <p className="sv-err" role="alert"><AlertCircle size={14} /> {err}</p>}
        <footer className="at-modal-foot"><button type="button" className="btn btn-ghost" onClick={onClose}>Fechar</button></footer>
      </div>
    </Janela>
  );
};

function celula(v: string | number) {
  let s = String(v ?? "");
  // Evita que o Excel execute um texto como fórmula.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Serviços e procedimentos da clínica: um lugar só. A agenda, o link e o prontuário leem daqui. */
export const AdminServicos: React.FC<{ context: AdminContextResponse }> = ({ context }) => {
  const [list, setList] = useState<Servico[] | null>(null);
  const [recursos, setRecursos] = useState<Recurso[]>([]);
  const [produtos, setProdutos] = useState<EstoqueProduto[] | null>(null);
  const [editing, setEditing] = useState<Servico | null>(null);
  const [verRecursos, setVerRecursos] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const [busca, setBusca] = useState("");
  const [verListas, setVerListas] = useState(false);
  const [categoria, setCategoria] = useState("");
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [acao, setAcao] = useState<"preco" | "parcelas" | "categoria" | "link_sim" | "link_nao" | "desativar">("preco");
  const [valor, setValor] = useState("");

  const flash = useCallback((tone: "ok" | "err", text: string) => {
    setNotice({ tone, text });
    window.setTimeout(() => setNotice((n) => (n?.text === text ? null : n)), text.length > 80 ? 12000 : 4000);
  }, []);

  const load = useCallback(async () => {
    try {
      const [res, r] = await Promise.all([api.growth.listServices() as unknown as Promise<{ services: Servico[] }>, api.recursos.listar()]);
      setList(res.services);
      setRecursos(r.recursos);
      api.estoque.ver().then((e) => setProdutos(e.produtos), () => setProdutos(null));
    } catch (e) {
      flash("err", e instanceof ApiError ? e.message : "Não foi possível carregar os serviços.");
      setList([]);
    }
  }, [flash]);

  useEffect(() => {
    setMarcados(new Set());
    void load();
  }, [load, context.clinic?.id]);

  const active = useMemo(() => (list || []).filter((s) => s.active), [list]);
  const inactive = useMemo(() => (list || []).filter((s) => !s.active), [list]);
  const usadas = useMemo(() => [...new Set((list || []).map((s) => s.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR")), [list]);
  const visiveis = active.filter((s) => (!categoria || s.category === categoria) && simples(`${s.name} ${s.category}`).includes(simples(busca.trim())));
  const grupos = [...new Set(visiveis.map((s) => s.category))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const escolhidos = visiveis.filter((s) => marcados.has(s.id));
  const nomeDe = (id: string | null) => recursos.find((r) => r.id === id)?.name || "";

  async function remove(s: Servico) {
    if (!window.confirm(`Apagar "${s.name}"? Se já tiver consulta na agenda, ele só é desativado.`)) return;
    try {
      const res = (await api.growth.deleteService(s.id)) as { archived?: boolean };
      flash("ok", res.archived ? "Já tinha consulta com esse serviço: ele foi desativado e o histórico fica." : "Serviço apagado.");
      void load();
    } catch (e) {
      flash("err", e instanceof ApiError ? e.message : "Não foi possível apagar.");
    }
  }

  async function reactivate(s: Servico) {
    try {
      await api.growth.updateService(s.id, { active: true });
      flash("ok", "Serviço ativo de novo.");
      void load();
    } catch (e) {
      flash("err", e instanceof ApiError ? e.message : "Não deu certo.");
    }
  }

  async function emMassa() {
    const n = escolhidos.length;
    const quantos = n === 1 ? "1 serviço" : `${n} serviços`;
    const ids = escolhidos.map((s) => s.id);
    const body =
      acao === "preco" || acao === "parcelas" ? { ids, acao, valor: Number(valor.replace(",", ".")) }
      : acao === "categoria" ? { ids, acao, valor }
      : acao === "desativar" ? { ids, acao: "ativo" as const, valor: false }
      : { ids, acao: "link" as const, valor: acao === "link_sim" };
    if (acao === "preco" && !window.confirm(`Reajustar o preço de ${quantos} em ${valor}%? Horários já marcados continuam com o valor antigo.`)) return;
    if (acao === "desativar" && !window.confirm(`Desativar ${quantos}?`)) return;
    try {
      const r = await api.growth.servicosEmMassa(body);
      flash("ok", r.alterados === 1 ? "1 serviço alterado." : `${r.alterados} serviços alterados.`);
      setMarcados(new Set());
      setValor("");
      void load();
    } catch (e) {
      flash("err", erroTexto(e, "Não foi possível alterar."));
    }
  }

  function exportar() {
    const linhas = [
      ["Serviço", "Categoria", "Duração (min)", "Preço (R$)", "Sinal (R$)", "Custo (R$)", "Comissão (%)", "Sala", "Equipamento", "No link", "Situação"],
      ...[...visiveis, ...(busca || categoria ? [] : inactive)].map((s) => [
        s.name, s.category, s.durationMin, deCentavos(s.priceCents), deCentavos(s.depositCents), deCentavos(s.costCents),
        s.commissionPct === null ? "Padrão" : String(s.commissionPct).replace(".", ","), nomeDe(s.roomId), nomeDe(s.equipmentId), s.featured ? "Sim" : "Não", s.active ? "Ativo" : "Inativo",
      ]),
    ];
    const url = URL.createObjectURL(new Blob(["\ufeff" + linhas.map((l) => l.map(celula).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "servicos.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const row = (s: Servico) => (
    <li key={s.id} className={`sv-row sv-row-b ${s.active ? "" : "is-off"}`} style={s.color ? { boxShadow: `inset 5px 0 0 ${s.color}` } : undefined}>
      {s.active && (
        <label className="sv-marca">
          <input type="checkbox" aria-label={`Selecionar ${s.name}`} checked={marcados.has(s.id)} onChange={(e) => setMarcados((m) => { const n = new Set(m); if (e.target.checked) n.add(s.id); else n.delete(s.id); return n; })} />
        </label>
      )}
      <div className="sv-main">
        <strong>{s.name}</strong>
        <span className="sv-meta">
          <span><Clock size={12} aria-hidden="true" /> {minutos(s.durationMin)}</span>
          {(s.roomId || s.equipmentId) && <span><DoorOpen size={12} aria-hidden="true" /> {[nomeDe(s.roomId), nomeDe(s.equipmentId)].filter(Boolean).join(" + ")}</span>}
          {s.commissionPct !== null && <span>Comissão {String(s.commissionPct).replace(".", ",")}%</span>}
          {s.featured && s.active && <span><Globe size={12} aria-hidden="true" /> no link</span>}
          {s.featured && s.active && !s.hidePrice && s.priceCents > 0 && <span>site: {precoNoSite(s.priceCents, s.siteParcelas)}</span>}
          {s.featured && s.hidePrice && <span><EyeOff size={12} aria-hidden="true" /> preço escondido</span>}
        </span>
      </div>
      <div className="sv-money">
        <strong className="mono">{s.priceCents ? formatCurrency(s.priceCents) : "Sem preço"}</strong>
        {s.depositCents > 0 && <span className="mono">sinal {formatCurrency(s.depositCents)}</span>}
      </div>
      <div className="sv-actions">
        {s.active ? (
          <>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(s)} aria-label={`Editar ${s.name}`}><Pencil size={15} /> <span className="sv-hide-sm">Editar</span></button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void remove(s)} aria-label={`Apagar ${s.name}`}><Trash2 size={15} /></button>
          </>
        ) : (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void reactivate(s)}>Reativar</button>
        )}
      </div>
    </li>
  );

  return (
    <div className="sv-page et">
      <div className="page-head">
        <div>
          <span className="page-eyebrow">Gestão</span>
          <h1 className="page-title">Serviços</h1>
          <p className="page-sub">O que a clínica faz, quanto custa e o que cada atendimento usa. A agenda e o link leem daqui.</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-secondary" onClick={() => setVerListas(true)}><Tags size={16} /> Categorias</button>
          <button type="button" className="btn btn-secondary" onClick={() => setVerRecursos(true)}><DoorOpen size={16} /> Salas e equipamentos</button>
          <button type="button" className="btn btn-secondary" onClick={exportar} disabled={!list?.length}><Download size={16} /> Exportar</button>
          <button type="button" className="btn btn-primary" onClick={() => setEditing(NOVO)}><Plus size={16} /> Novo serviço</button>
        </div>
      </div>

      {notice && (
        <div className={`wa-notice wa-notice-${notice.tone} wa-toast`} role={notice.tone === "err" ? "alert" : "status"}>{notice.text}</div>
      )}

      {list === null ? (
        <div className="panel"><p className="wa-wait"><Loader2 size={16} className="wa-spin" /> Carregando…</p></div>
      ) : (
        <div className="panel sv-panel">
          {active.length === 0 ? (
            <div className="sv-empty">
              <p>Nenhum serviço ainda. Comece pela avaliação.</p>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setEditing(NOVO)}><Plus size={15} /> Criar o primeiro</button>
            </div>
          ) : (
            <>
              <div className="et-filtros">
                <label className="et-busca">
                  <Search size={16} aria-hidden="true" />
                  <span className="sr-only">Buscar serviço</span>
                  <input className="input" type="search" placeholder="Buscar serviço" value={busca} onChange={(e) => setBusca(e.target.value)} />
                </label>
                <select className="input sv-filtro-cat" aria-label="Categoria" value={categoria} onChange={(e) => setCategoria(e.target.value)}>
                  <option value="">Todas as categorias</option>
                  {usadas.map((c) => <option key={c}>{c}</option>)}
                </select>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMarcados(escolhidos.length === visiveis.length ? new Set() : new Set(visiveis.map((s) => s.id)))}>
                  {visiveis.length > 0 && escolhidos.length === visiveis.length ? "Desmarcar todos" : "Marcar todos"}
                </button>
              </div>
              {escolhidos.length > 0 && (
                <div className="sv-massa" role="group" aria-label="Alterar os serviços marcados">
                  <strong>{escolhidos.length === 1 ? "1 marcado" : `${escolhidos.length} marcados`}</strong>
                  <select className="input" aria-label="O que mudar" value={acao} onChange={(e) => { setAcao(e.target.value as typeof acao); setValor(""); }}>
                    <option value="preco">Reajustar preço (%)</option>
                    <option value="parcelas">Parcelas no site</option>
                    <option value="categoria">Trocar categoria</option>
                    <option value="link_sim">Mostrar no link</option>
                    <option value="link_nao">Tirar do link</option>
                    <option value="desativar">Desativar</option>
                  </select>
                  {acao === "preco" && <input className="input mono" aria-label="Percentual" inputMode="text" placeholder="Ex.: 10 ou -5" value={valor} onChange={(e) => setValor(e.target.value.replace(/[^\d.,-]/g, "").slice(0, 6))} />}
                  {acao === "parcelas" && <input className="input mono" aria-label="Número de parcelas" inputMode="numeric" placeholder="Ex.: 12" value={valor} onChange={(e) => setValor(e.target.value.replace(/\D/g, "").slice(0, 2))} />}
                  {acao === "categoria" && <EscolherDaLista id="sv-massa-cat" tipo="categoria" valor={valor} onChange={setValor} />}
                  <button type="button" className="btn btn-primary btn-sm" disabled={(acao === "preco" || acao === "parcelas" || acao === "categoria") && !valor.trim()} onClick={() => void emMassa()}>Aplicar</button>
                </div>
              )}
              {grupos.map((g) => (
                <section key={g} className="sv-grupo">
                  <h2>{g || "Sem categoria"}</h2>
                  <ul className="sv-list">{visiveis.filter((s) => s.category === g).map(row)}</ul>
                </section>
              ))}
              {!visiveis.length && <p className="field-hint">Nenhum serviço com esse filtro.</p>}
            </>
          )}
          {inactive.length > 0 && (
            <>
              <button type="button" className="btn btn-ghost btn-sm sv-toggle" onClick={() => setShowInactive((v) => !v)}>
                <Archive size={14} /> {showInactive ? "Esconder" : "Ver"} desativados ({inactive.length})
              </button>
              {showInactive && <ul className="sv-list">{inactive.map(row)}</ul>}
            </>
          )}
        </div>
      )}

      {editing && (
        <ServicoModal
          inicial={editing}
          recursos={recursos}
          profissionais={context.professionals.filter((p) => p.active !== false)}
          produtos={produtos}
          onClose={() => setEditing(null)}
          onSaved={(msg) => {
            setEditing(null);
            flash("ok", msg);
            void load();
          }}
        />
      )}
      {verListas && <Cadastros tipos={["categoria"]} onClose={() => { setVerListas(false); void load(); }} />}
      {verRecursos && <RecursosModal recursos={recursos} onMudou={setRecursos} onClose={() => { setVerRecursos(false); void load(); }} />}
    </div>
  );
};
