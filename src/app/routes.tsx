import { useEffect, useState } from 'react'
import { Bell, BookOpen, CalendarDays, CircleHelp, GraduationCap, History, House, Menu, Megaphone, Settings as SettingsIcon, ShieldCheck, UserRound, X } from 'lucide-react'
import { Link, NavLink, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { Brand, Help, Landing, NotFound, Privacy, PublicFrame } from '../pages/public'
import { ForgotPassword, Login, Register, ResetPassword } from '../pages/auth'
import { AthkarPage, Dashboard, HistoryPage, InboxPage, LessonsPage, PrayerDetails, ProfilePage, ReportPage, Settings, StudentAnnouncements, StudentSchedule } from '../pages/student'
import { DutiesPage, LivePanel, ManagePrayers, WeeklyEditor } from '../pages/staff'
import { AdminHome, AnalyticsPage, AnnouncementsAdmin, AuditPage, LessonsAdmin, NotificationsAdmin, ReportsAdmin, ResidenceSettings, UsersPage } from '../pages/admin'
import { CurrentPrayer, DisplayPage, QrAdmin } from '../pages/qr-display'
import { useOnline, useRealtime, useResidenceQuery } from './coordination'
import { Protected, RequireStaff, useMembership } from './session'
import type { Inbox } from '../lib/backend'

const studentNav = [
  ['/app', 'الرئيسية', House], ['/app/schedule', 'المواقيت', CalendarDays], ['/app/notifications', 'الإشعارات', Bell], ['/app/profile', 'حسابي', UserRound],
] as const
const adminNav = [
  ['/admin', 'نظرة عامة'], ['/admin/schedule', 'البرنامج الأسبوعي'], ['/admin/prayers', 'إدارة الصلوات'], ['/admin/live', 'الجماعة المباشرة'],
  ['/admin/duties', 'الإمامة والأذان'], ['/admin/users', 'حسابات الإقامة'], ['/admin/moderators', 'المشرفون'], ['/admin/announcements', 'الإعلانات'], ['/admin/lessons', 'الحلقات والدروس'],
  ['/admin/notifications', 'الإشعارات'], ['/admin/reports', 'البلاغات'], ['/admin/analytics', 'الإحصاءات'],
  ['/admin/qr', 'الرموز والدعوات'], ['/admin/settings', 'إعدادات الإقامة'], ['/admin/audit', 'السجل الإداري'],
] as const
const moderatorNav = [['/moderator', 'لوحة الإشراف'], ['/moderator/live', 'الجماعة المباشرة'], ['/moderator/duties', 'الإمامة والأذان']] as const
function ScrollNavigation() {
  const { pathname, hash } = useLocation()
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView()
    else window.scrollTo(0, 0)
  }, [pathname, hash])
  return null
}
function AppFrame() {
  const { name, role } = useMembership()
  const connected = useRealtime()
  const online = useOnline()
  const loc = useLocation()
  const [menu, setMenu] = useState('')
  const viewingAdmin = loc.pathname.startsWith('/admin')
  const viewingMod = loc.pathname.startsWith('/moderator')
  const staff = viewingAdmin || viewingMod
  const inbox = useResidenceQuery<Inbox>('jamaa_inbox')
  return <>
    <a className="skip-link" href="#main-content">انتقل إلى المحتوى</a>
    <header className="app-header"><nav className="wrap navigation" aria-label="حساب الإقامة">
      <div className="app-brand"><Brand /><span className="residence-name">{name}</span></div>
      <div className="actions">
        <Link className="icon-button badge-container" to="/app/notifications" aria-label={'الإشعارات · ' + (inbox.data?.unread ?? 0) + ' غير مقروءة'}>
          <Bell size={21} />{!!inbox.data?.unread && <span className="badge">{inbox.data.unread > 99 ? '99+' : inbox.data.unread}</span>}</Link>
        <Link className="icon-button" to="/app/profile" aria-label="حسابي"><UserRound size={22} /></Link>
        <button className="icon-button menu-toggle" aria-label={menu === loc.pathname ? 'إغلاق القائمة' : 'القائمة'}
          aria-expanded={menu === loc.pathname} aria-controls="side-navigation" onClick={() => setMenu(menu === loc.pathname ? '' : loc.pathname)}>
          {menu === loc.pathname ? <X size={22} /> : <Menu size={22} />}</button>
      </div>
    </nav></header>
    <div className="wrap app-layout">
      <aside id="side-navigation" className={'side-navigation' + (menu === loc.pathname ? ' menu-open' : '')}>
        <nav aria-label={staff ? 'إدارة المصلى' : 'التنقل في جماعة'}>
          {staff ? (viewingAdmin ? adminNav : moderatorNav).map(([route, label]) => <NavLink key={route} end to={route}>{label}</NavLink>) :
            <>{studentNav.map(([route, label, Icon]) => <NavLink key={route} end to={route}><Icon size={19} />{label}</NavLink>)}
              <NavLink to="/app/announcements"><Megaphone size={19} /> الإعلانات</NavLink>
              <NavLink to="/app/athkar"><BookOpen size={19} /> أذكار بعد الصلاة</NavLink>
              <NavLink to="/app/history"><History size={19} /> سجلي</NavLink>
              <NavLink to="/app/lessons"><GraduationCap size={19} /> الحلقات والدروس</NavLink>
              <NavLink to="/app/settings"><SettingsIcon size={19} /> الإعدادات</NavLink>
              <NavLink to="/app/help"><CircleHelp size={19} /> المساعدة</NavLink></>}
          {staff ? <Link to="/app"><House size={19} /> عودة إلى التطبيق</Link> :
            role !== 'student' && <Link to={role === 'admin' ? '/admin' : '/moderator'}><ShieldCheck size={19} /> {role === 'admin' ? 'لوحة الإدارة' : 'لوحة الإشراف'}</Link>}
        </nav>
      </aside>
      <main id="main-content" className="app-content">
        {!online && <div role="status" className="feedback fail">أنت غير متصل بالإنترنت، قد لا تكون الأعداد محدثة.</div>}
        {online && !connected && <p className="sync-label">قد لا تكون حالة المصلى محدثة لحظيًا. يجري التحديث دوريًا.</p>}
        <Outlet />
      </main>
    </div>
    {!staff && <nav className="bottom-nav" aria-label="التنقل السريع">{studentNav.map(([route, label, Icon]) =>
      <NavLink key={route} to={route} end><Icon size={20} />{label}</NavLink>)}</nav>}
  </>
}
export function AppRoutes() {
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem('jamaa-theme') || 'system' } catch { return 'system' }
  })
  useEffect(() => {
    if (theme === 'system') delete document.documentElement.dataset.theme
    else document.documentElement.dataset.theme = theme
    try { localStorage.setItem('jamaa-theme', theme) } catch { /* Theme remains applied for this session. */ }
  }, [theme])
  return <><ScrollNavigation /><Routes>
    <Route element={<PublicFrame />}>
      <Route index element={<Landing />} /><Route path="login" element={<Login />} /><Route path="register" element={<Register />} />
      <Route path="forgot-password" element={<ForgotPassword />} /><Route path="reset-password" element={<ResetPassword />} />
      <Route path="privacy" element={<Privacy />} /><Route path="help" element={<Help />} />
      <Route path="*" element={<NotFound />} />
    </Route>
    <Route element={<Protected />}><Route element={<AppFrame />}>
      <Route path="app"><Route index element={<Dashboard />} /><Route path="schedule" element={<StudentSchedule />} />
        <Route path="prayer/:id" element={<PrayerDetails />} /><Route path="current" element={<CurrentPrayer />} />
        <Route path="notifications" element={<InboxPage />} /><Route path="announcements" element={<StudentAnnouncements />} />
        <Route path="athkar" element={<AthkarPage />} />
        <Route path="history" element={<HistoryPage />} />
        <Route path="lessons" element={<LessonsPage />} />
        <Route path="profile" element={<ProfilePage />} /><Route path="settings" element={<Settings theme={theme} onTheme={setTheme} />} />
        <Route path="help" element={<Help inApp />} /><Route path="report" element={<ReportPage />} /></Route>
      <Route element={<RequireStaff />}><Route path="moderator"><Route index element={<LivePanel />} />
        <Route path="live" element={<LivePanel />} /><Route path="duties" element={<DutiesPage />} /></Route></Route>
      <Route element={<RequireStaff admin />}><Route path="admin"><Route index element={<AdminHome />} />
        <Route path="schedule" element={<WeeklyEditor />} /><Route path="prayers" element={<ManagePrayers />} />
        <Route path="live" element={<LivePanel admin />} /><Route path="duties" element={<DutiesPage />} /><Route path="users" element={<UsersPage />} />
        <Route path="moderators" element={<UsersPage moderators />} /><Route path="announcements" element={<AnnouncementsAdmin />} />
        <Route path="lessons" element={<LessonsAdmin />} />
        <Route path="notifications" element={<NotificationsAdmin />} /><Route path="reports" element={<ReportsAdmin />} />
        <Route path="analytics" element={<AnalyticsPage />} /><Route path="qr" element={<QrAdmin />} />
        <Route path="settings" element={<ResidenceSettings />} /><Route path="audit" element={<AuditPage />} />
      </Route></Route>
    </Route></Route>
    <Route path="display" element={<DisplayPage />} />
  </Routes></>
}
