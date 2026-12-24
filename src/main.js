// Runs on every page.
import './ui/button.css';
import './shell/service.css';
import { $$ } from './lib/dom.js';
import { checkApi } from './shell/api-status.js';
import { engraving } from './shell/engraving.js';
import { setupHeader } from './shell/header.js';

setupHeader();
for (const place of $$('[data-petals]')) {
  place.replaceChildren(engraving(Number(place.dataset.petals)));
}

const words = $$('[data-api-status]');
if (words.length > 0) {
  checkApi().then((word) => {
    for (const element of words) {
      element.textContent = word;
      element.dataset.word = word;
      element.classList.add('service');
    }
  });
}
