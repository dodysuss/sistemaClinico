import type { DocumentoClinica } from './figuras/estetica/informe';
import type { EntornoEstetica } from './figuras/estetica/entorno';
import { desembalar, embalar } from './figuras/estetica/busto/embalar';
import { leerPlan, registrarServicios, type Plan, type Servicio } from './figuras/estetica/plan';

/**
 * A ligação com a ficha do paciente (src/components/ficha/Planejamento3D.tsx, no sistema). A ferramenta abre dentro dela,
 * no mesmo endereço, e nunca fala com o servidor: lê e entrega tudo por aqui. Nada do paciente fica no navegador.
 */
export interface Ponte {
  tema: 'light' | 'dark';
  paciente: string;
  profissional: string;
  plano: unknown;
  temRosto: boolean;
  /** os serviços da clínica, que também são opções de marcação */
  servicos: Servicio[];
  /** nome da clínica e cores do PDF */
  documento?: DocumentoClinica;
  salvarPlano(p: Plan): void;
  lerRosto(): Promise<ArrayBuffer>;
  salvarRosto(b: Uint8Array): Promise<void>;
  apagarRosto(): Promise<void>;
}

export function lerPonte(): Ponte | null {
  try {
    return window.parent === window ? null : ((window.parent as unknown as { planejamento3d?: Ponte }).planejamento3d ?? null);
  } catch {
    return null;
  }
}

export const entornoDaFicha = (p: Ponte): EntornoEstetica => {
  // antes de ler o planejamento: as marcações deles só valem com os serviços já conhecidos
  registrarServicios(p.servicos ?? []);
  return {
  documento: p.documento,
  relieve: '',
  fotos: '',
  privacidad:
    'As imagens são processadas neste aparelho e não vão para nenhum site. Só o rosto em 3D pronto fica guardado, criptografado, na ficha do paciente.',
  plan: leerPlan(p.plano, { paciente: p.paciente, ...(p.plano ? {} : { profesional: p.profissional }) }),
  guardarPlan: (x) => p.salvarPlano(x),
  leer: async () => (p.temRosto ? desembalar(new Uint8Array(await p.lerRosto())) : null),
  guardar: async (b) => {
    await p.salvarRosto(await embalar(b));
  },
  borrar: () => p.apagarRosto(),
  };
};
