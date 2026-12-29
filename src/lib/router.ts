import { useEffect, useState } from "react";

export type AdminSection =
  | "dashboard"
  | "agenda"
  | "crm"
  | "radar"
  | "financeiro"
  | "site"
  | "agencia"
  | "empresas"
  | "pacientes"
  | "conversas"
  | "configuracoes"
  | "pedagio"
  | "ia"
  | "atendimentos"
  | "servicos"
  | "relatorios"
  | "contratos"
  | "modelos"
  | "planos"
  | "pacotes"
  | "vouchers"
  | "caixa"
  | "estoque"
  | "automacoes"
  | "lixeira"
  | "perfil";

export type AppRoute =
  | { kind: "landing"; slug: string | null; pagina?: string }
  | { kind: "confirm"; token: string }
  | { kind: "triage"; token: string }
  | { kind: "proposal"; token: string }
  | { kind: "assinar"; token: string }
  | { kind: "convite"; token: string }
  | { kind: "admin"; section: AdminSection; id?: string };

const ADMIN_SECTIONS: Record<string, AdminSection> = {
  "": "dashboard",
  dashboard: "dashboard",
  "raio-x": "dashboard",
  agenda: "agenda",
  crm: "crm",
  radar: "radar",
  recuperacao: "radar",
  financeiro: "financeiro",
  pix: "financeiro",
  site: "site",
  estudio: "site",
  agencia: "agencia",
  empresas: "empresas",
  webhooks: "agencia",
  pacientes: "pacientes",
  clientes: "pacientes",
  conversas: "conversas",
  whatsapp: "conversas",
  inbox: "conversas",
  conexoes: "configuracoes",
  configuracoes: "configuracoes",
  config: "configuracoes",
  ajustes: "configuracoes",
  pedagio: "pedagio",
  ia: "ia",
  "ia-da-clinica": "ia",
  agentes: "ia",
  atendimentos: "atendimentos",
  atendimento: "atendimentos",
  servicos: "servicos",
  procedimentos: "servicos",
  relatorios: "relatorios",
  relatorio: "relatorios",
  contratos: "contratos",
  contrato: "contratos",
  convenios: "contratos",
  modelos: "modelos",
  anamneses: "modelos",
  planos: "planos",
  pacotes: "pacotes",
  vouchers: "vouchers",
  cupons: "vouchers",
  caixa: "caixa",
  estoque: "estoque",
  automacoes: "automacoes",
  lixeira: "lixeira",
  perfil: "perfil",
  "meu-perfil": "perfil",
};

export function parseRoute(pathname: string): AppRoute {
  const clean = (pathname || "/").replace(/\/+$/, "") || "/";
  const parts = clean.split("/").filter(Boolean);

  if (parts.length === 0) {
    return { kind: "landing", slug: null };
  }

  const [first, second, third] = parts;

  if (first === "c" && second) {
    return { kind: "landing", slug: decodeURIComponent(second), pagina: third ? decodeURIComponent(third) : "" };
  }
  if (first === "confirmar" && second) {
    return { kind: "confirm", token: decodeURIComponent(second) };
  }
  if (first === "triagem" && second) {
    return { kind: "triage", token: decodeURIComponent(second) };
  }
  if (first === "p" && second) {
    return { kind: "proposal", token: decodeURIComponent(second) };
  }
  if (first === "assinar" && second) {
    return { kind: "assinar", token: decodeURIComponent(second) };
  }
  if (first === "convite" && second) {
    return { kind: "convite", token: decodeURIComponent(second) };
  }
  if (first === "admin") {
    const mapped = ADMIN_SECTIONS[(second || "").toLowerCase()] || "dashboard";
    const third = parts[2] ? decodeURIComponent(parts[2]) : undefined;
    return third ? { kind: "admin", section: mapped, id: third } : { kind: "admin", section: mapped };
  }

  return { kind: "landing", slug: null };
}

export function adminPathFor(section: AdminSection): string {
  return section === "dashboard" ? "/admin" : `/admin/${section}`;
}

export function navigate(to: string, opts?: { replace?: boolean }): void {
  if (typeof window === "undefined") return;
  const target = to.startsWith("/") ? to : `/${to}`;
  if (window.location.pathname + window.location.search === target) return;

  if (opts?.replace) {
    window.history.replaceState({}, "", target);
  } else {
    window.history.pushState({}, "", target);
  }
  window.dispatchEvent(new CustomEvent("pulso:navigate"));
  window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
}

export function useRoute(): { pathname: string; route: AppRoute } {
  const [pathname, setPathname] = useState<string>(() =>
    typeof window === "undefined" ? "/" : window.location.pathname,
  );

  useEffect(() => {
    const sync = () => setPathname(window.location.pathname);
    window.addEventListener("popstate", sync);
    window.addEventListener("pulso:navigate", sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener("pulso:navigate", sync);
    };
  }, []);

  return { pathname, route: parseRoute(pathname) };
}