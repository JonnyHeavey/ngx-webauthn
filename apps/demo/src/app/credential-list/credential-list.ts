import { Component, inject, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatChipsModule } from '@angular/material/chips';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { DemoStore } from '../state/demo.store';

@Component({
  selector: 'app-credential-list',
  imports: [
    MatButtonModule,
    MatCardModule,
    MatChipsModule,
    MatIconModule,
    MatProgressSpinnerModule,
  ],
  templateUrl: './credential-list.html',
  styleUrl: './credential-list.scss',
})
export class CredentialList {
  protected readonly store = inject(DemoStore);

  /** The credential id the user chose to sign in with. */
  readonly authenticate = output<string>();
}
