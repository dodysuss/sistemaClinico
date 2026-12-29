import React, { useCallback, useEffect, useState } from "react";
import {
  ExternalLink,
  Monitor,
  Plus,
  Save,
  Smartphone,
  Trash2,
} from "lucide-react";
import { api, type AdminContextResponse } from "../lib/api";
import { navigate } from "../lib/router";
import { PALETAS, paletaDe } from "../lib/paleta";
import { EditorDoSite } from "../components/EditorDoSite";
import { FotosDoSite } from "../components/FotosDoSite";
import { CboPicker } from "../components/CboPicker";

type StudioTab = "paginas" | "identidade" | "fotos" | "pix" | "servicos" | "equipe" | "faqs";

interface StudioPayload {
  clinic: Record<string, unknown>;
  services: Array<{
    id: string;
    title: string;
    durationMin: number;
    priceCents: number;
    depositCents: number;
    category?: string;
    active?: boolean;
  }>;
  professionals: Array<{
    id: string;
    name: string;
    role: string;
    councilCode?: string;
    registry?: string;
    specialty?: string;
    roomName?: string;
  }>;
  faqs?: Array<{ q: string; a: string }>;
}

export const AdminSiteStudio: React.FC<{
  context: AdminContextResponse | null;
  onRefreshContext?: () => void;
}> = ({ context, onRefreshContext }) => {
  const [data, setData] = useState<StudioPayload | null>(null);
  const [tab, setTab] = useState<StudioTab>("paginas");
  const [viewport, setViewport] = useState<"desktop" | "mobile">(() => (window.innerWidth < 760 ? "mobile" : "desktop"));
  const [previewRev, setPreviewRev] = useState(1);
  const [savedMsg, setSavedMsg] = useState("");
  const [saving, setSaving] = useState(false);

  const [clinicForm, setClinicForm] = useState({
    name: "",
    cnes: "",
    cnpj: "",
    specialty: "",
    tagline: "",
    heroHeadline: "",
    heroSubheadline: "",
    palette: "azul",
    primaryColor: "",
    phone: "",
    whatsapp: "",
    address: "",
    pixKey: "",
    pixMerchantName: "",
    pixMerchantCity: "",
    depositPolicy: "",
  });

  const [newProf, setNewProf] = useState({ name: "", role: "", councilCode: "", cboCode: "", roomName: "Consultorio 03" });
  const [faqs, setFaqs] = useState<Array<{ q: string; a: string }>>([]);

  const loadStudio = useCallback(async () => {
    const res = (await api.growth.getStudio()) as unknown as StudioPayload;
    setData(res);
    const c = res.clinic || {};
    setClinicForm({
      name: String(c.name || ""),
      cnes: String(c.cnes || ""),
      cnpj: String(c.cnpj || ""),
      specialty: String(c.specialty || ""),
      tagline: String(c.tagline || ""),
      heroHeadline: String(c.heroHeadline || ""),
      heroSubheadline: String(c.heroSubheadline || ""),
      palette: String(c.palette || "azul"),
      primaryColor: String(c.primaryColor || ""),
      phone: String(c.phone || ""),
      whatsapp: String(c.whatsapp || ""),
      address: String(c.address || ""),
      pixKey: String(c.pixKey || ""),
      pixMerchantName: String(c.pixMerchantName || ""),
      pixMerchantCity: String(c.pixMerchantCity || ""),
      depositPolicy: String(c.depositPolicy || ""),
    });
    setFaqs(Array.isArray(res.faqs) ? res.faqs : []);
  }, []);

  useEffect(() => {
    loadStudio();
  }, [loadStudio, context?.clinic?.id]);

  const notifySaved = (msg: string) => {
    setSavedMsg(msg);
    setPreviewRev((r) => r + 1);
    onRefreshContext?.();
    window.setTimeout(() => setSavedMsg(""), 2500);
  };

  const handleSaveClinic = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.growth.updateStudioClinic(clinicForm);
      await loadStudio();
      notifySaved("Landing Page atualizada ao vivo.");
    } finally {
      setSaving(false);
    }
  };

  const handleAddProf = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProf.name.trim()) return;
    await api.growth.createProfessional({ ...newProf, registry: newProf.councilCode });
    setNewProf({ name: "", role: "", councilCode: "", cboCode: "", roomName: "Consultório 03" });
    await loadStudio();
    notifySaved("Profissional adicionado à equipe.");
  };

  const handleSaveFaqs = async () => {
    await api.growth.updateStudioFaqs(faqs.filter((f) => f.q.trim() && f.a.trim()));
    await loadStudio();
    notifySaved("Perguntas frequentes salvas.");
  };

  const slug = String(data?.clinic?.slug || context?.clinic?.slug || "");
  const previewUrl = `/c/${encodeURIComponent(slug)}?v=${previewRev}`;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="page-head">
        <div>
          <span className="page-eyebrow">Site da clínica</span>
          <h1 className="page-title">Estúdio do site</h1>
          <p className="page-sub">
            Mude cada parte do site, crie páginas novas e veja o resultado ao lado antes de salvar.
          </p>
        </div>
        <div className="page-actions">
          <div style={{ display: "inline-flex", gap: 4 }}>
            <button
              type="button"
              className={`btn btn-sm ${viewport === "desktop" ? "btn-primary" : "btn-secondary"}`}
              onClick={() => setViewport("desktop")}
            >
              <Monitor size={14} /> Computador
            </button>
            <button
              type="button"
              className={`btn btn-sm ${viewport === "mobile" ? "btn-primary" : "btn-secondary"}`}
              onClick={() => setViewport("mobile")}
            >
              <Smartphone size={14} /> Celular
            </button>
          </div>
          <a href={`/c/${encodeURIComponent(slug)}`} target="_blank" rel="noreferrer" className="btn btn-secondary btn-sm">
            <ExternalLink size={14} /> Abrir site
          </a>
        </div>
      </div>

      {savedMsg && <div className="p360-feedback-ok">{savedMsg}</div>}

        <div className="seg-tabs" style={{ marginBottom: 0 }}>
          {(
            [
              ["paginas", "Páginas e partes"],
              ["identidade", "Identidade"],
              ["fotos", "Fotos"],
              ["pix", "Paleta & Pix"],
              ["servicos", "Serviços"],
              ["equipe", "Equipe"],
              ["faqs", "FAQs"],
            ] as Array<[StudioTab, string]>
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              className={`seg-tab${tab === k ? " is-active" : ""}`}
              onClick={() => setTab(k)}
            >
              {lbl}
            </button>
          ))}
        </div>

      {tab === "paginas" && slug && <EditorDoSite key={slug} slug={slug} viewport={viewport} onSalvo={notifySaved} />}

      <div className="split-5-7" hidden={tab === "paginas"} style={tab === "paginas" ? { display: "none" } : undefined}>
        <div className="panel" style={{ padding: 18, display: "grid", gap: 14 }}>

          {tab === "identidade" && (
            <form onSubmit={handleSaveClinic} style={{ display: "grid", gap: 10 }}>
              <div>
                <label className="field-label">Nome da clínica</label>
                <input
                  className="input"
                  value={clinicForm.name}
                  onChange={(e) => setClinicForm({ ...clinicForm, name: e.target.value })}
                />
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div>
                  <label className="field-label" htmlFor="studio-cnes">CNES da unidade</label>
                  <input id="studio-cnes" className="input" inputMode="numeric" maxLength={9} value={clinicForm.cnes}
                    onChange={(e) => setClinicForm({ ...clinicForm, cnes: e.target.value })} />
                </div>
                <div>
                  <label className="field-label" htmlFor="studio-cnpj">CNPJ da unidade</label>
                  <input id="studio-cnpj" className="input" inputMode="numeric" maxLength={18} value={clinicForm.cnpj}
                    onChange={(e) => setClinicForm({ ...clinicForm, cnpj: e.target.value })} />
                </div>
              </div>
              <div>
                <label className="field-label">Especialidade</label>
                <input
                  className="input"
                  value={clinicForm.specialty}
                  onChange={(e) => setClinicForm({ ...clinicForm, specialty: e.target.value })}
                />
              </div>
              <div>
                <label className="field-label">Headline principal (Hero)</label>
                <textarea
                  className="textarea"
                  rows={2}
                  value={clinicForm.heroHeadline}
                  onChange={(e) => setClinicForm({ ...clinicForm, heroHeadline: e.target.value })}
                />
              </div>
              <div>
                <label className="field-label">Subheadline</label>
                <textarea
                  className="textarea"
                  rows={2}
                  value={clinicForm.heroSubheadline}
                  onChange={(e) => setClinicForm({ ...clinicForm, heroSubheadline: e.target.value })}
                />
              </div>
              <div>
                <label className="field-label">Endereço</label>
                <p className="field-hint">{clinicForm.address || "Ainda sem endereço."}</p>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate("/admin/configuracoes#empresa")}>Mudar em Configurações</button>
              </div>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                <Save size={15} /> {saving ? "Salvando..." : "Salvar identidade"}
              </button>
            </form>
          )}

          {tab === "fotos" && (
            <FotosDoSite
              onChanged={() => {
                setPreviewRev((r) => r + 1);
                onRefreshContext?.();
              }}
            />
          )}

          {tab === "pix" && (
            <form onSubmit={handleSaveClinic} style={{ display: "grid", gap: 12 }}>
              <div>
                <label className="field-label">Paleta curada</label>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  {PALETAS.map((p) => (
                    <button
                      key={p.id}
                      aria-pressed={paletaDe(clinicForm.palette) === p.id}
                      type="button"
                      className="btn btn-secondary btn-sm"
                      style={{
                        justifyContent: "flex-start",
                        borderColor: paletaDe(clinicForm.palette) === p.id ? p.cor : "var(--linha-forte)",
                        borderWidth: paletaDe(clinicForm.palette) === p.id ? 2 : 1,
                      }}
                      onClick={() =>
                        setClinicForm({ ...clinicForm, palette: p.chave })
                      }
                    >
                      <span
                        style={{
                          width: 12,
                          height: 12,
                          borderRadius: 99,
                          background: p.cor,
                          display: "inline-block",
                        }}
                      />
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="field-label">Chave Pix da clínica</label>
                <input
                  className="input mono"
                  value={clinicForm.pixKey}
                  onChange={(e) => setClinicForm({ ...clinicForm, pixKey: e.target.value })}
                />
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <div>
                  <label className="field-label">Nome recebedor Pix</label>
                  <input
                    className="input"
                    value={clinicForm.pixMerchantName}
                    onChange={(e) => setClinicForm({ ...clinicForm, pixMerchantName: e.target.value })}
                  />
                </div>
                <div>
                  <label className="field-label">Cidade Pix</label>
                  <input
                    className="input"
                    value={clinicForm.pixMerchantCity}
                    onChange={(e) => setClinicForm({ ...clinicForm, pixMerchantCity: e.target.value })}
                  />
                </div>
              </div>
              <div>
                <label className="field-label">Política de sinal Pix (exibida no agendamento)</label>
                <textarea
                  className="textarea"
                  rows={2}
                  value={clinicForm.depositPolicy}
                  onChange={(e) => setClinicForm({ ...clinicForm, depositPolicy: e.target.value })}
                />
              </div>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                <Save size={15} /> Salvar Paleta & Pix
              </button>
            </form>
          )}

          {tab === "servicos" && (
            <div className="panel" style={{ display: "grid", gap: 10, padding: 14 }}>
              <p className="panel-title" style={{ margin: 0 }}>Os serviços agora têm tela própria</p>
              <p className="panel-sub" style={{ margin: 0 }}>
                Preço, duração e sinal ficam em <strong>Serviços</strong>. O site mostra os que estão marcados como
                &ldquo;Mostrar no site&rdquo;. {(data?.services || []).filter((x) => x.active !== false).length} ativos hoje.
              </p>
              <button type="button" className="btn btn-primary btn-sm" style={{ justifySelf: "start" }} onClick={() => navigate("/admin/servicos")}>
                Abrir Serviços
              </button>
            </div>
          )}

          {tab === "equipe" && (
            <div style={{ display: "grid", gap: 12 }}>
              <p className="field-hint" style={{ margin: 0 }}>
                Médico ou dentista que vai entrar no sistema: cadastre em Configurações → Funcionários, com a equipe Consultório. O cadastro
                dele na agenda e no site nasce junto. Aqui é para quem só aparece no site.
              </p>
              <form onSubmit={handleAddProf} style={{ display: "grid", gap: 8 }}>
                <input
                  className="input"
                  placeholder="Nome do profissional"
                  value={newProf.name}
                  onChange={(e) => setNewProf({ ...newProf, name: e.target.value })}
                  required
                />
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <input
                    className="input"
                    placeholder="Especialidade / Cargo"
                    value={newProf.role}
                    onChange={(e) => setNewProf({ ...newProf, role: e.target.value })}
                  />
                  <input
                    className="input mono"
                    placeholder="CRM, CRBM, COREN…"
                    value={newProf.councilCode}
                    onChange={(e) => setNewProf({ ...newProf, councilCode: e.target.value })}
                  />
                </div>
                <div><span className="field-label">CBO do profissional</span><CboPicker required value={newProf.cboCode || ""} onChange={(cboCode) => setNewProf({ ...newProf, cboCode })} /></div>
                <button type="submit" className="btn btn-primary btn-sm">
                  <Plus size={14} /> Adicionar profissional
                </button>
              </form>
              {(data?.professionals || []).map((p) => (
                <div
                  key={p.id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    padding: "8px 10px",
                    border: "1px solid var(--borda)",
                    borderRadius: 8,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{p.name}</div>
                    <div style={{ fontSize: 12, color: "var(--tinta-2)" }}>
                      {p.role} {p.registry || p.councilCode ? `· ${p.registry || p.councilCode}` : ""}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="pulso-icon-btn"
                    onClick={async () => {
                      await api.growth.deleteProfessional(p.id);
                      await loadStudio();
                      notifySaved("Profissional removido.");
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {tab === "faqs" && (
            <div style={{ display: "grid", gap: 10 }}>
              {faqs.map((f, idx) => (
                <div key={idx} style={{ display: "grid", gap: 6, padding: 10, border: "1px solid var(--borda)", borderRadius: 8 }}>
                  <input
                    className="input"
                    placeholder="Pergunta"
                    value={f.q}
                    onChange={(e) => {
                      const next = [...faqs];
                      next[idx] = { ...f, q: e.target.value };
                      setFaqs(next);
                    }}
                  />
                  <textarea
                    className="textarea"
                    rows={2}
                    placeholder="Resposta"
                    value={f.a}
                    onChange={(e) => {
                      const next = [...faqs];
                      next[idx] = { ...f, a: e.target.value };
                      setFaqs(next);
                    }}
                  />
                </div>
              ))}
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setFaqs([...faqs, { q: "", a: "" }])}
                >
                  <Plus size={14} /> Nova pergunta
                </button>
                <button type="button" className="btn btn-primary btn-sm" onClick={handleSaveFaqs}>
                  <Save size={14} /> Salvar FAQs
                </button>
              </div>
            </div>
          )}
        </div>

        <div
          className="studio-frame-wrap"
        >
          {tab !== "paginas" && slug && <iframe
            key={previewRev}
            src={previewUrl}
            title="Preview ao vivo da Landing Page"
            style={{
              width: viewport === "mobile" ? 390 : "100%",
              height: 680,
              border: "1px solid var(--borda)",
              borderRadius: 12,
              background: "var(--papel)",
              transition: "width 0.2s ease",
            }}
          />}
        </div>
      </div>
    </div>
  );
};
