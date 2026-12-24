/**
 * Runs `enter` when a part of the page comes near, and `leave` when it is far away again.
 *
 * @param {Element} element
 * @param {{ enter: () => void, leave?: () => void, margin?: string }} options
 */
export function whenNear(element, { enter, leave, margin = '60%' }) {
  const observer = new IntersectionObserver(
    ([entry]) => {
      if (!entry.isIntersecting) {
        leave?.();
        return;
      }
      enter();
      if (!leave) observer.disconnect();
    },
    { rootMargin: `${margin} 0px` },
  );
  observer.observe(element);
}
