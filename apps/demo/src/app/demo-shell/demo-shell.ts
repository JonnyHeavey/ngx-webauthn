import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatTabsModule } from '@angular/material/tabs';
import { AuthenticatePanel } from '../authenticate-panel/authenticate-panel';
import { DirectOptions } from '../direct-options/direct-options';
import { ModeSwitch } from '../mode-switch/mode-switch';
import { RegisterPanel } from '../register-panel/register-panel';
import { DemoStore } from '../state/demo.store';
import { SupportPanel } from '../support-panel/support-panel';

@Component({
  selector: 'app-demo-shell',
  imports: [
    AuthenticatePanel,
    DirectOptions,
    MatButtonModule,
    MatCardModule,
    MatIconModule,
    MatTabsModule,
    ModeSwitch,
    RegisterPanel,
    SupportPanel,
  ],
  templateUrl: './demo-shell.html',
  styleUrl: './demo-shell.scss',
})
export class DemoShell {
  protected readonly store = inject(DemoStore);
}
