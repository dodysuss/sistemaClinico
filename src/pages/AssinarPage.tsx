import React, { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, ArrowRight, Camera, CheckCircle2, Download, Eraser, Loader2, RotateCcw, ShieldCheck } from "lucide-react";
import { visualDaPaleta } from "../lib/paleta";
import { PulsoLogo } from "../components/PulsoLogo";
import { FichaPerguntas, FichaRespostas, problemaNaFicha } from "../components/FichaCelular";
import { problemaNosTermos, TermosPerguntas, TermosRespostas } from "../components/TermosCelular";
import { api, ApiError, type AssinarInfo, type CampoModelo, type TermoDoLink } from "../lib/api";
import "../styles/estetica.css";
import { quantasEscolhas, TextoDoDocumento } from "../components/TextoDoDocumento";
import "../styles/assinar.css";

type Doc = { title: string; kind: "pdf" | "texto" | "ficha" | "termos"; text: string; campos?: CampoModelo[]; termos?: TermoDoLink[] };
type Passo = "ler" | "assinar" | "selfie" | "revisar";
const PASSOS: Array<{ id: Passo; label: string }> = [
  { id: "ler", label: "Ler" },
  { id: "assinar", label: "Assinar" },
  { id: "selfie", label: "Selfie" },
  { id: "revisar", label: "Confirmar" },
];

const mascaraCpf = (v: string) =>
  v.replace(/\D/g, "").slice(0, 11).replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d{1,2})$/, "$1-$2");
const semPrefixo = (dataUrl: string) => dataUrl.slice(dataUrl.indexOf(",") + 1);
const erroDe = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : "Não deu certo. Tente de novo.");

/** Desenha a imagem num quadro de até 960 px e devolve JPEG leve (sem os metadados da foto original). */
function paraJpeg(fonte: CanvasImageSource, largura: number, altura: number): string {
  const escala = Math.min(1, 960 / Math.max(largura, altura));
  const c = document.createElement("canvas");
  c.width = Math.round(largura * escala);
  c.height = Math.round(altura * escala);
  const g = c.getContext("2d")!;
  g.drawImage(fonte, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.85);
}

/* ------------------------------------------------------------------ documento */

/** PDF desenhado na própria página: no celular, o navegador não mostra PDF dentro do site. */
const PdfVisor: React.FC<{ dados: Blob; onPronto: () => void }> = ({ dados, onPronto }) => {
  const caixa = useRef<HTMLDivElement>(null);
  const [erro, setErro] = useState(false);
  const [carregando, setCarregando] = useState(true);
  useEffect(() => {
    let vivo = true;
    let tarefa: { destroy: () => Promise<void> } | null = null;
    (async () => {
      const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).href;
      const t = pdfjs.getDocument({ data: new Uint8Array(await dados.arrayBuffer()) });
      tarefa = t;
      const pdf = await t.promise;
      for (let n = 1; n <= pdf.numPages; n += 1) {
        if (!vivo || !caixa.current) return;
        const pagina = await pdf.getPage(n);
        const base = pagina.getViewport({ scale: 1 });
        const viewport = pagina.getViewport({ scale: Math.min(2.5, (caixa.current.clientWidth / base.width) * Math.min(2, window.devicePixelRatio || 1)) });
        const canvas = document.createElement("canvas");
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", `Página ${n} de ${pdf.numPages}`);
        await pagina.render({ canvas, viewport }).promise;
        if (!vivo || !caixa.current) return;
        caixa.current.appendChild(canvas);
        setCarregando(false);
      }
      if (vivo) onPronto();
    })().catch(() => {
      if (!vivo) return;
      setErro(true);
      setCarregando(false);
    });
    return () => {
      vivo = false;
      void tarefa?.destroy();
      caixa.current?.replaceChildren();
    };
  }, [dados, onPronto]);
  return (
    <>
      {carregando && (
        <p className="as-espera">
          <Loader2 size={16} className="cl-spin" /> Abrindo o documento…
        </p>
      )}
      {erro && <p className="as-espera">Não deu para mostrar o PDF aqui. Use “Baixar o documento” para ler antes de assinar.</p>}
      <div ref={caixa} className="as-pdf" />
    </>
  );
};

/* ------------------------------------------------------------------ assinatura */

const Quadro: React.FC<{ onMudou: (png: string) => void }> = ({ onMudou }) => {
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

/* ------------------------------------------------------------------ selfie */

const Selfie: React.FC<{ foto: string; onFoto: (jpeg: string) => void }> = ({ foto, onFoto }) => {
  const video = useRef<HTMLVideoElement>(null);
  const fluxo = useRef<MediaStream | null>(null);
  const [ligada, setLigada] = useState(false);
  const [aviso, setAviso] = useState("");

  const desligar = useCallback(() => {
    fluxo.current?.getTracks().forEach((t) => t.stop());
    fluxo.current = null;
    setLigada(false);
  }, []);
  useEffect(() => desligar, [desligar]);

  const ligar = async () => {
    setAviso("");
    onFoto("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setAviso("Este navegador não abre a câmera aqui. Use “Tirar foto pelo celular”.");
      return;
    }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 } }, audio: false });
      fluxo.current = s;
      setLigada(true);
      if (video.current) {
        video.current.srcObject = s;
        await video.current.play();
      }
    } catch {
      desligar();
      setAviso("A câmera não foi liberada. Permita o acesso no navegador ou use “Tirar foto pelo celular”.");
    }
  };
  const bater = () => {
    const v = video.current;
    if (!v?.videoWidth) return;
    onFoto(paraJpeg(v, v.videoWidth, v.videoHeight));
    desligar();
  };
  const escolher = async (f?: File) => {
    if (!f) return;
    desligar();
    try {
      const img = await createImageBitmap(f);
      onFoto(paraJpeg(img, img.width, img.height));
      setAviso("");
    } catch {
      setAviso("Não deu para abrir esta foto. Tente de novo.");
    }
  };

  return (
    <div className="as-selfie">
      <div className="as-camera">
        {foto ? <img src={foto} alt="Sua selfie" /> : <video ref={video} playsInline muted className={ligada ? "is-on" : ""} />}
        {!foto && !ligada && <Camera size={40} aria-hidden="true" />}
      </div>
      {aviso && (
        <p className="as-erro" role="alert">
          {aviso}
        </p>
      )}
      <div className="cl-pt-actions">
        {ligada ? (
          <button type="button" className="cl-cta" onClick={bater}>
            <Camera size={18} /> <span>Tirar a selfie</span>
          </button>
        ) : (
          <button type="button" className={foto ? "cl-sec" : "cl-cta"} onClick={() => void ligar()}>
            {foto ? <RotateCcw size={17} /> : <Camera size={18} />} <span>{foto ? "Tirar outra" : "Abrir a câmera"}</span>
          </button>
        )}
        {!foto && !ligada && (
          <label className="cl-sec as-arquivo">
            <span>Tirar foto pelo celular</span>
            <input type="file" accept="image/*" capture="user" onChange={(e) => void escolher(e.target.files?.[0])} />
          </label>
        )}
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ página */

/** Link que o paciente recebe no WhatsApp: confirma quem é, lê, assina e tira a selfie. */
export const AssinarPage: React.FC<{ token: string }> = ({ token }) => {
  const [info, setInfo] = useState<AssinarInfo | null>(null);
  const [erro, setErro] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const [dado, setDado] = useState("");
  const [chave, setChave] = useState("");
  const [doc, setDoc] = useState<Doc | null>(null);
  const [pdf, setPdf] = useState<Blob | null>(null);
  // Fica na memória da página, e só nela: se a confirmação vencer no meio, as respostas continuam aqui.
  const [respostas, setRespostas] = useState<Record<string, unknown>>({});
  const [escolhas, setEscolhas] = useState<number[]>([]);
  const [leu, setLeu] = useState(false);

  const [passo, setPasso] = useState<Passo>("ler");
  const [relacao, setRelacao] = useState<"paciente" | "responsavel">("paciente");
  const [nome, setNome] = useState("");
  const [cpf, setCpf] = useState("");
  const [paciente, setPaciente] = useState("");
  const [assinatura, setAssinatura] = useState("");
  const [selfie, setSelfie] = useState("");
  const [aceiteDoc, setAceiteDoc] = useState(false);
  const [aceiteSelfie, setAceiteSelfie] = useState(false);
  const [recusando, setRecusando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [fim, setFim] = useState<{ tipo: "assinado" | "recusado"; codigo?: string } | null>(null);

  useEffect(() => {
    document.title = "Assinar documento";
    api.assinar.info(token).then(setInfo).catch((e) => setErro(erroDe(e)));
  }, [token]);

  const ficha = doc?.kind === "ficha";
  const termos = doc?.kind === "termos" ? doc.termos || [] : null;
  const responde = ficha || Boolean(termos);
  const campos = doc?.campos || [];
  const irPara = (p: Passo) => {
    setMsg("");
    setPasso(p);
    window.scrollTo({ top: 0 });
  };
  const tratar = (e: unknown) => {
    setMsg(erroDe(e));
    if (e instanceof ApiError && e.code === "IDENTITY_REQUIRED") {
      setDoc(null);
      setChave("");
    }
    if (e instanceof ApiError && ["LINK_INVALID", "LINK_EXPIRED", "ALREADY_CLOSED", "TOO_MANY_ATTEMPTS"].includes(e.code)) setErro(e.message);
  };

  const entrar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!info) return;
    setBusy(true);
    setMsg("");
    try {
      const r = await api.assinar.entrar(token, info.pede === "cpf" ? { cpf: dado } : { nascimento: dado });
      if (r.documento.kind === "pdf") setPdf(await api.assinar.documento(token, r.chave));
      setChave(r.chave);
      setPaciente(r.paciente);
      setNome((n) => n || r.paciente);
      if (info.pede === "cpf") setCpf((c) => c || dado);
      setLeu(r.documento.kind !== "pdf");
      setDoc(r.documento);
      setPasso("ler");
    } catch (e) {
      tratar(e);
    } finally {
      setBusy(false);
    }
  };

  const concluir = async () => {
    setBusy(true);
    setMsg("");
    try {
      const r = await api.assinar.assinar(token, chave, {
        nome, cpf, relacao, assinatura: semPrefixo(assinatura), selfie: semPrefixo(selfie), aceiteDocumento: aceiteDoc, aceiteSelfie, respostas: responde ? respostas : undefined, escolhas: doc?.kind === "texto" ? escolhas : undefined,
      });
      setFim({ tipo: "assinado", codigo: r.codigo });
      window.scrollTo({ top: 0 });
    } catch (e) {
      tratar(e);
    } finally {
      setBusy(false);
    }
  };
  const recusar = async () => {
    setBusy(true);
    try {
      await api.assinar.recusar(token, chave, motivo);
      setFim({ tipo: "recusado" });
    } catch (e) {
      tratar(e);
    } finally {
      setBusy(false);
    }
  };
  const baixar = () => {
    if (!doc) return;
    const url = URL.createObjectURL(pdf || new Blob([doc.text], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `documento.${pdf ? "pdf" : "txt"}`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
    setLeu(true);
  };
  const pdfPronto = useCallback(() => setLeu(true), []);

  const moldura = (conteudo: React.ReactNode) => (
    <div className="cl cl-pt as" {...visualDaPaleta(info?.clinic.palette)}>
      <header className="cl-pt-bar">
        <div className="cl-pt-bar-in">
          <span className="cl-pt-brand">
            <span className="cl-pt-brand-dot" aria-hidden="true">
              <PulsoLogo size={20} />
            </span>
            <span style={{ minWidth: 0 }}>
              <span className="cl-pt-brand-name" style={{ display: "block" }}>{info?.clinic.name || "Sistema de Atendimento em Estética"}</span>
              <span className="cl-pt-brand-sub" style={{ display: "block" }}>Assinatura de documento</span>
            </span>
          </span>
        </div>
      </header>
      <main className="cl-pt-wrap cl-pt-wrap--narrow">{conteudo}</main>
    </div>
  );
  const recado = (icone: React.ReactNode, titulo: string, texto: string) =>
    moldura(
      <div className="cl-pt-sheet cl-pt-empty">
        {icone}
        <h1 className="cl-pt-sec-title">{titulo}</h1>
        <p className="cl-pt-sub">{texto}</p>
      </div>,
    );

  if (fim?.tipo === "assinado") return recado(<CheckCircle2 size={40} />, responde ? "Respostas enviadas" : "Documento assinado", `Pronto! A clínica já recebeu. Código da assinatura: ${fim.codigo}. Pode fechar esta página.`);
  if (fim) return recado(<CheckCircle2 size={36} />, "Recusa registrada", "A clínica vai ver que você preferiu não assinar. Pode fechar esta página.");
  if (erro) return recado(<AlertCircle size={36} />, "Não dá para abrir este link", erro);
  if (!info) return recado(<Loader2 size={28} className="cl-spin" />, "Abrindo…", "Um instante.");
  if (info.status === "assinado") return recado(<CheckCircle2 size={36} />, "Este documento já foi assinado", "Se precisar de uma cópia, peça à clínica.");
  if (info.status === "expirado") return recado(<AlertCircle size={36} />, "Este link venceu", "Peça um novo link à clínica.");
  if (info.status === "cancelado" || info.status === "recusado") return recado(<AlertCircle size={36} />, "Este documento foi encerrado", "Se ainda precisar assinar, fale com a clínica.");
  if (info.bloqueado) return recado(<AlertCircle size={36} />, "Link bloqueado", "Foram muitas tentativas com dados errados. Peça um novo link à clínica.");

  const alerta = msg && (
    <div role="alert" className="cl-pt-banner cl-pt-banner--err">
      <AlertCircle size={18} style={{ flex: "none", marginTop: 2 }} />
      <span>{msg}</span>
    </div>
  );

  if (!doc) {
    return moldura(
      <form className="cl-pt-sheet" onSubmit={(e) => void entrar(e)}>
        <h1 className="cl-pt-sec-title">Primeiro, confirme quem é você</h1>
        <p className="cl-pt-sub">{info.pede === "cpf" ? "Digite o CPF do paciente." : "Informe a data de nascimento do paciente."} Assim só você abre o que a clínica enviou.</p>
        {alerta}
        <div className="cl-pt-field">
          <label htmlFor="as-dado" className="cl-pt-label">{info.pede === "cpf" ? "CPF do paciente" : "Data de nascimento do paciente"}</label>
          {info.pede === "cpf" ? (
            <input id="as-dado" className="cl-pt-input" inputMode="numeric" autoComplete="off" placeholder="000.000.000-00" value={dado} onChange={(e) => setDado(mascaraCpf(e.target.value))} required />
          ) : (
            <input id="as-dado" className="cl-pt-input" type="date" value={dado} onChange={(e) => setDado(e.target.value)} required />
          )}
        </div>
        <button type="submit" className="cl-cta" disabled={busy || !dado}>
          {busy ? <Loader2 size={18} className="cl-spin" /> : <ShieldCheck size={18} />} <span>Continuar</span>
        </button>
      </form>,
    );
  }

  const indice = PASSOS.findIndex((p) => p.id === passo);
  return moldura(
    <>
      <ol className="as-passos">
        {PASSOS.map((p, i) => (
          <li key={p.id} className={i < indice ? "is-feito" : i === indice ? "is-agora" : ""} aria-current={i === indice ? "step" : undefined}>
            {p.id === "ler" && responde ? "Responder" : p.label}
          </li>
        ))}
      </ol>
      <section className="cl-pt-sheet">
        {alerta}
        {passo === "ler" && responde && (
          <form
            className="as-form"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              const falta = termos ? problemaNosTermos(termos, respostas) : problemaNaFicha(campos, respostas);
              if (!falta) return irPara("assinar");
              setMsg(falta);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          >
            <h1 className="cl-pt-sec-title">{doc.title}</h1>
            <p className="cl-pt-sub">{termos ? "Leia e responda a cada termo. Você pode mudar de ideia depois, avisando a clínica." : "Responda com calma. Só a equipe que cuida de você vê as respostas."}</p>
            {termos ? <TermosPerguntas termos={termos} valores={respostas} onChange={setRespostas} /> : <FichaPerguntas campos={campos} valores={respostas} onChange={setRespostas} />}
            <button type="submit" className="cl-cta"><span>Continuar</span> <ArrowRight size={18} /></button>
          </form>
        )}
        {passo === "ler" && !responde && (
          <>
            <h1 className="cl-pt-sec-title">{doc.title}</h1>
            <div className="as-doc">{doc.kind === "texto" ? <TextoDoDocumento texto={doc.text} escolhas={escolhas} onEscolher={(n, v) => setEscolhas((l) => { const r = [...l]; r[n] = v; return r; })} /> : pdf && <PdfVisor dados={pdf} onPronto={pdfPronto} />}</div>
            <button type="button" className="cl-sec" onClick={baixar}>
              <Download size={17} /> <span>Baixar o documento</span>
            </button>
            <button type="button" className="cl-cta" disabled={!leu} onClick={() => {
              const total = doc.kind === "texto" ? quantasEscolhas(doc.text) : 0;
              const falta = Array.from({ length: total }, (_, n) => n).find((n) => escolhas[n] === undefined);
              if (falta === undefined) return irPara("assinar");
              setMsg("Falta marcar a sua escolha no documento.");
              document.getElementById(`as-escolha-${falta}`)?.scrollIntoView({ block: "center" });
            }}>
              <span>Li, quero assinar</span> <ArrowRight size={18} />
            </button>
          </>
        )}

        {passo === "ler" && !ficha && (recusando ? (
          <div className="as-recusa">
            <label htmlFor="as-motivo" className="cl-pt-label">Quer dizer o motivo? (opcional)</label>
            <textarea id="as-motivo" className="cl-pt-textarea" rows={2} maxLength={300} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
            <div className="cl-pt-actions">
              <button type="button" className="cl-sec" onClick={() => setRecusando(false)}>Voltar</button>
              <button type="button" className="cl-sec as-nao" disabled={busy} onClick={() => void recusar()}>Confirmar que não vou assinar</button>
            </div>
          </div>
        ) : (
          <button type="button" className="as-link" onClick={() => setRecusando(true)}>Não quero assinar</button>
        ))}

        {passo === "assinar" && (
          <>
            <h1 className="cl-pt-sec-title">Quem está assinando?</h1>
            <div className="as-quem" role="radiogroup" aria-label="Quem está assinando">
              {(["paciente", "responsavel"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={relacao === v}
                  className="cl-pt-toggle-chip"
                  aria-pressed={relacao === v}
                  onClick={() => {
                    if (v === relacao) return;
                    setRelacao(v);
                    setNome(v === "paciente" ? paciente : "");
                    setCpf(v === "paciente" && info.pede === "cpf" ? dado : "");
                  }}
                >
                  {v === "paciente" ? "O paciente" : "O responsável legal"}
                </button>
              ))}
            </div>
            <div className="cl-pt-field">
              <label htmlFor="as-nome" className="cl-pt-label">Nome completo de quem assina</label>
              <input id="as-nome" className="cl-pt-input" autoComplete="name" maxLength={120} value={nome} onChange={(e) => setNome(e.target.value)} />
            </div>
            <div className="cl-pt-field">
              <label htmlFor="as-cpf" className="cl-pt-label">CPF de quem assina</label>
              <input id="as-cpf" className="cl-pt-input" inputMode="numeric" autoComplete="off" value={cpf} onChange={(e) => setCpf(mascaraCpf(e.target.value))} />
            </div>
            <div className="cl-pt-field">
              <span className="cl-pt-label">Assinatura</span>
              <Quadro onMudou={setAssinatura} />
            </div>
            <div className="cl-pt-actions">
              <button type="button" className="cl-sec" onClick={() => { setAssinatura(""); irPara("ler"); }}>Voltar</button>
              <button type="button" className="cl-cta" disabled={!assinatura || nome.trim().split(/\s+/).length < 2 || cpf.length < 14} onClick={() => irPara("selfie")}>
                <span>Continuar</span> <ArrowRight size={18} />
              </button>
            </div>
          </>
        )}

        {passo === "selfie" && (
          <>
            <h1 className="cl-pt-sec-title">Agora, uma selfie</h1>
            <p className="cl-pt-sub">Ela prova que foi você quem assinou. Fique num lugar claro, com o rosto inteiro na foto.</p>
            <Selfie foto={selfie} onFoto={setSelfie} />
            <div className="cl-pt-actions">
              <button type="button" className="cl-sec" onClick={() => { setAssinatura(""); irPara("assinar"); }}>Voltar</button>
              <button type="button" className="cl-cta" disabled={!selfie} onClick={() => irPara("revisar")}>
                <span>Continuar</span> <ArrowRight size={18} />
              </button>
            </div>
          </>
        )}

        {passo === "revisar" && (
          <>
            <h1 className="cl-pt-sec-title">Confira e confirme</h1>
            <p className="cl-pt-sub">
              <strong>{doc.title}</strong>
              <br />
              {nome} · CPF {cpf}
              {relacao === "responsavel" ? ` · responsável por ${paciente}` : ""}
            </p>
            {termos && <TermosRespostas termos={termos} valores={respostas} />}
            {ficha && <FichaRespostas campos={campos} valores={respostas} />}
            <div className="as-revisao">
              <img src={assinatura} alt="Sua assinatura" className="is-assinatura" />
              <img src={selfie} alt="Sua selfie" />
            </div>
            <label className="as-aceite">
              <input type="checkbox" checked={aceiteDoc} onChange={(e) => setAceiteDoc(e.target.checked)} /> <span>{termos ? info.aceite.termos : ficha ? info.aceite.ficha : info.aceite.documento}</span>
            </label>
            <label className="as-aceite">
              <input type="checkbox" checked={aceiteSelfie} onChange={(e) => setAceiteSelfie(e.target.checked)} /> <span>{info.aceite.selfie}</span>
            </label>
            <p className="cl-pt-hint">Junto com a assinatura, a clínica guarda a data, a hora, o endereço IP e o tipo do aparelho.</p>
            <div className="cl-pt-actions">
              <button type="button" className="cl-sec" onClick={() => irPara("selfie")}>Voltar</button>
              <button type="button" className="cl-cta" disabled={busy || !aceiteDoc || !aceiteSelfie} onClick={() => void concluir()}>
                {busy ? <Loader2 size={18} className="cl-spin" /> : <CheckCircle2 size={18} />} <span>{responde ? "Assinar e enviar" : "Assinar documento"}</span>
              </button>
            </div>
          </>
        )}
      </section>
    </>,
  );
};
