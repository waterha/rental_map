import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Activity, ArrowLeft, ArrowUpRight, Building2, CheckCircle2, ChevronLeft, ChevronRight, Database, ExternalLink, LayoutDashboard, LoaderCircle, LogOut, MapPin, Pencil, RefreshCw, Search, Server, ShieldCheck, Trash2, Users, X } from 'lucide-react'
import type { Account } from './AccountPanel'
import PublicationForm from './PublicationForm'
import { money } from './types'
import type { Listing, Region } from './types'
import './publication.css'
import './admin.css'

interface Overview {
  listings: number; accounts: number; activeSessions: number; recentListings: number; regions: number
  types: Record<string, number>; cities: { name: string; count: number }[]
  system: { database: string; publishing: boolean; mailAvailable: boolean; adminCount: number }
}
interface ListingRow { listing: Listing; ownerEmail: string }
interface AccountRow extends Account { createdAt: number; verifiedAt: number; listingCount: number; activeSessions: number }
interface Page<T> { items: T[]; total: number; page: number; pageSize: number }
type Tab = 'overview' | 'listings' | 'accounts' | 'system'
type Confirmation = { kind: 'listing'; item: Listing } | { kind: 'sessions'; item: AccountRow }
const tabs = [{ id: 'overview', title: '运行概览', icon: LayoutDashboard }, { id: 'listings', title: '房源管理', icon: Building2 }, { id: 'accounts', title: '账号管理', icon: Users }, { id: 'system', title: '系统状态', icon: Server }] as const
class AdminError extends Error { constructor(message: string, public status: number) { super(message) } }
async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...options, credentials: 'same-origin', cache: 'no-store' })
  const body = await response.json().catch(() => null)
  if (!response.ok) throw new AdminError(body?.error || `请求未完成（${response.status}），请重试`, response.status)
  return body as T
}
function useData<T>(url: string | null, revision: number, expired: (status: number) => void) {
  const [state, setState] = useState<{ data: T | null; loading: boolean; error: string }>({ data: null, loading: !!url, error: '' })
  useEffect(() => {
    if (!url) { setState({ data: null, loading: false, error: '' }); return }
    const controller = new AbortController()
    setState({ data: null, loading: true, error: '' })
    request<T>(url, { signal: controller.signal }).then(data => { if (!controller.signal.aborted) setState({ data, loading: false, error: '' }) }).catch((error: Error) => {
      if (controller.signal.aborted) return
      if (error instanceof AdminError && [401, 403].includes(error.status)) expired(error.status)
      setState({ data: null, loading: false, error: error.message })
    })
    return () => controller.abort()
  }, [url, revision, expired])
  return state
}
const date = (value: string | number) => {
  const parsed = new Date(typeof value === 'number' ? value * 1000 : value)
  return Number.isNaN(parsed.getTime()) ? '—' : parsed.toLocaleDateString('zh-CN')
}
function Dialog({ title, children, close, busy = false, wide = false }: { title: string; children: ReactNode; close: () => void; busy?: boolean; wide?: boolean }) {
  const panel = useRef<HTMLDivElement>(null)
  const cancel = useRef(close); cancel.current = close
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    panel.current?.focus()
    function key(event: KeyboardEvent) {
      if (document.querySelector('.publication-backdrop')) return
      if (event.key === 'Escape' && !busy) cancel.current()
      if (event.key !== 'Tab') return
      const items = [...(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input:not(:disabled),[tabindex="0"]') || [])]
      const first = items[0], last = items.at(-1)
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && (document.activeElement === last || document.activeElement === panel.current)) { event.preventDefault(); first?.focus() }
    }
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('keydown', key); if (previous?.isConnected) previous.focus() }
  }, [busy])
  return <div className="ad-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && !busy) close() }}><div className={`ad-dialog ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} ref={panel} tabIndex={-1}><header><h2>{title}</h2><button className="ad-icon" aria-label="关闭弹窗" disabled={busy} onClick={close}><X size={20} /></button></header>{children}</div></div>
}
function Pager({ page, total, size, change }: { page: number; total: number; size: number; change: (n: number) => void }) {
  const max = Math.max(1, Math.ceil(total / size))
  return <footer className="ad-pager"><span>共 {money(total)} 条 · 每页 {size} 条</span><div><button className="ad-icon" aria-label="上一页" disabled={page <= 1} onClick={() => change(page - 1)}><ChevronLeft size={17} /></button><span>第 {page} / {max} 页</span><button className="ad-icon" aria-label="下一页" disabled={page >= max} onClick={() => change(page + 1)}><ChevronRight size={17} /></button></div></footer>
}
function Status({ good, children }: { good: boolean; children: ReactNode }) { return <span className={`ad-status ${good ? 'good' : 'muted'}`}><i />{children}</span> }
function Feedback({ loading, error, empty, retry }: { loading: boolean; error: string; empty?: boolean; retry: () => void }) {
  if (loading) return <div className="ad-feedback" role="status"><LoaderCircle size={24} className="spin" /><p>正在加载管理数据…</p></div>
  if (error) return <div className="ad-feedback" role="alert"><p>{error}</p><button className="ad-button" onClick={retry}>重新加载</button></div>
  if (empty) return <div className="ad-feedback"><Search size={27} /><h3>暂无符合条件的记录</h3><p>可以调整搜索条件，或等待新的业务数据。</p></div>
  return null
}
export default function AdminApp() {
  const [user, setUser] = useState<Account | null>(null)
  const [checking, setChecking] = useState(true)
  const [sessionError, setSessionError] = useState('')
  const [accessLost, setAccessLost] = useState(false)
  const [email, setEmail] = useState(''), [password, setPassword] = useState('')
  const [loginBusy, setLoginBusy] = useState(false), [loginError, setLoginError] = useState('')
  const [tab, setTab] = useState<Tab>('overview'), [revision, setRevision] = useState(0)
  const [draft, setDraft] = useState(''), [query, setQuery] = useState(''), [kind, setKind] = useState('')
  const [page, setPage] = useState(1)
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const [busy, setBusy] = useState(false), [actionError, setActionError] = useState(''), [notice, setNotice] = useState('')
  const [detail, setDetail] = useState<Listing | null>(null), [editing, setEditing] = useState<Listing | null>(null)
  const [opening, setOpening] = useState('')
  const actionPending = useRef(false)
  const authorized = user?.role === 'admin' && !accessLost
  const expired = useCallback((status: number) => { setDetail(null); setEditing(null); setConfirmation(null); if (status === 401) { setUser(null); setLoginError('登录已过期，请重新登录') } else setAccessLost(true) }, [])
  const overview = useData<Overview>(authorized ? '/api/admin/overview' : null, revision, expired)
  const listings = useData<Page<ListingRow>>(authorized && tab === 'listings' ? `/api/admin/listings?${new URLSearchParams({ q: query, type: kind, page: String(page) })}` : null, revision, expired)
  const accounts = useData<Page<AccountRow>>(authorized && tab === 'accounts' ? `/api/admin/accounts?${new URLSearchParams({ q: query, page: String(page) })}` : null, revision, expired)
  const loadSession = useCallback(async () => {
    setChecking(true); setSessionError('')
    try { const result = await request<{ user: Account | null }>('/api/auth/me'); setUser(result.user); setAccessLost(false) }
    catch (error) { setSessionError((error as Error).message) }
    finally { setChecking(false) }
  }, [])
  useEffect(() => { document.title = '管理控制台 · 租房版图'; void loadSession() }, [loadSession])
  useEffect(() => {
    if (!authorized) return
    const refreshSession = () => { void request<{ user: Account | null }>('/api/auth/me').then(result => { if (!result.user || result.user.role !== 'admin') { setUser(result.user); setDetail(null); setEditing(null); setConfirmation(null) } }).catch(() => {}) }
    window.addEventListener('focus', refreshSession)
    return () => window.removeEventListener('focus', refreshSession)
  }, [authorized])
  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (loginBusy) return
    setLoginBusy(true); setLoginError('')
    try { const result = await request<{ user: Account }>('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email.trim().toLowerCase(), password }) }); setUser(result.user); setAccessLost(false); setPassword(''); setSessionError(''); setRevision(r => r + 1) }
    catch (error) { setLoginError((error as Error).message) } finally { setLoginBusy(false) }
  }
  async function logout() {
    if (loginBusy) return
    setLoginBusy(true); setLoginError('')
    try { await request('/api/auth/logout', { method: 'POST' }); setUser(null); setDetail(null); setEditing(null); setConfirmation(null); setAccessLost(false); setNotice(''); setActionError('') }
    catch (error) { setLoginError((error as Error).message) } finally { setLoginBusy(false) }
  }
  function switchTab(next: Tab) { setTab(next); setPage(1); setDraft(''); setQuery(''); setKind(''); setActionError(''); setNotice('') }
  function refresh() { setRevision(r => r + 1) }
  function searched(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setQuery(draft.trim()); setPage(1); setRevision(r => r + 1) }
  async function openListing(id: string, edit = false) {
    if (opening) return
    setOpening(id); setActionError('')
    try { const item = await request<Listing>(`/api/listings/${encodeURIComponent(id)}`); if (edit) { setDetail(null); setEditing(item) } else setDetail(item) }
    catch (error) { setActionError((error as Error).message) }
    finally { setOpening('') }
  }
  async function mutate() {
    if (!confirmation || actionPending.current) return
    actionPending.current = true; setBusy(true); setActionError('')
    try {
      if (confirmation.kind === 'listing') await request(`/api/listings/${encodeURIComponent(confirmation.item.id)}`, { method: 'DELETE' })
      else await request(`/api/admin/accounts/${encodeURIComponent(confirmation.item.id)}/revoke-sessions`, { method: 'POST' })
      setNotice(confirmation.kind === 'listing' ? '房源已删除，关联上传图片已清理。' : '该账号的全部会话已撤销，下次访问需重新登录。')
      setConfirmation(null); setDetail(null); setPage(1); refresh()
    } catch (error) { setActionError((error as Error).message); if (error instanceof AdminError && [401, 403].includes(error.status)) expired(error.status) }
    finally { actionPending.current = false; setBusy(false) }
  }
  if (!authorized) return <div className="admin-root ad-gate"><div className="ad-gate-brand"><MapPin size={24} /><strong>租房版图</strong><span>ADMIN CONSOLE</span></div><section className="ad-login-card"><div className="ad-emblem"><ShieldCheck size={30} /></div><span className="ad-eyebrow">RESTRICTED ACCESS</span><h1>{checking ? '检查登录状态' : user ? '此账号无后台访问权限' : '管理员登录'}</h1><p>沿用版图账号，仅管理员可访问业务管理数据。</p>{checking ? <LoaderCircle className="spin" aria-label="正在检查" /> : sessionError ? <div role="alert"><p className="ad-error">{sessionError}</p><button className="ad-button primary" onClick={() => { void loadSession() }}>重新检查</button></div> : user ? <><p className="ad-user-email">{user.email}</p><p className="ad-muted">管理员由服务器邮箱白名单指定。若刚调整权限，请重新检查。</p><div className="ad-gate-actions"><button className="ad-button" onClick={() => { void loadSession() }}>重新检查</button><button className="ad-button primary" disabled={loginBusy} onClick={() => { void logout() }}>退出并切换账号</button></div></> : <form onSubmit={event => { void login(event) }}><label htmlFor="admin-email">邮箱地址</label><input id="admin-email" type="email" autoComplete="username" required maxLength={254} placeholder="管理员邮箱" value={email} onChange={e => setEmail(e.target.value)} disabled={loginBusy} /><label htmlFor="admin-password">密码</label><input id="admin-password" type="password" autoComplete="current-password" required maxLength={72} placeholder="输入账号密码" value={password} onChange={e => setPassword(e.target.value)} disabled={loginBusy} />{loginError && <p className="ad-error" role="alert">{loginError}</p>}<button className="ad-button primary" type="submit" disabled={loginBusy}>{loginBusy ? <LoaderCircle size={17} className="spin" /> : <ShieldCheck size={17} />}{loginBusy ? '正在验证…' : '安全登录'}</button></form>}{user && loginError && <p className="ad-error" role="alert">{loginError}</p>}<a className="ad-back-link" href="/"><ArrowLeft size={15} />返回地图 · 注册账号</a><div className="ad-login-note"><ShieldCheck size={14} />服务端权限校验 · 密码不存入本地存储</div></section><p className="ad-gate-footer">RENTAL ATLAS / OPERATIONS WORKSPACE</p></div>
  const summary = overview.data
  const currentTab = tabs.find(t => t.id === tab)!
  return <div className="admin-root ad-shell"><aside className="ad-sidebar"><a href="/" className="ad-brand"><div><MapPin size={24} /></div><span>租房版图<small>ADMIN WORKSPACE</small></span></a><p className="ad-nav-label">工作空间</p><nav aria-label="后台导航">{tabs.map(item => <button key={item.id} className={tab === item.id ? 'selected' : ''} aria-current={tab === item.id ? 'page' : undefined} onClick={() => switchTab(item.id)}><item.icon size={19} /><span>{item.title}</span>{tab === item.id && <i />}</button>)}</nav><div className="ad-sidebar-note"><ShieldCheck size={19} /><strong>管理权限已验证</strong><p>业务数据仅对管理员开放。<br />敏感密钥不会在此展示。</p></div><a href="/" className="ad-return"><ArrowLeft size={16} />返回地图<ExternalLink size={13} /></a><div className="ad-profile"><span className="ad-avatar">{user?.email[0].toUpperCase()}</span><div><strong>管理员</strong><small title={user?.email}>{user?.email}</small></div><button className="ad-icon" title="退出登录" aria-label="退出登录" disabled={loginBusy} onClick={() => { void logout() }}><LogOut size={17} /></button></div></aside><div className="ad-workspace"><header className="ad-topbar"><span>工作空间 <ChevronRight size={14} /> <strong>{currentTab.title}</strong></span><div><Status good>管理员会话</Status><a href="/" className="ad-mobile-home" aria-label="返回地图"><MapPin size={18} /></a><button className="ad-icon ad-mobile-logout" aria-label="退出登录" disabled={loginBusy} onClick={() => { void logout() }}><LogOut size={16} /></button><button className="ad-button compact" onClick={refresh} disabled={overview.loading || listings.loading || accounts.loading}><RefreshCw size={14} />刷新数据</button></div></header><main className="ad-content"><div className="ad-page-heading"><div><p className="ad-eyebrow">RENTAL ATLAS / CONSOLE</p><h1>{currentTab.title}</h1><p>{tab === 'overview' ? '看清每一条房源，以及版图的运行情况。' : tab === 'listings' ? '查看、编辑与移除全站房源，让地图上的信息保持可靠。' : tab === 'accounts' ? '查看已验证账号，必要时撤销其登录会话。' : '只展示安全的运行配置，不开放密钥和数据库操作。'}</p></div><span className="ad-environment"><Activity size={14} />业务管理控制台</span></div>
    {notice && <div className="ad-notice" role="status"><CheckCircle2 size={18} />{notice}<button aria-label="关闭提示" onClick={() => setNotice('')}><X size={16} /></button></div>}
    {actionError && !confirmation && <div className="ad-error-banner" role="alert">{actionError}<button className="ad-icon" onClick={() => setActionError('')} aria-label="关闭错误提示"><X size={16} /></button></div>}
    {loginError && <div className="ad-error-banner" role="alert">{loginError}</div>}
    {(tab === 'overview' || tab === 'system') && <Feedback loading={overview.loading} error={overview.error} retry={refresh} />}
    {tab === 'overview' && summary && <><section className="ad-stats" aria-label="业务统计">{[{ label: '全站房源', value: summary.listings, hint: '地图上已发布的房源', icon: Building2 }, { label: '已注册账号', value: summary.accounts, hint: '完成邮箱验证的账号', icon: Users }, { label: '有效登录会话', value: summary.activeSessions, hint: '未过期的登录会话，非在线人数', icon: ShieldCheck }, { label: '近 7 天新房源', value: summary.recentListings, hint: '最近一周的新增记录', icon: Activity }].map((item, index) => <article className="ad-stat" key={item.label}><div><span>{item.label}</span><item.icon size={19} /></div><strong>{money(item.value)}</strong><small><i className={`ad-dot dot-${index}`} />{item.hint}</small></article>)}</section><div className="ad-overview-grid"><section className="ad-card"><div className="ad-card-heading"><div><h2>租赁类型分布</h2><p>当前全部房源 · 按出租类型统计</p></div><Building2 size={18} /></div><div className="ad-type-chart">{['整租', '合租', '转租'].map((type, i) => { const count = summary.types[type] || 0; return <div key={type}><span><i className={`ad-dot dot-${i}`} />{type}</span><div className="ad-bar-track"><i className={`fill-${i}`} style={{ width: `${summary.listings ? count / summary.listings * 100 : 0}%` }} /></div><strong>{money(count)}</strong><small>{summary.listings ? Math.round(count / summary.listings * 100) : 0}%</small></div> })}</div><div className="ad-card-foot">没有数据时显示 0，不生成示例房源。</div></section><section className="ad-card"><div className="ad-card-heading"><div><h2>房源城市分布</h2><p>按房源数量排序</p></div><MapPin size={18} /></div><div className="ad-city-list">{summary.cities.length ? summary.cities.slice(0, 5).map((city, i) => <div key={city.name}><span className="ad-rank">{String(i + 1).padStart(2, '0')}</span><strong>{city.name || '未标注城市'}</strong><span>{money(city.count)} <small>套</small></span></div>) : <div className="ad-mini-empty">暂无城市房源数据</div>}</div></section><section className="ad-card ad-shortcuts"><div className="ad-card-heading"><div><h2>常用管理</h2><p>从这里开始维护你的版图</p></div></div><button onClick={() => switchTab('listings')}><span className="ad-shortcut-icon"><Building2 size={22} /></span><span><strong>管理全站房源</strong><small>查看详情、编辑资料、删除房源</small></span><ArrowUpRight size={19} /></button><button onClick={() => switchTab('accounts')}><span className="ad-shortcut-icon purple"><Users size={22} /></span><span><strong>查看账号与会话</strong><small>账号检索、发布数量、撤销登录</small></span><ArrowUpRight size={19} /></button></section><section className="ad-card"><div className="ad-card-heading"><div><h2>服务配置</h2><p>服务端当前配置摘要</p></div><Database size={18} /></div><div className="ad-health-list"><div><span>房源发布与管理</span><Status good={summary.system.publishing}>{summary.system.publishing ? '已启用' : '未启用'}</Status></div><div><span>注册邮件服务</span><Status good={summary.system.mailAvailable}>{summary.system.mailAvailable ? '已配置' : '未配置'}</Status></div><div><span>数据存储</span><strong>{summary.system.database}</strong></div></div><button className="ad-text-button" onClick={() => switchTab('system')}>查看系统详情 <ArrowUpRight size={14} /></button></section></div></>}
    {tab === 'listings' && <section className="ad-card ad-table-card"><div className="ad-card-heading"><div><h2>全部房源</h2><p>管理员可管理任意发布者的房源</p></div><span className="ad-count">{listings.data?.total ?? '—'} 条记录</span></div><form className="ad-filters" onSubmit={searched}><label className="ad-search"><Search size={17} /><input aria-label="搜索房源" placeholder="搜索标题、位置或发布者邮箱" value={draft} maxLength={100} onChange={e => setDraft(e.target.value)} /></label><select aria-label="租赁类型" value={kind} onChange={e => { setKind(e.target.value); setPage(1) }}><option value="">全部类型</option><option>整租</option><option>合租</option><option>转租</option></select><button className="ad-button primary" type="submit">搜索</button>{(query || kind) && <button className="ad-button" type="button" onClick={() => { setQuery(''); setDraft(''); setKind(''); setPage(1) }}>清除</button>}</form><Feedback loading={listings.loading} error={listings.error} empty={!!listings.data && !listings.data.items.length} retry={refresh} />{listings.data && !!listings.data.items.length && <div className="ad-table-scroll"><table><thead><tr><th>房源信息</th><th>租赁 / 月租</th><th>所在区域</th><th>发布者</th><th>发布时间</th><th className="ad-actions-head">操作</th></tr></thead><tbody>{listings.data.items.map(({ listing: l, ownerEmail }) => <tr key={l.id}><td><button className="ad-listing-title" onClick={() => { void openListing(l.id) }} disabled={!!opening}>{l.image ? <img src={l.image} alt="" loading="lazy" /> : <span className="ad-thumb"><Building2 size={20} /></span>}<span><strong>{l.title}</strong><small>{l.rooms} 室 · {l.area} m² · {l.community || '未填写小区'}</small></span></button></td><td><span className="ad-tag">{l.type}</span><strong className="ad-price">¥ {money(l.price)}</strong></td><td>{l.city}<small className="ad-cell-sub">{l.district}</small></td><td><span className="ad-owner" title={ownerEmail}>{ownerEmail || '历史记录 / 无关联账号'}</span></td><td className="ad-nowrap">{date(l.createdAt)}</td><td><div className="ad-row-actions"><button title="编辑房源" aria-label={`编辑 ${l.title}`} disabled={!!opening || !summary?.system.publishing} onClick={() => { void openListing(l.id, true) }}><Pencil size={16} /></button><button className="danger" title="删除房源" aria-label={`删除 ${l.title}`} disabled={!summary?.system.publishing} onClick={() => { setActionError(''); setConfirmation({ kind: 'listing', item: l }) }}><Trash2 size={16} /></button></div></td></tr>)}</tbody></table></div>}{listings.data && <Pager page={page} total={listings.data.total} size={listings.data.pageSize} change={setPage} />}{summary && !summary.system.publishing && <p className="ad-inline-note">当前部署关闭了房源管理，编辑与删除不可用。</p>}</section>}
    {tab === 'accounts' && <section className="ad-card ad-table-card"><div className="ad-card-heading"><div><h2>邮箱账号</h2><p>仅展示业务信息，不提供密码、验证码或会话令牌</p></div><span className="ad-count">{accounts.data?.total ?? '—'} 个账号</span></div><form className="ad-filters" onSubmit={searched}><label className="ad-search"><Search size={17} /><input aria-label="搜索账号" placeholder="输入邮箱搜索账号" value={draft} maxLength={100} onChange={e => setDraft(e.target.value)} /></label><button type="submit" className="ad-button primary">搜索</button>{query && <button type="button" className="ad-button" onClick={() => { setDraft(''); setQuery(''); setPage(1) }}>清除</button>}</form><Feedback loading={accounts.loading} error={accounts.error} empty={!!accounts.data && !accounts.data.items.length} retry={refresh} />{accounts.data && !!accounts.data.items.length && <div className="ad-table-scroll"><table><thead><tr><th>账号邮箱</th><th>权限角色</th><th>已发布房源</th><th>有效会话</th><th>注册日期</th><th>账号操作</th></tr></thead><tbody>{accounts.data.items.map(account => <tr key={account.id}><td><div className="ad-account-cell"><span className="ad-avatar">{account.email[0].toUpperCase()}</span><span><strong>{account.email}</strong><small>邮箱已验证 · {date(account.verifiedAt)}</small></span></div></td><td><span className={`ad-role ${account.role}`}>{account.role === 'admin' ? '管理员' : '普通用户'}</span></td><td>{money(account.listingCount)} 套</td><td>{account.activeSessions}</td><td>{date(account.createdAt)}</td><td><button className="ad-button compact" disabled={account.role === 'admin' || !account.activeSessions} title={account.role === 'admin' ? '为避免锁定后台，不允许撤销管理员会话' : '撤销该账号全部登录会话'} onClick={() => { setActionError(''); setConfirmation({ kind: 'sessions', item: account }) }}><LogOut size={14} />撤销会话</button></td></tr>)}</tbody></table></div>}{accounts.data && <Pager page={page} total={accounts.data.total} size={accounts.data.pageSize} change={setPage} />}<p className="ad-inline-note"><ShieldCheck size={15} />撤销会话不等于封禁，用户仍可重新登录。管理员权限由服务器白名单配置，后台不可提升权限。</p></section>}
    {tab === 'system' && summary && <><section className="ad-card"><div className="ad-card-heading"><div><h2>运行与配置摘要</h2><p>数据请求已成功连接数据库；以下为配置状态，并非外部服务连通性检测。</p></div><Status good>数据连接正常</Status></div><div className="ad-system-grid">{[{ label: '数据库引擎', value: summary.system.database, icon: Database }, { label: '行政区索引', value: `${money(summary.regions)} 个区域`, icon: MapPin }, { label: '已注册管理员', value: `${summary.system.adminCount} 个账号`, icon: ShieldCheck }, { label: '业务接口', value: summary.system.publishing ? '允许发布 / 编辑 / 删除' : '仅允许读取', icon: Building2 }, { label: '注册邮件', value: summary.system.mailAvailable ? '发信服务已配置' : '发信服务未配置', icon: Activity }, { label: '会话访问', value: 'Cookie 登录 + 服务端角色校验', icon: Server }].map(item => <div key={item.label}><item.icon size={20} /><span><small>{item.label}</small><strong>{item.value}</strong></span></div>)}</div></section><section className="ad-card ad-security-card"><ShieldCheck size={30} /><div><h2>安全边界</h2><p>此后台用于业务运营，不是数据库管理器。不会展示数据库连接串、SMTP 密钥、密码散列或原始会话信息。</p><ul><li>每个管理接口单独检查管理员权限，前端隐藏按钮不是权限边界。</li><li>编辑房源复用原有资料校验与图片上传规则；删除前必须二次确认。</li><li>账号只允许查看与撤销普通用户会话，不开放删除账号或修改角色。</li><li>服务开关、发信配置及管理员名单需在服务器配置中调整并重启生效。</li></ul></div></section></>}
    <footer className="ad-footer"><span>RENTAL ATLAS · 管理控制台</span><a href="http://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer" className="ad-filing">桂ICP备2026030985号</a><span>最小权限 · 真实业务数据</span></footer></main></div>
    {detail && <Dialog title="房源详情" close={() => setDetail(null)} wide><div className="ad-detail">{!!detail.images?.length && <div className="ad-detail-photos">{detail.images.map((image, i) => <img key={image} src={image} alt={`房源照片 ${i + 1}`} />)}</div>}<span className="ad-tag">{detail.type}</span><h2>{detail.title}</h2><strong className="ad-detail-price">¥ {money(detail.price)} <small>/ 月</small></strong><p className="ad-muted">{detail.city} · {detail.district} · {detail.area} m² · {detail.rooms} 室</p><p className="ad-detail-description">{detail.description}</p><dl><dt>地址 / 小区</dt><dd>{detail.address || detail.community || '未填写'}</dd><dt>联系方式</dt><dd>{detail.contact}</dd><dt>房源编号</dt><dd>{detail.id}</dd></dl><div className="ad-dialog-actions"><button className="ad-button" onClick={() => setDetail(null)}>关闭</button><button className="ad-button primary" disabled={!summary?.system.publishing} onClick={() => { setEditing(detail); setDetail(null) }}><Pencil size={15} />编辑资料</button></div></div></Dialog>}
    {editing && <PublicationForm key={editing.id} existing={editing} region={{ code: editing.districtCode, name: editing.district, level: 'district', parent: editing.cityCode, center: [editing.longitude, editing.latitude], hasChildren: false } satisfies Region} position={[editing.longitude, editing.latitude]} hidden={false} onCancel={() => setEditing(null)} onReselect={() => {}} onPublished={() => { setEditing(null); setNotice('房源资料已更新。'); refresh() }} onLoginRequired={() => expired(401)} />}
    {confirmation && <Dialog title={confirmation.kind === 'listing' ? '确认删除房源' : '确认撤销登录会话'} close={() => { setConfirmation(null); setActionError('') }} busy={busy}><div className="ad-confirm-body"><span className="ad-confirm-icon">{confirmation.kind === 'listing' ? <Trash2 size={26} /> : <LogOut size={26} />}</span><h3>{confirmation.kind === 'listing' ? confirmation.item.title : confirmation.item.email}</h3><p>{confirmation.kind === 'listing' ? '将永久删除此房源及关联上传图片，删除后无法在后台恢复。请确认已备份需要保留的信息。' : '将立即使此账号现有登录会话失效，不会删除账号或房源，也不会修改密码。用户之后仍可重新登录。'}</p>{actionError && <p className="ad-error" role="alert">{actionError}</p>}<div className="ad-dialog-actions"><button className="ad-button" disabled={busy} onClick={() => { setConfirmation(null); setActionError('') }}>取消</button><button className="ad-button destructive" disabled={busy} onClick={() => { void mutate() }}>{busy && <LoaderCircle size={15} className="spin" />}{busy ? '处理中…' : confirmation.kind === 'listing' ? '确认永久删除' : '确认撤销会话'}</button></div></div></Dialog>}
  </div>
}
