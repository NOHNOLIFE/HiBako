import { make } from '../ui/dom.ts';

export interface Pose {
  open: number;
  rise: number;
  paw: number;
  dot: number;
  wave: number;
  blink: number;
}
export const SHUT: Pose = { open: 0, rise: 0, paw: 0, dot: 0, wave: 0, blink: 0 };
export const EARS: Partial<Pose> = { open: 1, rise: 0.42, paw: 0, dot: 0 };
export const PEEK: Partial<Pose> = { open: 1, rise: 0.8, paw: 0, dot: 0 };
export const WHOLE: Partial<Pose> = { open: 1, rise: 1, paw: 1, dot: 1 };
export const calm = matchMedia('(prefers-reduced-motion: reduce)');

const RED = '#EE4E31',
  CREAM = '#FCF0DE',
  DARK = '#4A2418',
  FLAP = '#DE9A4B';
let seq = 0;
const draw = (id: string): string => `<svg viewBox="0 0 512 512" fill="none" aria-hidden="true"><defs>
<clipPath id="${id}mouth"><path d="M-60-160H580V306H-60z"/></clipPath>
<clipPath id="${id}head"><path d="M104 600V90C104 60 121 44 144 44C167 44 184 60 184 90V146Q224 138 264 146V90C264 60 281 44 304 44C327 44 344 60 344 90V600Z"/></clipPath>
<clipPath id="${id}paw"><path d="M290 400L346 306C366 272 376 236 378 196C380 172 392 162 408 162C426 162 439 175 439 196C439 238 429 274 412 306L370 400Z"/></clipPath></defs>
<circle data-p="dot" cx="408" cy="114" r="24" fill="${RED}"/>
<g clip-path="url(#${id}mouth)">
<g data-p="paw"><g clip-path="url(#${id}paw)"><path fill="${RED}" d="M280 156H450V406H280z"/><path fill="${CREAM}" d="M366 156H448V228Q408 242 366 224Z"/></g>
<g fill="${RED}"><path d="M408 194C416 194 424 202 424 210C424 217 417 220 408 220C399 220 392 217 392 210C392 202 400 194 408 194Z"/><ellipse cx="391" cy="187" rx="6.2" ry="7.8" transform="rotate(-14 391 187)"/><ellipse cx="408" cy="180" rx="6.2" ry="8.2"/><ellipse cx="424" cy="188" rx="6.2" ry="7.8" transform="rotate(14 424 188)"/></g></g>
<g data-p="head"><g clip-path="url(#${id}head)"><path fill="${RED}" d="M96 36H352V606H96z"/>
<path fill="${CREAM}" d="M124 162V90C124 73 132 65 144 65C156 65 164 73 164 90V152Q144 156 124 162ZM284 152V90C284 73 292 65 304 65C316 65 324 73 324 90V162Q304 156 284 152ZM96 240C110 200 146 188 178 198C198 205 209 228 214 252H234C239 228 250 205 270 198C302 188 338 200 352 240V606H96Z"/></g>
<g data-p="eyes" fill="${DARK}"><ellipse cx="169" cy="238" rx="10.5" ry="15"/><ellipse cx="279" cy="238" rx="10.5" ry="15"/></g>
<g fill="#F8A68E"><ellipse cx="146" cy="268" rx="18.5" ry="10.5"/><ellipse cx="302" cy="268" rx="18.5" ry="10.5"/></g>
<path fill="${DARK}" d="M210 250C215 248 233 248 238 250C242 252 241 259 236 264C232 268 228 271 224 271C220 271 216 268 212 264C207 259 206 252 210 250Z"/></g></g>
<g stroke="${FLAP}" stroke-width="20" stroke-linecap="round"><path data-p="left"/><path data-p="right"/></g>
<g class="fox-box"><path fill="#B86F2C" d="M88 306H424V436Q424 464 396 464H116Q88 464 88 436Z"/><path fill="#DB9C4F" d="M176 306H224V464H176z"/>
<path transform="translate(362 415) scale(1.25)" fill="#7A4318" d="M-3-13Q-14-22-29-18V13Q-14 9-3 18ZM3-13Q14-22 29-18V13Q14 9 3 18Z"/>
<g data-p="front"><path data-p="shade" fill="#85481A" d="M88 340H424V362H88z"/><path fill="${FLAP}" d="M90 298H422A6 6 0 0 1 428 304V338Q428 350 416 350H96Q84 350 84 338V304A6 6 0 0 1 90 298Z"/></g></g></svg>`;

const clamp = (n: number): number => Math.max(0, Math.min(1, n)),
  back = (t: number): number => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2,
  ease = (t: number): number => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2),
  mix = (a: number, b: number, t: number): number => a + (b - a) * t;

export interface Fox {
  el: HTMLElement;
  to(goal: Partial<Pose>, ms?: number): Promise<boolean>;
  greet(): Promise<boolean>;
  blink(): Promise<boolean>;
  stop(): void;
}
export function createFox(start: Partial<Pose> = {}): Fox {
  const el = make('span', 'fox');
  el.innerHTML = draw('fox' + ++seq);
  const at = Object.fromEntries([...el.querySelectorAll('[data-p]')].map((x) => [x.getAttribute('data-p')!, x])),
    pose: Pose = { ...SHUT, ...start },
    put = (name: string, value: string): void => at[name].setAttribute('transform', value);
  let run = 0;
  function paint(): void {
    const { open, rise, paw, dot, wave, blink } = pose,
      front = -Math.sin(1.5 * Math.PI * ease(clamp(open / 0.8))),
      side = open > 0.3 ? back(clamp((open - 0.3) / 0.7)) : 0;
    const flap = (name: string, x0: number, x1: number, y1: number, a0: number, a1: number): void => {
      const x = mix(x0, x1, side),
        y = mix(306, y1, side),
        a = (mix(a0, a1, side) * Math.PI) / 180,
        l = mix(158, 84, side);
      at[name].setAttribute('d', `M${x} ${y}L${x + Math.cos(a) * l} ${y + Math.sin(a) * l}`);
    };
    flap('left', 98, 93.4, 306.2, 0, -237);
    flap('right', 414, 418.1, 304.9, -180, 77);
    put('front', `translate(0 306) scale(1 ${front}) translate(0 -306)`);
    at.shade.setAttribute('opacity', front > 0 ? '1' : '0');
    put('head', `translate(${mix(32, 0, paw)} ${mix(275, 0, rise)})`);
    put('paw', `translate(0 ${mix(160, 0, paw)}) rotate(${Math.sin(wave) * 9} 385 320)`);
    put('dot', `translate(408 114) scale(${Math.max(0, dot)}) translate(-408 -114)`);
    put('eyes', `translate(0 238) scale(1 ${mix(1, 0.12, blink)}) translate(0 -238)`);
  }
  function to(goal: Partial<Pose>, ms = 420): Promise<boolean> {
    const me = ++run,
      from = { ...pose },
      begun = performance.now(),
      keys = Object.keys(goal) as (keyof Pose)[];
    return new Promise((ok) => {
      const step = (now: number): void => {
        if (me !== run) return ok(false);
        const t = calm.matches || !ms ? 1 : clamp((now - begun) / ms);
        for (const k of keys)
          pose[k] = mix(from[k], goal[k]!, k === 'rise' || k === 'paw' || k === 'dot' ? back(t) : t);
        paint();
        if (t < 1) requestAnimationFrame(step);
        else ok(true);
      };
      step(begun);
    });
  }
  const blink = async (): Promise<boolean> => (await to({ blink: 1 }, 70)) && to({ blink: 0 }, 110);
  paint();
  return {
    el,
    to,
    blink,
    async greet() {
      pose.wave = pose.blink = 0;
      if (!(await to({ open: 1, rise: 1 }, 360)) || !(await to(WHOLE, 420))) return false;
      return (await to({ wave: Math.PI * 4 }, 900)) && blink();
    },
    stop: () => void run++,
  };
}
