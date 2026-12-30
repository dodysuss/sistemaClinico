import React, { useEffect, useRef, useState } from "react";
import { Eraser } from "lucide-react";
import "../styles/assinar.css";

/** Quadro para desenhar a assinatura com o dedo ou o mouse. Devolve um PNG, ou vazio quando não há assinatura. */
export const Quadro: React.FC<{ onMudou: (png: string) => void }> = ({ onMudou }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const ultimo = useRef<{ x: number; y: number } | null>(null);
  const traco = useRef(0);
  const [vazio, setVazio] = useState(true);

  useEffect(() => {
    const c = ref.current!;
    const r = c.getBoundingClientRect();
    c.width = Math.round(r.width * 2);
    c.height = Math.round(r.height * 2);
    const g = c.getContext("2d")!;
    g.scale(2, 2);
    g.lineWidth = 2.4;
    g.lineCap = "round";
    g.lineJoin = "round";
    g.strokeStyle = "#0d1424";
  }, []);

  const ponto = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const mover = (e: React.PointerEvent) => {
    if (!ultimo.current) return;
    const p = ponto(e);
    const g = ref.current!.getContext("2d")!;
    g.beginPath();
    g.moveTo(ultimo.current.x, ultimo.current.y);
    g.lineTo(p.x, p.y);
    g.stroke();
    traco.current += Math.hypot(p.x - ultimo.current.x, p.y - ultimo.current.y);
    ultimo.current = p;
    if (vazio) setVazio(false);
  };
  const soltar = () => {
    if (!ultimo.current) return;
    ultimo.current = null;
    // Um toque sem querer não é assinatura.
    onMudou(traco.current > 60 ? ref.current!.toDataURL("image/png") : "");
  };
  const limpar = () => {
    const c = ref.current!;
    c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
    traco.current = 0;
    setVazio(true);
    onMudou("");
  };

  return (
    <div className="as-quadro">
      <canvas
        ref={ref}
        aria-label="Quadro para desenhar a assinatura"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          ultimo.current = ponto(e);
        }}
        onPointerMove={mover}
        onPointerUp={soltar}
        onPointerCancel={soltar}
      />
      {vazio && <span className="as-quadro-dica">Assine aqui com o dedo</span>}
      <button type="button" className="as-limpar" onClick={limpar} disabled={vazio}>
        <Eraser size={15} /> Limpar
      </button>
    </div>
  );
};
