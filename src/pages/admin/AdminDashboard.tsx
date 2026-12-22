import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Package, ShoppingCart, DollarSign, Clock, AlertTriangle, Plus, Eye, Loader2, RefreshCw } from 'lucide-react';
import { adminRoutes } from '@/lib/adminPath';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Legend, Tooltip, ResponsiveContainer } from 'recharts';
import { getOrders, getProducts, type ApiOrder } from '@/services/api';
import { getDashboardStats, type DashboardStats } from '@/pages/admin/orders/ordersApi';
import type { Product } from '@/types';

const statusColors: Record<string, string> = {
  pending: 'bg-amber-100 text-amber-800',
  confirmed: 'bg-blue-100 text-blue-800',
  processing: 'bg-purple-100 text-purple-800',
  shipped: 'bg-indigo-100 text-indigo-800',
  delivered: 'bg-emerald-100 text-emerald-800',
  cancelled: 'bg-red-100 text-red-800',
};

const statusLabels: Record<string, string> = {
  pending: 'Pending', confirmed: 'Confirmed', processing: 'Processing',
  shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled',
};

const taka = (n: number) => `৳${n.toLocaleString('en-IN')}`;

export default function AdminDashboard() {
  const [orders, setOrders] = useState<ApiOrder[]>([]);
  const [allProducts, setAllProducts] = useState<Product[]>([]);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => { loadData(); }, []);

  const loadData = async () => {
    setLoading(true);
    // Totals come from the server over every order; the order list below is only the latest page.
    const [ordersData, productsData, statsData] = await Promise.all([
      getOrders().catch(() => [] as ApiOrder[]),
      getProducts({ fresh: true }).catch(() => [] as Product[]),
      getDashboardStats().catch(() => null),
    ]);
    setOrders(ordersData);
    setAllProducts(productsData);
    setStats(statsData);
    setLoading(false);
  };

  const lowStock = allProducts.filter(p => p.stock > 0 && p.stock < 5);
  const statValue = (value: (s: DashboardStats) => string) => (loading ? '...' : stats ? value(stats) : '—');

  const revenueData = (stats?.last7 ?? []).map(({ date, revenue, waiting }) => ({
    day: new Date(`${date}T00:00:00`).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' }),
    revenue, waiting,
  }));

  const recentOrders = orders.slice(0, 5);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="!mb-0">Dashboard</h2>
        <div className="flex gap-2">
          <Link to={adminRoutes.products} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors">
            <Plus className="w-3.5 h-3.5 shrink-0" /> Add Product
          </Link>
          <Link to={adminRoutes.orders} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border rounded-lg hover:bg-secondary transition-colors">
            <Eye className="w-3.5 h-3.5 shrink-0" /> View Orders
          </Link>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Confirmed sales', value: statValue((s) => taka(s.revenue)), hint: stats && `${stats.confirmedCount} orders`, icon: DollarSign, color: 'text-emerald-600 bg-emerald-50' },
          { label: 'Waiting for your call', value: statValue((s) => taka(s.pendingValue)), hint: stats && `${stats.pendingCount} orders, not sales yet`, icon: Clock, color: 'text-amber-600 bg-amber-50' },
          { label: 'All orders', value: statValue((s) => s.orderCount.toString()), hint: stats && `${stats.closedCount} cancelled or returned`, icon: ShoppingCart, color: 'text-blue-600 bg-blue-50' },
          { label: 'Products', value: allProducts.length.toString(), hint: null, icon: Package, color: 'text-purple-600 bg-purple-50' },
        ].map(stat => (
          <div key={stat.label} className="bg-card border rounded-xl p-4">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs text-muted-foreground font-medium">{stat.label}</span>
              <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${stat.color}`}>
                <stat.icon className="w-4 h-4" />
              </div>
            </div>
            <p className="text-xl font-heading font-bold">{stat.value}</p>
            {stat.hint && <p className="mt-0.5 text-xs text-muted-foreground">{stat.hint}</p>}
          </div>
        ))}
      </div>

      {/* Chart + Low Stock */}
      <div className="grid lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-card border rounded-xl p-4 md:p-5">
          <h3 className="text-sm font-heading font-semibold mb-4">Last 7 days, by order date</h3>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={revenueData}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="day" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip formatter={(v: number, name: string) => [taka(v), name]} />
              <Legend wrapperStyle={{ fontSize: 12 }} formatter={(name: string) => <span className="text-foreground">{name}</span>} />
              <Bar dataKey="revenue" name="Confirmed sales" stackId="day" fill="hsl(var(--primary))" />
              <Bar dataKey="waiting" name="Waiting for your call" stackId="day" fill="hsl(var(--muted-foreground) / 0.35)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="bg-card border rounded-xl p-4 md:p-5">
          <h3 className="text-sm font-heading font-semibold mb-4 inline-flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" /> Low Stock
          </h3>
          {lowStock.length > 0 ? (
            <div className="space-y-2">
              {lowStock.map(p => (
                <div key={p.id} className="flex items-center justify-between text-sm p-2.5 rounded-lg bg-amber-50">
                  <span className="truncate pr-2">{p.name}</span>
                  <span className="text-xs font-bold text-amber-700 shrink-0">{p.stock} left</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No low stock items</p>
          )}
        </div>
      </div>

      {/* Recent Orders */}
      <div className="bg-card border rounded-xl overflow-hidden">
        <div className="flex items-center justify-between p-4 border-b">
          <h3 className="text-sm font-heading font-semibold !mb-0">Recent Orders</h3>
          <div className="flex items-center gap-2">
            <button onClick={loadData} className="p-1.5 rounded hover:bg-secondary" title="Refresh">
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <Link to={adminRoutes.orders} className="inline-flex min-h-6 items-center text-xs text-primary hover:underline font-medium">View All →</Link>
          </div>
        </div>
        {loading ? (
          <div className="flex items-center justify-center py-10"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
        ) : recentOrders.length === 0 ? (
          <div className="text-center py-10">
            <p className="text-sm text-muted-foreground">No orders found</p>
            <p className="text-xs text-muted-foreground mt-1">Orders show here when customers order</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-secondary/30">
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">Order</th>
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">Customer</th>
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">Phone</th>
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">Total</th>
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">Status</th>
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">Date</th>
                </tr>
              </thead>
              <tbody>
                {recentOrders.map(order => (
                  <tr key={order.order_id} className="border-b last:border-0 hover:bg-secondary/20 transition-colors">
                    <td className="px-4 py-3 font-mono font-medium text-xs">{order.order_id}</td>
                    <td className="px-4 py-3">{order.customer_name}</td>
                    <td className="px-4 py-3 text-muted-foreground">{order.customer_phone}</td>
                    <td className="px-4 py-3 font-medium">৳{Number(order.total).toLocaleString()}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-medium ${statusColors[order.status] || 'bg-gray-100 text-gray-800'}`}>
                        {statusLabels[order.status] || order.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{new Date(order.created_at).toLocaleDateString('bn-BD')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
