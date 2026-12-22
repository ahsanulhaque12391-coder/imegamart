import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, Outlet, useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { getAdminRoutes } from '@/lib/adminPath';
import { toast } from 'sonner';
import { adminLogout, getAdminSession } from '@/lib/adminAuth';
import { authFetch } from '@/lib/apiFetch';
import { getSiteSettings, useSiteSettingsStore } from '@/lib/siteSettings';
import { useAdminPwaManifest } from '@/lib/adminPwa';
import {
  LayoutDashboard, Package, ShoppingCart, FolderOpen, Ticket,
  Truck, ShieldAlert, FileText, Settings, LogOut, Menu, X,
  Activity, HardDrive, CreditCard, ScrollText, Palette, MessageSquare, Mail,
  ChevronLeft, ShieldCheck, Inbox, Database, Wallet, Flame, ExternalLink,
} from 'lucide-react';
// Brand tile mark (public/brand) replaces the old bundled admin-logo.png.
const adminLogo = '/brand/imm-app-icon.svg';

function useAdminRoutes() {
  const adminPath = useSiteSettingsStore((s) => s.settings.adminPath);
  return useMemo(() => getAdminRoutes(adminPath), [adminPath]);
}

/**
 * Admin shell in the new storefront's language: #f8f9fa ground with a pink
 * glow, white rounded cards, red-gradient active states. Phones get a left
 * drawer plus a bottom bar (Dashboard · Orders · Products · Content · Menu)
 * so the panel works as a home-screen shortcut; see useAdminPwaManifest.
 */
export default function AdminLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const session = getAdminSession();
  const settings = getSiteSettings();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const role = session?.role || 'admin';
  const routes = useAdminRoutes();
  useAdminPwaManifest();

  const navItems = useMemo(() => [
    { group: '', label: 'Dashboard', icon: LayoutDashboard, href: routes.dashboard },
    { group: 'Sales', label: 'Orders', icon: ShoppingCart, href: routes.orders },
    { group: 'Sales', label: 'Leads', icon: Inbox, href: routes.leads },
    { group: 'Sales', label: 'Money', icon: Wallet, href: routes.money },
    { group: 'Sales', label: 'Transactions', icon: CreditCard, href: routes.payments },
    { group: 'Sales', label: 'Fraud Checker', icon: ShieldAlert, href: routes.fraud },
    { group: 'Sales', label: 'Order Guard & SMS', icon: ShieldCheck, href: routes.orderGuard },
    { group: 'Catalogue', label: 'Products', icon: Package, href: routes.products },
    { group: 'Catalogue', label: 'Categories', icon: FolderOpen, href: routes.categories },
    { group: 'Catalogue', label: 'Coupons', icon: Ticket, href: routes.coupons },
    { group: 'Catalogue', label: 'Reviews', icon: MessageSquare, href: routes.reviews },
    { group: 'Site', label: 'Content', icon: FileText, href: routes.content },
    { group: 'Site', label: 'Themes', icon: Palette, href: routes.themes },
    { group: 'Site', label: 'Subscribers', icon: Mail, href: routes.subscribers },
    { group: 'Site', label: 'Courier & Payment', icon: Truck, href: routes.courier },
    { group: 'Site', label: 'Settings', icon: Settings, href: routes.settings },
    { group: 'System', label: 'System Monitor', icon: Activity, href: routes.systemMonitor },
    { group: 'System', label: 'Database', icon: Database, href: routes.database },
    { group: 'System', label: 'System Logs', icon: ScrollText, href: routes.systemLogs },
    { group: 'System', label: 'Backups', icon: HardDrive, href: routes.backups },
  ], [routes]);

  const visibleNavItems = useMemo(() => navItems.filter(item => {
    if (role === 'admin') return true;
    if (role === 'moderator') return ![routes.settings, routes.backups, routes.systemLogs, routes.systemMonitor, routes.database, routes.themes, routes.courier].includes(item.href);
    return [routes.dashboard, routes.orders].includes(item.href);
  }), [role, navItems, routes]);

  useEffect(() => {
    const allowed = visibleNavItems.some(item => item.href === routes.dashboard ? location.pathname === routes.dashboard : location.pathname.startsWith(item.href));
    if (!allowed) {
      navigate(routes.dashboard, { replace: true });
    }
  }, [location.pathname, navigate, visibleNavItems, routes]);

  // Once per sign-in, an admin's panel adds any table, column or index the code
  // expects but the database lacks. Admin → Database shows the details.
  useEffect(() => {
    if (role !== 'admin') return;
    try {
      if (sessionStorage.getItem('im_schema_autoheal') === '1') return;
      sessionStorage.setItem('im_schema_autoheal', '1');
    } catch {
      // Storage blocked: the check still runs, once per page load.
    }
    authFetch('/api/admin/database.php', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'autoheal' }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        const d = body?.data;
        if (d?.repaired && d.added > 0) toast.success(`Database: ${d.added} missing item(s) were added automatically`);
        if (d?.remaining > 0) toast.error('Database: some items could not be added. Open Database for details.');
      })
      .catch(() => { /* the Database page reports problems itself */ });
  }, [role]);

  const handleLogout = () => {
    void adminLogout();
    navigate(routes.login);
  };

  const isActive = (href: string) => {
    if (href === routes.dashboard) return location.pathname === href;
    return location.pathname.startsWith(href);
  };

  const currentLabel = visibleNavItems.find((item) => isActive(item.href))?.label || 'Admin';
  const bottomItems = [
    { label: 'Dashboard', icon: LayoutDashboard, href: routes.dashboard },
    { label: 'Orders', icon: ShoppingCart, href: routes.orders },
    { label: 'Products', icon: Package, href: routes.products },
    { label: 'Content', icon: FileText, href: routes.content },
  ].filter((item) => visibleNavItems.some((v) => v.href === item.href));

  return (
    <>
      <Helmet>
        <title>{currentLabel} | {settings.siteName} Admin</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      <div className="relative flex h-[100dvh] bg-[#f8f9fa]">
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-64 bg-[radial-gradient(60%_100%_at_50%_0%,rgba(215,26,40,0.10),transparent)]" />
        {/* Sidebar / left drawer */}
        <aside className={`fixed inset-y-0 left-0 z-50 flex w-[85%] max-w-[288px] flex-col border-r border-gray-100 bg-white shadow-2xl transition-transform duration-300 ease-out md:relative md:shadow-none ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        } md:translate-x-0 ${collapsed ? 'md:w-[72px]' : 'md:w-64'}`}>
          <div className={`flex h-16 shrink-0 items-center border-b border-gray-100 px-4 ${collapsed ? 'md:justify-center' : 'justify-between'}`}>
            <div className="flex min-w-0 items-center gap-2.5">
              <img src={adminLogo} alt="" className="h-9 w-9 shrink-0 rounded-xl object-contain" />
              {!collapsed && (
                <span className="min-w-0 leading-tight">
                  <span className="block truncate font-heading text-sm font-bold tracking-tight">{settings.siteName}</span>
                  <span className="block text-[11px] font-semibold uppercase tracking-wider text-primary">Admin Panel</span>
                </span>
              )}
            </div>
            <button type="button" onClick={() => setSidebarOpen(false)} aria-label="Close menu"
              className="rounded-full p-2 text-gray-500 transition hover:bg-gray-100 md:hidden">
              <X className="h-5 w-5" />
            </button>
          </div>

          <nav className="flex-1 space-y-0.5 overflow-y-auto overscroll-contain p-2.5" aria-label="Admin">
            {visibleNavItems.map((item, i) => (
              <Fragment key={item.href}>
                {item.group && item.group !== visibleNavItems[i - 1]?.group && (
                  collapsed
                    ? <hr className="my-2 hidden border-gray-100 md:block" />
                    : <p className="px-3 pb-1 pt-3.5 text-[10.5px] font-bold uppercase tracking-wider text-gray-400">{item.group}</p>
                )}
                <Link
                  to={item.href}
                  onClick={() => setSidebarOpen(false)}
                  title={collapsed ? item.label : undefined}
                  aria-current={isActive(item.href) ? 'page' : undefined}
                  className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13.5px] font-semibold transition-colors ${collapsed ? 'md:justify-center md:px-2' : ''} ${
                    isActive(item.href)
                      ? 'bg-gradient-to-r from-[#a8131e] to-primary text-white shadow-[0_6px_16px_-4px_rgba(215,26,40,.45)]'
                      : 'text-gray-600 hover:bg-[#fdeef0] hover:text-primary'
                  }`}
                >
                  <item.icon className="h-[18px] w-[18px] shrink-0" strokeWidth={isActive(item.href) ? 2.1 : 1.8} aria-hidden="true" />
                  <span className={collapsed ? 'md:hidden' : 'truncate'}>{item.label}</span>
                </Link>
              </Fragment>
            ))}
          </nav>

          <div className="hidden shrink-0 border-t border-gray-100 p-2.5 md:block">
            <button type="button" onClick={() => setCollapsed(!collapsed)}
              className="flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-gray-400 transition hover:bg-gray-50 hover:text-gray-600">
              <ChevronLeft className={`h-4 w-4 transition-transform ${collapsed ? 'rotate-180' : ''}`} />
              {!collapsed && <span>Collapse</span>}
            </button>
          </div>

          <div className="shrink-0 border-t border-gray-100 p-3">
            {!collapsed && (
              <div className="px-2 pb-2">
                <div className="truncate text-[12px] font-medium text-gray-700">{session?.email}</div>
                <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary/70">{role}</div>
              </div>
            )}
            <button type="button" onClick={handleLogout} title={collapsed ? 'Logout' : undefined}
              className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13.5px] font-semibold text-gray-600 transition hover:bg-red-50 hover:text-destructive ${collapsed ? 'md:justify-center md:px-2' : ''}`}>
              <LogOut className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
              <span className={collapsed ? 'md:hidden' : ''}>Logout</span>
            </button>
          </div>
        </aside>

        {sidebarOpen && <div className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm md:hidden" onClick={() => setSidebarOpen(false)} aria-hidden="true" />}

        {/* Main */}
        <div className="relative flex min-w-0 flex-1 flex-col">
          <header className="flex h-14 shrink-0 items-center gap-2 border-b border-gray-100 bg-white/85 px-3 backdrop-blur-xl sm:px-4 md:h-16 md:px-6">
            <button type="button" onClick={() => setSidebarOpen(true)} aria-label="Open menu"
              className="rounded-xl p-2 text-gray-700 transition hover:bg-[#fdeef0] hover:text-primary md:hidden">
              <Menu className="h-6 w-6" strokeWidth={1.8} />
            </button>
            <h1 className="!mb-0 min-w-0 flex-1 truncate font-heading !text-[15px] font-bold tracking-tight md:!text-base">
              {currentLabel}
            </h1>
            <a href={settings.hotOffer.link || '/shop?offer=1'} target="_blank" rel="noopener noreferrer"
              className="hidden h-9 shrink-0 items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#a8131e] to-primary px-3 text-xs font-bold text-white shadow-[0_6px_16px_-4px_rgba(215,26,40,.45)] transition hover:brightness-105 sm:inline-flex">
              <Flame className="h-4 w-4" aria-hidden="true" /> Hot Offer
            </a>
            <a href="/" target="_blank" rel="noopener noreferrer"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-700 transition hover:border-primary hover:text-primary">
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">View site</span>
            </a>
          </header>
          <main className="min-w-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-24 sm:p-5 md:p-6 md:pb-8 lg:p-8">
            <Outlet />
          </main>

          {/* Phone bottom bar */}
          <nav aria-label="Admin quick navigation"
            className="fixed inset-x-0 bottom-0 z-40 grid rounded-t-3xl border-t border-gray-100 bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_24px_rgba(15,23,42,0.08)] backdrop-blur-xl md:hidden"
            style={{ gridTemplateColumns: `repeat(${bottomItems.length + 1}, minmax(0, 1fr))` }}>
            {bottomItems.map((item) => (
              <Link key={item.href} to={item.href} aria-current={isActive(item.href) ? 'page' : undefined}
                className={`flex min-w-0 flex-col items-center justify-center gap-1 px-1 pb-2 pt-2.5 ${isActive(item.href) ? 'text-primary' : 'text-slate-500'}`}>
                <item.icon className="h-[21px] w-[21px]" strokeWidth={isActive(item.href) ? 2.1 : 1.8} aria-hidden="true" />
                <span className={`text-[10.5px] leading-none ${isActive(item.href) ? 'font-bold' : 'font-medium'}`}>{item.label}</span>
              </Link>
            ))}
            <button type="button" onClick={() => setSidebarOpen(true)}
              className="flex min-w-0 flex-col items-center justify-center gap-1 px-1 pb-2 pt-2.5 text-slate-500">
              <Menu className="h-[21px] w-[21px]" strokeWidth={1.8} aria-hidden="true" />
              <span className="text-[10.5px] font-medium leading-none">Menu</span>
            </button>
          </nav>
        </div>
      </div>
    </>
  );
}
