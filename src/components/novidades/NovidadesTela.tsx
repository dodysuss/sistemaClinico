import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ClipboardList, Layers, MessageCircle, Sparkles, Syringe } from "lucide-react";
import type { Access } from "../../lib/spaces";
import { NOVIDADES_TITULO, novidadesPara, type NovidadeArte } from "../../lib/novidades";
import { PulsoLogo } from "../PulsoLogo";
import "../../styles/novidades-tela.css";

/** Título que entra palavra por palavra (só transform e opacidade: leve). */
const Titulo: React.FC<{ texto: string }> = ({ texto }) => (
  <h1 className="nt-titulo" aria-label={texto}>
    {texto.split(" ").map((p, i) => (
      <span key={i} aria-hidden="true" style={{ animationDelay: `${120 + i * 55}ms` }}>
        {p}
      </span>
    ))}
  </h1>
);

/* ------------------------------------------------------------------ cenas */

const Abertura: React.FC = () => (
  <div className="nt-abertura" aria-hidden="true">
    <svg className="nt-ecg" viewBox="0 0 1200 200" preserveAspectRatio="none">
      <path pathLength={1} d="M0 110 H420 L445 110 L462 80 L480 110 L505 110 L522 24 L548 188 L568 92 L585 110 L640 110 L660 96 L680 110 H1200" />
    </svg>
    <span className="nt-onda is-1" />
    <span className="nt-onda is-2" />
    <span className="nt-onda is-3" />
    <img className="nt-pulsinho" src="/pulsinho.png" alt="" draggable={false} />
  </div>
);

const Cena: React.FC<{ icone: React.ReactNode; chips: Array<{ t: string; cor: string }> }> = ({ icone, chips }) => (
  <div className="nt-vitrine is-icone" aria-hidden="true">
    <div className="nt-vitrine-luz" />
    <div className="nt-icone nt-p1">{icone}</div>
    {chips.map((c, i) => (
      <span key={c.t} className={`nt-chip is-${i} nt-p2`} style={{ animationDelay: `${500 + i * 140}ms` }}>
        <i style={{ background: c.cor }} />
        {c.t}
      </span>
    ))}
  </div>
);

const ICONE: Partial<Record<NovidadeArte, React.ReactNode>> = {
  ficha: <ClipboardList size={15} />,
  injetaveis: <Syringe size={15} />,
  planos: <Layers size={15} />,
  mensagens: <MessageCircle size={15} />,
};

const Final: React.FC<{ vistos: Array<{ arte: NovidadeArte; titulo: string }> }> = ({ vistos }) => (
  <div className="nt-final" aria-hidden="true">
    {Array.from({ length: 16 }).map((_, i) => (
      <span key={i} className={`nt-confete c-${i % 4}`} style={{ left: `${6 + ((i * 37) % 88)}%`, animationDelay: `${(i % 8) * 90}ms` }} />
    ))}
    <img className="nt-pulsinho is-final" src="/pulsinho.png" alt="" draggable={false} />
    <ul className="nt-resumo">
      {vistos.map((v, i) => (
        <li key={v.arte} style={{ animationDelay: `${350 + i * 80}ms` }}>
          {ICONE[v.arte]} {v.titulo}
        </li>
      ))}
    </ul>
  </div>
);

/* ------------------------------------------------------------------ tela */

/**
 * Novidades da versão em tela cheia, antes do painel. Leve: este pedaço é carregado só
 * quando aparece, e as animações mexem só em posição e opacidade.
 */
export const NovidadesTela: React.FC<{
  accesses: Access[];
  nome?: string;
  onEntrar: (href?: string) => void;
}> = ({ accesses, nome, onEntrar }) => {
  const passos = useMemo(() => novidadesPara(accesses), [accesses]);
  const [i, setI] = useState(0);
  const [dir, setDir] = useState<1 | -1>(1);
  const raiz = useRef<HTMLDivElement | null>(null);
  const p = passos[Math.min(i, passos.length - 1)];
  const ultimo = i === passos.length - 1;
  const primeiroNome = (nome || "").trim().split(/\s+/).find((w) => !/^(dr|dra|prof|profa)\.?$/i.test(w)) || "";

  const ir = useCallback(
    (n: number) => {
      if (n < 0 || n >= passos.length) return;
      setDir(n > i ? 1 : -1);
      setI(n);
    },
    [i, passos.length],
  );

  useEffect(() => {
    raiz.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight" || (e.key === "Enter" && !ultimo)) ir(i + 1);
      else if (e.key === "ArrowLeft") ir(i - 1);
      else if (e.key === "Escape" || (e.key === "Enter" && ultimo)) onEntrar();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [i, ir, ultimo, onEntrar]);

  // Paralaxe com o mouse: uma variável CSS por quadro, nada de re-render.
  useEffect(() => {
    const el = raiz.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce), (pointer: coarse)").matches) return;
    let raf = 0;
    const mover = (e: PointerEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        el.style.setProperty("--mx", ((e.clientX / window.innerWidth) * 2 - 1).toFixed(3));
        el.style.setProperty("--my", ((e.clientY / window.innerHeight) * 2 - 1).toFixed(3));
      });
    };
    window.addEventListener("pointermove", mover, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", mover);
    };
  }, []);

  if (!p) return null;
  const titulo = p.id === "abertura" && primeiroNome ? `${primeiroNome}, o sistema agora é da estética` : p.titulo;
  const vistos = passos.filter((x) => x.arte !== "abertura" && x.arte !== "final").map((x) => ({ arte: x.arte, titulo: x.titulo }));

  let arte: React.ReactNode = null;
  switch (p.arte) {
    case "abertura":
      arte = <Abertura />;
      break;
    case "ficha":
      arte = (
        <Cena
          icone={<ClipboardList size={96} strokeWidth={1.3} />}
          chips={[
            { t: "Anamnese facial", cor: "#2f6bff" },
            { t: "Antes e depois", cor: "#d6336c" },
            { t: "Planos e orçamentos", cor: "#0f8a55" },
            { t: "Contratos e termos", cor: "#f59e0b" },
          ]}
        />
      );
      break;
    case "injetaveis":
      arte = (
        <Cena
          icone={<Syringe size={96} strokeWidth={1.3} />}
          chips={[
            { t: "Glabela · toxina", cor: "#2f6bff" },
            { t: "Lábios · preenchedor", cor: "#d6336c" },
            { t: "Lote e validade", cor: "#0f8a55" },
          ]}
        />
      );
      break;
    case "planos":
      arte = (
        <Cena
          icone={<Layers size={96} strokeWidth={1.3} />}
          chips={[
            { t: "3 de 10 sessões usadas", cor: "#2f6bff" },
            { t: "Vale-presente", cor: "#d6336c" },
            { t: "Cupom com validade", cor: "#0f8a55" },
          ]}
        />
      );
      break;
    case "mensagens":
      arte = (
        <Cena
          icone={<MessageCircle size={96} strokeWidth={1.3} />}
          chips={[
            { t: "Confirme seu horário", cor: "#2f6bff" },
            { t: "Feliz aniversário!", cor: "#d6336c" },
            { t: "Hora do retorno", cor: "#0f8a55" },
          ]}
        />
      );
      break;
    case "final":
      arte = <Final vistos={vistos} />;
      break;
  }

  return (
    <div ref={raiz} className={`nt cena-${p.arte}`} role="dialog" aria-modal="true" aria-label={`Novidades de ${NOVIDADES_TITULO}`} tabIndex={-1}>
      <div className="nt-luz" aria-hidden="true" />
      <div className="nt-grade" aria-hidden="true" />

      <header className="nt-topo">
        <span className="nt-marca">
          <PulsoLogo size={20} /> <b>Sistema de Atendimento em Estética</b> <em>Novidades · {NOVIDADES_TITULO}</em>
        </span>
        <ol className="nt-progresso" aria-label={`Novidade ${i + 1} de ${passos.length}`}>
          {passos.map((x, n) => (
            <li key={x.id} className={n < i ? "is-feito" : n === i ? "is-agora" : ""}>
              <button type="button" onClick={() => ir(n)} aria-label={`Ir para: ${x.titulo}`} />
            </li>
          ))}
        </ol>
        <button type="button" className="nt-pular" onClick={() => onEntrar()}>
          {ultimo ? "Fechar" : "Pular para o painel"}
        </button>
      </header>

      <main className="nt-cena" key={p.id} style={{ ["--dir" as string]: dir }}>
        <div className="nt-arte">{arte}</div>
        <div className="nt-texto">
          <p className="nt-kicker">
            <Sparkles size={13} /> {p.kicker}
          </p>
          <Titulo texto={titulo} />
          <p className="nt-sub">{p.texto}</p>
        </div>
      </main>

      <footer className="nt-pe">
        <button type="button" className="nt-voltar" onClick={() => ir(i - 1)} disabled={i === 0} aria-label="Voltar">
          <ArrowLeft size={18} />
        </button>
        {p.acao && (
          <button type="button" className="nt-acao" onClick={() => onEntrar(p.acao!.href)}>
            {p.acao.label}
          </button>
        )}
        {ultimo ? (
          <button type="button" className="nt-seguir is-final" onClick={() => onEntrar()}>
            Entrar no painel <ArrowRight size={18} />
          </button>
        ) : (
          <button type="button" className="nt-seguir" onClick={() => ir(i + 1)}>
            Próximo <ArrowRight size={18} />
          </button>
        )}
      </footer>
    </div>
  );
};

export default NovidadesTela;
