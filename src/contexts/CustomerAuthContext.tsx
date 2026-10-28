import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react';
import { authFetch } from '@/lib/apiFetch';

export interface Customer {
  id: number;
  name: string;
  email: string;
  phone?: string;
  address?: string;
}

interface CustomerAuthContextType {
  customer: Customer | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (name: string, email: string, password: string, phone?: string) => Promise<void>;
  logout: () => void;
  updateProfile: (data: Partial<Customer>) => Promise<void>;
}

const CustomerAuthContext = createContext<CustomerAuthContextType | null>(null);

const API = '/api/customer-auth.php';

export function CustomerAuthProvider({ children }: { children: ReactNode }) {
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [loading, setLoading] = useState(true);

  // Auth rides on the httpOnly `im_customer_token` cookie (C1); no token is read
  // or stored client-side. The session is hydrated by asking the server on load.
  const verify = useCallback(async () => {
    try {
      const res = await authFetch(API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'verify' }),
      });
      const json = await res.json();
      if (json.valid && json.customer) {
        setCustomer(json.customer);
      } else {
        setCustomer(null);
      }
    } catch {
      setCustomer(null);
    }
    setLoading(false);
  }, []);

  useEffect(() => { verify(); }, [verify]);

  const login = async (email: string, password: string) => {
    const res = await authFetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'login', email, password }),
    });
    const json = await res.json().catch(() => ({})) as { error?: string; customer?: Customer };
    if (!res.ok || !json.customer) throw new Error(json.error || 'Login failed. Please check your email and password.');
    setCustomer(json.customer);
  };

  const signup = async (name: string, email: string, password: string, phone?: string) => {
    const res = await authFetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'signup', name, email, password, phone }),
    });
    let json: { error?: string; customer: Customer };
    try {
      json = await res.json();
    } catch {
      throw new Error('The server sent an invalid response');
    }
    if (!res.ok) throw new Error(json.error || 'Signup failed');
    setCustomer(json.customer);
  };

  const logout = () => {
    authFetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'logout' }),
    }).catch(() => {});
    setCustomer(null);
  };

  const updateProfile = async (data: Partial<Customer>) => {
    if (!customer) throw new Error('Not logged in');
    const res = await authFetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'update_profile', ...data }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Update failed');
    // Refresh customer data
    await verify();
  };

  return (
    <CustomerAuthContext.Provider value={{ customer, loading, login, signup, logout, updateProfile }}>
      {children}
    </CustomerAuthContext.Provider>
  );
}

export function useCustomerAuth() {
  const ctx = useContext(CustomerAuthContext);
  if (!ctx) throw new Error('useCustomerAuth must be used within CustomerAuthProvider');
  return ctx;
}
