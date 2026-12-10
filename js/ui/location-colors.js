import { rinkColors } from '../core/config.js';

// Single palette for the existing calendar and confirmed booking lists.
const bookedColors = {
  'Polar Ice Rink': '#22c55e',
  'Arcadia Ice Arena': '#3b82f6',
  'Oceanside Ice Arena': '#f59e0b',
  'Any served rink': '#8b5cf6',
  Zoom: '#0ea5e9',
};
export function getRinkColor(location) {
  return Object.hasOwn(rinkColors, location) ? rinkColors[location] : '#bbf7d0';
}
export function getBookedRinkColor(location) {
  return Object.hasOwn(bookedColors, location) ? bookedColors[location] : '#22c55e';
}
