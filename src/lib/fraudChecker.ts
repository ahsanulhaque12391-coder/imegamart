// ⚠️ NON-AUTHORITATIVE: this fraud store lives entirely in the admin's browser
// localStorage. It is per-device (not shared between admins/devices) and can be
// edited by anyone with access to that browser, so it MUST NOT be the sole gate
// for blocking orders/COD. Treat it as an advisory UI aid; the authoritative
// fraud/risk decision belongs server-side (`public/api/fraud-check.php`).

const FRAUD_DATA_KEY = 'imegamart_fraud_data';

export interface FraudRecord {
  phone: string;
  totalOrders: number;
  completedOrders: number;
  cancelledOrders: number;
  returnedOrders: number;
  totalSpent: number;
  lastOrderDate: string;
  isBlacklisted: boolean;
  blacklistReason?: string;
  notes: string[];
  riskScore: number; // 0-100, higher = riskier
}

export interface FraudData {
  records: Record<string, FraudRecord>; // phone -> record
  settings: FraudSettings;
}

export interface FraudSettings {
  autoblockAfterCancels: number; // auto-blacklist after X cancellations
  autoblockAfterReturns: number;
  highRiskThreshold: number; // score above this = high risk
  mediumRiskThreshold: number;
  codBlockForHighRisk: boolean; // block COD for high-risk customers
  enabled: boolean;
}

const defaults: FraudData = {
  records: {},
  settings: {
    autoblockAfterCancels: 3,
    autoblockAfterReturns: 2,
    highRiskThreshold: 70,
    mediumRiskThreshold: 40,
    codBlockForHighRisk: true,
    enabled: true,
  },
};

export function getFraudData(): FraudData {
  try {
    const data = localStorage.getItem(FRAUD_DATA_KEY);
    if (!data) return defaults;
    const parsed = JSON.parse(data);
    return {
      records: parsed.records || {},
      settings: { ...defaults.settings, ...parsed.settings },
    };
  } catch {
    return defaults;
  }
}

export function saveFraudData(data: FraudData) {
  localStorage.setItem(FRAUD_DATA_KEY, JSON.stringify(data));
}

// ─── Risk Score Calculation ───

function calculateRiskScore(record: Omit<FraudRecord, 'riskScore'>): number {
  let score = 0;

  // Cancel ratio
  if (record.totalOrders > 0) {
    const cancelRatio = record.cancelledOrders / record.totalOrders;
    score += cancelRatio * 40; // max 40 points
  }

  // Return ratio
  if (record.totalOrders > 0) {
    const returnRatio = record.returnedOrders / record.totalOrders;
    score += returnRatio * 30; // max 30 points
  }

  // Low completion rate
  if (record.totalOrders >= 3 && record.completedOrders === 0) {
    score += 20;
  }

  // New customer with no history (slight risk for COD)
  if (record.totalOrders === 0) {
    score += 15;
  }

  // Blacklisted = max
  if (record.isBlacklisted) {
    score = 100;
  }

  return Math.min(100, Math.round(score));
}

// ─── Public API ───

export function checkPhone(phone: string): FraudRecord {
  const data = getFraudData();
  const normalized = normalizePhone(phone);
  const existing = data.records[normalized];
  if (existing) {
    return { ...existing, riskScore: calculateRiskScore(existing) };
  }
  return {
    phone: normalized,
    totalOrders: 0,
    completedOrders: 0,
    cancelledOrders: 0,
    returnedOrders: 0,
    totalSpent: 0,
    lastOrderDate: '',
    isBlacklisted: false,
    notes: [],
    riskScore: 15, // new customer baseline
  };
}

export function recordOrder(phone: string, amount: number) {
  const data = getFraudData();
  const normalized = normalizePhone(phone);
  const record = data.records[normalized] || {
    phone: normalized,
    totalOrders: 0,
    completedOrders: 0,
    cancelledOrders: 0,
    returnedOrders: 0,
    totalSpent: 0,
    lastOrderDate: '',
    isBlacklisted: false,
    notes: [],
    riskScore: 0,
  };
  record.totalOrders++;
  record.lastOrderDate = new Date().toISOString().split('T')[0];
  record.riskScore = calculateRiskScore(record);
  data.records[normalized] = record;
  saveFraudData(data);
}

export function recordCompletion(phone: string, amount: number) {
  const data = getFraudData();
  const normalized = normalizePhone(phone);
  const record = data.records[normalized];
  if (!record) return;
  record.completedOrders++;
  record.totalSpent += amount;
  record.riskScore = calculateRiskScore(record);
  data.records[normalized] = record;
  saveFraudData(data);
}

export function recordCancellation(phone: string) {
  const data = getFraudData();
  const normalized = normalizePhone(phone);
  const record = data.records[normalized];
  if (!record) return;
  record.cancelledOrders++;
  record.riskScore = calculateRiskScore(record);

  // Auto-block check
  if (record.cancelledOrders >= data.settings.autoblockAfterCancels) {
    record.isBlacklisted = true;
    record.blacklistReason = `Auto-blocked: ${record.cancelledOrders} cancellations`;
    record.riskScore = 100;
  }

  data.records[normalized] = record;
  saveFraudData(data);
}

export function recordReturn(phone: string) {
  const data = getFraudData();
  const normalized = normalizePhone(phone);
  const record = data.records[normalized];
  if (!record) return;
  record.returnedOrders++;
  record.riskScore = calculateRiskScore(record);

  if (record.returnedOrders >= data.settings.autoblockAfterReturns) {
    record.isBlacklisted = true;
    record.blacklistReason = `Auto-blocked: ${record.returnedOrders} returns`;
    record.riskScore = 100;
  }

  data.records[normalized] = record;
  saveFraudData(data);
}

export function blacklistPhone(phone: string, reason: string) {
  const data = getFraudData();
  const normalized = normalizePhone(phone);
  const record = data.records[normalized] || {
    phone: normalized,
    totalOrders: 0,
    completedOrders: 0,
    cancelledOrders: 0,
    returnedOrders: 0,
    totalSpent: 0,
    lastOrderDate: '',
    isBlacklisted: false,
    notes: [],
    riskScore: 0,
  };
  record.isBlacklisted = true;
  record.blacklistReason = reason;
  record.riskScore = 100;
  data.records[normalized] = record;
  saveFraudData(data);
}

export function unblacklistPhone(phone: string) {
  const data = getFraudData();
  const normalized = normalizePhone(phone);
  const record = data.records[normalized];
  if (!record) return;
  record.isBlacklisted = false;
  record.blacklistReason = undefined;
  record.riskScore = calculateRiskScore(record);
  data.records[normalized] = record;
  saveFraudData(data);
}

export function addNote(phone: string, note: string) {
  const data = getFraudData();
  const normalized = normalizePhone(phone);
  const record = data.records[normalized];
  if (!record) return;
  record.notes.push(`[${new Date().toLocaleDateString('bn-BD')}] ${note}`);
  data.records[normalized] = record;
  saveFraudData(data);
}

export function getRiskLevel(score: number): 'low' | 'medium' | 'high' {
  const { settings } = getFraudData();
  if (score >= settings.highRiskThreshold) return 'high';
  if (score >= settings.mediumRiskThreshold) return 'medium';
  return 'low';
}

export function shouldBlockCOD(phone: string): boolean {
  const data = getFraudData();
  if (!data.settings.enabled || !data.settings.codBlockForHighRisk) return false;
  const record = checkPhone(phone);
  return record.isBlacklisted || record.riskScore >= data.settings.highRiskThreshold;
}

function normalizePhone(phone: string): string {
  let p = phone.replace(/[^0-9+]/g, '');
  if (p.startsWith('+880')) p = '0' + p.slice(4);
  if (p.startsWith('880')) p = '0' + p.slice(3);
  if (!p.startsWith('0')) p = '0' + p;
  return p;
}
