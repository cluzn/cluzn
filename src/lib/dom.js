// The only way this site builds elements. Text always becomes a text node, never markup.

/** @typedef {Node | string | number | bigint | boolean | null | undefined} Leaf */
/** @typedef {Leaf | (Leaf | Leaf[])[]} Child */

const URL_ATTRIBUTES = new Set(['href', 'src', 'action', 'formaction', 'poster', 'xlink:href']);
const UNSAFE_PROTOCOLS = new Set(['javascript:', 'vbscript:', 'data:']);

// These would turn a string into markup or code, which is what this module exists to prevent.
const FORBIDDEN_TAGS = new Set(['script', 'base', 'object', 'embed']);
const FORBIDDEN_PROPS = new Set(['innerhtml', 'outerhtml', 'srcdoc']);

// Attributes only set the first value of these. The property is what the visitor sees.
const LIVE_PROPERTIES = new Set(['value', 'checked', 'selected', 'indeterminate', 'muted']);

/** @param {string} value */
function isSafeUrl(value) {
  try {
    // The URL parser removes the hidden tabs and spaces that a pattern on the text would miss.
    return !UNSAFE_PROTOCOLS.has(new URL(value, 'https://relative.invalid').protocol);
  } catch {
    return false;
  }
}

/** @param {HTMLElement | SVGElement} element @param {Record<string, string | number | null | undefined>} styles */
function applyStyles(element, styles) {
  if (typeof styles !== 'object') throw new TypeError('style must be an object');
  for (const [name, value] of Object.entries(styles)) {
    if (value === null || value === undefined) continue;
    const property = name.startsWith('--')
      ? name
      : name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
    element.style.setProperty(property, String(value));
  }
}

/** @param {HTMLElement | SVGElement} element @param {string} name @param {any} value */
function applyProp(element, name, value) {
  const lower = name.toLowerCase();
  if (FORBIDDEN_PROPS.has(lower)) throw new TypeError(`${name} is not allowed in h()`);

  if (lower.startsWith('on')) {
    if (typeof value === 'function') element.addEventListener(lower.slice(2), value);
    else if (value) throw new TypeError(`${name} must be a function`);
    return;
  }
  if (value === null || value === undefined) return;
  if (lower === 'class') {
    const names = Array.isArray(value) ? value.filter(Boolean).join(' ') : value;
    if (names) element.setAttribute('class', String(names));
    return;
  }
  if (lower === 'style') {
    applyStyles(element, value);
    return;
  }
  // aria-expanded="false" and data-open="false" mean something, unlike disabled="false".
  if (lower.startsWith('aria-') || lower.startsWith('data-')) {
    element.setAttribute(lower, String(value));
    return;
  }
  if (value === false) return;
  // A bad link in someone's profile should lose the link, not break the page that lists it.
  if (URL_ATTRIBUTES.has(lower) && !isSafeUrl(String(value))) return;
  element.setAttribute(name, value === true ? '' : String(value));
}

/** @param {Element} parent @param {Child | Child[]} child */
function append(parent, child) {
  if (Array.isArray(child)) for (const item of child) append(parent, item);
  else if (child === null || child === undefined || typeof child === 'boolean') return;
  else parent.append(child instanceof Node ? child : document.createTextNode(String(child)));
}

/** @param {string} tag */
function assertAllowed(tag) {
  if (FORBIDDEN_TAGS.has(tag.toLowerCase())) throw new TypeError(`<${tag}> is not built here`);
}

/**
 * @template {HTMLElement | SVGElement} T
 * @param {T} element
 * @param {Record<string, any> | null | undefined} props
 * @param {Child[]} children
 * @returns {T}
 */
function fill(element, props, children) {
  const entries = Object.entries(props ?? {});
  for (const [name, value] of entries) {
    if (!LIVE_PROPERTIES.has(name)) applyProp(element, name, value);
  }
  append(element, children);
  // After the children, because a <select> can only take a value it already has an option for.
  for (const [name, value] of entries) {
    if (LIVE_PROPERTIES.has(name) && value !== null && value !== undefined) {
      Object.assign(element, { [name]: value });
    }
  }
  return element;
}

/**
 * Builds an element. Props that start with "on" become listeners, `class` takes a string or a list,
 * `style` takes an object. Null, undefined and booleans are skipped as children.
 *
 * @param {string} tag
 * @param {Record<string, any> | null} [props]
 * @param {...Child} children
 * @returns {HTMLElement}
 */
export function h(tag, props, ...children) {
  assertAllowed(tag);
  return fill(document.createElement(tag), props, children);
}

/**
 * The same for drawings, which need the SVG namespace to show up at all.
 *
 * @param {string} tag
 * @param {Record<string, any> | null} [props]
 * @param {...Child} children
 * @returns {SVGElement}
 */
export function svg(tag, props, ...children) {
  assertAllowed(tag);
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  return fill(/** @type {SVGElement} */ (element), props, children);
}

/**
 * @param {string} selector
 * @param {ParentNode} [root]
 * @returns {HTMLElement | null}
 */
export const $ = (selector, root = document) => root.querySelector(selector);

/**
 * @param {string} selector
 * @param {ParentNode} [root]
 * @returns {HTMLElement[]}
 */
export const $$ = (selector, root = document) => [
  .../** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll(selector)),
];

/**
 * Replaces everything inside `element` with `node`.
 *
 * @template {Node} T
 * @param {Element} element
 * @param {T} node
 * @returns {T}
 */
export function mount(element, node) {
  element.replaceChildren(node);
  return node;
}

/**
 * @param {EventTarget} element
 * @param {string} type
 * @param {(event: any) => void} fn
 * @param {AddEventListenerOptions} [options]
 * @returns {() => void} call it to stop listening
 */
export function on(element, type, fn, options) {
  element.addEventListener(type, fn, options);
  return () => element.removeEventListener(type, fn, options);
}
