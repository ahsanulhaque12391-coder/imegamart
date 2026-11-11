import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, Outlet, useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { getAdminRoutes } from '@/lib/adminPath';
import { toast } from 'sonner';
import { adminLogout, getAdminSession } from '@/lib/adminAuth';
import { authFetch } from '@/lib/apiFetch';
import { getSiteSettings, useSiteSettingsStore } from '@/lib/siteSettings';
import {
  LayoutDashboard, Package, ShoppingCart, FolderOpen, Ticket,
  Truck, ShieldAlert, FileText, Settings, LogOut, Menu, X,
  Activity, HardDrive, CreditCard, ScrollText, Palette, MessageSquare, Mail,
  ChevronLeft, ShieldCheck, Inbox, Database, Wallet,
} from 'lucide-react';
// Brand tile mark (public/brand) replaces the old bundled admin-logo.png.
const adminLogo = '/brand/imm-app-icon.svg';

function useAdminRoutes() {
  const adminPath = useSiteSettingsStore((s) => s.settings.adminPath);
  return useMemo(() => getAdminRoutes(adminPath), [adminPath]);
}

export default function AdminLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const session = getAdminSession();
  const settings = getSiteSettings();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const role = session?.role || 'admin';
  const routes = useAdminRoutes();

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
    if (role === 'moderator') return ![routes.settings, routes.backups, routes.systemLogs, routes.systemMonitor, routes.database, routes.themes].includes(item.href);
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

  return (
    <>
      <Helmet>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      <div className="flex h-screen bg-secondary/15">
        {/* Sidebar */}
        <aside className={`fixed inset-y-0 left-0 z-50 bg-background/95 backdrop-blur-2xl border-r border-border/10 flex flex-col transition-all duration-500 ease-out md:relative ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        } md:translate-x-0 ${collapsed ? 'w-[68px]' : 'w-64'}`}>
          {/* Logo */}
          <div className={`flex items-center ${collapsed ? 'justify-center' : 'justify-between'} px-4 py-4 border-b border-border/10`}>
            {!collapsed && (
              <div className="flex items-center gap-2.5">
                <img src={adminLogo} alt="Admin" className="w-8 h-8 rounded-xl object-contain shrink-0" />
                <span className="font-heading font-bold text-sm tracking-tight">Admin</span>
              </div>
            )}
            {collapsed && (
              <img src={adminLogo} alt="Admin" className="w-8 h-8 rounded-xl object-contain" />
            )}
            <button type="button" onClick={() => setSidebarOpen(false)} aria-label="Close menu" className="md:hidden p-1.5 rounded-xl hover:bg-secondary/50 transition-all duration-500">
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Nav */}
          <nav className="flex-1 p-2 space-y-0.5 overflow-y-auto">
            {visibleNavItems.map((item, i) => (
              <Fragment key={item.href}>
              {item.group && item.group !== visibleNavItems[i - 1]?.group && (
                collapsed
                  ? <hr className="my-1.5 border-border/40" />
                  : <p className="px-3 pt-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">{item.group}</p>
              )}
              <Link
                to={item.href}
                onClick={() => setSidebarOpen(false)}
                title={collapsed ? item.label : undefined}
                className={`flex items-center gap-2.5 ${collapsed ? 'justify-center px-2' : 'px-3'} py-2.5 rounded-xl text-[13px] font-medium transition-all duration-500 ${
                  isActive(item.href)
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:bg-secondary/50 hover:text-foreground'
                }`}
              >
                <item.icon className="w-4 h-4 shrink-0" />
                {!collapsed && item.label}
              </Link>
              </Fragment>
            ))}
          </nav>

          {/* Collapse toggle (desktop) */}
          <div className="hidden md:block px-2 py-2 border-t border-border/10">
            <button onClick={() => setCollapsed(!collapsed)}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs text-muted-foreground/50 hover:bg-secondary/50 transition-all duration-500">
              <ChevronLeft className={`w-3.5 h-3.5 transition-transform duration-500 ${collapsed ? 'rotate-180' : ''}`} />
              {!collapsed && <span>Collapse</span>}
            </button>
          </div>

          {/* User */}
          <div className={`p-3 border-t border-border/10 ${collapsed ? 'px-2' : ''}`}>
            {!collapsed && (
              <>
                <div className="text-[11px] text-muted-foreground/40 mb-0.5 px-3 truncate">{session?.email}</div>
                <div className="text-[9px] uppercase tracking-[0.25em] text-primary/60 px-3 mb-2">{role}</div>
              </>
            )}
            <button onClick={handleLogout}
              title={collapsed ? 'Logout' : undefined}
              className={`flex items-center gap-2.5 ${collapsed ? 'justify-center px-2' : 'px-3'} py-2.5 rounded-xl text-[13px] font-medium text-destructive/60 hover:bg-destructive/5 hover:text-destructive transition-all duration-500 w-full`}>
              <LogOut className="w-4 h-4 shrink-0" />
              {!collapsed && 'Logout'}
            </button>
          </div>
        </aside>

        {/* Mobile overlay */}
        {sidebarOpen && <div className="fixed inset-0 z-40 bg-foreground/20 backdrop-blur-sm md:hidden" onClick={() => setSidebarOpen(false)} />}

        {/* Main */}
        <div className="flex-1 flex flex-col min-w-0">
          <header className="h-14 md:h-16 border-b border-border/10 bg-background/80 backdrop-blur-2xl flex items-center px-4 md:px-6 gap-3 shrink-0">
            <button type="button" onClick={() => setSidebarOpen(true)} aria-label="Open menu" className="md:hidden p-2 rounded-xl hover:bg-secondary/50 transition-all duration-500">
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="!text-sm !mb-0 font-heading font-bold truncate tracking-tight">{settings.siteName} Admin</h1>
          </header>
          <main className="flex-1 overflow-y-auto p-4 md:p-6 lg:p-8">
            <Outlet />
          </main>
        </div>
      </div>
    </>
  );
}
