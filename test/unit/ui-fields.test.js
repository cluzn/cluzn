// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { amountField } from '../../src/ui/amount-field.js';
import { button } from '../../src/ui/button.js';
import { checkbox } from '../../src/ui/checkbox.js';
import { segmented } from '../../src/ui/segmented.js';
import { select } from '../../src/ui/select.js';
import { tabs } from '../../src/ui/tabs.js';

afterEach(() => document.body.replaceChildren());

/** @param {HTMLElement} element @param {string} key */
const press = (element, key) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  element.dispatchEvent(event);
  return event;
};

describe('amountField', () => {
  /** @param {Partial<import('../../src/ui/amount-field.js').AmountProps>} [props] */
  function setup(props) {
    const onChange = vi.fn();
    const amount = amountField({
      label: 'Amount',
      symbol: 'USDG',
      decimals: 6,
      balance: 50_000_000n,
      onChange,
      ...props,
    });
    document.body.append(amount.element);
    const { input, element } = amount;
    const type = (/** @type {string} */ text) => {
      input.value = text;
      input.dispatchEvent(new Event('input'));
    };
    const error = () => element.querySelector('.field-error')?.textContent;
    const max = /** @type {HTMLButtonElement} */ (element.querySelector('.amount-max'));
    return { amount, input, type, error, max, onChange };
  }

  it('reports the value in base units and never touches the text', () => {
    const { amount, input, type, error, onChange } = setup();
    for (const [text, value] of /** @type {[string, bigint | null][]} */ ([
      ['1', 1_000_000n],
      ['1.', 1_000_000n],
      ['1.50', 1_500_000n],
      ['0', null],
      ['0.', null],
      ['.', null],
      ['.5', 500_000n],
      [' 007.10 ', 7_100_000n],
      ['', null],
    ])) {
      type(text);
      expect(input.value).toBe(text);
      expect(amount.value()).toBe(value);
      expect(error()).toBe('');
    }
    amount.update({ balance: 60_000_000n });
    expect(input.value).toBe('');
    // "1" and "1." are the same amount, so that step is not reported.
    expect(onChange.mock.calls.flat()).toEqual([
      1_000_000n,
      1_500_000n,
      null,
      500_000n,
      7_100_000n,
      null,
    ]);
  });

  it.each([
    ['12a', /digits/],
    ['1,000', /digits/],
    ['-5', /above zero/],
    ['1.1234567', /at most 6 digits/],
    ['50.000001', /most you can enter is 50\./],
  ])('explains what is wrong with %j and ties it to the field', (text, message) => {
    const { amount, input, type, error } = setup();
    type(text);
    expect(error()).toMatch(message);
    expect(input.value).toBe(text);
    expect(amount.value()).toBeNull();
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const id = input.getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(id)?.textContent).toBe(error());
    type('1');
    expect(input.getAttribute('aria-invalid')).toBe('false');
    expect(input.hasAttribute('aria-describedby')).toBe(false);
  });

  it('Max writes every digit of the balance', () => {
    const { amount, input, max } = setup({ balance: 1_234_567_891n });
    max.click();
    expect(input.value).toBe('1234.567891');
    expect(amount.value()).toBe(1_234_567_891n);
    expect(document.activeElement).toBe(input);
  });

  it('checks again when the balance changes, and not at all when it is unknown', () => {
    const { amount, type, error, max } = setup();
    type('40');
    amount.update({ balance: 10_000_000n });
    expect(error()).toMatch('10.');
    expect(amount.value()).toBeNull();
    amount.update({ balance: null });
    expect(error()).toBe('');
    expect(amount.value()).toBe(40_000_000n);
    expect(max.hidden).toBe(true);
    expect(amount.element.textContent).toContain('Balance –');
  });
});

describe('tabs', () => {
  function setup() {
    const onChange = vi.fn();
    const items = ['a', 'b', 'c'].map((id) => ({
      id,
      label: id.toUpperCase(),
      content: document.createTextNode(`About ${id}`),
    }));
    const { element, update } = tabs({ label: 'Letters', items, onChange });
    document.body.append(element);
    const buttons = /** @type {HTMLElement[]} */ ([...element.querySelectorAll('[role=tab]')]);
    const open = () => element.querySelector('[role=tabpanel]:not([hidden])')?.textContent;
    return { buttons, open, onChange, update };
  }

  it('has one tab in the tab order and names each panel after its tab', () => {
    const { buttons, open } = setup();
    expect(buttons.map((tab) => tab.tabIndex)).toEqual([0, -1, -1]);
    expect(open()).toBe('About a');
    for (const tab of buttons) {
      const panel = document.getElementById(tab.getAttribute('aria-controls') ?? '');
      expect(panel?.getAttribute('aria-labelledby')).toBe(tab.id);
    }
  });

  it('moves with the arrow keys, Home and End, and wraps around', () => {
    const { buttons, open, onChange } = setup();
    buttons[0].focus();
    for (const [key, at] of /** @type {[string, number][]} */ ([
      ['ArrowRight', 1],
      ['ArrowRight', 2],
      ['ArrowRight', 0],
      ['ArrowLeft', 2],
      ['Home', 0],
      ['End', 2],
    ])) {
      const event = press(/** @type {HTMLElement} */ (document.activeElement), key);
      expect(event.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(buttons[at]);
      expect(buttons.map((tab) => tab.getAttribute('aria-selected'))).toEqual(
        buttons.map((_, i) => String(i === at)),
      );
      expect(buttons.map((tab) => tab.tabIndex)).toEqual(
        buttons.map((_, i) => (i === at ? 0 : -1)),
      );
      expect(open()).toBe(`About ${'abc'[at]}`);
    }
    expect(onChange).toHaveBeenCalledTimes(6);
  });

  it('leaves other keys to the browser', () => {
    const { buttons, onChange } = setup();
    expect(press(buttons[0], 'Tab').defaultPrevented).toBe(false);
    expect(press(buttons[0], 'x').defaultPrevented).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('segmented', () => {
  it('chooses with the arrow keys and reports each change once', () => {
    const onChange = vi.fn();
    const options = ['30', '90'].map((value) => ({ value, label: `${value} days` }));
    const { element } = segmented({ label: 'Term', value: '30', options, onChange });
    document.body.append(element);
    const radios = /** @type {HTMLElement[]} */ ([...element.querySelectorAll('[role=radio]')]);
    press(radios[0], 'ArrowRight');
    expect(document.activeElement).toBe(radios[1]);
    expect(radios.map((radio) => radio.getAttribute('aria-checked'))).toEqual(['false', 'true']);
    radios[1].click();
    expect(onChange.mock.calls).toEqual([['90']]);
  });
});

describe('button', () => {
  it('says what is happening and refuses clicks while busy', () => {
    const onClick = vi.fn();
    const { element, update } = button({ label: 'Lend USDG', busyLabels: ['Sending'], onClick });
    element.click();
    update({ busy: 'Sending' });
    element.click();
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(element.querySelector('.button-text')?.textContent).toBe('Sending');
    expect(element.getAttribute('aria-disabled')).toBe('true');
    // Still focusable, so that keyboard users do not lose their place.
    expect(element.hasAttribute('disabled')).toBe(false);
    update({ busy: null });
    element.click();
    expect(onClick).toHaveBeenCalledTimes(2);
  });
});

describe('checkbox', () => {
  it('reports what was chosen, and can be pressed on its text', () => {
    const onChange = vi.fn();
    const { element, input, update } = checkbox({ label: 'I have read this', onChange });
    document.body.append(element);
    element.click();
    expect(onChange).toHaveBeenLastCalledWith(true);
    update({ label: 'Something else' });
    expect(input.checked).toBe(true);
    update({ checked: false });
    expect(input.checked).toBe(false);
  });
});

describe('select', () => {
  const options = [
    { value: '1', label: 'Atlas' },
    { value: '2', label: 'Borealis' },
  ];
  it('has a label, keeps its choice, and replaces options only when they differ', () => {
    const onChange = vi.fn();
    const { element, input, update } = select({ label: 'Agent', value: '2', options, onChange });
    expect(element.querySelector('label')?.htmlFor).toBe(input.id);
    expect(input.value).toBe('2');
    const [first] = input.options;
    update({ options: options.map((option) => ({ ...option })) });
    expect(input.options[0]).toBe(first);
    input.value = '1';
    input.dispatchEvent(new Event('change'));
    expect(onChange).toHaveBeenCalledWith('1');
    update();
    expect(input.value).toBe('1');
  });
});
