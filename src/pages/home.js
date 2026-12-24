import '../scenes/scene.css';
import './home/hero.css';
import './home/strip.css';
import './home/paper.css';
import './home/ways.css';
import './home/loan.css';
import './home/parts.css';
import './home/cost.css';
import './home/gpu.css';
import './home/score.css';
import './home/ask.css';
import './home/tools.css';
import './home/fees.css';
import './home/contracts.css';
import './home/closing.css';
import './home/progress.css';
import { setupAsk } from './home/ask.js';
import { setupClosing } from './home/closing.js';
import { setupContracts } from './home/contracts.js';
import { setupCost } from './home/cost.js';
import { setupFees } from './home/fees.js';
import { setupGpu } from './home/gpu.js';
import { setupHero } from './home/hero.js';
import { setupLoan } from './home/loan.js';
import { setupPaper } from './home/paper.js';
import { setupProgress } from './home/progress.js';
import { setupReveals } from './home/reveal.js';
import { setupScore } from './home/score.js';
import { setupStrip } from './home/strip.js';
import { setupTools } from './home/tools.js';
import { setupWays } from './home/ways.js';

// One part that fails must not take the others with it: the text of each works without its script.
const parts = [
  setupHero,
  setupStrip,
  setupPaper,
  setupWays,
  setupLoan,
  setupCost,
  setupGpu,
  setupScore,
  setupAsk,
  setupTools,
  setupFees,
  setupContracts,
  setupClosing,
  setupProgress,
  setupReveals,
];
for (const setup of parts) {
  // A pause after each, so that a slow phone can answer a finger in between.
  await new Promise((resolve) => setTimeout(resolve));
  try {
    setup();
  } catch (error) {
    console.error('A part of the home page did not start', error);
  }
}
