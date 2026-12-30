import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarCheck, LayoutDashboard, Menu, X } from "lucide-react";
import { api, type ClinicBrief, type PublicClinicPayload } from "../lib/api";
import { ancorasDe, casaDe, menuDoSite, valorDe, type Botao, type RecadoDaPrevia, type RecadoDoEditor } from "../lib/site";
import { Acao, BlocoDaPagina, type ContextoDoSite } from "../components/BlocosDoSite";
import { PaginaLegal } from "../components/PaginaLegal";
import { cnpjBr, enderecoCompleto, paginaLegalDe, PAGINAS_LEGAIS } from "../lib/paginas-legais";
import { navigate } from "../lib/router";
import { coresProprias, PALETAS, paletaConhecida, paletaDe, visualDaPaleta } from "../lib/paleta";
import { BookingDrawer } from "../components/BookingDrawer";

function readUrlPaletteOverride(): string | null {
  if (typeof window === "undefined") return null;
  const v = new URLSearchParams(window.location.search).get("paleta");
  return coresProprias(v) || paletaConhecida(v) ? v : null;
}

export interface ClinicLandingPageProps {
  slug: string | null;
  /** Endereço da página dentro do site. Vazio é a inicial. */
  pagina?: string;
  initialData?: PublicClinicPayload | null;
  paletteOverride?: string | null;
  previewMode?: boolean;
  onOpenBooking?: (serviceId?: string, professionalId?: string) => void;
}

export const ClinicLandingPage: React.FC<ClinicLandingPageProps> = ({
  slug,
  pagina = "",
  initialData = null,
  paletteOverride = null,
  previewMode = false,
  onOpenBooking,
}) => {
  const [data, setData] = useState<PublicClinicPayload | null>(initialData);
  const [otherClinics, setOtherClinics] = useState<ClinicBrief[]>([]);
  const [loading, setLoading] = useState<boolean>(!initialData);
  const [error, setError] = useState<string>("");
  // Dentro do editor do site: mostra o rascunho que a tela de edição manda e avisa qual parte foi clicada.
  const [editando] = useState(() => window.parent !== window && new URLSearchParams(window.location.search).has("editar"));
  const [rascunho, setRascunho] = useState<RecadoDoEditor | null>(null);
  const [menuAberto, setMenuAberto] = useState(false);
  const [scrolled, setScrolled] = useState<boolean>(false);
  const [selectedPalette, setSelectedPalette] = useState<string | null>(
    () => paletteOverride || readUrlPaletteOverride(),
  );

  // Widget de Agendamento Direto (BookingDrawer — M08)
  const [bookingOpen, setBookingOpen] = useState<boolean>(false);
  const [bookingServiceId, setBookingServiceId] = useState<string | null>(null);
  const [bookingProfessionalId, setBookingProfessionalId] = useState<string | null>(null);

  useEffect(() => {
    if (paletteOverride) {
      setSelectedPalette(paletteOverride);
    }
  }, [paletteOverride]);

  useEffect(() => {
    if (initialData) {
      setData(initialData);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError("");

    Promise.all([
      api.pub.getClinic(slug),
      api.pub.listClinics().catch(() => ({ clinics: [] as ClinicBrief[] })),
    ])
      .then(([clinicRes, listRes]) => {
        if (cancelled) return;
        setData(clinicRes);
        setOtherClinics(listRes.clinics || []);
        if (!paletteOverride && !readUrlPaletteOverride()) {
          setSelectedPalette(clinicRes.clinic.palette);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : "Não foi possível carregar a página da clínica.",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [slug, initialData, paletteOverride]);

  useEffect(() => {
    if (previewMode) return;
    const onScroll = () => setScrolled(window.scrollY > 36);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, [previewMode]);

  useEffect(() => {
    if (!data || previewMode) return;
    const outra = pagina && (data.site?.paginas.find((p) => p.endereco === pagina) || paginaLegalDe(pagina));
    if (outra) {
      document.title = `${outra.titulo} · ${data.clinic.name}`;
      return;
    }
    const cityLabel = [data.clinic.city, data.clinic.state].filter(Boolean).join("/");
    document.title = cityLabel ? `${data.clinic.name} · ${cityLabel}` : data.clinic.name;
  }, [data, previewMode, pagina]);

  // Link de outra página para uma parte desta (#areas): a parte só existe depois que os dados chegam.
  useEffect(() => {
    if (data && !editando && window.location.hash) document.getElementById(decodeURIComponent(window.location.hash.slice(1)))?.scrollIntoView();
  }, [data, editando]);

  useEffect(() => {
    if (!editando || !data) return;
    const ouvir = (e: MessageEvent<RecadoDoEditor>) => {
      if (e.origin === window.location.origin && e.source === window.parent && e.data?.de === "editor-site") setRascunho(e.data);
    };
    const avisar = (x: RecadoDaPrevia) => window.parent.postMessage(x, window.location.origin);
    const clicar = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const alvo = (e.target as Element).closest?.("[data-bloco]");
      if (alvo) avisar({ de: "previa-site", bloco: alvo.getAttribute("data-bloco") || "" });
    };
    window.addEventListener("message", ouvir);
    document.addEventListener("click", clicar, true);
    avisar({ de: "previa-site", pronta: true });
    return () => {
      window.removeEventListener("message", ouvir);
      document.removeEventListener("click", clicar, true);
    };
  }, [editando, data]);

  useEffect(() => {
    if (!rascunho?.selecionado || !rascunho.rolar) return;
    // Rola só a prévia: scrollIntoView arrastaria junto a tela do editor.
    const alvo = document.querySelector(`[data-bloco="${CSS.escape(rascunho.selecionado)}"]`);
    if (alvo) window.scrollTo({ top: window.scrollY + alvo.getBoundingClientRect().top, behavior: "smooth" });
  }, [rascunho?.selecionado, rascunho?.rolar]);

  const handleTriggerBooking = useCallback(
    (serviceId?: string, professionalId?: string) => {
      if (onOpenBooking) {
        onOpenBooking(serviceId, professionalId);
        return;
      }
      if (!data) return;
      setBookingServiceId(serviceId || null);
      setBookingProfessionalId(professionalId || null);
      setBookingOpen(true);
    },
    [data, onOpenBooking],
  );

  const handleBookedRefresh = useCallback(() => {
    if (initialData) return;
    api.pub
      .getClinic(slug)
      .then((fresh) => setData(fresh))
      .catch(() => {});
  }, [slug, initialData]);

  const activePalette: string = useMemo(() => {
    if (selectedPalette) return selectedPalette;
    return data?.clinic?.palette || "roxo";
  }, [selectedPalette, data?.clinic?.palette]);

  if (loading) {
    return (
      <div className="portal-page">
        <div className="portal-container">
          <div className="panel">
            <p className="page-eyebrow">Carregando clínica</p>
            <h1 className="page-title">Preparando agenda aberta...</h1>
            <p className="panel-sub">Buscando especialidades, valores e horários reais disponíveis.</p>
          </div>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="portal-page">
        <div className="portal-container">
          <div className="panel">
            <p className="page-eyebrow">Clínica indisponível</p>
            <h1 className="page-title">Não encontramos esta página.</h1>
            <p className="panel-sub">
              {error || "Verifique o endereço ou acesse o painel administrativo."}
            </p>
            <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", marginTop: "8px" }}>
              <button type="button" className="btn btn-primary" onClick={() => navigate("/")}>
                Ir para clínica principal
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => navigate("/admin")}>
                Abrir painel da clínica
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const { clinic, professionals, services } = data;
  const site = rascunho?.site || data.site;
  const legal = rascunho || site.paginas.some((p) => p.endereco === pagina) ? null : paginaLegalDe(pagina);
  const atual = rascunho ? site.paginas.find((p) => p.id === rascunho.pagina) || site.paginas[0] : site.paginas.find((p) => p.endereco === pagina) || (legal && { ...legal, id: legal.endereco, noMenu: false, publicada: true, blocos: [] });
  if (!atual) {
    return (
      <div className="portal-page">
        <div className="portal-container">
          <div className="panel">
            <p className="page-eyebrow">{clinic.name}</p>
            <h1 className="page-title">Esta página não existe mais.</h1>
            <p className="panel-sub">Ela pode ter mudado de endereço.</p>
            <a className="btn btn-primary" href={casaDe(data)}>Ir para o início do site</a>
          </div>
        </div>
      </div>
    );
  }
  const ctx: ContextoDoSite = { data, site, pagina: atual, agendar: handleTriggerBooking };
  const ancoras = ancorasDe(atual);
  const menu = menuDoSite(site, data, atual);
  const visiveis = atual.blocos.filter((b) => !b.oculto);
  // Muitos nomes não cabem na barra: viram um menu. No celular ele aparece quando há outras páginas.
  const recolhido = menu.length > 6;
  const comMenu = recolhido || menu.some((x) => x.pagina) || atual.id !== site.paginas[0].id;
  return (
    <div className={`cl${editando ? " cl-editando" : ""}`} {...visualDaPaleta(activePalette)} id="topo">
      {editando && rascunho?.selecionado && <style>{`[data-bloco="${CSS.escape(rascunho.selecionado)}"] { outline: 4px solid var(--cl-cor) !important; outline-offset: -4px; }`}</style>}
      <nav
        className={`cl-nav ${scrolled ? "is-scrolled" : ""}${recolhido ? " cl-nav-recolhida" : ""}`}
        aria-label="Navegação principal da clínica"
        data-bloco="geral"
        style={previewMode ? { position: "sticky" } : undefined}
      >
        <a className="cl-marca" href={atual.id === site.paginas[0].id ? "#topo" : casaDe(data)}>
          {clinic.logoUrl ? <img className="cl-marca-logo" src={clinic.logoUrl} alt="" /> : <span className="cl-marca-dot" aria-hidden="true" />}
          <span>{clinic.name}</span>
        </a>

        <div className="cl-links">
          {menu.map((x) => <a key={x.href} href={x.href}>{x.rotulo}</a>)}
        </div>

        <div className="cl-nav-fim">
          <Acao ctx={ctx} b={valorDe<Botao>("geral", site.geral, "botao", data)} className="cl-cta" antes={<CalendarCheck size={18} strokeWidth={2} aria-hidden="true" />} />
          {comMenu && (
            <button type="button" className={`cl-menu-btn${recolhido ? " sempre" : ""}`} aria-label={menuAberto ? "Fechar o menu" : "Abrir o menu"} aria-expanded={menuAberto} onClick={() => setMenuAberto(!menuAberto)}>
              {menuAberto ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
            </button>
          )}
        </div>
        {menuAberto && (
          <div className="cl-menu" onClick={() => setMenuAberto(false)}>
            {menu.map((x) => <a key={x.href} href={x.href}>{x.rotulo}</a>)}
          </div>
        )}
      </nav>

      <main className={visiveis[0]?.tipo === "capa" ? undefined : "cl-sem-capa"}>
        {visiveis.map((b) => <BlocoDaPagina key={b.id} b={b} id={ancoras.get(b.id) || b.id} ctx={ctx} />)}
        {legal && <PaginaLegal pagina={legal} d={data} />}
        {!legal && !visiveis.some((b) => b.tipo === "capa") && <h1 className="cl-so-leitor">{atual.titulo}</h1>}
      </main>


      {/* RODAPE INSTITUCIONAL + SELETORES DISCRETOS DE PALETA E UNIDADE */}
      <footer className="cl-rodape" data-bloco="geral">
        <div className="cl-rodape-dentro">
          <div>
            <p className="cl-rodape-nome">{clinic.name}</p>
            <p>{valorDe<string>("geral", site.geral, "rodape", data)}</p>
            <p className="cl-rodape-empresa">{[clinic.empresa?.razaoSocial, clinic.empresa?.cnpj && `CNPJ ${cnpjBr(clinic.empresa.cnpj)}`, enderecoCompleto(data)].filter(Boolean).join(" · ")}</p>
          </div>

          <nav className="cl-rodape-legal" aria-label="Informações legais">
            {PAGINAS_LEGAIS.map((p) => <a key={p.endereco} href={`${casaDe(data)}/${p.endereco}`}>{site.paginas.find((x) => x.publicada && x.endereco === p.endereco)?.titulo || p.titulo}</a>)}
          </nav>

          {/* Trocar as cores pelo rodapé é só da demonstração: no site de verdade, quem escolhe é a clínica. */}
          {clinic.isDemo && !coresProprias(activePalette) && <div className="cl-rodape-tools" role="group" aria-label="Paletas curadas da clínica">
            {PALETAS.map((pal) => (
              <button
                key={pal.id}
                type="button"
                className={`cl-palette-pill ${paletaDe(activePalette) === pal.id ? "is-active" : ""}`}
                onClick={() => setSelectedPalette(pal.chave)}
                aria-pressed={paletaDe(activePalette) === pal.id}
              >
                <span>{pal.label}</span>
              </button>
            ))}
          </div>}

          {!previewMode && (
            <div className="cl-rodape-tools">
              {otherClinics.length > 1 &&
                otherClinics.map((item) => (
                  <a
                    key={item.id}
                    href={`/c/${item.slug}`}
                    className={`cl-palette-pill ${item.slug === clinic.slug ? "is-active" : ""}`}
                    onClick={(e) => {
                      e.preventDefault();
                      setSelectedPalette(null);
                      navigate(`/c/${item.slug}`);
                    }}
                  >
                    <span>{item.name}</span>
                  </a>
                ))}

              <a
                href="/admin"
                className="cl-palette-pill"
                onClick={(e) => {
                  e.preventDefault();
                  navigate("/admin");
                }}
              >
                <LayoutDashboard size={15} strokeWidth={2} aria-hidden="true" />
                <span>Painel da clínica</span>
              </a>
            </div>
          )}
        </div>
      </footer>

      {/* BARRA FIXA MOBILE */}
      {!previewMode && (
        <div className="cl-barra">
          <button type="button" className="cl-cta" onClick={() => handleTriggerBooking()}>
            <CalendarCheck size={18} strokeWidth={2} aria-hidden="true" />
            <span>Agendar consulta</span>
          </button>
        </div>
      )}

      {/* WIDGET DE AGENDAMENTO DIRETO EM 4 PASSOS + PIX ANTI-FALTA + ICS */}
      {!onOpenBooking && (
        <BookingDrawer
          open={bookingOpen}
          clinic={clinic}
          services={services}
          professionals={professionals}
          initialServiceId={bookingServiceId}
          initialProfessionalId={bookingProfessionalId}
          onClose={() => setBookingOpen(false)}
          onBooked={handleBookedRefresh}
        />
      )}
    </div>
  );
};
