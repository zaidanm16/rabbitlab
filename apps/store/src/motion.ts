import gsap from 'gsap';
import {ScrollTrigger} from 'gsap/ScrollTrigger';
import Lenis from 'lenis';

gsap.registerPlugin(ScrollTrigger);

export {gsap, ScrollTrigger};

export function reducedMotion() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

let lenis: Lenis | null = null;

export function initMotion(): () => void {
  if (reducedMotion()) return () => {};
  const instance = new Lenis();
  lenis = instance;
  const onScroll = () => ScrollTrigger.update();
  instance.on('scroll', onScroll);
  const tick = (time: number) => { instance.raf(time * 1000); };
  gsap.ticker.add(tick);
  gsap.ticker.lagSmoothing(0);
  const onVisibility = () => { if (document.hidden) instance.stop(); else instance.start(); };
  document.addEventListener('visibilitychange', onVisibility);
  let alive = true;
  void document.fonts?.ready.then(() => { if (alive) ScrollTrigger.refresh(); });
  return () => {
    alive = false;
    document.removeEventListener('visibilitychange', onVisibility);
    instance.off('scroll', onScroll);
    gsap.ticker.remove(tick);
    instance.destroy();
    if (lenis === instance) lenis = null;
    ScrollTrigger.getAll().forEach(trigger => trigger.kill());
  };
}

export function lockScroll(locked: boolean) {
  if (!lenis) return;
  if (locked) lenis.stop(); else lenis.start();
}

export function animateHero(root: HTMLElement): () => void {
  if (reducedMotion()) return () => {};
  const ctx = gsap.context(() => {
    const visual = root.querySelector('.hero-visual');
    const info = root.querySelector('.product-info');
    const meta = root.querySelector('.hero-meta');
    if (visual) gsap.from(visual, {x: 36, opacity: 0, duration: 0.85, delay: 0.12, ease: 'power3.out'});
    if (info) gsap.from(info, {y: 18, opacity: 0, duration: 0.6, delay: 0.28, ease: 'power3.out'});
    if (meta) gsap.from(meta, {opacity: 0, y: 10, duration: 0.5, delay: 0.42, ease: 'power2.out'});
  }, root);
  return () => ctx.revert();
}

export function animateReveals(root: HTMLElement): () => void {
  if (reducedMotion()) return () => {};
  const ctx = gsap.context(() => {
    root.querySelectorAll<HTMLElement>('[data-reveal]').forEach(el => {
      gsap.from(el, {y: 16, opacity: 0, duration: 0.55, ease: 'power2.out',
        scrollTrigger: {trigger: el, start: 'top 90%', once: true}});
    });
    const trail = root.querySelector<HTMLElement>('.trail-section');
    const list = trail?.querySelector<HTMLElement>('.trail-list');
    if (!list) return;
    gsap.from(list.querySelectorAll('li'), {y: 18, opacity: 0, duration: 0.5, stagger: 0.08, ease: 'power2.out',
      scrollTrigger: {trigger: list, start: 'top 82%', once: true}});
    const rail = list.querySelector<HTMLElement>('.trail-rail');
    if (rail) gsap.fromTo(rail, {scaleY: 0}, {scaleY: 1, transformOrigin: 'top center', ease: 'none',
      scrollTrigger: {trigger: list, start: 'top 78%', end: 'bottom 85%', scrub: true}});
  }, root);
  return () => ctx.revert();
}
