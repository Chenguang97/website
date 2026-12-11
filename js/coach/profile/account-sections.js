import { initializeAccountTabs } from '../../ui/account-tabs.js';

export function initializeCoachAccountSections() {
  return initializeAccountTabs(document.getElementById('coachProfileForm'));
}
