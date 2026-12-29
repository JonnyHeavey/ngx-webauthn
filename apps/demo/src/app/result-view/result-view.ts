import { JsonPipe } from '@angular/common';
import { Component, input } from '@angular/core';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatIconModule } from '@angular/material/icon';

@Component({
  selector: 'app-result-view',
  imports: [JsonPipe, MatExpansionModule, MatIconModule],
  templateUrl: './result-view.html',
  styleUrl: './result-view.scss',
})
export class ResultView {
  /** The object to show as JSON. */
  readonly value = input.required<unknown>();
  /** The heading above the JSON. */
  readonly title = input.required<string>();
}
