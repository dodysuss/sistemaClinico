import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Camera, Loader2, Trash2, X } from "lucide-react";
import { api, type FotoPaciente } from "../../lib/api";
import { diaBr, erroTexto } from "../../lib/estetica";

const MOMENTO: Record<FotoPaciente["momento"], string> = { antes: "Antes", durante: "Durante", depois: "Depois" };
const AREA: Record<FotoPaciente["area"], string> = { facial: "Facial", capilar: "Capilar", corporal: "Corporal" };
const ANGULOS: Record<FotoPaciente["area"], string[]> = {
  facial: ["Frente", "Perfil direito", "Perfil esquerdo", "3/4 direito", "3/4 esquerdo", "Sorrindo", "Testa contraída"],
  capilar: ["Frente", "Topo", "Coroa", "Lateral direita", "Lateral esquerda", "Nuca"],
  corporal: ["Frente", "Costas", "Lateral direita", "Lateral esquerda", "Detalhe"],
};

/**
 * Redesenha a foto antes de enviar: tira os dados escondidos do celular (local e aparelho)
 * e limita o tamanho, para abrir rápido depois.
 */
async function prepararFoto(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => {
      throw new Error(`Não deu para abrir "${file.name}". Envie em JPG, PNG ou WebP.`);
    });
    const k = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.9).split(",")[1];
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A foto é um arquivo protegido: baixa com a sessão e só carrega quando aparece na tela. */
export const FotoImg: React.FC<{ id: string; alt: string; className?: string }> = ({ id, alt, className }) => {
  const ref = useRef<HTMLSpanElement>(null);
  const [src, setSrc] = useState("");
  const [erro, setErro] = useState(false);
  useEffect(() => {
    let live = true;
    let url = "";
    setSrc("");
    setErro(false);
    const io = new IntersectionObserver((ents) => {
      if (!ents.some((e) => e.isIntersecting)) return;
      io.disconnect();
      api.fotos
        .arquivo(id)
        .then((b) => {
          if (!live) return;
          url = URL.createObjectURL(b);
          setSrc(url);
        })
        .catch(() => live && setErro(true));
    });
    if (ref.current) io.observe(ref.current);
    return () => {
      live = false;
      io.disconnect();
      if (url) URL.revokeObjectURL(url);
    };
  }, [id]);
  return (
    <span ref={ref} className={`es-foto-img ${className || ""}`}>
      {src ? <img src={src} alt={alt} draggable={false} /> : erro ? <span className="es-fraco">Foto indisponível</span> : <Loader2 size={18} className="wa-spin" aria-label="Carregando foto" />}
    </span>
  );
};

const Comparar: React.FC<{ antes: FotoPaciente; depois: FotoPaciente; onClose: () => void }> = ({ antes, depois, onClose }) => {
  const [pos, setPos] = useState(50);
  return (
    <div className="es-caixa">
      <div className="es-linha-topo">
        <strong>Antes e depois</strong>
        <button type="button" className="pulso-icon-btn" onClick={onClose} aria-label="Fechar comparação"><X size={16} /></button>
      </div>
      <div className="es-comparar" style={{ ["--corte" as string]: `${pos}%` }}>
        <FotoImg id={depois.id} alt={`Depois, ${diaBr(depois.takenOn)}`} />
        <FotoImg id={antes.id} alt={`Antes, ${diaBr(antes.takenOn)}`} className="is-antes" />
        <span className="es-comparar-linha" aria-hidden="true" />
        <span className="es-comparar-tag">{MOMENTO[antes.momento]} · {diaBr(antes.takenOn)}</span>
        <span className="es-comparar-tag is-dir">{MOMENTO[depois.momento]} · {diaBr(depois.takenOn)}</span>
        <input type="range" min={0} max={100} value={pos} onChange={(e) => setPos(Number(e.target.value))} aria-label="Arraste para comparar" />
      </div>
    </div>
  );
};

/** Fotos de antes e depois, por atendimento, com comparação lado a lado. */
export const FotosPanel: React.FC<{ patientId: string; appointmentId?: string }> = ({ patientId, appointmentId }) => {
  const [fotos, setFotos] = useState<FotoPaciente[] | null>(null);
  const [area, setArea] = useState<FotoPaciente["area"]>("facial");
  const [momento, setMomento] = useState<FotoPaciente["momento"]>("antes");
  const [angulo, setAngulo] = useState("Frente");
  const [legenda, setLegenda] = useState("");
  const [dia, setDia] = useState("");
  const [filtro, setFiltro] = useState<"" | FotoPaciente["area"]>("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [grande, setGrande] = useState<FotoPaciente | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setFotos((await api.fotos.listar(patientId)).fotos);
    } catch (e) {
      setErr(erroTexto(e, "Não foi possível carregar as fotos."));
      setFotos((f) => f || []);
    }
  }, [patientId]);
  useEffect(() => {
    setFotos(null);
    setMarcadas([]);
    setGrande(null);
    void load();
  }, [load]);

  const enviar = async (files: FileList | null) => {
    if (!files?.length) return;
    setErr("");
    try {
      const lista = Array.from(files).slice(0, 12);
      for (const [i, f] of lista.entries()) {
        setBusy(`Enviando ${i + 1} de ${lista.length}…`);
        await api.fotos.enviar({ patientId, appointmentId, momento, area, angulo, legenda, takenOn: dia || undefined, dataBase64: await prepararFoto(f) });
      }
      setLegenda("");
    } catch (e) {
      setErr(erroTexto(e, "Não foi possível enviar a foto."));
    } finally {
      setBusy("");
      await load();
    }
  };

  const remover = async (f: FotoPaciente) => {
    const motivo = window.prompt("Por que esta foto está sendo removida? O motivo fica registrado.");
    if (!motivo) return;
    try {
      await api.fotos.remover(f.id, motivo);
      setGrande(null);
      setMarcadas((m) => m.filter((x) => x !== f.id));
      await load();
    } catch (e) {
      setErr(erroTexto(e, "Não foi possível remover."));
    }
  };

  const vistas = useMemo(() => (fotos || []).filter((f) => !filtro || f.area === filtro), [fotos, filtro]);
  const dias = useMemo(() => {
    const m = new Map<string, FotoPaciente[]>();
    for (const f of vistas) m.set(f.takenOn, [...(m.get(f.takenOn) || []), f]);
    return [...m.entries()];
  }, [vistas]);
  const par = marcadas.map((id) => fotos?.find((f) => f.id === id)).filter((f): f is FotoPaciente => Boolean(f));
  // A mais antiga vira "antes"; no mesmo dia, vale o que foi marcado na foto.
  const ordem = { antes: 0, durante: 1, depois: 2 };
  const ordenado = [...par].sort((a, b) => a.takenOn.localeCompare(b.takenOn) || ordem[a.momento] - ordem[b.momento]);

  return (
    <section className="p360-section" aria-label="Fotos de antes e depois">
      <div className="asp-topo">
        <div>
          <h3>Fotos de antes e depois</h3>
          <p>Ficam cifradas no prontuário. Marque duas fotos para comparar.</p>
        </div>
      </div>

      <div className="es-caixa">
        <div className="es-opcoes" role="group" aria-label="Momento">
          {(Object.keys(MOMENTO) as FotoPaciente["momento"][]).map((m) => (
            <button key={m} type="button" aria-pressed={momento === m} className={`ex-chip${momento === m ? " is-on" : ""}`} onClick={() => setMomento(m)}>{MOMENTO[m]}</button>
          ))}
        </div>
        <div className="es-campos">
          <div className="es-campo">
            <label className="field-label" htmlFor="ft-area">Área</label>
            <select id="ft-area" className="select" value={area} onChange={(e) => { setArea(e.target.value as FotoPaciente["area"]); setAngulo("Frente"); }}>
              {(Object.keys(AREA) as FotoPaciente["area"][]).map((a) => <option key={a} value={a}>{AREA[a]}</option>)}
            </select>
          </div>
          <div className="es-campo">
            <label className="field-label" htmlFor="ft-ang">Ângulo</label>
            <select id="ft-ang" className="select" value={angulo} onChange={(e) => setAngulo(e.target.value)}>
              {ANGULOS[area].map((a) => <option key={a}>{a}</option>)}
            </select>
          </div>
          <div className="es-campo">
            <label className="field-label" htmlFor="ft-dia">Data (vazio = hoje)</label>
            <input id="ft-dia" type="date" className="input" value={dia} onChange={(e) => setDia(e.target.value)} />
          </div>
          <div className="es-campo">
            <label className="field-label" htmlFor="ft-leg">Observação</label>
            <input id="ft-leg" className="input" maxLength={300} value={legenda} onChange={(e) => setLegenda(e.target.value)} placeholder="Ex.: 15 dias depois" />
          </div>
        </div>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { void enviar(e.target.files).then(() => { if (fileRef.current) fileRef.current.value = ""; }); }} />
        <div className="asp-linha">
          <button type="button" className="btn btn-primary btn-sm" disabled={Boolean(busy)} onClick={() => fileRef.current?.click()}>
            {busy ? <Loader2 size={15} className="wa-spin" /> : <Camera size={15} />} {busy || "Tirar ou escolher fotos"}
          </button>
        </div>
      </div>
      {err && <p className="anx-err" role="alert">{err}</p>}

      {ordenado.length === 2 && <Comparar antes={ordenado[0]} depois={ordenado[1]} onClose={() => setMarcadas([])} />}

      {fotos === null ? (
        <p className="asp-vazio"><Loader2 size={14} className="wa-spin" /> Carregando…</p>
      ) : fotos.length === 0 ? (
        <p className="asp-vazio">Nenhuma foto ainda.</p>
      ) : (
        <>
          <div className="es-opcoes" role="group" aria-label="Filtrar por área">
            <button type="button" className={`ex-chip${!filtro ? " is-on" : ""}`} aria-pressed={!filtro} onClick={() => setFiltro("")}>Todas</button>
            {(Object.keys(AREA) as FotoPaciente["area"][]).map((a) => (
              <button key={a} type="button" className={`ex-chip${filtro === a ? " is-on" : ""}`} aria-pressed={filtro === a} onClick={() => setFiltro(a)}>{AREA[a]}</button>
            ))}
          </div>
          {dias.map(([d, fs]) => (
            <div key={d} className="es-dia">
              <h4 className="es-campo-titulo">{diaBr(d)}</h4>
              <ul className="es-fotos">
                {fs.map((f) => (
                  <li key={f.id} className={marcadas.includes(f.id) ? "is-on" : ""}>
                    <button type="button" className="es-foto-abrir" onClick={() => setGrande(f)} aria-label={`Abrir foto: ${MOMENTO[f.momento]}, ${f.angulo}, ${diaBr(f.takenOn)}`}>
                      <FotoImg id={f.id} alt={`${MOMENTO[f.momento]}, ${f.angulo}`} />
                    </button>
                    <span className={`es-foto-tag m-${f.momento}`}>{MOMENTO[f.momento]}</span>
                    <label className="es-foto-pe">
                      <input
                        type="checkbox"
                        checked={marcadas.includes(f.id)}
                        onChange={(e) => setMarcadas((m) => (e.target.checked ? [...m, f.id].slice(-2) : m.filter((x) => x !== f.id)))}
                      />
                      <span>{AREA[f.area]} · {f.angulo || "sem ângulo"}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </>
      )}

      {grande && (
        <div className="at-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setGrande(null)}>
          <div className="at-modal is-wide" role="dialog" aria-modal="true" aria-label="Foto">
            <header className="at-modal-head">
              <h2>{MOMENTO[grande.momento]} · {diaBr(grande.takenOn)}</h2>
              <button type="button" className="pulso-icon-btn" onClick={() => setGrande(null)} aria-label="Fechar"><X size={18} /></button>
            </header>
            <div className="at-modal-body">
              <FotoImg id={grande.id} alt={grande.angulo} className="is-grande" />
              <p className="field-hint">{[AREA[grande.area], grande.angulo, grande.legenda, `enviada por ${grande.createdBy}`].filter(Boolean).join(" · ")}</p>
              {grande.canRemove && (
                <footer className="at-modal-foot">
                  <button type="button" className="btn btn-ghost" onClick={() => void remover(grande)}><Trash2 size={15} /> Remover foto</button>
                </footer>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
