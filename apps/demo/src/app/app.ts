import { Component, inject } from '@angular/core';
import { MatCardModule } from '@angular/material/card';
import { RouterModule } from '@angular/router';
import { DemoShell } from './demo-shell/demo-shell';
import { localhostUrlFor, PAGE_URL } from './page-url';

@Component({
  imports: [DemoShell, MatCardModule, RouterModule],
  selector: 'app-root',
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  /** Set where the demo is replaced by a link to itself on `localhost`. */
  protected readonly localhostUrl = localhostUrlFor(inject(PAGE_URL));
}
