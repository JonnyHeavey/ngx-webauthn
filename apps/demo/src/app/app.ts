import { Component } from '@angular/core';
import { RouterModule } from '@angular/router';
import { DemoShell } from './demo-shell/demo-shell';

@Component({
  imports: [DemoShell, RouterModule],
  selector: 'app-root',
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  protected title = 'WebAuthn Demo';
}
