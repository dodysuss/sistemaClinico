/// <reference types="vite/client" />
/** Pulso instalado no celular: só no painel (/admin); o site público da clínica fica como está. */
type Convite = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let convite: Convite | null = null;
const EVENTO = "pulso:instalar";

export const jaInstalado = () => window.matchMedia("(display-mode: standalone)").matches || Boolean((navigator as { standalone?: boolean }).standalone);
export const podeInstalar = () => Boolean(convite);
export const aoMudarInstalacao = (fn: () => void) => {
  window.addEventListener(EVENTO, fn);
  return () => window.removeEventListener(EVENTO, fn);
};
export async function instalar() {
  if (!convite) return;
  await convite.prompt();
  await convite.userChoice;
  convite = null;
  window.dispatchEvent(new Event(EVENTO));
}

export function prepararPwa() {
  if (!/^\/admin(\/|$)/.test(window.location.pathname)) return;
  const link = document.createElement("link");
  link.rel = "manifest";
  link.href = "/pulso.webmanifest";
  document.head.append(link);
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    convite = e as Convite;
    window.dispatchEvent(new Event(EVENTO));
  });
  if (import.meta.env.PROD && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { scope: "/admin" }).catch(() => undefined);
}
