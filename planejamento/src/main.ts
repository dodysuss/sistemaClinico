import { provideHttpClient } from '@angular/common/http';
import { provideBrowserGlobalErrorListeners } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { App } from './app/app';
import { ENTORNO } from './app/figuras/estetica/entorno';
import { entornoDaFicha, lerPonte } from './app/ponte';

const ponte = lerPonte();
if (ponte) {
  document.documentElement.dataset['mode'] = ponte.tema;
  bootstrapApplication(App, {
    providers: [provideBrowserGlobalErrorListeners(), provideHttpClient(), { provide: ENTORNO, useValue: entornoDaFicha(ponte) }],
  }).catch((err) => console.error(err));
} else {
  document.body.textContent = 'Abra o planejamento pela ficha do paciente.';
}
