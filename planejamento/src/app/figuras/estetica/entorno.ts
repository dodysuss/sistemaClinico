import { InjectionToken } from '@angular/core';
import type { Busto } from './busto/tipos';
import type { DocumentoClinica } from './informe';
import type { Plan } from './plan';

// O que liga a ferramenta à ficha: onde ficam o planejamento e o rosto do paciente.
export interface EntornoEstetica {
  /** la dirección del servidor que mide el relieve de la piel; vacía, no se usa ninguno. Lo que tiene que contestar está en docs/06-cara-del-paciente.md */
  readonly relieve: string;
  /** qué se hace con las imágenes y dónde se queda la cabeza: se lee antes de capturarla */
  readonly privacidad: string;
  /** o planejamento aberto e para onde vai cada mudança */
  readonly plan: Plan;
  /** nome da clínica e cores do PDF */
  readonly documento?: DocumentoClinica;
  guardarPlan(p: Plan): void;
  /** si se ofrece guardar también las fotos con la cara, lo que se dice de ellas; vacío, no se ofrece (las sube cara/fotos-cara.ts a un servidor propio) */
  readonly fotos: string;
  /** la última cabeza que se vio */
  leer(): Promise<Busto | null>;
  /** Guarda la recién hecha (con sus fotos, si las hay); `retrato` la dibuja en pequeño. Si no puede, el mensaje del error se enseña tal cual. */
  guardar(b: Busto, retrato: () => Promise<Blob | null>, fotos?: string | null): Promise<void>;
  /** borra la que hay; sin esto, se borran en otro sitio */
  borrar?(): Promise<unknown>;
}

/** Neste sistema, quem fornece é a ficha do paciente (ponte.ts). */
export const ENTORNO = new InjectionToken<EntornoEstetica>('ficha do paciente');
