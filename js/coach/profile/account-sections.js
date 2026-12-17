import { closeLessonOptionEditor } from './lesson-controller.js';
import { closeCustomSpecialtyEditor } from './fields-controller.js';
import { initializeAccountSections } from '../../ui/account-sections.js';
import { currentCoachId } from '../../core/config.js';
import { readProfileState, checkpointCoachProfileDraft, discardCoachProfileDraft } from '../../core/state.js';
import { readProfileEdit, recordProfileInputEdit } from './draft.js';
import { profileSectionFields } from './section-fields.js';
import { renderCoachProfile, hasUnprojectedCoachProfileInputs } from './render.js';
import { refreshProfileFeedback } from './status.js';

export function initializeCoachAccountSections() {
  const form = document.getElementById('coachProfileForm');
  const text = selector => form.querySelector(selector)?.value || '';
  const checked = selector => [...form.querySelectorAll(selector)].filter(input => input.checked).map(input => input.closest('label').textContent.trim()).join('、');
  return initializeAccountSections(form, {
    values(panel) {
      if (panel.dataset.accountSection === 'basic') return [['个人介绍', text('#coachBio')]];
      return [['教学项目', checked('input[name="coachTeachingDisciplines"]')], ['教学专长', checked('input[name="coachSpecialties"],input[data-action="toggle-custom-specialty"]')],
        ['基础价格', text('#coachRate') ? `$${text('#coachRate')} /30分钟` : ''],
        ['课程时长和价格', [...form.querySelectorAll('.lesson-option-row')].map(row => `${row.querySelector('.lesson-name-input').value} · ${row.querySelector('.lesson-duration-input').value} 分钟 · $${row.querySelector('.lesson-price-input').value}`).join('\n')],
        ['可授课冰场', checked('input[name="servedRinks"]')], ['接受在其他冰场授课', text('#travelsToOtherRinks') === 'negotiable' ? '可协商' : '不接受'], ['授课条件', text('#travelConditions')]];
    },
    cancel(section) {
      const { saved } = readProfileState(currentCoachId);
      const next = { ...saved, ...readProfileEdit() };
      for (const key of profileSectionFields[section]) {
        if (Object.hasOwn(saved, key)) next[key] = saved[key]; else delete next[key];
      }
      const matchesSaved = Object.keys(next).length === Object.keys(saved).length
        && Object.keys(saved).every(key => Object.hasOwn(next, key) && JSON.stringify(next[key]) === JSON.stringify(saved[key]));
      if (matchesSaved) discardCoachProfileDraft(currentCoachId);
      else checkpointCoachProfileDraft(currentCoachId, next);
      if (section === 'skating') { closeLessonOptionEditor({ restoreFocus: false }); closeCustomSpecialtyEditor({ restoreFocus: false }); }
      // Project only the cancelled portion: another section's native values,
      // selection and unconfirmed Add-editor candidates stay mounted untouched.
      renderCoachProfile({ section });
      if (!readProfileState(currentCoachId).dirty && hasUnprojectedCoachProfileInputs()) recordProfileInputEdit();
      refreshProfileFeedback();
    },
  });
}
