import { ChangeDetectionStrategy, Component } from '@angular/core';
import { Estetica } from './figuras/estetica/estetica';

@Component({
  selector: 'app-root',
  imports: [Estetica],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '<app-estetica aparte />',
})
export class App {}
