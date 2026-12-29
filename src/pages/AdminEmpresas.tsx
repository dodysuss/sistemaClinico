import React, { useCallback, useEffect, useState } from "react";
import { Building2, Copy, Link2, Loader2, MessageCircle, PauseCircle, PlayCircle, Plus, Trash2 } from "lucide-react";
import { api, type ConviteEmpresa, type Empresa } from "../lib/api";
import { dataHora, diaBr, erroTexto } from "../lib/estetica";
import { Janela } from "../components/Janela";

const SITUACAO: Record<Empresa["situacao"], { l: string; c: string }> = {
  ativa: { l: "Ativa", c: "badge-ok" },
  aguardando: { l: "Aguardando a pessoa entrar", c: "badge-warn" },
  suspensa: { l: "Suspensa", c: "badge-neutral" },
};
type LinkPronto = ConviteEmpresa & { empresa: string; nome: string; fone: string };

const Formulario: React.FC<{ empresa?: Empresa; onClose: () => void; onPronto: (e: Empresa[], link: LinkPronto | null) => void }> = ({ empresa, onClose, onPronto }) => {
  const [f, setF] = useState({ nome: empresa?.nome || "", cidade: "", uf: "", responsavel: empresa?.responsavel?.nome || "", email: empresa?.responsavel?.email || "", fone: "", minha: false });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const r = empresa ? await api.empresas.convidar(empresa.id, { responsavel: f.responsavel, email: f.email }) : await api.empresas.criar({ nome: f.nome, cidade: f.cidade, uf: f.uf, minha: f.minha, responsavel: f.responsavel, email: f.email });
      onPronto(r.empresas, r.convite ? { ...r.convite, empresa: f.nome.trim(), nome: f.responsavel.trim(), fone: f.fone } : null);
    } catch (e2) {
      setErr(erroTexto(e2, "Não foi possível salvar."));
      setBusy(false);
    }
  };
  return (
    <Janela titulo={empresa ? "Novo convite" : "Nova empresa"} sub={empresa ? `${empresa.nome}. O link anterior deixa de valer.` : "Começa vazia. Nada é copiado da sua clínica."} onClose={onClose}>
      <form className="at-modal-body" onSubmit={salvar}>
        <div className="es-campos">
          {!empresa && (
            <>
              <div className="es-campo es-largo"><label className="field-label" htmlFor="em-nome">Nome da empresa</label><input id="em-nome" className="input" required maxLength={140} value={f.nome} onChange={(e) => set({ nome: e.target.value })} /></div>
              <div className="es-campo"><label className="field-label" htmlFor="em-cid">Cidade (opcional)</label><input id="em-cid" className="input" maxLength={80} value={f.cidade} onChange={(e) => set({ cidade: e.target.value })} /></div>
              <div className="es-campo"><label className="field-label" htmlFor="em-uf">Estado (opcional)</label><input id="em-uf" className="input" maxLength={2} placeholder="SP" value={f.uf} onChange={(e) => set({ uf: e.target.value.replace(/[^a-z]/gi, "").toUpperCase() })} /></div>
              <label className="es-campo es-largo" style={{ display: "flex", flexDirection: "row", gap: 8, alignItems: "center" }}><input type="checkbox" checked={f.minha} onChange={(e) => set({ minha: e.target.checked })} /> Esta empresa é minha (entro direto, sem convite)</label>
            </>
          )}
          {!f.minha && (
            <>
              <div className="es-campo es-largo"><label className="field-label" htmlFor="em-resp">Pessoa responsável</label><input id="em-resp" className="input" required maxLength={120} value={f.responsavel} onChange={(e) => set({ responsavel: e.target.value })} /></div>
              <div className="es-campo"><label className="field-label" htmlFor="em-mail">E-mail dela</label><input id="em-mail" type="email" className="input" required maxLength={160} value={f.email} onChange={(e) => set({ email: e.target.value })} /><span className="field-hint">Vai ser o login.</span></div>
              <div className="es-campo"><label className="field-label" htmlFor="em-fone">WhatsApp dela (opcional)</label><input id="em-fone" className="input" inputMode="tel" maxLength={20} value={f.fone} onChange={(e) => set({ fone: e.target.value })} /><span className="field-hint">Só para enviar o convite. Não fica salvo.</span></div>
            </>
          )}
        </div>
        {!f.minha && <p className="field-hint">A pessoa cria a própria senha pelo link. Você não vê os pacientes, a agenda nem o financeiro dela.</p>}
        {err && <p className="anx-err" role="alert">{err}</p>}
        <footer className="at-modal-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? <Loader2 size={16} className="wa-spin" /> : <Link2 size={16} />} {f.minha ? "Criar empresa" : empresa ? "Gerar link" : "Criar e gerar convite"}</button>
        </footer>
      </form>
    </Janela>
  );
};

const Convite: React.FC<{ link: LinkPronto; onClose: () => void }> = ({ link, onClose }) => {
  const [copiado, setCopiado] = useState(false);
  const texto = `Olá, ${link.nome.split(" ")[0]}! Este é o convite para usar o sistema na ${link.empresa}. Abra o link e crie sua senha: ${link.link}\n\nEle vale até ${diaBr(link.expiraEm)} e só pode ser usado uma vez.`;
  const d = link.fone.replace(/\D/g, "");
  const fone = d.length === 10 || d.length === 11 ? `55${d}` : d;
  return (
    <Janela titulo="Convite pronto" sub={`${link.empresa} · para ${link.nome}`} onClose={onClose}>
      <div className="at-modal-body">
        <input className="input mono" readOnly aria-label="Link do convite" value={link.link} onFocus={(e) => e.currentTarget.select()} />
        <p className="field-hint">Envie só para {link.nome}: quem abrir primeiro vira responsável pela empresa. Vale até {dataHora(link.expiraEm)}. Este link não aparece de novo; se perder, gere outro.</p>
        {link.soNaRede && <p className="anx-err" role="alert">Atenção: este endereço só abre na sua rede. Para uma empresa de fora, entre no sistema pelo endereço da internet e gere o convite de novo.</p>}
        <footer className="at-modal-foot">
          <button type="button" className="btn btn-secondary" onClick={() => void navigator.clipboard?.writeText(link.link).then(() => setCopiado(true), () => {})}><Copy size={16} /> {copiado ? "Copiado" : "Copiar link"}</button>
          <a className="btn btn-primary" href={`https://wa.me/${fone}?text=${encodeURIComponent(texto)}`} target="_blank" rel="noreferrer"><MessageCircle size={16} /> Enviar no WhatsApp</a>
        </footer>
      </div>
    </Janela>
  );
};

/** Empresas que usam este sistema. Só quem administra o sistema abre. */
export const AdminEmpresas: React.FC<{ onMudou: () => void }> = ({ onMudou }) => {
  const [lista, setLista] = useState<Empresa[] | null>(null);
  const [form, setForm] = useState<Empresa | "nova" | null>(null);
  const [link, setLink] = useState<LinkPronto | null>(null);
  const [confirmar, setConfirmar] = useState<{ acao: "suspender" | "apagar"; e: Empresa } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const fecharForm = useCallback(() => setForm(null), []);
  const fecharLink = useCallback(() => setLink(null), []);
  const fecharConfirmar = useCallback(() => setConfirmar(null), []);
  useEffect(() => {
    api.empresas.listar().then((r) => setLista(r.empresas), (e) => { setErr(erroTexto(e, "Não foi possível carregar as empresas.")); setLista([]); });
  }, []);
  const fazer = async (fn: () => Promise<{ empresas: Empresa[] }>) => {
    setBusy(true);
    setErr("");
    try {
      setLista((await fn()).empresas);
    } catch (e) {
      setErr(erroTexto(e, "Não deu certo. Tente de novo."));
    }
    setBusy(false);
    setConfirmar(null);
  };
  return (
    <div className="page sv-page">
      <div className="page-head">
        <div className="page-head-copy">
          <h1 className="page-title">Empresas</h1>
          <p className="page-sub">Outras clínicas que usam este sistema. Cada uma tem os próprios pacientes, equipe, WhatsApp e site.</p>
        </div>
        <div className="page-actions"><button type="button" className="btn btn-primary" onClick={() => setForm("nova")}><Plus size={16} /> Nova empresa</button></div>
      </div>
      {err && <p className="anx-err" role="alert">{err}</p>}
      <section className="panel sv-panel">
        {lista === null ? (
          <p className="asp-vazio"><Loader2 size={14} className="wa-spin" /> Carregando…</p>
        ) : lista.length === 0 ? (
          <p className="asp-vazio"><Building2 size={14} /> Nenhuma empresa cadastrada ainda.</p>
        ) : (
          <ul className="sv-list">
            {lista.map((e) => (
              <li key={e.id} className={`es-item${e.situacao === "suspensa" ? " is-off" : ""}`}>
                <div className="sv-main">
                  <strong>{e.nome}</strong>
                  <span className="es-fraco">{[e.responsavel && `${e.responsavel.nome} (${e.responsavel.email})`, [e.cidade, e.uf].filter(Boolean).join("/")].filter(Boolean).join(" · ")}</span>
                  <div className="sv-meta">
                    <span className={`badge ${SITUACAO[e.situacao].c}`}>{SITUACAO[e.situacao].l}</span>
                    {e.minha && <span className="badge badge-info">Você trabalha aqui</span>}
                    <span>Desde {diaBr(e.criadaEm)}</span>
                    {e.equipe > 0 && <span>{e.equipe} {e.equipe === 1 ? "pessoa" : "pessoas"} na equipe</span>}
                    {e.situacao === "aguardando" && e.convite && <span>{e.convite.vencido ? "Convite vencido" : `Convite vale até ${diaBr(e.convite.expiraEm)}`}</span>}
                  </div>
                </div>
                <div className="asp-linha">
                  {e.situacao === "ativa" && <a className="btn btn-ghost btn-sm" href={`/c/${encodeURIComponent(e.slug)}`} target="_blank" rel="noreferrer">Ver site</a>}
                  {e.situacao === "aguardando" && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setForm(e)}><Link2 size={14} /> Gerar novo convite</button>}
                  {e.situacao === "aguardando" && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmar({ acao: "apagar", e })}><Trash2 size={14} /> Cancelar</button>}
                  {e.situacao === "ativa" && !e.minha && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmar({ acao: "suspender", e })}><PauseCircle size={14} /> Suspender</button>}
                  {e.situacao === "suspensa" && <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void fazer(() => api.empresas.suspender(e.id, false))}><PlayCircle size={14} /> Reativar</button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      {form && <Formulario empresa={form === "nova" ? undefined : form} onClose={fecharForm} onPronto={(l, c) => { setLista(l); setForm(null); setLink(c); if (!c) onMudou(); }} />}
      {link && <Convite link={link} onClose={fecharLink} />}
      {confirmar && (
        <Janela titulo={confirmar.acao === "suspender" ? `Suspender ${confirmar.e.nome}?` : `Cancelar o cadastro de ${confirmar.e.nome}?`} onClose={fecharConfirmar}>
          <div className="at-modal-body">
            <p>{confirmar.acao === "suspender" ? "A equipe dela não entra mais, o site sai do ar e as mensagens automáticas param. Os dados continuam guardados e voltam quando você reativar." : "O convite deixa de valer e a empresa sai da lista. Ninguém entrou nela ainda."}</p>
            <footer className="at-modal-foot">
              <button type="button" className="btn btn-ghost" onClick={fecharConfirmar}>Voltar</button>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void fazer(() => (confirmar.acao === "suspender" ? api.empresas.suspender(confirmar.e.id, true) : api.empresas.apagar(confirmar.e.id)))}>{confirmar.acao === "suspender" ? "Suspender" : "Cancelar cadastro"}</button>
            </footer>
          </div>
        </Janela>
      )}
    </div>
  );
};
