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

/** Recorta as sobras em volta do traço e, em foto de papel, deixa o fundo transparente. */
export async function prepararAssinatura(origem: string | Blob): Promise<string> {
  const url = typeof origem === "string" ? origem : URL.createObjectURL(origem);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 1200 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(img, 0, 0, c.width, c.height);
    const d = g.getImageData(0, 0, c.width, c.height);
    let [x0, y0, x1, y1] = [c.width, c.height, -1, -1];
    for (let n = 0; n < d.data.length; n += 4) {
      const luz = (d.data[n] + d.data[n + 1] + d.data[n + 2]) / 3;
      // Papel claro some; o traço fica, com a borda suave.
      if (luz > 120) d.data[n + 3] = Math.min(d.data[n + 3], luz > 190 ? 0 : Math.round(((190 - luz) / 70) * 255));
      if (d.data[n + 3] < 40) continue;
      const [x, y] = [(n / 4) % c.width, Math.floor(n / 4 / c.width)];
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    if (x1 - x0 < 20 || y1 - y0 < 5) throw new Error("Não deu para ver a assinatura nesta imagem. Use uma foto clara, com caneta escura em papel branco.");
    g.putImageData(d, 0, 0);
    const alvo = document.createElement("canvas");
    const [w, h] = [x1 - x0 + 9, y1 - y0 + 9];
    const r = Math.min(1, 600 / w, 240 / h);
    alvo.width = Math.round(w * r);
    alvo.height = Math.round(h * r);
    alvo.getContext("2d")!.drawImage(c, x0 - 4, y0 - 4, w, h, 0, 0, alvo.width, alvo.height);
    return alvo.toDataURL("image/png");
  } finally {
    if (typeof origem !== "string") URL.revokeObjectURL(url);
  }
}
