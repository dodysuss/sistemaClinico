import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Camera, ChevronDown, Copy, ExternalLink, Eye, EyeOff, FilePlus2, Loader2, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { api, type PublicClinicPayload } from "../lib/api";
import { erroTexto } from "../lib/estetica";
import { enderecoDe, GERAL, padraoDe, TIPOS, type BlocoDoSite, type Botao, type CampoDoBloco, type Dados, type FotoDoBloco, type PaginaDoSite, type RecadoDaPrevia, type RecadoDoEditor, type Site } from "../lib/site";
import { faltaNoCadastro, PAGINAS_LEGAIS, paginaParaEditar } from "../lib/paginas-legais";
import { fileToBase64 } from "./ExamesPanel";
import "../styles/editor-site.css";

const DA_CLINICA = ["titulo", "apoio", "imagem"];
const novoId = (p: string) => `${p}_${Math.random().toString(36).slice(2, 10)}`;
const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const capaDe = (s: Site) => s.paginas[0].blocos.find((b) => b.tipo === "capa");

/** O que ainda não foi salvo sobrevive a uma troca de aba ou de tela (só na memória desta janela). */
const pendente = new Map<string, { site: Site; base: Site; versao: string }>();

const Foto: React.FC<{ url: string; rotulo: string; onUrl: (u: string) => void; onErro: (m: string) => void }> = ({ url, rotulo, onUrl, onErro }) => {
  const [busy, setBusy] = useState(false);
  const enviar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) return onErro("Use uma foto JPG, PNG ou WEBP.");
    if (f.size > 5 * 1024 * 1024) return onErro("A foto passa de 5 MB. Escolha uma menor.");
    setBusy(true);
    try {
      onUrl((await api.admin.enviarFoto({ alvo: "site", file: { name: f.name, mime: f.type, dataBase64: await fileToBase64(f) } })).url);
      onErro("");
    } catch (x) {
      onErro(erroTexto(x, "Não deu para enviar a foto."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <label className={`es-foto${url ? "" : " vazia"}`}>
      {url && <img src={url} alt="" />}
      <span>{busy ? <Loader2 size={14} className="wa-spin" /> : <Camera size={14} />} {busy ? "Enviando…" : url ? "Trocar foto" : "Enviar foto"}</span>
      <input type="file" accept="image/jpeg,image/png,image/webp" aria-label={rotulo} disabled={busy} onChange={(e) => void enviar(e)} />
    </label>
  );
};

const Campo: React.FC<{
  tipo: string;
  c: CampoDoBloco;
  dados: Dados;
  d: PublicClinicPayload;
  site: Site;
  pagina: PaginaDoSite;
  onMudar: (v: unknown) => void;
  onErro: (m: string) => void;
}> = ({ tipo, c, dados, d, site, pagina, onMudar, onErro }) => {
  const id = React.useId();
  const mudado = dados[c.k] !== undefined && dados[c.k] !== null;
  const padrao = padraoDe(tipo, c, d);
  const v = mudado ? dados[c.k] : padrao;

  const voltar = mudado && !igual(v, padrao) && c.t !== "opcao" && c.t !== "liga" && c.t !== "escolha" && (
    <button type="button" className="es-voltar" onClick={() => onMudar(undefined)}><RotateCcw size={12} /> {c.herda ? "Usar o da outra aba" : c.t === "imagem" ? "Foto original" : "Texto original"}</button>
  );
  const topo = <div className="es-rotulo"><label className="field-label" htmlFor={id}>{c.l}</label>{voltar}</div>;
  const dica = c.dica && <p className="field-hint">{c.dica}</p>;

  if (c.herda && !mudado) {
    return (
      <div className="es-campo">
        {topo}
        <div className="es-herda"><span>{c.herda}</span><button id={id} type="button" className="btn btn-secondary btn-sm" onClick={() => onMudar(structuredClone(padrao))}>Mudar só aqui</button></div>
      </div>
    );
  }
  switch (c.t) {
    case "curto":
      return <div className="es-campo">{topo}<input id={id} className="input" maxLength={c.max || 160} value={String(v ?? "")} onChange={(e) => onMudar(e.target.value)} />{dica}</div>;
    case "longo":
    case "linhas": {
      const s = String(v ?? "");
      return <div className="es-campo">{topo}<textarea id={id} className="textarea" maxLength={c.max || 1500} rows={Math.min(12, Math.max(2, Math.ceil(s.length / 55) + s.split("\n").length - 1))} value={s} onChange={(e) => onMudar(e.target.value)} />{dica}</div>;
    }
    case "liga":
      return <label className="es-liga"><input type="checkbox" checked={v !== false} onChange={(e) => onMudar(e.target.checked)} /> {c.l}</label>;
    case "opcao":
      return <div className="es-campo">{topo}<select id={id} className="select" value={String(v)} onChange={(e) => onMudar(e.target.value)}>{c.opcoes?.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>;
    case "imagem":
      return <div className="es-campo">{topo}<Foto url={String(v || padrao || "")} rotulo={c.l} onUrl={onMudar} onErro={onErro} /></div>;
    case "escolha": {
      const lista = (c.de === "servicos" ? d.services : d.professionals) as { id: string; name: string }[];
      const ids = v as string[];
      const marcados = ids.length ? ids : lista.map((x) => x.id);
      const mudar = (x: string, sim: boolean) => {
        const novo = lista.map((y) => y.id).filter((y) => (y === x ? sim : marcados.includes(y)));
        if (!novo.length) return onErro("Deixe pelo menos um marcado, ou esconda esta parte do site.");
        onErro("");
        onMudar(novo.length === lista.length ? undefined : novo);
      };
      return (
        <fieldset className="es-campo es-escolha">
          <legend className="field-label">{c.l}</legend>
          {lista.map((x) => <label key={x.id} className="es-liga"><input type="checkbox" checked={marcados.includes(x.id)} onChange={(e) => mudar(x.id, e.target.checked)} /> {x.name}</label>)}
          {!lista.length && <p className="field-hint">Nada cadastrado ainda.</p>}
        </fieldset>
      );
    }
    case "botao": {
      const b = v as Botao;
      const por = (p: Partial<Botao>) => onMudar({ ...b, ...p });
      const secoes = [...new Set([...pagina.blocos, ...site.paginas[0].blocos].map((x) => x.tipo))];
      return (
        <div className="es-campo">
          {topo}
          <input id={id} className="input" maxLength={60} placeholder="Texto do botão. Vazio: sem botão." value={b.texto} onChange={(e) => por({ texto: e.target.value })} />
          {b.texto && (
            <div className="es-dupla">
              <select className="select" aria-label={`${c.l}: o que faz`} value={b.acao} onChange={(e) => {
                const acao = e.target.value as Botao["acao"];
                por({ acao, destino: acao === "pagina" ? site.paginas[0].id : acao === "secao" ? secoes[0] || "" : "" });
              }}>
                <option value="agendar">Abre o agendamento</option>
                <option value="whatsapp">Abre o WhatsApp</option>
                <option value="pagina">Vai para uma página</option>
                <option value="secao">Vai para uma parte do site</option>
                <option value="link">Abre um link</option>
              </select>
              {b.acao === "pagina" && <select className="select" aria-label={`${c.l}: página`} value={b.destino} onChange={(e) => por({ destino: e.target.value })}>{site.paginas.map((p) => <option key={p.id} value={p.id}>{p.titulo}{p.publicada ? "" : " (rascunho)"}</option>)}</select>}
              {b.acao === "secao" && <select className="select" aria-label={`${c.l}: parte`} value={b.destino} onChange={(e) => por({ destino: e.target.value })}>{secoes.map((x) => <option key={x} value={x}>{TIPOS[x].nome}</option>)}</select>}
              {b.acao === "link" && <input className="input" aria-label={`${c.l}: endereço`} type="url" placeholder="https://" maxLength={500} value={b.destino} onChange={(e) => por({ destino: e.target.value })} />}
            </div>
          )}
        </div>
      );
    }
    case "fotos": {
      const l = v as FotoDoBloco[];
      return (
        <div className="es-campo">
          {topo}
          <div className="es-fotos">
            {l.map((x, n) => (
              <div key={x.url + n}>
                <Foto url={x.url} rotulo={`Trocar a foto ${n + 1}`} onUrl={(url) => onMudar(l.map((y, m) => (m === n ? { ...y, url } : y)))} onErro={onErro} />
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => onMudar(l.filter((_, m) => m !== n))}><Trash2 size={13} /> Tirar</button>
              </div>
            ))}
            {l.length < 12 && <Foto url="" rotulo="Nova foto" onUrl={(url) => onMudar([...l, { url, caption: "" }])} onErro={onErro} />}
          </div>
        </div>
      );
    }
    case "itens": {
      const l = v as Record<string, string>[];
      const trocar = (n: number, m: number) => { const r = [...l]; [r[n], r[m]] = [r[m], r[n]]; onMudar(r); };
      return (
        <div className="es-campo">
          {topo}
          {l.map((x, n) => (
            <div key={n} className="es-item">
              <div className="es-item-topo">
                <strong>{n + 1}</strong>
                <span>
                  <button type="button" className="pulso-icon-btn" aria-label={`Subir ${c.um} ${n + 1}`} disabled={!n} onClick={() => trocar(n, n - 1)}><ArrowUp size={15} /></button>
                  <button type="button" className="pulso-icon-btn" aria-label={`Descer ${c.um} ${n + 1}`} disabled={n === l.length - 1} onClick={() => trocar(n, n + 1)}><ArrowDown size={15} /></button>
                  <button type="button" className="pulso-icon-btn" aria-label={`Tirar ${c.um} ${n + 1}`} onClick={() => onMudar(l.filter((_, m) => m !== n))}><Trash2 size={15} /></button>
                </span>
              </div>
              {c.campos?.map((s) => {
                const p = { "aria-label": `${s.l} ${n + 1}`, placeholder: s.l, value: x[s.k] || "", onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onMudar(l.map((y, m) => (m === n ? { ...y, [s.k]: e.target.value } : y))) };
                return s.t === "curto" ? <input key={s.k} className="input" maxLength={160} {...p} /> : <textarea key={s.k} className="textarea" rows={3} maxLength={1500} {...p} />;
              })}
            </div>
          ))}
          {l.length < 20 && <button id={id} type="button" className="btn btn-secondary btn-sm es-mais" onClick={() => onMudar([...l, Object.fromEntries((c.campos || []).map((s) => [s.k, ""]))])}><Plus size={14} /> Mais: {c.um}</button>}
        </div>
      );
    }
  }
};

/** Editor do site por partes: escolhe a página, abre a parte (na lista ou clicando na prévia), muda e salva. */
export const EditorDoSite: React.FC<{ slug: string; viewport: "desktop" | "mobile"; onSalvo: (msg: string) => void }> = ({ slug, viewport, onSalvo }) => {
  const [d, setD] = useState<PublicClinicPayload | null>(null);
  const [site, setSite] = useState<Site | null>(null);
  const [base, setBase] = useState<Site | null>(null);
  const [versao, setVersao] = useState("");
  const [pid, setPid] = useState("inicio");
  const [aberto, setAberto] = useState("");
  const [rolar, setRolar] = useState(true);
  const [somando, setSomando] = useState(false);
  const [nova, setNova] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const frame = useRef<HTMLIFrameElement>(null);
  const quadro = useRef<HTMLDivElement>(null);
  const [largura, setLargura] = useState(700);

  const carregar = useCallback(async (descartar = false) => {
    setErr("");
    try {
      const [r, pub] = await Promise.all([api.growth.site(), api.pub.getClinic(slug)]);
      const g = descartar ? undefined : pendente.get(slug);
      if (descartar) pendente.delete(slug);
      if (g) {
        // A capa também muda nas abas Identidade e Fotos: o que não foi mexido aqui acompanha.
        const [meu, antes, agora] = [capaDe(g.site), capaDe(g.base), capaDe(r.site)];
        if (meu && antes && agora) for (const k of DA_CLINICA) if (igual(meu.dados[k], antes.dados[k])) meu.dados[k] = agora.dados[k];
      }
      setD(pub);
      setBase(r.site);
      setSite(g ? g.site : structuredClone(r.site));
      setVersao(g ? g.versao : r.versao);
    } catch (e) {
      setErr(erroTexto(e, "Não deu para abrir o editor do site."));
    }
  }, [slug]);
  useEffect(() => { void carregar(); }, [carregar]);

  const sujo = Boolean(site && base && !igual(site, base));
  useEffect(() => {
    if (!site || !base) return;
    if (sujo) pendente.set(slug, { site: structuredClone(site), base, versao });
    else pendente.delete(slug);
    if (!sujo) return;
    const avisar = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [site, base, sujo, slug, versao]);

  const mandar = useCallback(() => {
    if (!site) return;
    const m: RecadoDoEditor = { de: "editor-site", site, pagina: pid, selecionado: aberto, rolar };
    frame.current?.contentWindow?.postMessage(m, window.location.origin);
  }, [site, pid, aberto, rolar]);
  useEffect(mandar, [mandar]);
  useEffect(() => {
    const ouvir = (e: MessageEvent<RecadoDaPrevia>) => {
      if (e.origin !== window.location.origin || e.source !== frame.current?.contentWindow || e.data?.de !== "previa-site") return;
      if (e.data.pronta) mandar();
      if (e.data.bloco) {
        const alvo = e.data.bloco;
        setRolar(false);
        setAberto(alvo);
        window.setTimeout(() => document.getElementById(`es-${alvo}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 60);
      }
    };
    window.addEventListener("message", ouvir);
    return () => window.removeEventListener("message", ouvir);
  }, [mandar]);
  useEffect(() => {
    const el = quadro.current;
    if (!el) return;
    const o = new ResizeObserver(() => setLargura(el.clientWidth));
    o.observe(el);
    return () => o.disconnect();
  }, [site === null]);

  if (!site || !d) return <div className="panel es-espera">{err || "Abrindo o editor do site…"}</div>;

  const pagina = site.paginas.find((p) => p.id === pid) || site.paginas[0];
  const inicio = pagina.id === site.paginas[0].id;
  const naPagina = (fn: (p: PaginaDoSite) => PaginaDoSite) => setSite({ ...site, paginas: site.paginas.map((p) => (p.id === pagina.id ? fn(p) : p)) });
  const nosBlocos = (fn: (l: BlocoDoSite[]) => BlocoDoSite[]) => naPagina((p) => ({ ...p, blocos: fn(p.blocos) }));
  const comDado = (dados: Dados, k: string, v: unknown): Dados => {
    const r = { ...dados };
    if (v === undefined) delete r[k];
    else r[k] = v;
    return r;
  };
  const ir = (id: string) => { setPid(id); setAberto(""); setSomando(false); setNova(null); setErr(""); };
  const abrir = (id: string) => { setRolar(true); setAberto(aberto === id ? "" : id); };
  const mover = (n: number, m: number) => nosBlocos((l) => { const r = [...l]; [r[n], r[m]] = [r[m], r[n]]; return r; });

  const criarPagina = () => {
    const titulo = (nova || "").trim();
    if (!titulo) return setErr("Dê um nome para a página nova.");
    const primeiro = enderecoDe(titulo);
    if (!primeiro) return setErr("Use letras ou números no nome da página.");
    let endereco = primeiro;
    for (let n = 2; site.paginas.some((p) => p.endereco === endereco); n += 1) endereco = `${primeiro}-${n}`;
    const id = novoId("p");
    setSite({ ...site, paginas: [...site.paginas, { id, titulo, endereco, descricao: "", noMenu: true, publicada: false, blocos: [
      { id: novoId("b"), tipo: "foto_texto", oculto: false, dados: { titulo } },
      { id: novoId("b"), tipo: "cartoes", oculto: false, dados: {} },
      { id: novoId("b"), tipo: "chamada", oculto: false, dados: {} },
    ] }] });
    ir(id);
  };
  const somarBloco = (tipo: string) => {
    const id = novoId("b");
    nosBlocos((l) => {
      const n = l.findIndex((b) => b.id === aberto);
      const onde = n < 0 ? l.length : n + 1;
      return [...l.slice(0, onde), { id, tipo, oculto: false, dados: {} }, ...l.slice(onde)];
    });
    setSomando(false);
    setRolar(true);
    setAberto(id);
    window.setTimeout(() => document.getElementById(`es-${id}`)?.scrollIntoView({ block: "start", behavior: "smooth" }), 60);
  };
  const salvar = async () => {
    setBusy(true);
    setErr("");
    try {
      const envio = structuredClone(site);
      const [meu, antes] = [capaDe(envio), base && capaDe(base)];
      if (meu) for (const k of DA_CLINICA) {
        if (antes && igual(meu.dados[k], antes.dados[k])) delete meu.dados[k];
        else if (meu.dados[k] === undefined) meu.dados[k] = "";
      }
      const r = await api.growth.salvarSite({ site: envio, versao });
      pendente.delete(slug);
      setBase(r.site);
      setSite(structuredClone(r.site));
      setVersao(r.versao);
      setD(await api.pub.getClinic(slug));
      onSalvo("Site salvo. Já está no ar.");
    } catch (e) {
      setErr(erroTexto(e, "Não deu para salvar o site."));
    } finally {
      setBusy(false);
    }
  };

  const campos = (tipo: string, lista: CampoDoBloco[], dados: Dados, mudar: (k: string, v: unknown) => void) =>
    lista.map((c) => <Campo key={c.k} tipo={tipo} c={c} dados={dados} d={d} site={site} pagina={pagina} onErro={setErr} onMudar={(v) => mudar(c.k, v)} />);

  const url = `/c/${encodeURIComponent(slug)}${pagina.endereco ? `/${pagina.endereco}` : ""}`;
  const escala = viewport === "desktop" ? Math.min(1, largura / 1280) : 1;
  const alto = 720;

  return (
    <div className="es">
      <div className="panel es-lado">
        <div className="es-paginas" role="group" aria-label="Páginas do site">
          {site.paginas.map((p) => <button key={p.id} type="button" className={`ex-chip${p.id === pagina.id ? " is-on" : ""}`} aria-pressed={p.id === pagina.id} onClick={() => ir(p.id)}>{p.titulo}{p.publicada ? "" : " · rascunho"}</button>)}
          {nova === null && <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setNova(""); setErr(""); }}><FilePlus2 size={14} /> Nova página</button>}
        </div>
        {nova !== null && (
          <form className="es-nova" onSubmit={(e) => { e.preventDefault(); criarPagina(); }}>
            <label className="field-label" htmlFor="es-nova">Nome da página</label>
            <input id="es-nova" className="input" autoFocus maxLength={80} placeholder="Ex.: Harmonização facial" value={nova} onChange={(e) => setNova(e.target.value)} />
            <div className="es-botoes"><button type="submit" className="btn btn-primary btn-sm">Criar página</button><button type="button" className="btn btn-ghost btn-sm" onClick={() => setNova(null)}>Cancelar</button></div>
          </form>
        )}

        <details className="es-det">
          <summary>Privacidade, termos, cancelamento e contato</summary>
          <p className="field-hint">Estas páginas já estão no rodapé do site, com os dados do seu cadastro. Confira o texto com seu advogado antes de anunciar.</p>
          {faltaNoCadastro(d).length > 0 && <p className="field-hint"><strong>Falta no cadastro da empresa:</strong> {faltaNoCadastro(d).join(", ")}. Preencha em Configurações, Empresa.</p>}
          <ul className="es-linhas">
            {PAGINAS_LEGAIS.map((p) => {
              const propria = site.paginas.find((x) => x.endereco === p.endereco);
              return (
                <li key={p.endereco}>
                  <span>{p.titulo}{propria && <small> · texto seu</small>}</span>
                  <span>
                    <a className="btn btn-ghost btn-sm" href={`/c/${encodeURIComponent(slug)}/${p.endereco}`} target="_blank" rel="noreferrer" aria-label={`Ver ${p.titulo}`}><ExternalLink size={14} /> Ver</a>
                    <button type="button" className="btn btn-ghost btn-sm" aria-label={`Editar ${p.titulo}`} onClick={() => {
                      if (propria) return ir(propria.id);
                      const nova = paginaParaEditar(p, d, novoId);
                      setSite({ ...site, paginas: [...site.paginas, nova] });
                      ir(nova.id);
                    }}>Editar</button>
                  </span>
                </li>
              );
            })}
          </ul>
        </details>

        {!inicio && (
          <section className="es-pagina" aria-label="Dados da página">
            <div className="es-campo"><label className="field-label" htmlFor="es-tit">Nome da página</label><input id="es-tit" className="input" maxLength={80} value={pagina.titulo} onChange={(e) => naPagina((p) => ({ ...p, titulo: e.target.value }))} /></div>
            <div className="es-campo"><label className="field-label" htmlFor="es-end">Endereço</label><input id="es-end" className="input" maxLength={50} value={pagina.endereco} onChange={(e) => naPagina((p) => ({ ...p, endereco: e.target.value }))} onBlur={() => naPagina((p) => ({ ...p, endereco: enderecoDe(p.endereco || p.titulo) }))} /><p className="field-hint">/c/{slug}/{enderecoDe(pagina.endereco || pagina.titulo)}</p></div>
            <div className="es-campo"><label className="field-label" htmlFor="es-desc">Resumo para o Google e para o link no WhatsApp</label><input id="es-desc" className="input" maxLength={200} value={pagina.descricao} onChange={(e) => naPagina((p) => ({ ...p, descricao: e.target.value }))} /></div>
            <label className="es-liga"><input type="checkbox" checked={pagina.publicada} onChange={(e) => naPagina((p) => ({ ...p, publicada: e.target.checked }))} /> Publicada (qualquer pessoa pode ver)</label>
            <label className="es-liga"><input type="checkbox" checked={pagina.noMenu} onChange={(e) => naPagina((p) => ({ ...p, noMenu: e.target.checked }))} /> Aparece no menu do site</label>
            <div className="es-botoes">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => {
                const id = novoId("p");
                let endereco = `${pagina.endereco.slice(0, 40)}-copia`;
                for (let n = 2; site.paginas.some((p) => p.endereco === endereco); n += 1) endereco = `${pagina.endereco.slice(0, 40)}-copia-${n}`;
                setSite({ ...site, paginas: [...site.paginas, { ...structuredClone(pagina), id, titulo: `${pagina.titulo.slice(0, 70)} (cópia)`, endereco, publicada: false, blocos: pagina.blocos.map((b) => ({ ...structuredClone(b), id: novoId("b") })) }] });
                ir(id);
              }}><Copy size={14} /> Duplicar</button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => { if (window.confirm(`Apagar a página “${pagina.titulo}”? Ela sai do site quando você salvar.`)) { setSite({ ...site, paginas: site.paginas.filter((p) => p.id !== pagina.id) }); ir(site.paginas[0].id); } }}><Trash2 size={14} /> Apagar página</button>
            </div>
          </section>
        )}

        <p className="field-hint">Toque em uma parte aqui ou direto na prévia para mudar.</p>
        <ol className="es-lista">
          <li id="es-geral" className={`es-bloco${aberto === "geral" ? " aberto" : ""}`}>
            <div className="es-bloco-topo"><button type="button" className="es-nome" aria-expanded={aberto === "geral"} onClick={() => abrir("geral")}><ChevronDown size={16} /> {GERAL.nome} <small>em todas as páginas</small></button></div>
            {aberto === "geral" && <div className="es-form">{campos("geral", GERAL.campos, site.geral, (k, v) => setSite({ ...site, geral: comDado(site.geral, k, v) }))}</div>}
          </li>
          {pagina.blocos.map((b, n) => {
            const tipo = TIPOS[b.tipo];
            const mudar = (p: Partial<BlocoDoSite>) => nosBlocos((l) => l.map((x) => (x.id === b.id ? { ...x, ...p } : x)));
            const proprio = tipo.livre && typeof b.dados.titulo === "string" ? b.dados.titulo : "";
            return (
              <li key={b.id} id={`es-${b.id}`} className={`es-bloco${aberto === b.id ? " aberto" : ""}${b.oculto ? " oculto" : ""}`}>
                <div className="es-bloco-topo">
                  <button type="button" className="es-nome" aria-expanded={aberto === b.id} onClick={() => abrir(b.id)}><ChevronDown size={16} /> {tipo.nome} {b.oculto ? <small>escondida</small> : proprio && <small>{proprio}</small>}</button>
                  <span>
                    <button type="button" className="pulso-icon-btn" aria-label={`${b.oculto ? "Mostrar" : "Esconder"} ${tipo.nome}`} title={b.oculto ? "Mostrar" : "Esconder"} onClick={() => mudar({ oculto: !b.oculto })}>{b.oculto ? <EyeOff size={16} /> : <Eye size={16} />}</button>
                    <button type="button" className="pulso-icon-btn" aria-label={`Subir ${tipo.nome}`} disabled={!n} onClick={() => mover(n, n - 1)}><ArrowUp size={16} /></button>
                    <button type="button" className="pulso-icon-btn" aria-label={`Descer ${tipo.nome}`} disabled={n === pagina.blocos.length - 1} onClick={() => mover(n, n + 1)}><ArrowDown size={16} /></button>
                  </span>
                </div>
                {aberto === b.id && (
                  <div className="es-form">
                    {tipo.dica && <p className="field-hint">{tipo.dica}</p>}
                    {campos(b.tipo, tipo.campos, b.dados, (k, v) => mudar({ dados: comDado(b.dados, k, v) }))}
                    <button type="button" className="btn btn-ghost btn-sm es-mais" onClick={() => { if (window.confirm(`Tirar “${tipo.nome}” desta página? Os textos desta parte se perdem. Para só esconder, use o olho.`)) { nosBlocos((l) => l.filter((x) => x.id !== b.id)); setAberto(""); } }}><Trash2 size={14} /> Tirar da página</button>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
        {somando ? (
          <div className="es-tipos" role="group" aria-label="Qual parte adicionar">
            {Object.entries(TIPOS).sort((a, b) => Number(Boolean(b[1].livre)) - Number(Boolean(a[1].livre))).map(([k, t]) => <button key={k} type="button" className="ex-chip" onClick={() => somarBloco(k)}>{t.nome}</button>)}
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSomando(false)}>Cancelar</button>
          </div>
        ) : (
          <button type="button" className="btn btn-secondary es-mais" disabled={pagina.blocos.length >= 40} onClick={() => setSomando(true)}><Plus size={15} /> Adicionar parte</button>
        )}

        <footer className="es-pe">
          {err && <p className="anx-err" role="alert">{err}</p>}
          <span className="field-hint">{sujo ? "Há mudanças que ainda não foram para o site." : "Tudo salvo."}</span>
          <div className="es-botoes">
            {(sujo || err) && <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => { if (window.confirm("Descartar o que não foi salvo e voltar ao site que está no ar?")) { ir("inicio"); void carregar(true); } }}>Descartar</button>}
            {!sujo && pagina.publicada && <a className="btn btn-ghost btn-sm" href={url} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Ver no ar</a>}
            <button type="button" className="btn btn-primary" disabled={busy || !sujo} onClick={() => void salvar()}>{busy ? <Loader2 size={15} className="wa-spin" /> : <Save size={15} />} Salvar site</button>
          </div>
        </footer>
      </div>

      <div className="es-previa" ref={quadro} style={{ height: alto }}>
        <iframe
          ref={frame}
          src={`/c/${encodeURIComponent(slug)}?editar=1`}
          title="Prévia do site"
          style={viewport === "desktop" ? { width: largura / escala, height: alto / escala, transform: `scale(${escala})` } : { width: Math.min(390, largura), height: alto, marginInline: "auto" }}
        />
      </div>
    </div>
  );
};
