import React, { useCallback, useEffect, useState } from "react";
import { BellRing, CheckCircle2, Loader2 } from "lucide-react";
import { api, type Contract } from "../lib/api";
import { abrirAssinado } from "../lib/comprovante-a4";
import { openContract } from "../lib/contrato-a4";
import { erroTexto } from "../lib/estetica";
import { formatCurrency, formatDateBr } from "../lib/api";

/** O que a aprovação faz, para conferir antes. */
export const perguntaDeAprovar = (c: Contract) =>
  `Aprovar ${c.title}?\n\n${c.esperaVenda ? `A venda de ${formatCurrency(c.totalCents)} e as parcelas entram no Financeiro, e o contrato começa a valer.` : c.origem ? "O contrato começa a valer. A venda já está no Financeiro." : `O contrato começa a valer. ${c.installments} parcela(s), no total de ${formatCurrency(c.totalCents)}, entram no Financeiro.`}`;

/** Aviso na tela Hoje: contratos em rascunho que só valem depois que a gestão aprova. */
export const DocumentosPendentes: React.FC<{ clinicId: string; onAprovado: () => void }> = ({ clinicId, onAprovado }) => {
  const [lista, setLista] = useState<Contract[]>([]);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [todos, setTodos] = useState(false);
  // Quem não é da gestão recebe 403 e não vê o aviso.
  const load = useCallback(() => api.gestao.contratosPendentes().then((r) => setLista(r.contracts), () => undefined), []);
  useEffect(() => {
    setLista([]);
    void load();
    const t = window.setInterval(() => !document.hidden && void load(), 60000);
    const voltou = () => !document.hidden && void load();
    document.addEventListener("visibilitychange", voltou);
    return () => {
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", voltou);
    };
  }, [load, clinicId]);

  const fazer = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id);
    setErr("");
    try {
      await fn();
    } catch (e) {
      setErr(erroTexto(e, "Não deu certo. Tente de novo."));
    } finally {
      setBusy("");
      void load();
    }
  };
  const ver = (c: Contract) => fazer(c.id, async () => {
    if (c.assinaturaId) return abrirAssinado(await api.assinaturas.comprovante(c.assinaturaId));
    const { contract, clinic } = await api.gestao.getContract(c.id);
    if (!openContract(contract, clinic)) throw new Error("O navegador bloqueou a janela. Libere os pop-ups do sistema.");
  });
  const aprovar = (c: Contract) => {
    if (!window.confirm(perguntaDeAprovar(c))) return;
    void fazer(c.id, async () => {
      await api.gestao.setContractStatus(c.id, "ativo");
      onAprovado();
    });
  };

  if (!lista.length) return null;
  return (
    <section className="bento-card hj-docs" role="status" aria-label="Documentos para aprovar">
      <div className="bento-card-head">
        <h2 className="bento-card-title"><BellRing size={18} aria-hidden="true" /> {lista.length === 1 ? "1 documento pendente para você aprovar" : `${lista.length} documentos pendentes para você aprovar`}</h2>
      </div>
      {err && <p className="anx-err" role="alert">{err}</p>}
      <div className="hj-precisa">
        {(todos ? lista : lista.slice(0, 4)).map((c) => (
          <div key={c.id}>
            <div>
              <strong>{c.title}</strong>
              <span>{formatCurrency(c.totalCents)} · {c.assinadoEm ? `assinado pelo paciente em ${formatDateBr(c.assinadoEm)}` : "ainda sem a assinatura do paciente"}</span>
            </div>
            <div className="hj-docs-acoes">
              <button type="button" className="btn btn-secondary" disabled={Boolean(busy)} onClick={() => void ver(c)}>Ver</button>
              <button type="button" className="btn btn-primary" disabled={Boolean(busy)} onClick={() => aprovar(c)}>{busy === c.id ? <Loader2 size={15} className="wa-spin" /> : <CheckCircle2 size={15} />} Aprovar</button>
            </div>
          </div>
        ))}
      </div>
      {lista.length > 4 && <button type="button" className="hj-link" onClick={() => setTodos(!todos)}>{todos ? "Mostrar menos" : `Ver todos (${lista.length})`}</button>}
    </section>
  );
};
