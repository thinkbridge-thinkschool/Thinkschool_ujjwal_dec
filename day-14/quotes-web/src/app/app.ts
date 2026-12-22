import { Component } from '@angular/core';

import { QuoteListComponent } from './quotes/quote-list.component';

@Component({
  selector: 'app-root',
  imports: [QuoteListComponent],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {}
