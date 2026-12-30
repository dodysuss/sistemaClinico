import React, { useCallback, useEffect, useState } from "react";
import { FileSignature, FilePlus2, Loader2, Printer, Send } from "lucide-react";
import { api, formatCurrency, formatDateBr, type AssinaturaEnvio, type Contract, type ContractClinic, type ContractDetail, type VendaSemContrato } from "../lib/api";
import { openContract } from "../lib/contrato-a4";
import { abrirAssinado } from "../lib/comprovante-a4";
import { enviarContrato } from "../lib/enviar-contrato";
import { erroTexto } from "../lib/estetica";
import { ContractView } from "../pages/AdminContratos";
import { AvisoDeEnvio } from "./AvisoDeEnvio";
import { Janela } from "./Janela";

const STATUS: Record<Contract["status"], { l: string; c: string }> = {
  rascunho: { l: "Falta aprovar", c: "badge-neutral" },
  ativo: { l: "Ativo", c: "badge-ok" },
  encerrado: { l: "Encerrado", c: "badge-info" },
  cancelado: { l: "Cancelado", c: "badge-neutral" },
};

/** Os contratos do paciente. A venda de plano, pacote, serviço ou orçamento cria o contrato sozinha. */
export const ContratosPaciente: React.FC<{ patientId: string; onEnviado: () => void }> = ({ patientId, onEnviado }) => {
  const [lista, setLista] = useState<Contract[] | null>(null);
  const [sem, setSem] = useState<VendaSemContrato[]>([]);
  const [aberto, setAberto] = useState<{ c: ContractDetail; clinic: ContractClinic | null } | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [envio, setEnvio] = useState<AssinaturaEnvio | null>(null);
  const load = useCallback(async () => {
    try {
      const r = await api.gestao.contratosDoPaciente(patientId);
      setLista(r.contracts);
      setSem(r.semContrato);
    } catch (e) {
      setErr(erroTexto(e, "Não foi possível carregar os contratos."));
      setLista((l) => l || []);
    }
  }, [patientId]);
  useEffect(() => {
    setLista(null);
    setEnvio(null);
    void load();
  }, [load]);
  const fazer = async (id: string, fn: () => Promise<void>) => {
    setBusy(id);
    setErr("");
    try {
      await fn();
    } catch (e) {
      setErr(erroTexto(e, "Não deu certo. Tente de novo."));
    } finally {
      setBusy("");
    }
  };
  const com = (id: string, fn: (c: ContractDetail, clinic: ContractClinic | null) => void | Promise<void>) =>
    void fazer(id, async () => {
      const r = await api.gestao.getContract(id);
      await fn(r.contract, r.clinic);
    });
  const enviar = (id: string) =>
    com(id, async (c, clinic) => {
      const r = await enviarContrato(c, clinic);
      if (!r) return;
      setEnvio(r);
      onEnviado();
    });

  return (
    <section className="p360-section asp" aria-label="Contratos do paciente">
      <div className="asp-topo">
        <div>
          <h3>Contratos do paciente</h3>
          <p>A venda e o orçamento assinado criam o contrato aqui, em rascunho. Ele só vale depois que a gestão aprova.</p>
        </div>
      </div>
      {err && <p className="anx-err" role="alert">{err}</p>}
      {envio && <AvisoDeEnvio envio={envio} />}
      {lista === null ? (
        <p className="asp-vazio"><Loader2 size={14} className="wa-spin" /> Carregando…</p>
      ) : lista.length === 0 ? (
        <p className="asp-vazio">Nenhum contrato ainda.</p>
      ) : (
        <ul className="es-lista">
          {lista.map((c) => (
            <li key={c.id} className="es-card es-card-corpo">
              <div className="es-linha-topo">
                <span className="es-card-nome">
                  <strong>{c.title}</strong>
                  <span>{c.number} · {formatDateBr(c.startsOn)}{c.endsOn ? ` a ${formatDateBr(c.endsOn)}` : ""} · {formatCurrency(c.totalCents)}{c.status !== "rascunho" ? `, recebido ${formatCurrency(c.paidCents)}` : ""}{c.assinadoEm ? ` · assinado em ${formatDateBr(c.assinadoEm)}` : ""}</span>
                </span>
                <span className={`badge ${STATUS[c.status].c}`}>{STATUS[c.status].l}</span>
              </div>
              <div className="asp-linha">
                <button type="button" className="btn btn-secondary btn-sm" disabled={Boolean(busy)} onClick={() => com(c.id, (x, clinic) => setAberto({ c: x, clinic }))}>Ver contrato</button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(busy)} onClick={() => com(c.id, (x, clinic) => { if (!openContract(x, clinic)) throw new Error("O navegador bloqueou a janela. Libere os pop-ups do sistema."); })}><Printer size={14} /> Imprimir</button>
                {c.assinaturaId && (
                  <button type="button" className="btn btn-primary btn-sm" disabled={Boolean(busy)} onClick={() => void fazer(c.id, async () => abrirAssinado(await api.assinaturas.comprovante(c.assinaturaId!)))}><FileSignature size={14} /> Ver assinado</button>
                )}
                {c.status !== "cancelado" && !c.assinadoEm && (
                  <button type="button" className="btn btn-primary btn-sm" disabled={Boolean(busy)} onClick={() => enviar(c.id)}>
                    {busy === c.id ? <Loader2 size={14} className="wa-spin" /> : <Send size={14} />} Enviar para assinar
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {sem.length > 0 && (
        <details className="es-det">
          <summary>Vendas sem contrato ({sem.length})</summary>
          <ul className="es-linhas">
            {sem.map((v) => (
              <li key={v.saleId || v.patientPlanId}>
                <span>{formatDateBr(v.dia)} · {v.nome} · <strong className="mono">{formatCurrency(v.totalCents)}</strong></span>
                <button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(busy)} onClick={() => void fazer("gerar", async () => { await api.gestao.contratoDaVenda(v.saleId ? { saleId: v.saleId } : { patientPlanId: v.patientPlanId }); await load(); })}><FilePlus2 size={14} /> Gerar contrato</button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {aberto && (
        <Janela larga titulo={`${aberto.c.number} · ${aberto.c.title}`} sub={STATUS[aberto.c.status].l} onClose={() => setAberto(null)}>
          <ContractView c={aberto.c} clinic={aberto.clinic} month="" onMonth={() => undefined} onEdit={() => undefined} semEditar onChanged={(c) => { setAberto(c ? { ...aberto, c } : null); void load(); }} />
        </Janela>
      )}
    </section>
  );
};
