import { createClient } from 'npm:@supabase/supabase-js@2.91.1'
import { calculatedWeek, clock, dailyPrayers, dateKey, dayLabel, errorText, escapeHtml as esc, firstOfWeek, latinDigits,
  moveDay, prayerLabel, roleNames, shorten, stateNames, type DailyPrayer, type WeekEntry } from './format.ts'

const token = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? ''
const secret = Deno.env.get('TELEGRAM_WEBHOOK_SECRET') ?? ''
const appUrl = (Deno.env.get('JAMAA_APP_URL') ?? '').replace(/\/$/, '')
const supabaseUrl = Deno.env.get('SUPABASE_URL')!
const admin = createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })

type Button = { text: string; callback_data: string }
type Keyboard = Button[][]
type State = { await?: string; ann?: { title: string; body?: string }; search?: string; users?: Member[]; [key: string]: unknown }
type Who = { user_id: string; residence_id: string; name: string; role: 'moderator' | 'admin'; residence: string; room: string; slug: string; state: State }
type Ctx = { chat: number; message?: number; who: Who }
type Session = {
  id: string; prayer: string; prayer_date: string; at: string; adhan: string | null; state: string; marked_state?: string
  booking_open: boolean; revision: number; reason: string | null; counts: { intending: number; way: number; present: number }
}
type Rules = { way_before: number; arrival_before: number; grace: number }
type Schedule = { now: string; sessions: Session[]; rules: Rules; published: boolean; week_revision: number | null }
type Duty = { session_id: string; duty: 'imam' | 'muezzin'; full_name: string }
type Member = { id: string; username: string; full_name: string; role: string; suspended: boolean }
type Report = { id: string; category: string; message: string; created_at: string; resolved_at: string | null; user_id: string | null }
type Lesson = { id: string; title: string; teacher: string | null; starts_at: string; cancelled: boolean; count: number }
type Settings = { latitude: number | null; longitude: number | null; iqama_offsets: Record<DailyPrayer, number>; adhan_adjust: Record<DailyPrayer, number> }

const home: Button = { text: '⬅️ القائمة الرئيسية', callback_data: 'm' }
const unlinked = 'السلام عليكم 👋\nهذا بوت إدارة <b>جماعة</b> للمشرفين والمدير.\n\n' +
  'لربط حسابك: افتح تطبيق جماعة ← <b>الإعدادات</b> ← <b>بوت تلغرام للإدارة</b> ← «إنشاء رمز الربط»، ' +
  'ثم اضغط «فتح البوت» أو أرسل الرمز هنا. الرمز صالح 10 دقائق.'

// ---------- Telegram and database helpers ----------
async function telegram(method: string, body: Record<string, unknown>) {
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000),
    })
    return await response.json() as { ok: boolean; result?: Record<string, unknown>; description?: string }
  } catch { return { ok: false } as { ok: boolean; result?: Record<string, unknown>; description?: string } }
}
function send(chat: number, text: string, keyboard: Keyboard = []) {
  return telegram('sendMessage', { chat_id: chat, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true },
    reply_markup: { inline_keyboard: keyboard } })
}
async function show(ctx: Ctx, text: string, keyboard: Keyboard = [[home]]) {
  if (ctx.message) {
    const edited = await telegram('editMessageText', { chat_id: ctx.chat, message_id: ctx.message, text, parse_mode: 'HTML',
      link_preview_options: { is_disabled: true }, reply_markup: { inline_keyboard: keyboard } })
    if (edited.ok || edited.description?.includes('not modified')) return
  }
  await send(ctx.chat, text, keyboard)
}
async function call<T>(ctx: Ctx, fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await admin.rpc('jamaa_bot_call', { chat: ctx.chat, fn, args })
  if (error) throw Object.assign(new Error(error.message), { code: error.code })
  return data as T
}
async function whoami(chat: number) {
  const { data } = await admin.rpc('jamaa_telegram_whoami', { chat })
  return (data ?? null) as Who | null
}
async function remember(ctx: Ctx, state: State) {
  ctx.who.state = state
  await admin.rpc('jamaa_telegram_state', { chat: ctx.chat, next_state: state })
}
function sameSecret(a: string | null, b: string) {
  if (!a || a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}
const pairs = (buttons: Button[]) => buttons.reduce<Keyboard>((rows, b, i) => (i % 2 ? rows[rows.length - 1].push(b) : rows.push([b]), rows), [])
const counts = (s: Session) => `👥 ${s.counts.intending} · 🚶 ${s.counts.way} · 🕌 ${s.counts.present}`
const live = (s: Session) => ['SCHEDULED', 'GATHERING', 'STARTED'].includes(s.state)

// ---------- Screens ----------
function menu(ctx: Ctx, note = '') {
  const rows: Keyboard = [[{ text: '🕌 صلوات اليوم', callback_data: 't:0' }, { text: '🗓️ صلوات الغد', callback_data: 't:1' }]]
  if (ctx.who.role === 'admin') rows.push(
    [{ text: '📅 البرنامج الأسبوعي', callback_data: 'w' }, { text: '📢 إعلان جديد', callback_data: 'a' }],
    [{ text: '📊 الإحصاءات', callback_data: 's' }, { text: '📝 البلاغات', callback_data: 'rp' }],
    [{ text: '👥 الحسابات', callback_data: 'u' }, { text: '🎟️ رمز انضمام', callback_data: 'i' }],
    [{ text: '📚 الحلقات والدروس', callback_data: 'ls' }])
  rows.push([{ text: '🔓 فك ربط الحساب', callback_data: 'x' }])
  return show(ctx, (note ? note + '\n\n' : '') + `السلام عليكم <b>${esc(ctx.who.name)}</b>\n${esc(ctx.who.residence)} · ${roleNames[ctx.who.role]}\n\nاختر ما تريد إدارته:`, rows)
}

async function day(ctx: Ctx, offset: number) {
  const target = moveDay(dateKey(), offset)
  const data = await call<Schedule>(ctx, 'jamaa_schedule', { from_day: target, to_day: target })
  const rows = data.sessions.filter(s => s.prayer_date === target)
  const lines = rows.map(s => `• <b>${prayerLabel(s.prayer, s.prayer_date)}</b> ${clock(s.at)} — ${stateNames[s.state] ?? s.state}` +
    (live(s) ? `\n   ${counts(s)}` : ''))
  const buttons = rows.map(s => ({ text: `${prayerLabel(s.prayer, s.prayer_date)} ${clock(s.at)}`, callback_data: 'p:' + s.id }))
  return show(ctx, `🕌 <b>${offset ? 'صلوات الغد' : 'صلوات اليوم'}</b> · ${dayLabel(target)}\n\n` +
    (lines.join('\n') || 'لا توجد صلوات منشورة لهذا اليوم.') + '\n\n👥 ينوون · 🚶 في الطريق · 🕌 في المصلى',
    [...pairs(buttons), [{ text: '🔄 تحديث', callback_data: 't:' + offset }, offset ? { text: 'اليوم', callback_data: 't:0' } : { text: 'الغد', callback_data: 't:1' }], [home]])
}

const controlLabels: Record<string, string> = {
  gather: '👥 جاري التجمع', start: '▶️ بدأت الصلاة', complete: '⏹️ انتهت الصلاة', restore: '♻️ إعادة برمجة الجماعة',
  close_booking: '🔒 إغلاق تأكيد الحضور', open_booking: '🔓 فتح تأكيد الحضور', change: '🕒 تعديل الموعد', cancel: '❌ إلغاء الجماعة',
}
/** نفس منطق SessionControls في src/pages/staff.tsx (دون «تصحيح الحالة» الذي يحتاج سببًا، فهو في التطبيق). */
function controls(p: Session, now: number, rules: Rules, isAdmin: boolean) {
  const at = Date.parse(p.at)
  const beforeDeadline = now < at + rules.grace * 60_000
  const waiting = ['SCHEDULED', 'GATHERING'].includes(p.state) && beforeDeadline
  const actions: string[] = []
  if (waiting && now >= at - rules.arrival_before * 60_000) {
    if ((p.marked_state ?? p.state) === 'SCHEDULED') actions.push('gather')
    actions.push('start')
  }
  if (p.state === 'STARTED') actions.push('complete')
  if (isAdmin && waiting) {
    actions.push('change', 'cancel')
    if (p.booking_open) actions.push('close_booking')
    else if (now >= at - 48 * 3_600_000) actions.push('open_booking')
  }
  if (isAdmin && p.state === 'CANCELLED' && now < at) actions.push('restore')
  return actions
}
async function prayer(ctx: Ctx, id: string, note = '') {
  const data = await call<{ prayer: Session | null; rules: Rules; now: string } | null>(ctx, 'jamaa_prayer', { s: id })
  const p = data?.prayer
  if (!data || !p) return show(ctx, 'هذه الصلاة غير متاحة.', [[{ text: '⬅️ صلوات اليوم', callback_data: 't:0' }]])
  const duties = await call<Duty[]>(ctx, 'jamaa_duties', { from_day: p.prayer_date, to_day: p.prayer_date }).catch(() => [] as Duty[])
  const imam = duties.find(d => d.session_id === p.id && d.duty === 'imam')
  const muezzin = duties.find(d => d.session_id === p.id && d.duty === 'muezzin')
  const text = (note ? note + '\n\n' : '') + `🕌 <b>صلاة ${prayerLabel(p.prayer, p.prayer_date)}</b> · ${dayLabel(p.prayer_date)}\n` +
    `الإقامة: <b>${clock(p.at)}</b>` + (p.adhan ? ` · الأذان: ${clock(p.adhan)}` : '') + '\n' +
    `الحالة: <b>${stateNames[p.state] ?? p.state}</b>` + (p.reason ? ` (${esc(p.reason)})` : '') + '\n' +
    (live(p) ? `${counts(p)}\nتأكيد الحضور: ${p.booking_open ? 'مفتوح' : 'مغلق'}\n` : '') +
    (imam || muezzin ? `الإمام: ${imam ? esc(imam.full_name) : '—'} · المؤذن: ${muezzin ? esc(muezzin.full_name) : '—'}\n` : '')
  const buttons = controls(p, Date.parse(data.now), data.rules, ctx.who.role === 'admin').map(action => ({
    text: controlLabels[action],
    callback_data: action === 'change' ? `ch:${p.id}:${p.revision}` : action === 'cancel' ? `cc:${p.id}:${p.revision}` : `c:${action}:${p.id}:${p.revision}`,
  }))
  return show(ctx, text, [...pairs(buttons), [{ text: '🔄 تحديث', callback_data: 'p:' + p.id }, { text: '⬅️ صلوات اليوم', callback_data: 't:0' }]])
}
async function control(ctx: Ctx, action: string, id: string, revision: string, value: string | null = null, adhan: string | null = null) {
  await call(ctx, 'jamaa_control', { s: id, action, expected: Number(revision), value, adhan_time: adhan })
  return prayer(ctx, id, '✅ تم تحديث حالة الصلاة.')
}

// ----- Weekly schedule (admin) -----
const drafts = (ctx: Ctx, start: string) =>
  call<Schedule>(ctx, 'jamaa_schedule', { from_day: start, to_day: moveDay(start, 6), drafts: true })
async function week(ctx: Ctx, note = '') {
  const current = firstOfWeek(dateKey())
  const lines: string[] = []
  const rows: Keyboard = []
  for (const [title, start] of [['الأسبوع الحالي', current], ['الأسبوع القادم', moveDay(current, 7)]]) {
    const data = await drafts(ctx, start)
    const foreign = !data.published && data.sessions.some(s => s.state !== 'DRAFT')
    const status = data.published ? `✅ منشور (${data.sessions.length} صلاة)` : foreign ? '✅ منشور ضمن برنامج يبدأ بيوم آخر'
      : data.sessions.length ? `📝 مسودة (${data.sessions.length} صلاة)` : '— لا يوجد برنامج'
    lines.push(`<b>${title}</b>: ${dayLabel(start)} – ${dayLabel(moveDay(start, 6))}\n${status}`)
    if (!data.published && !foreign) {
      rows.push([{ text: `⚙️ ملء ${title} من المواقيت المحسوبة`, callback_data: 'wf:' + start }])
      if (data.sessions.length) rows.push([{ text: '👁️ معاينة ' + title, callback_data: 'wv:' + start }, { text: '✅ نشر ' + title, callback_data: 'wp:' + start }])
    }
  }
  return show(ctx, (note ? note + '\n\n' : '') + '📅 <b>البرنامج الأسبوعي</b>\n\n' + lines.join('\n\n') +
    '\n\nلتعديل وقت بعينه في المسودة استعمل المحرر الأسبوعي في التطبيق.', [...rows, [home]])
}
async function fill(ctx: Ctx, start: string, confirmed: boolean) {
  const data = await drafts(ctx, start)
  if (data.published) return week(ctx, 'هذا الأسبوع منشور مسبقًا.')
  if (data.sessions.length && !confirmed) {
    return show(ctx, `توجد مسودة لهذا الأسبوع (${data.sessions.length} صلاة). الملء التلقائي يستبدل مواقيت الصلوات الخمس فيها، ويحتفظ بالتراويح والقيام.`,
      [[{ text: '⚙️ نعم، استبدلها', callback_data: 'wf!:' + start }], [{ text: '⬅️ رجوع', callback_data: 'w' }]])
  }
  const settings = await call<Settings>(ctx, 'jamaa_residence_settings')
  if (settings.latitude == null || settings.longitude == null) {
    return show(ctx, '📍 أضف إحداثيات المصلى أولًا من التطبيق: لوحة الإدارة ← إعدادات الإقامة ← حساب المواقيت.', [[{ text: '⬅️ رجوع', callback_data: 'w' }]])
  }
  const entries: WeekEntry[] = calculatedWeek(start, Number(settings.latitude), Number(settings.longitude), settings.adhan_adjust, settings.iqama_offsets)
  for (const s of data.sessions) {
    if (!(dailyPrayers as readonly string[]).includes(s.prayer)) entries.push({ day: s.prayer_date, prayer: s.prayer, time: clock(s.at), adhan: '' })
  }
  await call(ctx, 'jamaa_week_save', { first_day: start, entries, publish: false, expected_revision: data.week_revision })
  return preview(ctx, start, '✅ حُفظت المسودة من المواقيت المحسوبة. راجعها مع رزنامة وزارة الشؤون الدينية قبل النشر.')
}
async function preview(ctx: Ctx, start: string, note = '') {
  const data = await drafts(ctx, start)
  const lines = Array.from({ length: 7 }, (_, i) => moveDay(start, i)).map(d => `<b>${dayLabel(d)}</b>\n` + (data.sessions
    .filter(s => s.prayer_date === d).map(s => `${prayerLabel(s.prayer, d)} ${clock(s.at)}` + (s.adhan ? ` (أذان ${clock(s.adhan)})` : ''))
    .join(' · ') || 'غير مبرمج'))
  const rows: Keyboard = []
  if (!data.published && data.sessions.length) rows.push([{ text: '✅ نشر البرنامج', callback_data: 'wp:' + start }])
  return show(ctx, (note ? note + '\n\n' : '') + `👁️ <b>معاينة البرنامج</b> (${data.published ? 'منشور' : 'مسودة'})\n\n` + lines.join('\n'),
    [...rows, [{ text: '⬅️ البرنامج الأسبوعي', callback_data: 'w' }]])
}
async function publish(ctx: Ctx, start: string, confirmed: boolean) {
  const data = await drafts(ctx, start)
  if (data.published) return week(ctx, 'هذا الأسبوع منشور مسبقًا.')
  if (!data.sessions.length) return week(ctx, 'لا توجد مسودة لنشرها.')
  if (!confirmed) {
    return show(ctx, `نشر البرنامج يجعل ${data.sessions.length} صلاة مرئية للطلاب ويفتح تأكيد الحضور في موعده. هل تنشره؟`,
      [[{ text: '✅ نعم، انشر', callback_data: 'wp!:' + start }], [{ text: '👁️ معاينة', callback_data: 'wv:' + start }, { text: '⬅️ رجوع', callback_data: 'w' }]])
  }
  const entries = data.sessions.map(s => ({ day: s.prayer_date, prayer: s.prayer, time: clock(s.at), adhan: s.adhan ? clock(s.adhan) : '' }))
  await call(ctx, 'jamaa_week_save', { first_day: start, entries, publish: true, expected_revision: data.week_revision })
  return week(ctx, '✅ تم نشر البرنامج. يراه الطلاب الآن.')
}

// ----- Announcements (admin) -----
async function announcementPreview(ctx: Ctx) {
  const ann = ctx.who.state.ann
  if (!ann?.body) return menu(ctx, 'انتهت مسودة الإعلان. ابدأ من جديد.')
  return show(ctx, `📢 <b>معاينة الإعلان</b>\n\n<b>${esc(ann.title)}</b>\n${esc(ann.body)}`, [
    [{ text: '📣 نشر مع إشعار للطلبة', callback_data: 'ap:1' }], [{ text: '📄 نشر دون إشعار', callback_data: 'ap:0' }],
    [{ text: '✖️ إلغاء', callback_data: 'm' }]])
}
async function announce(ctx: Ctx, notify: boolean) {
  const ann = ctx.who.state.ann
  if (!ann?.body) return menu(ctx, 'انتهت مسودة الإعلان. ابدأ من جديد.')
  await call(ctx, 'jamaa_announcement_save', { entry: null, data: { title: ann.title, content: ann.body, category: 'general',
    status: 'published', pinned: false, urgent: false, notify, starts_at: null, ends_at: null } })
  await remember(ctx, {})
  return menu(ctx, notify ? '✅ نُشر الإعلان وسيصل إشعاره للطلبة خلال دقيقة.' : '✅ نُشر الإعلان.')
}

// ----- Stats, reports, invites, lessons (admin) -----
async function stats(ctx: Ctx) {
  const today = dateKey()
  type Overview = { accounts: number; active: number; reports: number; published: number; cancelled: number }
  type Analytics = { scheduled: number; completed: number; cancelled: number; expired: number; unclosed: number; reported: number | null; new_accounts: number }
  type Health = { today: number; unread: number; last_tick: string | null }
  const [o, a, h] = await Promise.all([call<Overview>(ctx, 'jamaa_overview'),
    call<Analytics>(ctx, 'jamaa_analytics', { first_day: moveDay(today, -29), last_day: today }), call<Health>(ctx, 'jamaa_notification_health')])
  return show(ctx, '📊 <b>إحصاءات الإقامة</b>\n\n' +
    `الحسابات: ${o.accounts} (النشطة ${o.active})\nبلاغات مفتوحة: ${o.reports}\nصلوات الأيام السبعة القادمة: ${o.published} · ملغاة ${o.cancelled}\n\n` +
    `<b>آخر 30 يومًا</b>\nمبرمجة ${a.scheduled} · مكتملة ${a.completed} · ملغاة ${a.cancelled}\nلم تُؤكد إقامتها ${a.expired} · لم يُؤكد انتهاؤها ${a.unclosed}\n` +
    `مجموع الحضور المسجل: ${a.reported ?? 0}\nحسابات جديدة: ${a.new_accounts}\n\n` +
    `<b>الإشعارات</b>\nاليوم ${h.today} · غير مقروءة ${h.unread}\nآخر تشغيل للصيانة: ${h.last_tick ? dayLabel(h.last_tick) + ' ' + clock(h.last_tick) : 'غير متاح'}`,
    [[{ text: '🔄 تحديث', callback_data: 's' }], [home]])
}
const reportKinds: Record<string, string> = { problem: 'مشكلة', suggestion: 'اقتراح', deletion: 'طلب حذف حساب' }
async function reports(ctx: Ctx, note = '') {
  const open = (await call<Report[]>(ctx, 'jamaa_reports')).filter(r => !r.resolved_at).slice(0, 8)
  const text = open.map((r, i) => `<b>${i + 1}. ${reportKinds[r.category] ?? r.category}</b> · ${dayLabel(r.created_at)}\n${esc(shorten(r.message, 300))}` +
    (r.category === 'deletion' && r.user_id ? `\nمعرّف الحساب: <code>${r.user_id}</code>` : ''))
  return show(ctx, (note ? note + '\n\n' : '') + '📝 <b>البلاغات المفتوحة</b>\n\n' + (text.join('\n\n') || 'لا توجد بلاغات مفتوحة.'),
    [...pairs(open.map((r, i) => ({ text: `✔️ إغلاق ${i + 1}`, callback_data: 'rr:' + r.id }))), [home]])
}
async function invite(ctx: Ctx, daysValid: number, uses: number) {
  const until = new Date(Date.now() + daysValid * 86_400_000)
  const code = await call<string>(ctx, 'jamaa_issue_invite', { until_at: until.toISOString(), allowed: uses })
  return show(ctx, `🎟️ <b>رمز الانضمام</b>\n\n<code>${esc(code)}</code>\n\nصالح حتى ${dayLabel(until.toISOString())} ${clock(until)}، حتى ${uses} استخدام.` +
    (appUrl ? `\nرابط التسجيل: ${esc(appUrl)}/register?residence=${encodeURIComponent(ctx.who.slug)}` : '') +
    '\n\nيكتب الطالب الرمز في خانة «رمز الانضمام إلى الإقامة».', [[home]])
}
async function lessons(ctx: Ctx, note = '') {
  const list = (await call<Lesson[]>(ctx, 'jamaa_lessons', { manage: true })).filter(l => !l.cancelled && Date.parse(l.starts_at) > Date.now())
  const text = list.slice(0, 10).map(l => `• <b>${esc(l.title)}</b>${l.teacher ? ' · ' + esc(l.teacher) : ''}\n   ${dayLabel(l.starts_at)} ${clock(l.starts_at)} · ${l.count} ينوون الحضور`)
  return show(ctx, (note ? note + '\n\n' : '') + '📚 <b>الحلقات القادمة</b>\n\n' + (text.join('\n') || 'لا توجد حلقات قادمة.') +
    '\n\nلإضافة حلقة أو تعديلها استعمل التطبيق.',
    [...list.slice(0, 10).map(l => [{ text: '❌ إلغاء: ' + shorten(l.title, 28), callback_data: 'lc:' + l.id }]), [home]])
}

// ----- Members (admin) -----
async function memberList(ctx: Ctx, note = '') {
  const users = ctx.who.state.users ?? []
  return show(ctx, (note ? note + '\n\n' : '') + `👥 <b>نتائج البحث</b>${ctx.who.state.search && ctx.who.state.search !== '*' ? ' عن «' + esc(ctx.who.state.search) + '»' : ''}\n\n` +
    (users.length ? 'اختر حسابًا:' : 'لا توجد نتائج.'),
    [...users.map(u => [{ text: `${u.suspended ? '⛔ ' : ''}${shorten(u.full_name, 30)} (@${u.username}) · ${roleNames[u.role] ?? u.role}`, callback_data: 'uu:' + u.id }]),
      [{ text: '🔎 بحث جديد', callback_data: 'u' }], [home]])
}
async function search(ctx: Ctx, query: string) {
  const users = await call<Member[]>(ctx, 'jamaa_users', { search: query === '*' ? '' : query.slice(0, 100), page: 0 })
  await remember(ctx, { search: query, users: users.map(({ id, username, full_name, role, suspended }) => ({ id, username, full_name, role, suspended })) })
  return memberList(ctx)
}
async function member(ctx: Ctx, id: string, note = '') {
  const u = ctx.who.state.users?.find(x => x.id === id)
  if (!u) return show(ctx, 'انتهت نتائج البحث. ابحث من جديد.', [[{ text: '🔎 بحث', callback_data: 'u' }], [home]])
  const rows: Keyboard = []
  if (u.role === 'student') rows.push([{ text: '⬆️ تعيينه مشرفًا', callback_data: 'um:promote:' + id }])
  if (u.role === 'moderator') rows.push([{ text: '⬇️ إلغاء صلاحية المشرف', callback_data: 'um:demote:' + id }])
  if (u.role !== 'admin') rows.push([u.suspended ? { text: '✅ إعادة تفعيل الحساب', callback_data: 'um:reactivate:' + id } : { text: '⛔ إيقاف الحساب', callback_data: 'us:' + id }])
  return show(ctx, (note ? note + '\n\n' : '') + `👤 <b>${esc(u.full_name)}</b>\n@${esc(u.username)}\nالدور: ${roleNames[u.role] ?? u.role}\nالحالة: ${u.suspended ? 'موقوف' : 'نشط'}` +
    (u.role === 'admin' ? '\n\nحسابات المدير تُدار من قاعدة البيانات.' : ''), [...rows, [{ text: '⬅️ نتائج البحث', callback_data: 'ul' }]])
}
async function memberAction(ctx: Ctx, action: string, id: string) {
  await call(ctx, 'jamaa_member_control', { student: id, action })
  const query = ctx.who.state.search ?? '*'
  const users = await call<Member[]>(ctx, 'jamaa_users', { search: query === '*' ? '' : query, page: 0 })
  await remember(ctx, { search: query, users: users.map(({ id, username, full_name, role, suspended }) => ({ id, username, full_name, role, suspended })) })
  return member(ctx, id, '✅ تم تحديث الحساب.')
}

// ---------- Routing ----------
const adminOnly = new Set(['w', 'wf', 'wf!', 'wv', 'wp', 'wp!', 'a', 'ap', 's', 'rp', 'rr', 'u', 'ul', 'uu', 'um', 'us', 'i', 'ii', 'ls', 'lc', 'lc!'])
async function route(ctx: Ctx, data: string) {
  const [key, a = '', b = '', c = ''] = data.split(':')
  if (adminOnly.has(key) && ctx.who.role !== 'admin') return show(ctx, 'هذا الخيار للمدير فقط.')
  switch (key) {
    case 'm': return menu(ctx)
    case 't': return day(ctx, a === '1' ? 1 : 0)
    case 'p': return prayer(ctx, a)
    case 'c': return control(ctx, a, b, c)
    case 'cc': return show(ctx, '❌ هل تريد إلغاء الجماعة المبرمجة لهذه الصلاة؟ سيُبلَّغ الطلبة الذين أكدوا حضورهم.',
      [[{ text: '❌ نعم، ألغِ الجماعة', callback_data: `c:cancel:${a}:${b}` }], [{ text: '⬅️ رجوع', callback_data: 'p:' + a }]])
    case 'ch':
      await remember(ctx, { ...ctx.who.state, await: 'change', session: a, revision: b })
      return show(ctx, '🕒 أرسل وقت الإقامة الجديد بصيغة <code>HH:MM</code>، مثل <code>13:15</code>.\n' +
        'يمكنك إضافة وقت الأذان بعده: <code>13:15 12:55</code>\n\nسيُبلَّغ الطلبة المعنيون ويؤكدون الحضور من جديد.', [[{ text: '⬅️ رجوع', callback_data: 'p:' + a }]])
    case 'w': return week(ctx)
    case 'wf': return fill(ctx, a, false)
    case 'wf!': return fill(ctx, a, true)
    case 'wv': return preview(ctx, a)
    case 'wp': return publish(ctx, a, false)
    case 'wp!': return publish(ctx, a, true)
    case 'a':
      await remember(ctx, { await: 'ann_title' })
      return show(ctx, '📢 أرسل <b>عنوان</b> الإعلان (من 2 إلى 100 حرف).\nللإلغاء أرسل /cancel', [[{ text: '✖️ إلغاء', callback_data: 'm' }]])
    case 'ap': return announce(ctx, a === '1')
    case 's': return stats(ctx)
    case 'rp': return reports(ctx)
    case 'rr':
      await call(ctx, 'jamaa_reports', { resolved: a })
      return reports(ctx, '✅ أُغلق البلاغ.')
    case 'i': return show(ctx, '🎟️ اختر مدة رمز الانضمام وعدد استخداماته:', [
      [{ text: 'يوم واحد · 10 استخدامات', callback_data: 'ii:1:10' }], [{ text: '7 أيام · 50 استخدامًا', callback_data: 'ii:7:50' }],
      [{ text: '30 يومًا · 200 استخدام', callback_data: 'ii:30:200' }], [home]])
    case 'ii': return invite(ctx, Number(a) || 7, Number(b) || 50)
    case 'ls': return lessons(ctx)
    case 'lc': return show(ctx, 'هل تريد إلغاء هذه الحلقة؟ سيُبلَّغ من نوى حضورها.',
      [[{ text: '❌ نعم، ألغِ الحلقة', callback_data: 'lc!:' + a }], [{ text: '⬅️ رجوع', callback_data: 'ls' }]])
    case 'lc!':
      await call(ctx, 'jamaa_lesson_cancel', { l: a })
      return lessons(ctx, '✅ أُلغيت الحلقة.')
    case 'u':
      await remember(ctx, { ...ctx.who.state, await: 'user_search' })
      return show(ctx, '🔎 أرسل اسمًا أو اسم مستخدم للبحث، أو أرسل <code>*</code> لعرض أحدث الحسابات.', [[home]])
    case 'ul': return memberList(ctx)
    case 'uu': return member(ctx, a)
    case 'us': return show(ctx, '⛔ إيقاف الحساب يمنع صاحبه من الدخول ويحذف حالات حضوره الحالية. هل تتابع؟',
      [[{ text: '⛔ نعم، أوقف الحساب', callback_data: 'um:suspend:' + a }], [{ text: '⬅️ رجوع', callback_data: 'uu:' + a }]])
    case 'um':
      if (!['promote', 'demote', 'suspend', 'reactivate'].includes(a)) return menu(ctx)
      return memberAction(ctx, a, b)
    case 'x': return show(ctx, 'هل تريد فك ربط هذا الحساب بالبوت؟ يمكنك الربط مجددًا من إعدادات التطبيق.',
      [[{ text: '🔓 نعم، فك الربط', callback_data: 'x!' }], [home]])
    case 'x!':
      await admin.rpc('jamaa_telegram_unlink_chat', { chat: ctx.chat })
      return show(ctx, 'تم فك الربط. ' + 'لن يستطيع هذا الحساب في تلغرام التحكم في جماعة بعد الآن.', [])
    default: return menu(ctx)
  }
}

async function input(ctx: Ctx, text: string) {
  const state = ctx.who.state
  const pending = state.await
  const { await: _done, ...rest } = state
  if (pending === 'change') {
    const match = latinDigits(text).match(/^(\d{1,2}):(\d{2})(?:\s+(\d{1,2}):(\d{2}))?$/)
    if (!match) return send(ctx.chat, 'الصيغة غير صحيحة. أرسل الوقت مثل <code>13:15</code> أو <code>13:15 12:55</code>، أو /cancel للإلغاء.')
    await remember(ctx, rest)
    const pad = (h: string, m: string) => h.padStart(2, '0') + ':' + m
    return control(ctx, 'change', String(state.session), String(state.revision), pad(match[1], match[2]), match[3] ? pad(match[3], match[4]) : null)
  }
  if (pending === 'ann_title') {
    if (text.length < 2 || text.length > 100) return send(ctx.chat, 'العنوان يكون من 2 إلى 100 حرف. أرسله مجددًا أو /cancel.')
    await remember(ctx, { await: 'ann_body', ann: { title: text } })
    return send(ctx.chat, 'أرسل الآن <b>نص</b> الإعلان (حتى 3000 حرف).')
  }
  if (pending === 'ann_body' && state.ann) {
    if (text.length < 2 || text.length > 3000) return send(ctx.chat, 'النص يكون من 2 إلى 3000 حرف. أرسله مجددًا أو /cancel.')
    await remember(ctx, { ann: { title: state.ann.title, body: text } })
    return announcementPreview(ctx)
  }
  if (pending === 'user_search') {
    await remember(ctx, rest)
    return search(ctx, text)
  }
  return menu(ctx)
}

async function command(ctx: Ctx, name: string) {
  if (ctx.who.state.await || ctx.who.state.ann) await remember(ctx, { search: ctx.who.state.search, users: ctx.who.state.users })
  switch (name) {
    case 'today': return route(ctx, 't:0')
    case 'week': return route(ctx, 'w')
    case 'announce': return route(ctx, 'a')
    case 'stats': return route(ctx, 's')
    case 'unlink': return route(ctx, 'x')
    case 'cancel': return menu(ctx, 'تم إلغاء العملية الحالية.')
    default: return menu(ctx)
  }
}

async function attempt(ctx: Ctx, work: () => Promise<unknown>) {
  try { await work() } catch (error) {
    console.error(error)
    const message = '⚠️ ' + errorText(error)
    await (error instanceof Error && error.message === 'NOT_LINKED' ? send(ctx.chat, message) : show(ctx, message, [[home]]))
  }
}

async function link(chat: number, code: string) {
  const { data: allowed } = await admin.rpc('jamaa_auth_gate', { k: 'telegram-link:' + chat, max_attempts: 6, window_seconds: 900 })
  if (allowed !== true) return send(chat, 'تكررت المحاولات. حاول بعد ربع ساعة.')
  const { data, error } = await admin.rpc('jamaa_telegram_link', { code, chat })
  if (error || !data) return send(chat, 'الرمز غير صالح أو انتهت صلاحيته، أو أن الحساب ليس مشرفًا. أنشئ رمزًا جديدًا من إعدادات التطبيق.')
  return menu({ chat, who: data as Who }, '✅ تم ربط حسابك ببوت جماعة.')
}

type Update = {
  message?: { message_id: number; chat: { id: number; type: string }; text?: string }
  callback_query?: { id: string; data?: string; message?: { message_id: number; chat: { id: number; type: string } } }
}
async function handle(update: Update) {
  const query = update.callback_query
  if (query) {
    await telegram('answerCallbackQuery', { callback_query_id: query.id })
    const chat = query.message?.chat
    if (!chat || chat.type !== 'private') return
    const who = await whoami(chat.id)
    if (!who) return send(chat.id, unlinked)
    const ctx: Ctx = { chat: chat.id, message: query.message!.message_id, who }
    if (who.state?.await) await remember(ctx, { ...who.state, await: undefined })
    return attempt(ctx, () => route(ctx, query.data ?? 'm'))
  }
  const message = update.message
  if (!message?.text || message.chat.type !== 'private') return
  const chat = message.chat.id
  const text = message.text.trim()
  const code = text.match(/^\/start\s+([0-9a-fA-F]{16})$/)?.[1] ?? text.match(/^([0-9a-fA-F]{16})$/)?.[1]
  if (code) return link(chat, code)
  const who = await whoami(chat)
  if (!who) return send(chat, unlinked)
  const ctx: Ctx = { chat, who: { ...who, state: who.state ?? {} } }
  if (text.startsWith('/')) return attempt(ctx, () => command(ctx, text.slice(1).split(/[\s@]/)[0].toLowerCase()))
  return attempt(ctx, () => input(ctx, text))
}

async function setup() {
  const webhook = await telegram('setWebhook', { url: `${supabaseUrl}/functions/v1/telegram-bot`, secret_token: secret,
    allowed_updates: ['message', 'callback_query'], drop_pending_updates: true })
  const commands = await telegram('setMyCommands', { commands: [
    { command: 'menu', description: 'القائمة الرئيسية' }, { command: 'today', description: 'صلوات اليوم والتحكم المباشر' },
    { command: 'week', description: 'البرنامج الأسبوعي' }, { command: 'announce', description: 'نشر إعلان' },
    { command: 'stats', description: 'الإحصاءات' }, { command: 'cancel', description: 'إلغاء العملية الحالية' },
    { command: 'unlink', description: 'فك ربط الحساب' }] })
  const me = await telegram('getMe', {})
  return { webhook: webhook.ok, commands: commands.ok, bot: me.result?.username ?? null, error: webhook.description }
}

Deno.serve(async req => {
  if (req.method !== 'POST') return new Response(null, { status: 405 })
  if (!token || secret.length < 32 || !/^[A-Za-z0-9_-]+$/.test(secret)) return new Response(null, { status: 503 })
  if (new URL(req.url).searchParams.get('setup') === '1') {
    if (!sameSecret(req.headers.get('x-jamaa-setup'), secret)) return new Response(null, { status: 401 })
    return Response.json(await setup())
  }
  if (!sameSecret(req.headers.get('x-telegram-bot-api-secret-token'), secret)) return new Response(null, { status: 401 })
  let update: Update
  try { update = await req.json() } catch { return new Response(null, { status: 400 }) }
  try { await handle(update) } catch (error) { console.error(error) }
  return new Response('ok')
})
