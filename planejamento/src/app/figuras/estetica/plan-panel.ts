import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { ICONO_GIRAR } from '../comun';
import { plural, tipoTexto } from './informe';
import { PRODUCTO, PRODUCTOS, cantidadTexto, type Herramienta, type MarcaPlan } from './plan';
import type { PlanEstado } from './plan-estado';
import { sinTildes } from './busqueda';
import { ZONAS } from './zonas-catalogo';

const HERRAMIENTAS: { id: Herramienta; nombre: string; icono: string; pista: string }[] = [
  {
    id: 'punto',
    nombre: 'Ponto',
    icono: 'M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6M12 2v4M12 18v4M2 12h4M18 12h4',
    pista: 'Toque no rosto onde vai cada aplicação.',
  },
  {
    id: 'linea',
    nombre: 'Linha',
    icono: 'M4 19c4-1 6-5 8-8s4-6 8-7',
    pista: 'Arraste sobre o rosto para traçar a linha (retroinjeção, fio, vetor). Para girar, comece a arrastar fora do rosto.',
  },
  {
    id: 'zona',
    nombre: 'Região',
    icono: 'M5 8c0-3 3-4 7-4s7 1 7 4-1 5-1 8-3 4-6 4-6-1-6-4-1-5-1-8z',
    pista: 'Toque numa região para marcá-la inteira com o produto escolhido; toque de novo para tirar.',
  },
  {
    id: 'borrar',
    nombre: 'Apagar',
    icono: 'M3 21h18M6 17l10-10 4 4-10 10H6v-4z',
    pista: 'Toque numa marcação para tirá-la.',
  },
  { id: 'mover', nombre: 'Mover', icono: ICONO_GIRAR, pista: 'Gire e aproxime o rosto sem marcar nada.' },
];

// El panel del modo «Plan»: herramienta, producto, la lista de marcas con su cantidad, lo que suma cada producto y los datos del informe.
// El estado vive en PlanEstado (lo comparte con la pantalla, que es quien habla con la escena 3D).
@Component({
  selector: 'app-plan-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './plan-panel.css',
  template: `
    <header>
      <h3>Desenhe o planejamento</h3>
      <p class="suave">Escolha o procedimento e a ferramenta e marque sobre o rosto. Salva sozinho na ficha do paciente.</p>
    </header>

    <section class="bloque">
      <h4><span>Ferramenta<span class="cual">: {{ herramienta().nombre.toLowerCase() }}</span></span></h4>
      <div class="herr" role="toolbar" aria-label="Ferramenta">
        @for (h of herramientas; track h.id) {
          <button type="button" [attr.aria-pressed]="e().herramienta() === h.id" (click)="e().herramienta.set(h.id)" [title]="h.pista">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="h.icono" /></svg>
            <span>{{ h.nombre }}</span>
          </button>
        }
      </div>
      <p class="pista">{{ herramienta().pista }}</p>
      <div class="fila">
        <label class="interruptor">
          <input type="checkbox" role="switch" [checked]="e().espejo()" (change)="e().espejo.set(marcado($event))" />
          <span>Espelhar no outro lado</span>
        </label>
        <button type="button" class="sec deshacer" [disabled]="!e().puedeDeshacer()" (click)="e().deshacer()" title="Desfazer (Ctrl+Z)">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3" /></svg>
          Desfazer
        </button>
      </div>
    </section>

    <section class="bloque">
      <h4>Procedimento ou produto</h4>
      @if (opciones.length > 18) {
        <input class="filtro" type="search" placeholder="Buscar procedimento" aria-label="Buscar procedimento ou produto" [value]="filtro()" (input)="filtro.set(valor($event))" />
      }
      @for (g of grupos(); track g.nombre) {
        <h5>{{ g.nombre }}</h5>
        <div class="productos" role="group" [attr.aria-label]="g.nombre">
          @for (p of g.lista; track p.id) {
            <button type="button" [attr.aria-pressed]="e().producto() === p.id" (click)="e().producto.set(p.id)">
              <i [style.background]="p.color" aria-hidden="true"></i><span>{{ p.nombre }}</span>
            </button>
          }
        </div>
      } @empty {
        <p class="suave">Nada encontrado. Tente outra palavra.</p>
      }
      @if (producto().unidad; as u) {
        <div class="dosis">
          <span>Cada nova marcação:</span>
          @for (t of tipos; track t.id) {
            <label>
              {{ t.nombre }}
              <input
                type="number"
                min="0"
                [step]="producto().paso"
                [value]="e().dosisNueva(t.id)"
                (change)="e().ponerDosisNueva(t.id, numero($event))"
              />
              {{ u }}
            </label>
          }
        </div>
      }
    </section>

    <section class="bloque">
      <h4>Marcações <span class="cuenta">{{ e().marcas().length }}</span></h4>
      @if (!e().marcas().length) {
        <p class="suave">Nenhuma marcação ainda: toque no rosto.</p>
      }
      <ol class="marcas">
        @for (m of e().marcas(); track m.id) {
          <li>
            <span class="num" [style.border-color]="color(m)">{{ e().numeros().get(m.id) }}</span>
            <div class="que">
              <strong>{{ nombre(m) }}</strong>
              <small>{{ zona(m) }} · {{ tipo(m) }}</small>
            </div>
            @if (unidad(m); as u) {
              <label class="cant">
                <input
                  type="number"
                  min="0"
                  [step]="paso(m)"
                  [value]="m.cantidad"
                  (change)="e().ponerCantidad(m.id, numero($event))"
                  [attr.aria-label]="'Quantidade da marcação ' + e().numeros().get(m.id)"
                />
                <span>{{ u }}{{ m.tipo === 'zona' ? '' : m.espejo ? '/lado' : '' }}</span>
              </label>
            }
            <button type="button" class="quitar" (click)="e().borrar(m.id)" [attr.aria-label]="'Tirar a marcação ' + e().numeros().get(m.id)">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </li>
        }
      </ol>
    </section>

    @if (e().totales().length) {
      <section class="bloque">
        <h4>Total</h4>
        <ul class="totales">
          @for (t of e().totales(); track t.producto.id) {
            <li>
              <i [style.background]="t.producto.color" aria-hidden="true"></i>
              <span class="tn">{{ t.producto.nombre }}</span>
              <strong>{{ t.total != null ? texto(t.total, t.producto.unidad) : t.pinchazos + (t.pinchazos === 1 ? ' marcação' : ' marcações') }}</strong>
              @if (t.envase && t.envases) {
                <span class="env">
                  {{ t.envases }} {{ plural(t.envase.nombre, t.envases) }} de
                  <input
                    type="number"
                    min="0.1"
                    [step]="t.producto.paso"
                    [value]="t.envase.cantidad"
                    (change)="e().ponerEnvase(t.producto.id, numero($event))"
                    [attr.aria-label]="'Tamanho da embalagem de ' + t.producto.nombre"
                  />
                  {{ t.producto.unidad }}
                </span>
              }
            </li>
          }
        </ul>
      </section>
    }

    <section class="bloque">
      <h4>Dados do PDF</h4>
      <div class="campos">
        <label class="campo">
          <span>Paciente</span>
          <input type="text" readonly [value]="datos().paciente" />
        </label>
        <label class="campo">
          <span>Profissional</span>
          <input type="text" autocomplete="off" [value]="datos().profesional" (input)="e().ponerDatos({ profesional: valor($event) })" />
        </label>
        <label class="campo">
          <span>Data</span>
          <input type="date" [value]="datos().fecha" (input)="e().ponerDatos({ fecha: valor($event) })" />
        </label>
        <label class="campo ancho">
          <span>Observações</span>
          <textarea rows="3" [value]="datos().notas" (input)="e().ponerDatos({ notas: valor($event) })"></textarea>
        </label>
      </div>
    </section>

    <div class="acciones">
      <button type="button" class="primario" [disabled]="generando()" (click)="pdf.emit()">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
        {{ generando() ? 'Preparando o PDF…' : 'Baixar PDF' }}
      </button>
      <button type="button" class="sec" (click)="nuevo()">Limpar as marcações</button>
    </div>
    <p class="suave aviso">
      As quantidades iniciais são só exemplos: ajuste em cada marcação. O PDF não substitui a avaliação clínica.
    </p>
  `,
})
export class PlanPanel {
  readonly e = input.required<PlanEstado>({ alias: 'estado' });
  readonly generando = input(false);
  readonly pdf = output<void>();

  protected readonly herramientas = HERRAMIENTAS;
  protected readonly opciones = PRODUCTOS.filter((x) => !x.oculto);
  protected readonly filtro = signal('');
  protected readonly grupos = computed(() => {
    const q = sinTildes(this.filtro());
    const lista = this.opciones.filter((x) => sinTildes(x.nombre).includes(q));
    return [
      { nombre: 'Procedimentos da clínica', lista: lista.filter((x) => x.servicio) },
      { nombre: 'Produtos gerais', lista: lista.filter((x) => !x.servicio) },
    ].filter((g) => g.lista.length);
  });
  protected readonly tipos: { id: MarcaPlan['tipo']; nombre: string }[] = [
    { id: 'punto', nombre: 'ponto' },
    { id: 'linea', nombre: 'linha' },
    { id: 'zona', nombre: 'região' },
  ];
  protected readonly plural = plural;
  protected readonly producto = computed(() => PRODUCTO[this.e().producto()]);
  protected readonly datos = computed(() => this.e().plan().datos);
  protected readonly herramienta = computed(() => HERRAMIENTAS.find((h) => h.id === this.e().herramienta()) ?? HERRAMIENTAS[0]);

  protected nombre(m: MarcaPlan): string {
    return PRODUCTO[m.producto]?.nombre ?? m.producto;
  }
  protected color(m: MarcaPlan): string {
    return PRODUCTO[m.producto]?.color ?? '#888';
  }
  protected unidad(m: MarcaPlan): string | null {
    return PRODUCTO[m.producto]?.unidad ?? null;
  }
  protected paso(m: MarcaPlan): number {
    return PRODUCTO[m.producto]?.paso ?? 1;
  }
  protected zona(m: MarcaPlan): string {
    return m.zona ? ZONAS[m.zona].nombre : 'Sem região';
  }
  protected tipo(m: MarcaPlan): string {
    return tipoTexto(m);
  }
  protected texto(x: number, u: string | null): string {
    return cantidadTexto(x, u);
  }
  protected numero(e: Event): number {
    return parseFloat(String((e.target as HTMLInputElement).value).replace(',', '.'));
  }
  protected valor(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }
  protected marcado(e: Event): boolean {
    return (e.target as HTMLInputElement).checked;
  }
  protected nuevo(): void {
    if (this.e().marcas().length && !confirm('Tirar todas as marcações? Dá para voltar atrás em “Desfazer”.')) return;
    this.e().nuevo();
  }
}

// La barra sobre la cara en el modo «Plan», solo en el móvil (en el escritorio el panel está al lado): las herramientas a mano sin bajar al panel,
// deshacer y el producto con el que se está marcando.
@Component({
  selector: 'app-plan-barra',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'toolbar', 'aria-label': 'Ferramentas do planejamento' },
  template: `
    @for (h of herramientas; track h.id) {
      <button
        type="button"
        [attr.aria-pressed]="e().herramienta() === h.id"
        (click)="e().herramienta.set(h.id)"
        [title]="h.nombre + ': ' + h.pista"
        [attr.aria-label]="h.nombre"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="h.icono" /></svg>
      </button>
    }
    <span class="sep" aria-hidden="true"></span>
    <button type="button" [disabled]="!e().puedeDeshacer()" (click)="e().deshacer()" title="Desfazer (Ctrl+Z)" aria-label="Desfazer">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3" /></svg>
    </button>
    <span class="prod" [title]="'Marcando com ' + producto().nombre">
      <i [style.background]="producto().color" aria-hidden="true"></i>
      <span>{{ producto().nombre }}</span>
    </span>
  `,
  styles: `
    :host {
      display: none;
      align-items: center;
      gap: 2px;
      max-width: 100%;
      padding: 4px;
      border-radius: 999px;
      background: var(--mando);
    }
    @media (max-width: 1023px) {
      :host {
        display: flex;
      }
    }
    button {
      display: grid;
      place-items: center;
      width: var(--tactil);
      height: var(--tactil);
      flex: none;
      border: 0;
      border-radius: 50%;
      background: transparent;
      color: var(--texto);
      cursor: pointer;
      transition: background-color var(--dur-2) var(--ease-out), color var(--dur-2);
    }
    button[aria-pressed='true'] {
      background: var(--texto);
      color: var(--fondo);
    }
    button:disabled {
      opacity: 0.35;
      cursor: default;
    }
    svg {
      width: 20px;
      height: 20px;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.7;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .sep {
      width: 1px;
      height: 22px;
      margin: 0 4px;
      background: color-mix(in srgb, var(--texto) 18%, transparent);
    }
    .prod {
      display: flex;
      align-items: center;
      gap: 7px;
      min-width: 0;
      padding: 0 12px 0 8px;
      font-size: 13px;
      color: var(--texto);
    }
    /* ancho fijo: si cambiara con el nombre del producto, la barra (centrada) movería los botones de sitio */
    .prod span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      width: 132px;
    }
    i {
      width: 12px;
      height: 12px;
      flex: none;
      border-radius: 50%;
      outline: 2px solid color-mix(in srgb, #fff 70%, transparent);
    }
    @media (hover: hover) {
      button:not(:disabled):not([aria-pressed='true']):hover {
        background: color-mix(in srgb, var(--texto) 10%, transparent);
      }
    }
    @media (max-width: 560px) {
      button {
        width: 42px;
      }
      .sep {
        margin: 0 1px;
      }
      .prod {
        padding: 0 11px 0 7px;
      }
      .prod span {
        display: none;
      }
    }
  `,
})
export class PlanBarra {
  readonly e = input.required<PlanEstado>({ alias: 'estado' });
  protected readonly herramientas = HERRAMIENTAS;
  protected readonly producto = computed(() => PRODUCTO[this.e().producto()]);
}
