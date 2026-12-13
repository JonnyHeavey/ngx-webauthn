import { Component, inject } from '@angular/core';
import { MatCardModule } from '@angular/material/card';
import { MatChipsModule } from '@angular/material/chips';
import { MatIconModule } from '@angular/material/icon';
import { DemoStore } from '../state/demo.store';

@Component({
  selector: 'app-support-panel',
  imports: [MatCardModule, MatChipsModule, MatIconModule],
  templateUrl: './support-panel.html',
  styleUrl: './support-panel.scss',
})
export class SupportPanel {
  protected readonly store = inject(DemoStore);
}
