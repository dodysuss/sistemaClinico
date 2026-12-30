import React from "react";
import { nomeDaForma } from "../lib/pagamento";
import { PrecoNoSite } from "./PrecoNoSite";
import { ArrowRight, CalendarCheck, Check, ClipboardCheck, Clock, MapPin, MessageCircle, Phone, Plus, QrCode, ShieldCheck, Star, Stethoscope } from "lucide-react";
import { formatCurrency, formatNumberBr, type PublicClinicPayload } from "../lib/api";
import { cidadeUf, destinoDe, diaDoHorario, valorDe, type BlocoDoSite, type Botao, type FotoDoBloco, type ItemDoBloco, type PaginaDoSite, type Site } from "../lib/site";

export interface ContextoDoSite {
  data: PublicClinicPayload;
  site: Site;
  pagina: PaginaDoSite;
  agendar: (serviceId?: string, professionalId?: string) => void;
}

function buildWhatsAppHref(whatsapp?: string | null, message?: string): string {
  const digits = String(whatsapp || "").replace(/\D/g, "");
  if (!digits) return "#contato";
  const normalized = digits.startsWith("55") ? digits : `55${digits}`;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(
    message || "Olá! Vim pelo site e quero confirmar um horário.",
  )}`;
}

function buildTelHref(phone?: string | null): string {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits ? `tel:+55${digits.replace(/^55/, "")}` : "#contato";
}

function getInitial(name?: string | null): string {
  const clean = String(name || "P").trim();
  return clean ? clean[0].toUpperCase() : "P";
}

function renderFiveStars(rating = 5): React.ReactNode {
  const filled = Math.max(1, Math.min(5, Math.round(rating)));
  return (
    <span
      className="cl-estrelas"
      role="img"
      aria-label={`Nota ${rating.toFixed(1).replace(".", ",")} de 5`}
    >
      {[0, 1, 2, 3, 4].map((idx) => (
        <Star
          key={idx}
          size={16}
          strokeWidth={1.75}
          fill={idx < filled ? "currentColor" : "none"}
          aria-hidden="true"
        />
      ))}
    </span>
  );
}

/** Botão do site. Some quando não tem texto ou quando a página para onde leva não existe mais. */
export const Acao: React.FC<{ ctx: ContextoDoSite; b: Botao; className: string; antes?: React.ReactNode; depois?: React.ReactNode }> = ({ ctx, b, className, antes, depois }) => {
  const destino = destinoDe(b, ctx.site, ctx.pagina, ctx.data);
  if (!destino) return null;
  const dentro = <>{antes}<span>{b.texto}</span>{depois}</>;
  if (destino === "agendar") return <button type="button" className={className} onClick={() => ctx.agendar()}>{dentro}</button>;
  const c = ctx.data.clinic;
  const href = destino === "whatsapp" ? buildWhatsAppHref(c.whatsapp || c.phone, `Olá! Vi o site da ${c.name} e gostaria de tirar uma dúvida antes de agendar.`) : destino;
  return <a className={className} href={href} {...(/^https?:/i.test(href) ? { target: "_blank", rel: "noopener noreferrer" } : {})}>{dentro}</a>;
};

const Paragrafos: React.FC<{ texto: string }> = ({ texto }) => <>{texto.split(/\n\s*\n/).filter((x) => x.trim()).map((x, n) => <p className="cl-apoio cl-paragrafo" key={n}>{x}</p>)}</>;

/** Uma parte do site. `id` é o endereço dela na página; `edicao` marca a parte para o editor. */
export const BlocoDaPagina: React.FC<{ b: BlocoDoSite; id: string; ctx: ContextoDoSite }> = ({ b, id, ctx }) => {
  const { data } = ctx;
  const { clinic, professionals, services, nextAvailableSlot } = data;
  const v = <T,>(k: string) => valorDe<T>(b.tipo, b.dados, k, data);
  const t = (k: string) => v<string>(k);
  const itens = () => v<ItemDoBloco[]>("itens");
  const raiz = { id, "data-bloco": b.id };
  const hid = `${id}-titulo`;
  const cityState = cidadeUf(data);
  // Nota e avaliações só aparecem se a clínica tiver de verdade: nada de número inventado.
  const ratingValue = Number(clinic.googleRating || 0);
  const reviewsCount = Number(clinic.googleReviewsCount || 0);
  const temNota = ratingValue > 0 && reviewsCount > 0;
  const testimonials = Array.isArray(clinic.testimonials) ? clinic.testimonials.filter((x) => x && x.text) : [];
  const nextSlotLabel = diaDoHorario(nextAvailableSlot);
  const reviewerInitials = testimonials.slice(0, 3).map((x) => getInitial(x.author || x.name));
  const handleTriggerBooking = ctx.agendar;
  const quais = <T extends { id: string }>(todos: T[]) => {
    const ids = v<string[]>("quais");
    return ids.length ? todos.filter((x) => ids.includes(x.id)) : todos;
  };
  const fundo = `cl-livre cl-fundo-${["suave", "escuro"].includes(t("fundo")) ? t("fundo") : "claro"}`;

  switch (b.tipo) {
    case "capa":
      return (
      <header className="cl-hero" {...raiz}>
        <div className="cl-hero-grade">
          <div className="cl-hero-texto">
            <span className="cl-chip">
              <span className="cl-chip-dot" aria-hidden="true" />
              {nextSlotLabel
                ? `Agenda aberta · próximo livre ${nextSlotLabel}`
                : `Agenda aberta em ${cityState || "atendimento presencial"}`}
            </span>

            <h1>{t("titulo")}</h1>

            {t("apoio") && <p className="cl-funcao">{t("apoio")}</p>}

            {temNota && (
            <div className="cl-prova">
              <div className="cl-rostos" aria-hidden="true">
                {reviewerInitials.map((letter, idx) => (
                  <span key={idx}>{letter}</span>
                ))}
              </div>
              <div className="cl-prova-texto">
                {renderFiveStars(ratingValue)}
                <div className="cl-prova-nota">
                  <strong>{ratingValue.toFixed(1).replace(".", ",")}</strong>
                  <span>· {formatNumberBr(reviewsCount)} avaliações reais no Google</span>
                </div>
              </div>
            </div>
            )}

            <div className="cl-acoes">
              <Acao ctx={ctx} b={v<Botao>("botao")} className="cl-cta" depois={<ArrowRight size={18} strokeWidth={2} aria-hidden="true" />} />

              <Acao ctx={ctx} b={v<Botao>("botao2")} className="cl-sec" />
            </div>
          </div>

          <div className="cl-hero-foto">
            <div className="cl-moldura">
              <img
                src={t("imagem")}
                alt={`Equipe clínica da ${clinic.name}`}
                width={900}
                height={1125}
                loading="eager"
                fetchPriority="high"
                decoding="async"
              />
            </div>

            {v<boolean>("selos") && (
              <>
            <div className="cl-flutua um">
              <span className="cl-flutua-ico" aria-hidden="true">
                <ShieldCheck size={20} strokeWidth={2} />
              </span>
              <div className="cl-flutua-texto">
                <span>{clinic.depositRequired ? "Sem atraso por faltas" : "Horário garantido"}</span>
                <strong>{clinic.depositRequired ? "Sinal Pix 100% abatido" : "Pague no dia da consulta"}</strong>
              </div>
            </div>

            <div className="cl-flutua dois">
              <span className="cl-flutua-ico" aria-hidden="true">
                {nextSlotLabel ? (
                  <Clock size={20} strokeWidth={2} />
                ) : (
                  <Phone size={20} strokeWidth={2} />
                )}
              </span>
              <div className="cl-flutua-texto">
                <span>{nextSlotLabel ? "Próximo horário livre" : "Atendimento direto"}</span>
                <strong>
                  {nextSlotLabel ? (
                    nextSlotLabel
                  ) : (
                    <a href={buildTelHref(clinic.phone)}>{clinic.phone || "Agende online"}</a>
                  )}
                </strong>
              </div>
            </div>
              </>
            )}
          </div>
        </div>
      </header>
      );
    case "faixa": {
      const frases = t("linhas").split("\n").map((x) => x.trim()).filter(Boolean);
      if (!frases.length) return null;
      return (
      <div className="cl-faixa" aria-hidden="true" {...raiz}>
        <div className="mv-trilho">
          <div className="cl-faixa-seq">
            {frases.map((item, idx) => (
              <span className="cl-faixa-item" key={`a-${idx}`}>
                {item}
              </span>
            ))}
          </div>
          <div className="cl-faixa-seq">
            {frases.map((item, idx) => (
              <span className="cl-faixa-item" key={`b-${idx}`}>
                {item}
              </span>
            ))}
          </div>
        </div>
      </div>
      );
    }
    case "servicos": {
      const lista = quais(services);
      return (
        <section className="cl-areas" {...raiz} aria-labelledby={hid}>
          <div className="cl-areas-dentro">
            <div className="cl-areas-titulo">
              {t("chip") && <span className="cl-chip claro">{t("chip")}</span>}
              <h2 className="cl-h2" id={hid}>
                {t("titulo")}
              </h2>
              {t("apoio") && <p className="cl-apoio">{t("apoio")}</p>}

              {t("nota") && (
                <div className="cl-areas-nota">
                  <ShieldCheck size={20} strokeWidth={2} aria-hidden="true" />
                  <span>{t("nota")}</span>
                </div>
              )}
            </div>

            <div className="cl-cards" data-n={lista.length}>
              {lista.map((service, idx) => {
                // Foto só quando a clínica pôs uma no serviço: foto genérica repetida não ajuda o paciente.
                const photo = service.photoUrl;
                return (
                  <article className={`cl-card${photo ? "" : " sem-foto"}`} key={service.id}>
                    {photo && (
                      <div className="cl-card-foto">
                        <img
                          src={photo}
                          alt={`${service.name} na ${clinic.name}`}
                          width={800}
                          height={500}
                          loading="lazy"
                          decoding="async"
                        />
                      </div>
                    )}
                    <div className="cl-card-texto">
                      {!photo && (
                        <span className="cl-card-ico" aria-hidden="true">
                          <Stethoscope size={22} strokeWidth={2} />
                        </span>
                      )}
                      <div className="cl-card-topo">
                        <span className="cl-card-num">
                          {String(idx + 1).padStart(2, "0")}
                          {service.category ? ` · ${service.category}` : ""}
                        </span>
                        <span className="cl-card-duracao">
                          <Clock size={13} strokeWidth={2} aria-hidden="true" />
                          {service.durationMin} min
                        </span>
                      </div>

                      <h3>{service.name}</h3>
                      {service.description && <p>{service.description}</p>}

                      <div className="cl-card-precos">
                        <div className="cl-card-preco-item">
                          <span>Consulta</span>
                          <strong><PrecoNoSite p={service} /></strong>
                        </div>
                        <div className="cl-card-preco-item">
                          <span>Sinal Pix (abatido)</span>
                          <strong>
                            {service.depositCents > 0
                              ? formatCurrency(service.depositCents)
                              : "Sem sinal"}
                          </strong>
                        </div>
                      </div>

                      {Boolean(service.formas?.length) && (
                        <div className="cl-card-formas">
                          <span>Formas de pagamento</span>
                          <ul>{service.formas!.map((f) => <li key={f}>{nomeDaForma(f)}</li>)}</ul>
                        </div>
                      )}

                      <button
                        type="button"
                        className="cl-card-btn"
                        onClick={() => handleTriggerBooking(service.id)}
                      >
                        <CalendarCheck size={17} strokeWidth={2} aria-hidden="true" />
                        <span>Agendar este atendimento</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>
      );
    }
    case "sobre":
      return (
        <section className="cl-quem" {...raiz} aria-labelledby={hid}>
          <div className="cl-quem-dentro">
            <div className="cl-quem-foto">
              <div className="cl-moldura">
                <img
                  src={t("imagem")}
                  alt={`Atendimento clínico na ${clinic.name}`}
                  width={900}
                  height={990}
                  loading="lazy"
                  decoding="async"
                />
              </div>
              {temNota && (
                <div className="cl-selo">
                  <strong>{ratingValue.toFixed(1).replace(".", ",")}</strong>
                  <span>nota no Google · {formatNumberBr(reviewsCount)} avaliações</span>
                </div>
              )}
            </div>

            <div>
              {t("chip") && <span className="cl-chip">{t("chip")}</span>}
              <h2 className="cl-h2" id={hid}>
                {t("titulo")}
              </h2>
              {t("texto") && <Paragrafos texto={t("texto")} />}

              {itens().length > 0 && (
                <ul className="cl-fatos">
                  {itens().map((x, n) => (
                    <li key={n}>
                      <span className="cl-fatos-ico" aria-hidden="true">
                        <Check size={16} strokeWidth={2.5} />
                      </span>
                      <span>
                        {x.titulo && <strong>{x.titulo}{x.texto ? ":" : ""}</strong>} {x.texto}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>
      );
    case "equipe": {
      const lista = quais(professionals);
      if (!lista.length) return null;
      return (
        <section className="cl-quem cl-so-equipe" {...raiz} aria-label={t("titulo") || "Equipe"}>
            <div className="cl-equipe-wrap">
              <div className="cl-equipe-topo">
                <div>
                  {t("chip") && <span className="cl-chip">{t("chip")}</span>}
                  <h3 className="cl-equipe-titulo" style={{ marginTop: "12px" }}>
                    {t("titulo")}
                  </h3>
                </div>
                <Acao ctx={ctx} b={v<Botao>("botao")} className="cl-sec" />
              </div>

              <div className="cl-equipe-grade">
                {lista.map((prof, idx) => {
                  const avatar =
                    prof.avatarUrl ||
                    prof.photoUrl ||
                    (idx % 2 === 0 ? "/clinica/medico-1.webp" : "/clinica/medico-2.webp");
                  return (
                    <article className="cl-prof" key={prof.id}>
                      <div className="cl-prof-avatar">
                        <img
                          src={avatar}
                          alt={prof.name}
                          width={136}
                          height={136}
                          loading="lazy"
                          decoding="async"
                        />
                      </div>
                      <div className="cl-prof-info">
                        <h3>{prof.name}</h3>
                        <p className="cl-prof-meta">
                          {prof.role || prof.specialty || prof.title || "Especialista"}
                        </p>
                        {(prof.registry || prof.roomName) && (
                          <p className="cl-prof-reg">
                            {[prof.registry, prof.roomName].filter(Boolean).join(" · ")}
                          </p>
                        )}
                        {prof.bio && <p className="cl-prof-bio">{prof.bio}</p>}
                        <button
                          type="button"
                          className="cl-prof-cta"
                          onClick={() => handleTriggerBooking(undefined, prof.id)}
                        >
                          <CalendarCheck size={15} strokeWidth={2} aria-hidden="true" />
                          <span>Agendar com este especialista</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
        </section>
      );
    }
    case "etapas": {
      const desenhos = [
        <div key="0" className="cl-etapa-visual" aria-hidden="true">
                  <div className="cl-mock">
                    <div className="cl-mock-top">
                      <CalendarCheck size={17} /> Horários livres
                    </div>
                    <div className="cl-mock-slots">
                      <span>08:30</span>
                      <span className="on">09:15</span>
                      <span>10:00</span>
                      <span>14:00</span>
                      <span>15:30</span>
                      <span>17:45</span>
                    </div>
                  </div>
                </div>,
        <div key="1" className="cl-etapa-visual" aria-hidden="true">
                  <div className="cl-mock">
                    <div className="cl-mock-top">
                      <QrCode size={17} /> Sinal no Pix
                    </div>
                    <div className="cl-mock-pix">
                      <span className="cl-mock-qr" />
                      <div>
                        <strong>{services[0]?.depositCents ? formatCurrency(services[0].depositCents) : "Sinal"}</strong>
                        <small>abatido na consulta</small>
                      </div>
                    </div>
                    <span className="cl-mock-ok">
                      <Check size={14} /> Horário reservado
                    </span>
                  </div>
                </div>,
        <div key="2" className="cl-etapa-visual" aria-hidden="true">
                  <div className="cl-mock">
                    <div className="cl-mock-top">
                      <ClipboardCheck size={17} /> Pré-triagem
                    </div>
                    <div className="cl-mock-lista">
                      <div>
                        <i>
                          <Check size={12} />
                        </i>
                        <b />
                      </div>
                      <div>
                        <i>
                          <Check size={12} />
                        </i>
                        <b style={{ maxWidth: "70%" }} />
                      </div>
                      <div>
                        <i>
                          <Check size={12} />
                        </i>
                        <b style={{ maxWidth: "85%" }} />
                      </div>
                    </div>
                    <small>Pronta em 2 minutos, no celular</small>
                  </div>
                </div>,
      ];
      return (
        <section className="cl-etapas" {...raiz} aria-labelledby={hid}>
          <div className="cl-etapas-dentro">
            {t("chip") && <span className="cl-chip">{t("chip")}</span>}
            <h2 className="cl-h2" id={hid} style={{ maxWidth: "15em" }}>
              {t("titulo")}
            </h2>

            <div className="cl-etapas-lista">
              {itens().map((x, n) => (
                <article className="cl-etapa" key={n}>
                  {v<boolean>("desenhos") && desenhos[n]}
                  <div className="cl-etapa-body">
                    <span className="cl-etapa-num">{String(n + 1).padStart(2, "0")}</span>
                    <h3>{x.titulo}</h3>
                    {x.texto && <p>{x.texto}</p>}
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>
      );
    }
    case "galeria":
      if (!v<FotoDoBloco[]>("fotos").length) return null;
      return (
        <section {...raiz} aria-label={t("titulo") || "Estrutura da clínica"}>
          {t("titulo") && <h2 className="cl-h2 cl-livre-titulo">{t("titulo")}</h2>}
          <div className="cl-mosaico">
            {v<FotoDoBloco[]>("fotos").map((photo, idx) => (
              <figure key={`mosaic-${idx}`}>
                <img
                  src={photo.url}
                  alt={photo.caption || `Ambiente da ${clinic.name}`}
                  width={idx === 0 ? 1200 : 600}
                  height={idx === 0 ? 750 : 600}
                  loading="lazy"
                  decoding="async"
                />
              </figure>
            ))}
          </div>
        </section>
      );
    case "depoimentos":
      if (!testimonials.length) return null;
      return (
        <section className="cl-depo" {...raiz} aria-labelledby={hid}>
          <div className="cl-depo-dentro">
            <div className="cl-depo-topo">
              {t("chip") && <span className="cl-chip">{t("chip")}</span>}
              <h2 className="cl-h2" id={hid}>
                {t("titulo")}
              </h2>
              {temNota && (
                <p className="cl-apoio">
                  Nota {ratingValue.toFixed(1).replace(".", ",")} de 5 em {formatNumberBr(reviewsCount)} avaliações no Google.
                </p>
              )}
            </div>

            <div className="cl-depo-lista" data-n={testimonials.length}>
              {testimonials.slice(0, 3).map((item, idx) => {
                const author = item.author || item.name || "Paciente";
                const isFeatured = idx === 0 || Boolean(item.highlight);
                return (
                  <figure className={isFeatured ? "grande" : undefined} key={`depo-${idx}`}>
                    <div>
                      {renderFiveStars(item.rating || 5)}
                      <blockquote>“{item.text}”</blockquote>
                    </div>
                    <figcaption>
                      <i className="cl-depo-inicial" aria-hidden="true">
                        {getInitial(author)}
                      </i>
                      <div className="cl-depo-autor">
                        <strong>{author}</strong>
                        <span>{item.role || "Paciente · Google"}</span>
                      </div>
                    </figcaption>
                  </figure>
                );
              })}
            </div>
          </div>
        </section>
      );
    case "duvidas":
      return (
        <section className="cl-faq" {...raiz} aria-labelledby={hid}>
          <div className="cl-faq-dentro">
            <div className="cl-faq-lado">
              {t("chip") && <span className="cl-chip">{t("chip")}</span>}
              <h2 className="cl-h2" id={hid}>
                {t("titulo")}
              </h2>
              {(t("apoio") || v<Botao>("botao").texto) && (
                <div className="cl-faq-cartao sem-foto">
                  <div>
                    {t("apoio") && <p>{t("apoio")}</p>}
                    <Acao ctx={ctx} b={v<Botao>("botao")} className="cl-cta" antes={<MessageCircle size={18} strokeWidth={2} aria-hidden="true" />} />
                  </div>
                </div>
              )}
            </div>

            <div className="cl-faq-lista">
              {itens().map((faq, idx) => (
                <details key={`faq-${idx}`} open={idx === 0}>
                  <summary>
                    <span>{faq.titulo}</span>
                    <span className="cl-faq-plus" aria-hidden="true">
                      <Plus size={18} strokeWidth={2.2} />
                    </span>
                  </summary>
                  <p>{faq.texto}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      );
    case "contato":
      return (
        <section className="cl-final" {...raiz} aria-labelledby={hid}>
          <div className="cl-final-fundo" aria-hidden="true">
            <img
              src={t("imagem")}
              alt=""
              width={1400}
              height={900}
              loading="lazy"
              decoding="async"
            />
          </div>

          <div className="cl-final-dentro">
            {t("chip") && <span className="cl-chip claro">{t("chip")}</span>}
            <h2 id={hid}>
              {t("titulo")}
            </h2>
            {t("apoio") && <p className="cl-apoio">{t("apoio")}</p>}

            <div className="cl-final-acoes">
              <Acao ctx={ctx} b={v<Botao>("botao")} className="cl-cta-claro" antes={<CalendarCheck size={19} strokeWidth={2} aria-hidden="true" />} />

              <Acao ctx={ctx} b={v<Botao>("botao2")} className="cl-cta-escuro-sec" antes={<MessageCircle size={18} strokeWidth={2} aria-hidden="true" />} />
            </div>

            {v<boolean>("dados") && (
            <div className="cl-dados">
              <div>
                <Phone size={22} strokeWidth={2} className="cl-dados-ico" aria-hidden="true" />
                <p>
                  <b>Telefone & WhatsApp</b>
                  <span>
                    <a href={buildTelHref(clinic.phone)}>{clinic.phone || "Consulte online"}</a>
                  </span>
                </p>
              </div>

              <div>
                <MapPin size={22} strokeWidth={2} className="cl-dados-ico" aria-hidden="true" />
                <p>
                  <b>Endereço</b>
                  <span>
                    {[clinic.address, cityState].filter(Boolean).join(" · ")}{" "}
                    {clinic.mapsUrl && (
                      <>
                        ·{" "}
                        <a href={clinic.mapsUrl} target="_blank" rel="noopener noreferrer">
                          Como chegar
                        </a>
                      </>
                    )}
                  </span>
                </p>
              </div>

              <div>
                <Clock size={22} strokeWidth={2} className="cl-dados-ico" aria-hidden="true" />
                <p>
                  <b>Horário de atendimento</b>
                  <span>
                    {clinic.openingHoursLabel || "Segunda a sexta, 8h às 19h · Sábado, 8h às 13h"}
                  </span>
                </p>
              </div>
            </div>
            )}
          </div>
        </section>
      );
    case "texto":
    case "chamada":
      return (
        <section className={`${fundo} cl-${b.tipo}`} {...raiz}>
          <div className="cl-livre-dentro cl-estreito">
            {t("chip") && <span className={`cl-chip${t("fundo") === "escuro" ? " claro" : ""}`}>{t("chip")}</span>}
            {t("titulo") && <h2 className="cl-h2">{t("titulo")}</h2>}
            <Paragrafos texto={t("texto")} />
            <Acao ctx={ctx} b={v<Botao>("botao")} className={t("fundo") === "escuro" ? "cl-cta-claro" : "cl-cta"} />
          </div>
        </section>
      );
    case "foto_texto":
      return (
        <section className={fundo} {...raiz}>
          <div className={`cl-livre-dentro cl-dupla${t("lado") === "direita" ? " inversa" : ""}`}>
            <div className="cl-moldura"><img src={t("imagem")} alt={t("titulo") || clinic.name} loading="lazy" decoding="async" /></div>
            <div>
              {t("chip") && <span className={`cl-chip${t("fundo") === "escuro" ? " claro" : ""}`}>{t("chip")}</span>}
              {t("titulo") && <h2 className="cl-h2">{t("titulo")}</h2>}
              <Paragrafos texto={t("texto")} />
              <Acao ctx={ctx} b={v<Botao>("botao")} className={t("fundo") === "escuro" ? "cl-cta-claro" : "cl-cta"} />
            </div>
          </div>
        </section>
      );
    case "foto":
      return (
        <section className="cl-livre" {...raiz}>
          <figure className="cl-livre-dentro cl-foto-grande">
            <img src={t("imagem")} alt={t("legenda") || `Foto da ${clinic.name}`} loading="lazy" decoding="async" />
            {t("legenda") && <figcaption>{t("legenda")}</figcaption>}
          </figure>
        </section>
      );
    case "cartoes":
      return (
        <section className={fundo} {...raiz}>
          <div className="cl-livre-dentro">
            {t("chip") && <span className={`cl-chip${t("fundo") === "escuro" ? " claro" : ""}`}>{t("chip")}</span>}
            {t("titulo") && <h2 className="cl-h2">{t("titulo")}</h2>}
            {t("apoio") && <p className="cl-apoio">{t("apoio")}</p>}
            <div className="cl-cartoes">
              {itens().map((x, n) => <article key={n}>{x.titulo && <h3>{x.titulo}</h3>}{x.texto && <p>{x.texto}</p>}</article>)}
            </div>
          </div>
        </section>
      );
    default:
      return null;
  }
};
