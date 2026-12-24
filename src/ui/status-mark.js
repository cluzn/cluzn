import './status-mark.css';
import { h } from '../lib/dom.js';
import { icons } from './icons.js';

const STATES = {
  open: { word: 'Open', icon: icons.open },
  drawn: { word: 'Drawn', icon: icons.drawn },
  dueSoon: { word: 'Due soon', icon: icons.dueSoon },
  grace: { word: 'In grace', icon: icons.grace },
  late: { word: 'Late', icon: icons.late },
  defaulted: { word: 'Defaulted', icon: icons.defaulted },
  closed: { word: 'Closed', icon: icons.closed },
};

/** @typedef {keyof typeof STATES} LineState */

/** @param {{ state: LineState }} initial */
export function statusMark(initial) {
  const element = h('span', { class: 'status-mark' });
  /** @param {{ state: LineState }} change */
  const update = ({ state }) => {
    element.dataset.state = state;
    element.replaceChildren(STATES[state].icon(), STATES[state].word);
  };
  update(initial);
  return { element, update };
}
