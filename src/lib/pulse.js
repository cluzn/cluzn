// Good news for whoever wants to show it: a transaction of this visitor was confirmed, or a new event
// arrived in the live strip. The agents in the hero answer with a flash.

const news = new EventTarget();

export const pulse = () => news.dispatchEvent(new Event('pulse'));

/** @param {() => void} listener */
export const onPulse = (listener) => news.addEventListener('pulse', listener);
