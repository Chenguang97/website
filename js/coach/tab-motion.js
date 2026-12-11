import { createLiquidSwitchMotion } from '../ui/liquid-switch-motion.js';
let controller;
export function initializeCoachTabMotion(buttonList) {
  if (controller) return controller;
  const buttons = [...buttonList];
  if (buttons.length !== 3) return null;
  const motion = createLiquidSwitchMotion(buttons, { id: 'coach-tab-liquid', className: 'coach-tab-liquid' });
  if (!motion) return null;
  const handle = { animate(button, options) { motion.animate(button, options); }, refresh() { motion.refresh(); }, destroy() { motion.destroy(); if (controller === handle) controller = null; } };
  controller = handle;
  return handle;
}
export function animateCoachTab(button, options) { controller?.animate(button, options); }
