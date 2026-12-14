import {
  playCartLandSound,
  playHandGrabSound,
  playRocketBoostSound,
  playRocketIgniteSound,
} from './cartSoundFx';

const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

/**
 * Top-down Spider-style 3D Mesh Hand (wrist at TOP, fingers pointing DOWN grabbing the top edge of the card).
 */
function createTopDownBackHandSvg(uid: string): {
  svg: SVGSVGElement;
  openFingers: SVGGElement;
} {
  const svg = createSvgEl('svg', {
    width: 112,
    height: 112,
    viewBox: '0 0 112 112',
    'aria-hidden': 'true',
  });
  svg.style.position = 'absolute';
  svg.style.left = '-24px';
  svg.style.top = '-44px';
  svg.style.width = '112px';
  svg.style.height = '112px';
  svg.style.pointerEvents = 'none';
  svg.style.overflow = 'visible';

  const defs = createSvgEl('defs', {});
  const gloveGrad = createSvgEl('linearGradient', {
    id: `${uid}-sp-b`,
    x1: '0%',
    y1: '0%',
    x2: '100%',
    y2: '100%',
  });
  gloveGrad.appendChild(createSvgEl('stop', { offset: '0%', 'stop-color': '#FFFFFF' }));
  gloveGrad.appendChild(createSvgEl('stop', { offset: '60%', 'stop-color': '#EFF6FF' }));
  gloveGrad.appendChild(createSvgEl('stop', { offset: '100%', 'stop-color': '#DBEAFE' }));

  const cuffGrad = createSvgEl('linearGradient', {
    id: `${uid}-sp-cuff`,
    x1: '0%',
    y1: '0%',
    x2: '100%',
    y2: '0%',
  });
  cuffGrad.appendChild(createSvgEl('stop', { offset: '0%', 'stop-color': '#0F172A' }));
  cuffGrad.appendChild(createSvgEl('stop', { offset: '50%', 'stop-color': '#1D4ED8' }));
  cuffGrad.appendChild(createSvgEl('stop', { offset: '100%', 'stop-color': '#0F172A' }));

  const shadow = createSvgEl('filter', {
    id: `${uid}-sp-sh`,
    x: '-30%',
    y: '-30%',
    width: '160%',
    height: '160%',
  });
  shadow.appendChild(
    createSvgEl('feDropShadow', {
      dx: 0,
      dy: 6,
      stdDeviation: 5,
      'flood-color': '#1E3A8A',
      'flood-opacity': '0.26',
    })
  );

  defs.appendChild(gloveGrad);
  defs.appendChild(cuffGrad);
  defs.appendChild(shadow);
  svg.appendChild(defs);

  const root = createSvgEl('g', { filter: `url(#${uid}-sp-sh)` });

  // Sleek tech-atelier wrist band at TOP
  root.appendChild(
    createSvgEl('rect', {
      x: 41,
      y: 12,
      width: 30,
      height: 11,
      rx: 5,
      fill: `url(#${uid}-sp-cuff)`,
      stroke: '#60A5FA',
      'stroke-width': 1.2,
    })
  );
  root.appendChild(
    createSvgEl('circle', {
      cx: 56,
      cy: 17.5,
      r: 2.6,
      fill: '#38BDF8',
      stroke: '#FFFFFF',
      'stroke-width': 0.9,
    })
  );

  // Dorsal back of top-down hand
  root.appendChild(
    createSvgEl('path', {
      d: 'M 41 22 C 35 28, 33 41, 36 53 C 42 60, 70 60, 76 53 C 79 41, 77 28, 71 22 Z',
      fill: `url(#${uid}-sp-b)`,
      stroke: '#3B82F6',
      'stroke-width': 1.4,
      'stroke-linejoin': 'round',
    })
  );

  // Subtle Spider-Web / 3D FitVision Mesh lines on back of hand
  const meshLines = [
    'M 56 24 L 56 54',
    'M 46 25 L 41 53',
    'M 66 25 L 71 53',
    'M 37 36 Q 56 41 75 36',
    'M 36 46 Q 56 51 76 46',
  ];
  for (const d of meshLines) {
    root.appendChild(
      createSvgEl('path', {
        d,
        fill: 'none',
        stroke: 'rgba(37, 99, 235, 0.34)',
        'stroke-width': 1,
        'stroke-linecap': 'round',
      })
    );
  }

  // Open reaching fingers pointing DOWNWARD
  const openFingers = createSvgEl('g', { opacity: '1' });
  const downFingers = [
    'M 37 44 C 26 49, 22 59, 26 64 C 30 67, 36 60, 40 53 Z',
    'M 38 52 C 35 66, 37 78, 42 79 C 47 79, 48 67, 48 54 Z',
    'M 50 54 C 49 69, 51 83, 56 83 C 61 83, 62 69, 61 54 Z',
    'M 62 54 C 63 68, 66 80, 71 79 C 76 78, 74 65, 71 52 Z',
    'M 72 50 C 76 62, 81 71, 85 69 C 89 67, 84 55, 78 46 Z',
  ];
  for (const d of downFingers) {
    openFingers.appendChild(
      createSvgEl('path', {
        d,
        fill: `url(#${uid}-sp-b)`,
        stroke: '#3B82F6',
        'stroke-width': 1.35,
        'stroke-linejoin': 'round',
      })
    );
  }
  root.appendChild(openFingers);

  svg.appendChild(root);
  return { svg, openFingers };
}

/**
 * Front-Layer Top-Down Clawing Fingers (wraps IN FRONT OF the top edge of the product card).
 */
function createTopDownFrontClawSvg(uid: string): SVGSVGElement {
  const svg = createSvgEl('svg', {
    width: 112,
    height: 112,
    viewBox: '0 0 112 112',
    'aria-hidden': 'true',
  });
  svg.style.position = 'absolute';
  svg.style.left = '-24px';
  svg.style.top = '-44px';
  svg.style.width = '112px';
  svg.style.height = '112px';
  svg.style.pointerEvents = 'none';
  svg.style.overflow = 'visible';
  svg.style.opacity = '0';

  const defs = createSvgEl('defs', {});
  const grad = createSvgEl('linearGradient', {
    id: `${uid}-sp-f`,
    x1: '0%',
    y1: '0%',
    x2: '0%',
    y2: '100%',
  });
  grad.appendChild(createSvgEl('stop', { offset: '0%', 'stop-color': '#FFFFFF' }));
  grad.appendChild(createSvgEl('stop', { offset: '70%', 'stop-color': '#EFF6FF' }));
  grad.appendChild(createSvgEl('stop', { offset: '100%', 'stop-color': '#BFDBFE' }));

  const shadow = createSvgEl('filter', {
    id: `${uid}-sp-shf`,
    x: '-30%',
    y: '-30%',
    width: '160%',
    height: '160%',
  });
  shadow.appendChild(
    createSvgEl('feDropShadow', {
      dx: 0,
      dy: 3,
      stdDeviation: 2.5,
      'flood-color': '#0F172A',
      'flood-opacity': '0.3',
    })
  );

  defs.appendChild(grad);
  defs.appendChild(shadow);
  svg.appendChild(defs);

  const g = createSvgEl('g', { filter: `url(#${uid}-sp-shf)` });
  const frontFingers = [
    'M 28 48 C 21 53, 21 63, 28 65 C 34 66, 38 60, 36 53 Z',
    'M 37 47 C 35 58, 37 67, 42 67 C 46 67, 47 58, 46 47 Z',
    'M 50 46 C 49 59, 51 69, 56 69 C 61 69, 62 59, 61 46 Z',
    'M 64 47 C 64 58, 66 67, 71 67 C 75 67, 76 58, 73 47 Z',
    'M 76 49 C 78 57, 81 64, 85 63 C 89 61, 86 53, 81 47 Z',
  ];
  for (const d of frontFingers) {
    g.appendChild(
      createSvgEl('path', {
        d,
        fill: `url(#${uid}-sp-f)`,
        stroke: '#2563EB',
        'stroke-width': 1.35,
        'stroke-linejoin': 'round',
      })
    );
  }
  for (const [cx, cy] of [
    [28, 61],
    [42, 63],
    [56, 65],
    [71, 63],
  ]) {
    g.appendChild(
      createSvgEl('circle', {
        cx,
        cy,
        r: 2,
        fill: '#60A5FA',
        opacity: '0.85',
      })
    );
  }
  svg.appendChild(g);
  return svg;
}

/**
 * Multi-layer Rocket Thruster Flame SVG attached under the bottom of the product card!
 * Flickers smoothly during pre-ignition hover, then erupts into a full booster plume on liftoff.
 */
function createRocketFlameSvg(uid: string): {
  svg: SVGSVGElement;
  outerFlame: SVGPathElement;
  midFlame: SVGPathElement;
  coreFlame: SVGPathElement;
} {
  const svg = createSvgEl('svg', {
    width: 64,
    height: 92,
    viewBox: '0 0 64 92',
    'aria-hidden': 'true',
  });
  svg.style.position = 'absolute';
  svg.style.left = '0px';
  svg.style.top = '66px';
  svg.style.width = '64px';
  svg.style.height = '92px';
  svg.style.pointerEvents = 'none';
  svg.style.overflow = 'visible';
  svg.style.transformOrigin = '50% 4px';
  svg.style.opacity = '0';

  const defs = createSvgEl('defs', {});
  const outerGrad = createSvgEl('linearGradient', {
    id: `${uid}-fl-out`,
    x1: '0%',
    y1: '0%',
    x2: '0%',
    y2: '100%',
  });
  outerGrad.appendChild(createSvgEl('stop', { offset: '0%', 'stop-color': '#F97316', 'stop-opacity': '0.95' }));
  outerGrad.appendChild(createSvgEl('stop', { offset: '55%', 'stop-color': '#EF4444', 'stop-opacity': '0.82' }));
  outerGrad.appendChild(createSvgEl('stop', { offset: '100%', 'stop-color': '#F97316', 'stop-opacity': '0' }));

  const midGrad = createSvgEl('linearGradient', {
    id: `${uid}-fl-mid`,
    x1: '0%',
    y1: '0%',
    x2: '0%',
    y2: '100%',
  });
  midGrad.appendChild(createSvgEl('stop', { offset: '0%', 'stop-color': '#FEF08A', 'stop-opacity': '1' }));
  midGrad.appendChild(createSvgEl('stop', { offset: '65%', 'stop-color': '#FACC15', 'stop-opacity': '0.9' }));
  midGrad.appendChild(createSvgEl('stop', { offset: '100%', 'stop-color': '#F97316', 'stop-opacity': '0' }));

  const coreGrad = createSvgEl('linearGradient', {
    id: `${uid}-fl-core`,
    x1: '0%',
    y1: '0%',
    x2: '0%',
    y2: '100%',
  });
  coreGrad.appendChild(createSvgEl('stop', { offset: '0%', 'stop-color': '#FFFFFF', 'stop-opacity': '1' }));
  coreGrad.appendChild(createSvgEl('stop', { offset: '55%', 'stop-color': '#7DD3FC', 'stop-opacity': '0.95' }));
  coreGrad.appendChild(createSvgEl('stop', { offset: '100%', 'stop-color': '#38BDF8', 'stop-opacity': '0' }));

  const glow = createSvgEl('filter', {
    id: `${uid}-fl-glow`,
    x: '-40%',
    y: '-20%',
    width: '180%',
    height: '160%',
  });
  glow.appendChild(
    createSvgEl('feGaussianBlur', { stdDeviation: '2.2', result: 'blur' })
  );
  const merge = createSvgEl('feMerge', {});
  merge.appendChild(createSvgEl('feMergeNode', { in: 'blur' }));
  merge.appendChild(createSvgEl('feMergeNode', { in: 'SourceGraphic' }));
  glow.appendChild(merge);

  defs.appendChild(outerGrad);
  defs.appendChild(midGrad);
  defs.appendChild(coreGrad);
  defs.appendChild(glow);
  svg.appendChild(defs);

  // Sleek mini thruster nozzle rim right below card bottom
  svg.appendChild(
    createSvgEl('path', {
      d: 'M 22 2 L 42 2 L 46 9 L 18 9 Z',
      fill: '#1E293B',
      stroke: '#60A5FA',
      'stroke-width': 1.1,
    })
  );

  const g = createSvgEl('g', { filter: `url(#${uid}-fl-glow)` });
  const outerFlame = createSvgEl('path', {
    d: 'M 19 8 C 14 34, 24 64, 32 84 C 40 64, 50 34, 45 8 Z',
    fill: `url(#${uid}-fl-out)`,
  });
  const midFlame = createSvgEl('path', {
    d: 'M 23 8 C 20 28, 27 50, 32 64 C 37 50, 44 28, 41 8 Z',
    fill: `url(#${uid}-fl-mid)`,
  });
  const coreFlame = createSvgEl('path', {
    d: 'M 27 8 C 26 20, 29 33, 32 42 C 35 33, 38 20, 37 8 Z',
    fill: `url(#${uid}-fl-core)`,
  });

  g.appendChild(outerFlame);
  g.appendChild(midFlame);
  g.appendChild(coreFlame);
  svg.appendChild(g);
  return { svg, outerFlame, midFlame, coreFlame };
}

/**
 * Emit a soft billowing white rocket exhaust smoke puff.
 */
function spawnSmokePuff(x: number, y: number, driftX: number, driftY: number, big = false): void {
  const size = big ? 16 + Math.random() * 10 : 9 + Math.random() * 7;
  const puff = document.createElement('div');
  puff.setAttribute('aria-hidden', 'true');
  puff.style.position = 'fixed';
  puff.style.left = `${x - size / 2}px`;
  puff.style.top = `${y - size / 2}px`;
  puff.style.width = `${size}px`;
  puff.style.height = `${size}px`;
  puff.style.borderRadius = '9999px';
  puff.style.background =
    'radial-gradient(circle, rgba(255,255,255,0.92) 0%, rgba(226,232,240,0.65) 55%, rgba(148,163,184,0) 100%)';
  puff.style.filter = 'blur(1.5px)';
  puff.style.pointerEvents = 'none';
  puff.style.zIndex = '9996';
  document.body.appendChild(puff);

  const tx = driftX + (Math.random() - 0.5) * 28;
  const ty = driftY + (Math.random() - 0.5) * 20;
  const anim = puff.animate(
    [
      { transform: 'translate3d(0, 0, 0) scale(0.55)', opacity: big ? 0.85 : 0.7 },
      { transform: `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) scale(2.1)`, opacity: 0 },
    ],
    { duration: big ? 520 : 400, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'forwards' }
  );
  anim.onfinish = () => puff.remove();
  anim.oncancel = () => puff.remove();
}

/**
 * Emit glowing orange / gold / cyan thruster sparks shooting out of the rocket exhaust.
 */
function spawnRocketEmber(x: number, y: number, vx: number, vy: number): void {
  const palette = ['#F97316', '#FACC15', '#FFFFFF', '#38BDF8', '#FB923C'];
  const color = palette[Math.floor(Math.random() * palette.length)];
  const size = 4.5 + Math.random() * 4;
  const el = document.createElement('div');
  el.setAttribute('aria-hidden', 'true');
  el.style.position = 'fixed';
  el.style.left = `${x - size / 2}px`;
  el.style.top = `${y - size / 2}px`;
  el.style.width = `${size}px`;
  el.style.height = `${size}px`;
  el.style.borderRadius = '9999px';
  el.style.background = color;
  el.style.boxShadow = `0 0 10px ${color}`;
  el.style.pointerEvents = 'none';
  el.style.zIndex = '9997';
  document.body.appendChild(el);

  const tx = -vx * 0.28 + (Math.random() - 0.5) * 34;
  const ty = -vy * 0.28 + 18 + Math.random() * 24;
  const anim = el.animate(
    [
      { transform: 'translate3d(0, 0, 0) scale(1.15)', opacity: 1 },
      { transform: `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) scale(0.1)`, opacity: 0 },
    ],
    { duration: 360 + Math.random() * 140, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'forwards' }
  );
  anim.onfinish = () => el.remove();
  anim.oncancel = () => el.remove();
}

/**
 * Expanding shockwave ring (used for initial grab & rocket liftoff blast).
 */
function spawnShockwaveRing(cx: number, cy: number, color: string, maxScale = 1.9): void {
  const ring = document.createElement('div');
  ring.setAttribute('aria-hidden', 'true');
  ring.style.position = 'fixed';
  ring.style.left = `${cx - 28}px`;
  ring.style.top = `${cy - 28}px`;
  ring.style.width = '56px';
  ring.style.height = '56px';
  ring.style.borderRadius = '9999px';
  ring.style.border = `2.5px solid ${color}`;
  ring.style.boxShadow = `0 0 18px ${color}`;
  ring.style.pointerEvents = 'none';
  ring.style.zIndex = '9997';
  document.body.appendChild(ring);

  const anim = ring.animate(
    [
      { transform: 'scale(0.35)', opacity: 0.95 },
      { transform: `scale(${maxScale})`, opacity: 0 },
    ],
    { duration: 400, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'forwards' }
  );
  anim.onfinish = () => ring.remove();
  anim.oncancel = () => ring.remove();
}

/**
 * Celebratory impact burst + 10 sparkles around the Cart icon on landing.
 */
function spawnCartImpactBurst(cx: number, cy: number): void {
  spawnShockwaveRing(cx, cy, '#60A5FA', 1.85);

  const colors = ['#FFFFFF', '#FACC15', '#38BDF8', '#F97316', '#60A5FA', '#FFFFFF', '#FDE047', '#3B82F6', '#FB923C', '#93C5FD'];
  for (let i = 0; i < colors.length; i++) {
    const angle = (i * Math.PI * 2) / colors.length;
    const dist = 24 + (i % 2) * 16;
    const dot = document.createElement('div');
    dot.setAttribute('aria-hidden', 'true');
    dot.style.position = 'fixed';
    dot.style.left = `${cx - 3.5}px`;
    dot.style.top = `${cy - 3.5}px`;
    dot.style.width = i % 2 === 0 ? '7px' : '5px';
    dot.style.height = i % 2 === 0 ? '7px' : '5px';
    dot.style.borderRadius = '9999px';
    dot.style.background = colors[i];
    dot.style.boxShadow = `0 0 10px ${colors[i]}`;
    dot.style.pointerEvents = 'none';
    dot.style.zIndex = '10002';
    document.body.appendChild(dot);

    const tx = Math.cos(angle) * dist;
    const ty = Math.sin(angle) * dist;
    const anim = dot.animate(
      [
        { transform: 'translate3d(0, 0, 0) scale(1.3)', opacity: 1 },
        { transform: `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) scale(0.1)`, opacity: 0 },
      ],
      { duration: 460, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'forwards' }
    );
    anim.onfinish = () => dot.remove();
    anim.oncancel = () => dot.remove();
  }
}

/**
 * 4-Phase Top-Down Spider Hand + Slow Rocket Ignition -> Booster Blast-Off Animation (~1.6s):
 * 1. Top-down Spider hand swoops onto "+ Giỏ" & claws the product card.
 * 2. Slowly hovers upward (~38px) with engine rumble, flickering pilot flame & smoke puffs (charging up!).
 * 3. "PHỤT!" — Booster shockwave erupts, multi-layer rocket flame roars with smoke & fiery embers, launching straight into Cart!
 * 4. Drops into Cart with celebratory burst & Pop-Chime SFX.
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
        { transform: 'scale(1) rotate(0deg)' },
        { transform: 'scale(1.32) rotate(-8deg)' },
        { transform: 'scale(0.88) rotate(5deg)' },
        { transform: 'scale(1.1) rotate(-2deg)' },
        { transform: 'scale(1) rotate(0deg)' },
      ],
      { duration: 500, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
    );
  };

  const prefersReducedMotion =
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (prefersReducedMotion || !options.sourceEl) {
    pulseTarget();
    return;
  }

  const btnRect = options.sourceEl.getBoundingClientRect();
  const endRect = targetEl.getBoundingClientRect();
  if ((btnRect.width === 0 && btnRect.height === 0) || endRect.width === 0) {
    pulseTarget();
    return;
  }

  const startX = btnRect.left + btnRect.width / 2;
  const startY = btnRect.top + btnRect.height / 2;
  const endX = endRect.left + endRect.width / 2;
  const endY = endRect.top + endRect.height / 2;

  const uid = `fv-rkt-${Math.random().toString(36).slice(2, 8)}`;

  // ── LAYER 0 (z-index 9995): Short glowing exhaust plasma ribbon behind rocket during boost ──
  const trailSvg = createSvgEl('svg', {
    width: window.innerWidth,
    height: window.innerHeight,
    viewBox: `0 0 ${window.innerWidth} ${window.innerHeight}`,
    'aria-hidden': 'true',
  });
  trailSvg.style.position = 'fixed';
  trailSvg.style.inset = '0';
  trailSvg.style.width = '100vw';
  trailSvg.style.height = '100vh';
  trailSvg.style.pointerEvents = 'none';
  trailSvg.style.zIndex = '9995';
  trailSvg.style.overflow = 'visible';

  const trailDefs = createSvgEl('defs', {});
  const ribbonGrad = createSvgEl('linearGradient', {
    id: `${uid}-ribbon`,
    gradientUnits: 'userSpaceOnUse',
    x1: startX,
    y1: startY,
    x2: endX,
    y2: endY,
  });
  ribbonGrad.appendChild(createSvgEl('stop', { offset: '0%', 'stop-color': '#F97316', 'stop-opacity': '0' }));
  ribbonGrad.appendChild(createSvgEl('stop', { offset: '55%', 'stop-color': '#FACC15', 'stop-opacity': '0.65' }));
  ribbonGrad.appendChild(createSvgEl('stop', { offset: '100%', 'stop-color': '#FFFFFF', 'stop-opacity': '0.95' }));
  trailDefs.appendChild(ribbonGrad);
  trailSvg.appendChild(trailDefs);

  const ribbonGlow = createSvgEl('path', {
    fill: 'none',
    stroke: `url(#${uid}-ribbon)`,
    'stroke-width': 14,
    'stroke-linecap': 'round',
    opacity: '0',
  });
  const ribbonCore = createSvgEl('path', {
    fill: 'none',
    stroke: '#FEF9C3',
    'stroke-width': 3.5,
    'stroke-linecap': 'round',
    opacity: '0',
  });
  trailSvg.appendChild(ribbonGlow);
  trailSvg.appendChild(ribbonCore);
  document.body.appendChild(trailSvg);

  // ── CARRIER (z-index 9999): Top-Down Spider Hand + Product Card + Rocket Booster Flame ──
  const CARD_SIZE = 64;
  const carrier = document.createElement('div');
  carrier.setAttribute('aria-hidden', 'true');
  carrier.style.position = 'fixed';
  carrier.style.left = `${startX - CARD_SIZE / 2}px`;
  carrier.style.top = `${startY - CARD_SIZE / 2}px`;
  carrier.style.width = `${CARD_SIZE}px`;
  carrier.style.height = `${CARD_SIZE}px`;
  carrier.style.zIndex = '9999';
  carrier.style.pointerEvents = 'none';
  carrier.style.willChange = 'transform, opacity';

  // Rocket thruster flame underneath card
  const flame = createRocketFlameSvg(uid);
  carrier.appendChild(flame.svg);

  // Back top-down Spider hand
  const backHand = createTopDownBackHandSvg(uid);
  carrier.appendChild(backHand.svg);

  // Product thumbnail card
  const card = document.createElement('div');
  card.style.position = 'absolute';
  card.style.inset = '0';
  card.style.top = '10px';
  card.style.borderRadius = '15px';
  card.style.overflow = 'hidden';
  card.style.border = '2.5px solid #FFFFFF';
  card.style.boxShadow =
    '0 16px 32px rgba(15, 23, 42, 0.3), 0 0 0 1.5px rgba(59, 130, 246, 0.45)';
  card.style.backgroundColor = '#14171C';
  card.style.transformOrigin = '50% 8%';
  card.style.willChange = 'transform';

  if (options.imageUrl) {
    const img = document.createElement('img');
    img.src = options.imageUrl;
    img.alt = '';
    img.style.width = '100%';
    img.style.height = '100%';
    img.style.objectFit = 'cover';
    card.appendChild(img);
  }
  carrier.appendChild(card);

  // Front top-down gripping claws wrapping OVER top edge of card
  const frontClawSvg = createTopDownFrontClawSvg(uid);
  carrier.appendChild(frontClawSvg);

  document.body.appendChild(carrier);

  // Fire Phase 1 SFX & grab ring
  playHandGrabSound();
  spawnShockwaveRing(startX, startY, '#3B82F6', 1.6);

  // 4-Phase Timing (slower & dramatic rocket launch!)
  const GRAB_MS = 340; // 0 -> 340ms: hand swoops down & grips card
  const HOVER_IGNITE_MS = 420; // 340 -> 760ms: lifts SLOWLY (~38px), rumbles & ignites pilot flame + smoke!
  const BOOST_MS = 720; // 760 -> 1480ms: "PHỤT!" rocket blasts off & accelerates into Cart!
  const DROP_MS = 120; // 1480 -> 1600ms: release into Cart
  const TOTAL_MS = GRAB_MS + HOVER_IGNITE_MS + BOOST_MS + DROP_MS;

  const hoverTopY = startY - 40;
  const dx = endX - startX;
  const dy = endY - hoverTopY;
  // Gentle arc starting upward like a real rocket pitching over toward the Cart
  const ctrlX = startX + dx * 0.32;
  const ctrlY = hoverTopY + dy * 0.65 - 65;

  const trailPoints: Array<{ x: number; y: number }> = [];
  let igniteSoundPlayed = false;
  let boostSoundPlayed = false;
  let lastPuffTime = 0;
  let lastEmberTime = 0;

  const startTime = performance.now();
  let rafId = 0;

  const cleanup = () => {
    if (rafId) cancelAnimationFrame(rafId);
    trailSvg.remove();
    carrier.remove();
  };

  const step = (now: number) => {
    const elapsed = now - startTime;

    if (elapsed < GRAB_MS) {
      // PHASE 1: Top-down Spider hand swoops down & grabs the product card
      const p = Math.min(1, elapsed / GRAB_MS);
      const swoop = Math.pow(1 - Math.min(1, p * 1.8), 2);
      const handDropY = -42 * swoop;
      const gentleLift = p > 0.6 ? -10 * Math.sin(((p - 0.6) / 0.4) * (Math.PI / 2)) : 0;

      const grip = Math.max(0, Math.min(1, (p - 0.32) / 0.45));
      backHand.openFingers.setAttribute('opacity', (1 - grip).toFixed(2));
      frontClawSvg.style.opacity = grip.toFixed(2);

      const handOffset = `translate3d(0px, ${handDropY.toFixed(1)}px, 0)`;
      backHand.svg.style.transform = handOffset;
      frontClawSvg.style.transform = handOffset;

      const cardScale = 0.8 + Math.min(1, p * 1.5) * 0.24 - Math.sin(grip * Math.PI) * 0.06;
      card.style.transform = `scale(${cardScale.toFixed(3)})`;
      flame.svg.style.opacity = '0';

      carrier.style.opacity = Math.min(1, p * 4).toFixed(2);
      carrier.style.transform = `translate3d(0px, ${gentleLift.toFixed(1)}px, 0) scale(${(0.88 + p * 0.16).toFixed(3)})`;
    } else if (elapsed < GRAB_MS + HOVER_IGNITE_MS) {
      // PHASE 2: Slow hover lift (~40px) + rocket engine rumble + pilot flame flickering + white smoke puffs!
      if (!igniteSoundPlayed) {
        igniteSoundPlayed = true;
        playRocketIgniteSound();
      }

      const p = (elapsed - GRAB_MS) / HOVER_IGNITE_MS;
      const slowEase = 1 - Math.pow(1 - p, 2);
      // Rises slowly from -10px to -40px, then dips 5px right at the end (p > 0.82) to crouch before PHỤT!
      const crouch = p > 0.8 ? Math.sin(((p - 0.8) / 0.2) * Math.PI) * 7 : 0;
      const hoverOffsetY = -10 - slowEase * 30 + crouch;

      // Rocket pre-ignition engine rumble vibration (grows stronger right before blast-off)
      const rumbleAmp = 0.6 + p * 2.4;
      const shakeX = Math.sin(elapsed * 0.09) * rumbleAmp;
      const shakeY = Math.cos(elapsed * 0.11) * (rumbleAmp * 0.6);

      backHand.svg.style.transform = 'translate3d(0, 0, 0)';
      frontClawSvg.style.transform = 'translate3d(0, 0, 0)';
      backHand.openFingers.setAttribute('opacity', '0');
      frontClawSvg.style.opacity = '1';
      card.style.transform = 'scale(0.98)';

      // Pilot ignition flame grows and flickers beneath the card
      const flicker = 0.82 + Math.sin(elapsed * 0.12) * 0.18;
      const flameScaleY = (0.28 + p * 0.52) * flicker;
      const flameScaleX = 0.65 + p * 0.3;
      flame.svg.style.opacity = Math.min(0.95, p * 2.2).toFixed(2);
      flame.svg.style.transform = `scale(${flameScaleX.toFixed(2)}, ${flameScaleY.toFixed(2)})`;

      // Pre-launch angle subtly pitching toward the Cart direction
      const prePitch = (dx >= 0 ? 1 : -1) * p * 12;
      carrier.style.opacity = '1';
      carrier.style.transform = `translate3d(${shakeX.toFixed(1)}px, ${(hoverOffsetY + shakeY).toFixed(1)}px, 0) scale(1.04) rotate(${prePitch.toFixed(1)}deg)`;

      // Emit small rising white ignition smoke puffs & sparks under the card
      if (now - lastPuffTime > 72) {
        lastPuffTime = now;
        spawnSmokePuff(startX + shakeX, startY + hoverOffsetY + 42, (Math.random() - 0.5) * 20, 26, false);
      }
      if (p > 0.45 && now - lastEmberTime > 90) {
        lastEmberTime = now;
        spawnRocketEmber(startX, startY + hoverOffsetY + 44, 0, -45);
      }
    } else if (elapsed < GRAB_MS + HOVER_IGNITE_MS + BOOST_MS) {
      // PHASE 3: "PHỤT!" — Full Rocket Booster Blast-Off accelerating smoothly into the Cart!
      if (!boostSoundPlayed) {
        boostSoundPlayed = true;
        playRocketBoostSound();
        // Big blast-off shockwave + thick liftoff smoke cloud right at launch point!
        spawnShockwaveRing(startX, hoverTopY + 34, '#F97316', 2.2);
        for (let i = 0; i < 4; i++) {
          spawnSmokePuff(
            startX + (i - 1.5) * 10,
            hoverTopY + 36,
            (i - 1.5) * 26,
            34 + Math.random() * 18,
            true
          );
        }
      }

      const p = (elapsed - GRAB_MS - HOVER_IGNITE_MS) / BOOST_MS;
      // Smooth continuous rocket thrust curve: deliberate surge off the pad -> fast boost -> soft landing
      const ease =
        p < 0.45
          ? Math.pow(p / 0.45, 2.3) * 0.42
          : 0.42 + (1 - Math.pow(1 - (p - 0.45) / 0.55, 2.3)) * 0.58;
      const t = Math.max(0, Math.min(1, ease));

      const inv = 1 - t;
      const curX = inv * inv * startX + 2 * inv * t * ctrlX + t * t * endX;
      const curY = inv * inv * hoverTopY + 2 * inv * t * ctrlY + t * t * endY;

      // Instantaneous flight vector so the rocket & flame align naturally along the flight path!
      const vx = 2 * inv * (ctrlX - startX) + 2 * t * (endX - ctrlX);
      const vy = 2 * inv * (ctrlY - hoverTopY) + 2 * t * (endY - ctrlY);
      const flightAngleDeg = (Math.atan2(vy, vx) * 180) / Math.PI + 90; // 0deg = straight up
      const clampedPitch = Math.max(-52, Math.min(52, flightAngleDeg * 0.68));

      // Roaring elongated rocket flame!
      const boostFlicker = 0.88 + Math.sin(elapsed * 0.16) * 0.22;
      const flamePower = (1.38 - p * 0.55) * boostFlicker;
      flame.svg.style.opacity = p > 0.85 ? Math.max(0, 1 - (p - 0.85) / 0.15).toFixed(2) : '1';
      flame.svg.style.transform = `scale(${(1.08 - p * 0.25).toFixed(2)}, ${flamePower.toFixed(2)})`;

      const scale = 1.06 - t * 0.58; // 1.06 -> 0.48 near Cart
      carrier.style.opacity = '1';
      carrier.style.transform = `translate3d(${(curX - startX).toFixed(1)}px, ${(curY - startY).toFixed(1)}px, 0) scale(${scale.toFixed(3)}) rotate(${clampedPitch.toFixed(1)}deg)`;

      // Exhaust nozzle world position (slightly behind bottom of card along pitch)
      const pitchRad = (clampedPitch * Math.PI) / 180;
      const exhaustX = curX - Math.sin(pitchRad) * 34 * scale;
      const exhaustY = curY + Math.cos(pitchRad) * 34 * scale;

      // Short fiery rocket exhaust ribbon (last 12 frames)
      trailPoints.push({ x: exhaustX, y: exhaustY });
      if (trailPoints.length > 12) trailPoints.shift();

      if (trailPoints.length >= 2) {
        const d = trailPoints
          .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
          .join(' ');
        const tailHead = trailPoints[trailPoints.length - 1];
        const tailEnd = trailPoints[0];
        ribbonGrad.setAttribute('x1', tailEnd.x.toFixed(1));
        ribbonGrad.setAttribute('y1', tailEnd.y.toFixed(1));
        ribbonGrad.setAttribute('x2', tailHead.x.toFixed(1));
        ribbonGrad.setAttribute('y2', tailHead.y.toFixed(1));

        const ribbonFade = p > 0.8 ? Math.max(0, 1 - (p - 0.8) / 0.2) : Math.min(1, p * 5);
        ribbonGlow.setAttribute('d', d);
        ribbonCore.setAttribute('d', d);
        ribbonGlow.setAttribute('opacity', (ribbonFade * 0.9).toFixed(2));
        ribbonCore.setAttribute('opacity', (ribbonFade * 0.85).toFixed(2));
      }

      // Continuous smoke puffs & glowing fiery embers streaming out of exhaust!
      if (now - lastPuffTime > 52 && p < 0.85) {
        lastPuffTime = now;
        spawnSmokePuff(exhaustX, exhaustY, -vx * 0.06, -vy * 0.06, p < 0.25);
      }
      if (now - lastEmberTime > 42 && p < 0.88) {
        lastEmberTime = now;
        spawnRocketEmber(exhaustX, exhaustY, vx * 0.16, vy * 0.16);
      }
    } else if (elapsed < TOTAL_MS) {
      // PHASE 4: Release cleanly into Cart!
      const p = (elapsed - GRAB_MS - HOVER_IGNITE_MS - BOOST_MS) / DROP_MS;
      const scale = 0.48 - p * 0.28;
      const opacity = Math.max(0, 1 - p);

      flame.svg.style.opacity = '0';
      ribbonGlow.setAttribute('opacity', '0');
      ribbonCore.setAttribute('opacity', '0');
      backHand.openFingers.setAttribute('opacity', (p * 0.9).toFixed(2));
      frontClawSvg.style.opacity = (1 - p).toFixed(2);

      carrier.style.opacity = opacity.toFixed(2);
      carrier.style.transform = `translate3d(${(endX - startX).toFixed(1)}px, ${(endY - startY + p * 8).toFixed(1)}px, 0) scale(${scale.toFixed(3)}) rotate(0deg)`;
    } else {
      // IMPACT!
      cleanup();
      playCartLandSound();
      pulseTarget();
      spawnCartImpactBurst(endX, endY);
      return;
    }

    rafId = requestAnimationFrame(step);
  };

  rafId = requestAnimationFrame(step);
}
