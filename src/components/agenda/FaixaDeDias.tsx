import React, { useEffect, useMemo, useRef, useState } from "react";
import { api, type DiaDaAgenda } from "../../lib/api";
import { somaDias } from "../../lib/agenda";

const DOW = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** Faixa de dias que rola de lado: ponto em quem tem horário marcado, borda laranja em quem falta confirmar. */
export const FaixaDeDias: React.FC<{ dia: string; hoje: string; professionalId?: string; versao: unknown; onDia: (d: string) => void }> = ({ dia, hoje, professionalId, versao, onDia }) => {
  // A janela de dias só muda quando o dia escolhido sai dela, para a faixa não pular a cada toque.
  const [centro, setCentro] = useState(hoje);
  const de = somaDias(centro, -21);
  const ate = somaDias(centro, 45);
  const [dias, setDias] = useState<Record<string, DiaDaAgenda>>({});
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (dia < de || dia > ate) setCentro(dia);
  }, [dia, de, ate]);

  useEffect(() => {
    let vivo = true;
    api.admin
      .agendaDias({ from: de, to: ate, professionalId })
      .then((r) => vivo && setDias(r.dias))
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [de, ate, professionalId, versao]);

  useEffect(() => {
    const faixa = ref.current;
    const el = faixa?.querySelector<HTMLElement>('[aria-current="date"]');
    if (faixa && el) faixa.scrollLeft = el.offsetLeft - faixa.clientWidth / 2 + el.clientWidth / 2;
  }, [dia, de]);

  const lista = useMemo(() => Array.from({ length: 67 }, (_, i) => somaDias(de, i)), [de]);
  const limite = somaDias(hoje, 2);

  return (
    <div className="agf" ref={ref} role="group" aria-label="Escolher o dia" data-ajuda="dias">
      {lista.map((d) => {
        const info = dias[d];
        const dt = new Date(`${d}T12:00:00Z`);
        const alerta = Boolean(info?.semConfirmar) && d >= hoje && d <= limite;
        return (
          <button
            key={d}
            type="button"
            className={`agf-dia${d === hoje ? " is-hoje" : ""}${d === dia ? " is-sel" : ""}${alerta ? " is-alerta" : ""}`}
            aria-current={d === dia ? "date" : undefined}
            aria-label={`${d === hoje ? "Hoje, " : ""}${DOW[dt.getUTCDay()]}, ${dt.getUTCDate()} de ${MES[dt.getUTCMonth()]}: ${info?.n || 0} agendamento(s)${alerta ? `, ${info.semConfirmar} sem confirmar` : ""}`}
            onClick={() => onDia(d)}
          >
            <span>{d === hoje ? "Hoje" : DOW[dt.getUTCDay()]}</span>
            <strong>{dt.getUTCDate()}</strong>
            <small>{d === hoje || dt.getUTCDate() === 1 ? MES[dt.getUTCMonth()] : ""}</small>
            <i className={info?.n ? "is-on" : ""} aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
};
