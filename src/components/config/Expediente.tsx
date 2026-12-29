import React, { useState } from "react";
import { CalendarOff, CopyCheck, Plus, Trash2 } from "lucide-react";
import { api, type ExcecaoInput, type ExcecaoTipo, type MarcadosFora } from "../../lib/api";
import { dataHora, diaBr, hojeSp } from "../../lib/estetica";
import { DIAS_DA_SEMANA, ORDEM_DOS_DIAS, periodosDoDia, rotuloDoHorario, type Periodo, type Semana } from "../../lib/expediente";
import { navigate } from "../../lib/router";
import { Campo, Formulario } from "../Formulario";
import { Periodos } from "./Periodos";
import { BarraSalvar, useSalvar, type PainelProps } from "./Partes";

type Horario = Record<number, Periodo[]>;
const paraTela = (s: Semana): Horario => Object.fromEntries(ORDEM_DOS_DIAS.map((d) => [d, periodosDoDia(s[d])]));
const PADRAO: Periodo[] = [{ start: "08:00", end: "12:00" }, { start: "13:00", end: "18:00" }];
const TIPO: Record<ExcecaoTipo, string> = { folga: "Folga", ferias: "Férias", feriado: "Feriado", especial: "Horário especial" };
const emMin = (n: number) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;

const SemanaForm: React.FC<PainelProps & { quem: string }> = ({ dados, onDados, avisar, quem }) => {
  const { semana, profissionais } = dados.expediente;
  const prof = profissionais.find((p) => p.id === quem);
  const [propria, setPropria] = useState(!prof || Boolean(prof.semana));
  const [h, setH] = useState<Horario>(() => paraTela(prof?.semana || semana));
  const { busy, salvar } = useSalvar(onDados, avisar);
  const comProprio = profissionais.filter((p) => p.semana).map((p) => p.name);
  const primeiro = ORDEM_DOS_DIAS.find((d) => h[d].length);

  const enviar = (e: React.FormEvent) => {
    e.preventDefault();
    const rotulo = rotuloDoHorario(Object.fromEntries(ORDEM_DOS_DIAS.map((d) => {
      const l = [...h[d]].sort((a, b) => a.start.localeCompare(b.start));
      return [d, { enabled: l.length > 0, start: l[0]?.start || "", end: l[l.length - 1]?.end || "" }];
    })));
    void salvar(() => api.configuracoes.expediente(prof ? { professionalId: prof.id, semana: propria ? h : null } : { semana: h, rotulo }), prof ? `Horário de ${prof.name} salvo.` : "Horário da clínica salvo. O site já mostra o novo.");
  };

  return (
    <form className="panel cf-cartao" onSubmit={enviar}>
      {prof && (
        <div className="cx-tipos et-dois cf-escolha" role="group" aria-label={`Horário de ${prof.name}`}>
          <button type="button" className={propria ? "" : "is-on"} aria-pressed={!propria} onClick={() => setPropria(false)}><strong>Igual ao da clínica</strong></button>
          <button type="button" className={propria ? "is-on" : ""} aria-pressed={propria} onClick={() => setPropria(true)}><strong>Horário próprio</strong></button>
        </div>
      )}
      {!prof && comProprio.length > 0 && <p className="cf-dica">{comProprio.join(", ")} {comProprio.length > 1 ? "têm horário próprio" : "tem horário próprio"} e não {comProprio.length > 1 ? "seguem" : "segue"} este.</p>}
      {propria && (
        <ul className="cf-dias">
          {ORDEM_DOS_DIAS.map((d) => (
            <li key={d} className={h[d].length ? "" : "is-off"}>
              <label className="et-check"><input type="checkbox" checked={h[d].length > 0} onChange={(e) => setH({ ...h, [d]: e.target.checked ? (primeiro !== undefined ? h[primeiro] : PADRAO) : [] })} /> {DIAS_DA_SEMANA[d]}</label>
              {h[d].length ? <Periodos rotulo={DIAS_DA_SEMANA[d]} valor={h[d]} onChange={(p) => setH({ ...h, [d]: p })} /> : <span className="cf-fechado">Fechado</span>}
              {d === primeiro && ORDEM_DOS_DIAS.filter((x) => h[x].length).length > 1 && (
                <button type="button" className="btn btn-ghost btn-sm cf-copiar" onClick={() => setH(Object.fromEntries(ORDEM_DOS_DIAS.map((x) => [x, h[x].length ? h[d] : []])))}><CopyCheck size={14} /> Repetir nos dias abertos</button>
              )}
            </li>
          ))}
        </ul>
      )}
      <BarraSalvar busy={busy} texto="Salvar horário" />
    </form>
  );
};

const NovaExcecao: React.FC<PainelProps & { onClose: () => void; onSalvo: (m: MarcadosFora, texto: string) => void }> = ({ dados, onDados, onClose, onSalvo }) => {
  const [f, setF] = useState<ExcecaoInput>({ tipo: "folga", titulo: "", de: hojeSp(), ate: hojeSp(), professionalId: "", periodos: [{ start: "08:00", end: "12:00" }] });
  return (
    <Formulario titulo="Férias, folga ou data especial" sub="A agenda e o site param de oferecer os horários na hora." larga botao="Salvar" onClose={onClose} enviar={async () => {
      const r = await api.configuracoes.novaExcecao(f);
      onDados(r);
      onSalvo(r.marcados, "Data salva. A agenda e o site já seguem.");
    }}>
      <Campo id="ex-tipo" label="O que é"><select id="ex-tipo" className="select" value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value as ExcecaoTipo })}>{Object.entries(TIPO).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Campo>
      <Campo id="ex-quem" label="Para quem"><select id="ex-quem" className="select" value={f.professionalId} onChange={(e) => setF({ ...f, professionalId: e.target.value })}><option value="">Toda a clínica</option>{dados.expediente.profissionais.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Campo>
      <Campo id="ex-de" label="De"><input id="ex-de" type="date" className="input" required value={f.de} onChange={(e) => setF({ ...f, de: e.target.value, ate: f.ate < e.target.value ? e.target.value : f.ate })} /></Campo>
      <Campo id="ex-ate" label="Até"><input id="ex-ate" type="date" className="input" required min={f.de} value={f.ate} onChange={(e) => setF({ ...f, ate: e.target.value })} /></Campo>
      <Campo id="ex-titulo" label="Nome (opcional)" largo><input id="ex-titulo" className="input" maxLength={80} placeholder="Ex.: Carnaval, curso, sábado de promoção" value={f.titulo} onChange={(e) => setF({ ...f, titulo: e.target.value })} /></Campo>
      {f.tipo === "especial" && (
        <div className="es-campo es-largo">
          <span className="field-label">Atende nestes horários</span>
          <Periodos rotulo="Data especial" valor={f.periodos} onChange={(periodos) => setF({ ...f, periodos })} />
          <span className="field-hint">{f.professionalId ? "Vale no lugar do horário normal, mesmo num dia em que a pessoa não atende." : "Vale para todos, mesmo num dia fechado. Para quem não vai trabalhar, cadastre uma folga no mesmo dia."}</span>
        </div>
      )}
    </Formulario>
  );
};

/** Horário da semana, da clínica e de cada profissional, e as datas que fogem dele. */
export const Expediente: React.FC<PainelProps> = (props) => {
  const { dados, onDados, avisar } = props;
  const [quem, setQuem] = useState("");
  const [nova, setNova] = useState(false);
  const [fora, setFora] = useState<MarcadosFora | null>(null);
  const { busy, salvar } = useSalvar(onDados, avisar);
  return (
    <div className="cf-pilha">
      <div className="cf-quem">
        <Campo id="cf-quem" label="Horário de"><select id="cf-quem" className="select" value={quem} onChange={(e) => setQuem(e.target.value)}><option value="">Toda a clínica</option>{dados.expediente.profissionais.map((p) => <option key={p.id} value={p.id}>{p.name}{p.semana ? " (horário próprio)" : ""}</option>)}</select></Campo>
      </div>
      <SemanaForm key={quem} {...props} quem={quem} />
      <section className="panel cf-cartao">
        <header className="cf-topo">
          <div><h3>Férias, folgas e datas especiais</h3><p className="cf-dica">O que vale de hoje em diante. A data de uma pessoa vale mais que a de toda a clínica.</p></div>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setNova(true)}><Plus size={15} /> Nova data</button>
        </header>
        {fora && fora.total > 0 && (
          <div className="cp-alerta cf-fora" role="status">
            <p><strong>{fora.total === 1 ? "1 atendimento já marcado ficou fora do horário." : `${fora.total} atendimentos já marcados ficaram fora do horário.`}</strong> Eles continuam na agenda: remarque ou avise cada cliente.</p>
            <ul>{fora.lista.map((m) => <li key={m.id}>{dataHora(m.startsAt)} · {m.paciente} · {m.profissional}</li>)}</ul>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate("/admin/agenda")}>Abrir a agenda</button>
          </div>
        )}
        {dados.excecoes.length ? (
          <ul className="cf-lista">
            {dados.excecoes.map((e) => (
              <li key={e.id}>
                <span className="cf-lista-ico" aria-hidden="true"><CalendarOff size={17} /></span>
                <div>
                  <strong>{e.titulo || TIPO[e.tipo]}</strong>
                  <span>{e.de === e.ate ? diaBr(e.de) : `${diaBr(e.de)} a ${diaBr(e.ate)}`} · {e.profissional || "Toda a clínica"}{e.titulo ? ` · ${TIPO[e.tipo]}` : ""}{e.periodos.length ? ` · ${e.periodos.map(([a, b]) => `${emMin(a)} às ${emMin(b)}`).join(", ")}` : ""}</span>
                </div>
                <button type="button" className="pulso-icon-btn" disabled={busy} aria-label={`Apagar ${e.titulo || TIPO[e.tipo]} de ${diaBr(e.de)}`} onClick={() => { if (window.confirm("Apagar esta data? O horário normal volta a valer.")) void salvar(() => api.configuracoes.apagarExcecao(e.id), "Data apagada. O horário normal voltou."); }}><Trash2 size={16} /></button>
              </li>
            ))}
          </ul>
        ) : <p className="cf-vazio">Nenhuma data cadastrada.</p>}
      </section>
      {nova && <NovaExcecao {...props} onClose={() => setNova(false)} onSalvo={(m, texto) => { setNova(false); setFora(m); avisar("ok", texto); }} />}
    </div>
  );
};
