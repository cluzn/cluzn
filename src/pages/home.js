import './home/hero.css';
import './home/strip.css';
import './home/paper.css';
import './home/ways.css';
import './home/loan.css';
import { setupHero } from './home/hero.js';
import { setupLoan } from './home/loan.js';
import { setupPaper } from './home/paper.js';
import { setupReveals } from './home/reveal.js';
import { setupStrip } from './home/strip.js';
import { setupWays } from './home/ways.js';

// One part that fails must not take the others with it: the text of each works without its script.
for (const setup of [setupHero, setupStrip, setupPaper, setupWays, setupLoan, setupReveals]) {
  try {
    setup();
  } catch (error) {
    console.error('A part of the home page did not start', error);
  }
}
