import { LandingPage } from './Landing.jsx';
import { CoachProfilePage } from './CoachProfile.jsx';
import { StudentPage } from './Student.jsx';
import { CoachPage } from './Coach.jsx';
import { AdminPage } from './Admin.jsx';
import { Login } from './credentials.jsx';
import { StudentLoginIntro } from './student-intro.jsx';
import { CoachLoginIntro } from './coach-intro.jsx';
import { AdminLoginIntro } from './admin-intro.jsx';

const auth = {
  student: { label: '学生', id: 'studentSignupForm', title: '欢迎回来', subtitle: '登录后查看完整教练与场馆信息并预约。', register: '创建学生账号', Intro: StudentLoginIntro },
  coach: { label: '教练', id: 'coachLoginForm', title: '教练登录', subtitle: '登录后管理资料、开放时间和预约课表。', register: '申请教练账号', Intro: CoachLoginIntro },
  admin: { label: '管理员', id: 'adminLoginForm', title: '管理员登录', subtitle: '仅限已获授权的管理员登录，管理教练审核、场馆与站点资料。', Intro: AdminLoginIntro },
};

const base = 'base.css?v=warm-ui-1', profile = 'coach-profile.css?v=warm-ui-1';
const design = 'design-system.css?v=warm-ui-11', responsive = 'responsive.css?v=warm-ui-1';
const common = ['forms-dialogs.css?v=warm-ui-1', 'student-bookings.css?v=warm-ui-1', responsive];
const workspace = [base, profile, 'calendar.css?v=warm-ui-1', ...common, design];
const controls = ['date-navigation.css', 'account-sections.css'];

// Restore the previous tab before the first paint. Both values are untrusted
// storage data, assigned only to dataset properties in the user's browser.
const restoreCoach = `try {
  const coach = localStorage.getItem("ice-skating-coach-active-panel-v1");
  if (coach) document.documentElement.dataset.activeCoachPanel = coach;`;
const restoreStudent = `
  const student = localStorage.getItem("ice-skating-student-active-panel-v1");
  if (student) document.documentElement.dataset.activeStudentPanel = student;`;

function Document({ title = 'Ice Skating Coach Booking', role, className, description, path, styles, entry, children }) {
  const prefix = '../'.repeat(path.split('/').length - 1);
  const student = role === 'student';
  return (
    <html lang="zh-CN">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        {description && <meta name="description" content={description} />}
        <title>{title}</title>
        {(student || role === 'coach') && <script>{restoreCoach + (student ? restoreStudent : '') +
          '\n} catch {\n  document.documentElement.dataset.activeCoachPanel = "profilePanel";' +
          (student ? '\n  document.documentElement.dataset.activeStudentPanel = "studentBookPanel";' : '') + '\n}'}</script>}
        {styles.map(file => <link key={file} rel="stylesheet" href={prefix + 'css/' + file} />)}
      </head>
      <body className={className} data-page={role}>
        {children}
        {entry && <script type="module" src={prefix + 'js/' + entry}></script>}
      </body>
    </html>
  );
}

export function pages() {
  const outputs = new Map();
  function add(path, options, view) {
    outputs.set(path, <Document path={path} {...options}>{view}</Document>);
  }
  add('index.html', { className: 'landing-body', styles: [base, profile, design] }, <LandingPage />);
  add('coach/profile.html', { title: '教练公开资料 · 冰场预约', description: '了解滑冰教练的教学方向、服务冰场与课程价格，查看可预约时间。', styles: ['public-profile.css?v=warm-ui-1', design], entry: 'public-profile.js?v=architecture-3' }, <CoachProfilePage />);
  add('student/index.html', { role: 'student', styles: [...workspace, 'student-product.css', ...controls], entry: 'student-entry.js?v=architecture-3' }, <StudentPage />);
  add('coach/index.html', {
    role: 'coach', entry: 'coach-entry.js?v=lunch-modes-42',
    styles: [base, 'coach-profile.css?v=lunch-modes-42', 'calendar.css?v=lunch-modes-42', ...common,
      'design-system.css?v=coach-auto-schedule-revert-23', 'coach-workspace.css?v=structure-1', 'coach-service.css', 'coach-calendar-tools.css', ...controls],
  }, <CoachPage />);
  add('admin/index.html', { role: 'admin', styles: [...workspace, 'admin-product.css'], entry: 'admin-entry.js?v=architecture-3' }, <AdminPage />);
  for (const [role, { Intro, label, ...fields }] of Object.entries(auth)) {
    add(role + '/login/index.html', {
      title: label + '登录 · Ice Skating Coach Booking', className: 'landing-body service-auth-page',
      styles: [base, profile, responsive, design, 'service-auth.css'], entry: role + '-login-entry.js',
    }, <Login role={role} {...fields}><Intro /></Login>);
  }
  return outputs;
}
