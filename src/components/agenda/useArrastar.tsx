import React, { useCallback, useEffect, useRef, useState } from "react";
import type { AppointmentItem } from "../../lib/api";
import { horaDe } from "../../lib/agenda";

export interface Destino {
  date: string;
  time: string;
  professionalId: string;
}

interface Arrasto {
  id: string;
  x: number;
  y: number;
  destino: Destino | null;
}

const PASSO = 15;

/** Quem rola a tela: o painel rolável mais próximo ou a página. */
function rolavel(el: Element | null): Element {
  for (let x = el?.parentElement || null; x; x = x.parentElement) {
    if (x.scrollHeight > x.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(x).overflowY)) return x;
  }
  return document.scrollingElement || document.documentElement;
}

/**
 * Arrastar um cartão para remarcar, com o mouse. No toque, arrastar rola a tela: lá a remarcação é pelos detalhes.
 * As colunas dizem onde dá para soltar: `data-solta-dia`, `data-solta-prof` e, na grade com horas, `data-solta-hora` (hora do topo).
 */
export function useArrastar({ alturaHora, limite, podeMover, onSoltar }: {
  alturaHora: number;
  limite: number;
  podeMover: (a: AppointmentItem) => boolean;
  onSoltar: (a: AppointmentItem, d: Destino) => void;
}) {
  const [arrasto, setArrasto] = useState<Arrasto | null>(null);
  const acabou = useRef(false);
  const parar = useRef<(() => void) | null>(null);
  const aoSoltar = useRef(onSoltar);
  aoSoltar.current = onSoltar;
  useEffect(() => () => parar.current?.(), []);

  const iniciar = useCallback((e: React.PointerEvent<HTMLElement>, a: AppointmentItem) => {
    acabou.current = false;
    if (e.pointerType === "touch" || e.button !== 0) return;
    e.stopPropagation();
    const cartao = e.currentTarget;
    const pegada = e.clientY - cartao.getBoundingClientRect().top;
    const [x0, y0] = [e.clientX, e.clientY];
    const tela = rolavel(cartao);
    let ativo = false;
    let destino: Destino | null = null;
    let pos = { x: x0, y: y0 };
    let quadro = 0;

    const calcular = () => {
      const col = document.elementsFromPoint(pos.x, pos.y).map((el) => el.closest<HTMLElement>("[data-solta-dia]")).find(Boolean);
      destino = null;
      if (col) {
        let time = a.time;
        if (col.dataset.soltaHora) {
          const min = Number(col.dataset.soltaHora) * 60 + ((pos.y - pegada - col.getBoundingClientRect().top) / alturaHora) * 60;
          time = horaDe(Math.min(limite * 60 - PASSO, Math.max(Number(col.dataset.soltaHora) * 60, Math.round(min / PASSO) * PASSO)));
        }
        destino = { date: col.dataset.soltaDia!, time, professionalId: col.dataset.soltaProf || a.professionalId };
      }
      setArrasto({ id: a.id, ...pos, destino });
    };
    // Perto da borda, a tela rola sozinha.
    const rolar = () => {
      const passo = pos.y < 70 ? -12 : pos.y > window.innerHeight - 60 ? 12 : 0;
      if (passo) {
        tela.scrollTop += passo;
        calcular();
      }
      quadro = requestAnimationFrame(rolar);
    };
    const mover = (ev: PointerEvent) => {
      pos = { x: ev.clientX, y: ev.clientY };
      if (!ativo) {
        if (Math.hypot(pos.x - x0, pos.y - y0) < 6) return;
        ativo = true;
        acabou.current = true;
        document.body.classList.add("ag-arrastando");
        quadro = requestAnimationFrame(rolar);
      }
      calcular();
    };
    const fim = () => {
      window.removeEventListener("pointermove", mover);
      window.removeEventListener("pointerup", soltar);
      window.removeEventListener("pointercancel", fim);
      window.removeEventListener("keydown", tecla);
      cancelAnimationFrame(quadro);
      document.body.classList.remove("ag-arrastando");
      parar.current = null;
      setArrasto(null);
    };
    const soltar = () => {
      const d = ativo ? destino : null;
      fim();
      if (d && (d.date !== a.date || d.time !== a.time || d.professionalId !== a.professionalId)) aoSoltar.current(a, d);
    };
    const tecla = (ev: KeyboardEvent) => ev.key === "Escape" && fim();
    window.addEventListener("pointermove", mover);
    window.addEventListener("pointerup", soltar);
    window.addEventListener("pointercancel", fim);
    window.addEventListener("keydown", tecla);
    parar.current = fim;
  }, [alturaHora, limite]);

  /** Eventos do cartão. O clique que encerra um arrasto não abre os detalhes. */
  const propsDe = (a: AppointmentItem, abrir: () => void) => ({
    onPointerDown: podeMover(a) ? (e: React.PointerEvent<HTMLElement>) => iniciar(e, a) : undefined,
    onClick: () => {
      if (acabou.current) acabou.current = false;
      else abrir();
    },
  });

  return { arrasto, propsDe };
}
