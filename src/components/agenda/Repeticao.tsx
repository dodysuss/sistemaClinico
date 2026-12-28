import React, { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import type { DataConferida } from "../../lib/api";
import { datasDaRepeticao, diaCurto, type RitmoRepeticao } from "../../lib/agenda";

export interface DataEscolhida {
  date: string;
  time: string;
}

type Linha = DataEscolhida & { usar: boolean; mexeu: boolean; info: DataConferida | null };

/**
 * "Repetir": gera as datas, confere cada uma na agenda e deixa trocar a hora ou tirar a que não serve.
 * `chave` muda quando algo do pedido muda (serviço, profissional, duração, sala) e pede nova conferência.
 */
export const Repeticao: React.FC<{
  inicio: DataEscolhida;
  chave: string;
  forcar: boolean;
  conferir: (datas: DataEscolhida[]) => Promise<DataConferida[]>;
  /** null = não repete; lista vazia = repete, mas ainda não há data boa. */
  onMudar: (datas: DataEscolhida[] | null) => void;
}> = ({ inicio, chave, forcar, conferir, onMudar }) => {
  const [ritmo, setRitmo] = useState<RitmoRepeticao | "nao">("nao");
  const [dias, setDias] = useState("10");
  const [vezes, setVezes] = useState("4");
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [conferindo, setConferindo] = useState(false);
  const [erro, setErro] = useState("");
  const funcoes = useRef({ conferir, onMudar });
  funcoes.current = { conferir, onMudar };

  const total = Math.min(52, Math.max(2, Number(vezes) || 2));
  const intervalo = Math.min(365, Math.max(1, Number(dias) || 1));

  useEffect(() => {
    setLinhas(ritmo === "nao" || !inicio.date ? [] : datasDaRepeticao(inicio.date, ritmo, intervalo, total).map((date) => ({ date, time: inicio.time, usar: true, mexeu: false, info: null })));
  }, [ritmo, intervalo, total, inicio.date, inicio.time]);

  const pedido = linhas.map((l) => `${l.date} ${l.time}`).join("|");
  useEffect(() => {
    if (!pedido) return;
    let vivo = true;
    setConferindo(true);
    setErro("");
    const t = window.setTimeout(() => {
      const datas = pedido.split("|").map((x) => ({ date: x.slice(0, 10), time: x.slice(11) }));
      funcoes.current.conferir(datas).then(
        (r) => {
          if (!vivo) return;
          // Data com aviso ou ocupada nasce desmarcada; o que a pessoa já decidiu fica.
          setLinhas((ls) => ls.map((l, i) => ({ ...l, info: r[i], usar: l.mexeu ? l.usar : r[i].livre && !r[i].aviso })));
          setConferindo(false);
        },
        (e) => {
          if (!vivo) return;
          setErro(e instanceof Error ? e.message : "Não foi possível conferir as datas.");
          setConferindo(false);
        },
      );
    }, 350);
    return () => {
      vivo = false;
      window.clearTimeout(t);
    };
  }, [pedido, chave]);

  const boas = linhas.filter((l) => l.usar && l.info && (l.info.livre || forcar));
  const resultado = ritmo === "nao" ? null : conferindo || erro ? [] : boas.map(({ date, time }) => ({ date, time }));
  const assinatura = JSON.stringify(resultado);
  useEffect(() => {
    funcoes.current.onMudar(JSON.parse(assinatura));
  }, [assinatura]);

  const mudar = (i: number, m: Partial<Linha>) => setLinhas((ls) => ls.map((l, j) => (j === i ? { ...l, ...m } : l)));

  return (
    <div className="ag-field agr">
      <div className="agr-topo">
        <div className="ag-field">
          <label className="field-label" htmlFor="agr-ritmo">Repetir</label>
          <select id="agr-ritmo" className="input" value={ritmo} onChange={(e) => setRitmo(e.target.value as RitmoRepeticao | "nao")}>
            <option value="nao">Não repete</option>
            <option value="semana">Toda semana</option>
            <option value="quinzena">A cada 15 dias, no mesmo dia da semana</option>
            <option value="mes">Todo mês, no mesmo dia</option>
            <option value="dias">A cada tantos dias</option>
          </select>
        </div>
        {ritmo === "dias" && (
          <div className="ag-field">
            <label className="field-label" htmlFor="agr-dias">Dias</label>
            <input id="agr-dias" className="input mono" inputMode="numeric" value={dias} onChange={(e) => setDias(e.target.value.replace(/\D/g, "").slice(0, 3))} />
          </div>
        )}
        {ritmo !== "nao" && (
          <div className="ag-field">
            <label className="field-label" htmlFor="agr-vezes">Vezes, até 52</label>
            <input id="agr-vezes" className="input mono" inputMode="numeric" value={vezes} onChange={(e) => setVezes(e.target.value.replace(/\D/g, "").slice(0, 2))} />
          </div>
        )}
      </div>
      {ritmo !== "nao" && (
        <>
          <p className="field-hint" role="status">
            {conferindo ? <><Loader2 size={13} className="wa-spin" /> Conferindo a agenda…</> : erro || `${boas.length} de ${linhas.length} datas serão marcadas.`}
          </p>
          <ul className="agr-datas">
            {linhas.map((l, i) => {
              const problema = l.info?.motivo || l.info?.aviso || "";
              return (
                <li key={l.date} className={problema ? "tem-problema" : ""}>
                  <label className="agr-dia">
                    <input type="checkbox" checked={l.usar} disabled={Boolean(l.info && !l.info.livre && !forcar)} onChange={(e) => mudar(i, { usar: e.target.checked, mexeu: true })} />
                    <span>{diaCurto(l.date)}</span>
                  </label>
                  <input type="time" className="input mono" aria-label={`Horário em ${diaCurto(l.date)}`} value={l.time} onChange={(e) => e.target.value && mudar(i, { time: e.target.value, usar: true, mexeu: false })} />
                  {problema && (
                    <div className="agr-motivo">
                      <span>{problema}</span>
                      {l.info?.sugestao && <button type="button" className="ag-chip" onClick={() => mudar(i, { time: l.info!.sugestao!, usar: true, mexeu: false })}>Usar {l.info.sugestao}</button>}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
};
