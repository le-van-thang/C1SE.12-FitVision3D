/**
 * Animate a product thumbnail flying from the clicked Add-to-Cart control to the header Cart icon.
 */
export function triggerFlyToCartAnimation(options: {
  imageUrl?: string | null;
  sourceEl?: HTMLElement | null;
  targetSelector?: string;
}): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const targetEl = document.querySelector<HTMLElement>(
    options.targetSelector || '#fv3d-header-cart-btn'
  );
  if (!targetEl) return;

  const pulseTarget = () => {
    targetEl.animate(
      [
        { transform: 'scale(1)' },
        { transform: 'scale(1.22)' },
        { transform: 'scale(0.95)' },
        { transform: 'scale(1)' },
      ],
      { duration: 360, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
    );
  };

  const prefersReducedMotion =
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (prefersReducedMotion || !options.sourceEl) {
    pulseTarget();
    return;
  }

  const startRect = options.sourceEl.getBoundingClientRect();
  const endRect = targetEl.getBoundingClientRect();
  if (startRect.width === 0 || endRect.width === 0) {
    pulseTarget();
    return;
  }

  const startX = startRect.left + startRect.width / 2 - 22;
  const startY = startRect.top + startRect.height / 2 - 22;
  const endX = endRect.left + endRect.width / 2 - 22;
  const endY = endRect.top + endRect.height / 2 - 22;
  const dx = endX - startX;
  const dy = endY - startY;

  const flyer = document.createElement('div');
  flyer.setAttribute('aria-hidden', 'true');
  flyer.style.position = 'fixed';
  flyer.style.left = `${startX}px`;
  flyer.style.top = `${startY}px`;
  flyer.style.width = '44px';
  flyer.style.height = '44px';
  flyer.style.borderRadius = '12px';
  flyer.style.overflow = 'hidden';
  flyer.style.zIndex = '9999';
  flyer.style.pointerEvents = 'none';
  flyer.style.border = '2px solid #ffffff';
  flyer.style.boxShadow = '0 10px 25px rgba(37, 99, 235, 0.35)';
  flyer.style.backgroundColor = '#14171C';

  if (options.imageUrl) {
    const img = document.createElement('img');
    img.src = options.imageUrl;
    img.alt = '';
    img.style.width = '100%';
    img.style.height = '100%';
    img.style.objectFit = 'cover';
    flyer.appendChild(img);
  }

  document.body.appendChild(flyer);

  const arcY = Math.min(dy * 0.45 - 65, -45);
  const anim = flyer.animate(
    [
      { transform: 'translate3d(0, 0, 0) scale(0.85)', opacity: 1 },
      {
        transform: `translate3d(${dx * 0.45}px, ${arcY}px, 0) scale(1.12)`,
        opacity: 0.96,
        offset: 0.42,
      },
      { transform: `translate3d(${dx}px, ${dy}px, 0) scale(0.28)`, opacity: 0.25 },
    ],
    {
      duration: 560,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      fill: 'forwards',
    }
  );

  anim.onfinish = () => {
    flyer.remove();
    pulseTarget();
  };
  anim.oncancel = () => {
    flyer.remove();
  };
}
