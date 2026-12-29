import nodemailer from 'nodemailer';
import MasterSetting from '../models/MasterSetting.js';
import { Asset, Maintenance, Transfer } from '../models/Asset.js';
import { getSmtpConfig } from './mailer.js';
import { COMPANY_SITES, DEFAULT_SITE } from './siteScope.js';

const ALERT_CONFIG_KEY = 'alert_config';

export const DEFAULT_ALERT_CONFIG = {
  enabled: false,
  dailyHour: 9, // 9 AM local server time
  warrantyDaysAhead: 30,
  recipientsBySite: {
    Baisgodam: '',
    Sitapura: '',
  },
  includeWarranty: true,
  includeOverdueMaintenance: true,
  includePendingTransfers: true,
  lastRunDate: null,
  lastRunStatus: null,
  lastRunSummary: null,
};

export async function getAlertConfig() {
  try {
    const doc = await MasterSetting.findOne({ key: ALERT_CONFIG_KEY });
    const raw = doc?.categories;
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      return {
        ...DEFAULT_ALERT_CONFIG,
        ...raw,
        recipientsBySite: {
          ...DEFAULT_ALERT_CONFIG.recipientsBySite,
          ...(raw.recipientsBySite || {}),
        },
      };
    }
  } catch {
    // fallback to defaults
  }
  return { ...DEFAULT_ALERT_CONFIG };
}

export async function saveAlertConfig(updates = {}) {
  const existing = await getAlertConfig();
  const next = {
    enabled: updates.enabled !== undefined ? Boolean(updates.enabled) : existing.enabled,
    dailyHour: Math.min(23, Math.max(0, parseInt(updates.dailyHour ?? existing.dailyHour, 10) || 9)),
    warrantyDaysAhead: Math.min(180, Math.max(1, parseInt(updates.warrantyDaysAhead ?? existing.warrantyDaysAhead, 10) || 30)),
    recipientsBySite: {
      Baisgodam: String(updates.recipientsBySite?.Baisgodam ?? existing.recipientsBySite?.Baisgodam ?? '').trim(),
      Sitapura: String(updates.recipientsBySite?.Sitapura ?? existing.recipientsBySite?.Sitapura ?? '').trim(),
    },
    includeWarranty: updates.includeWarranty !== undefined ? Boolean(updates.includeWarranty) : existing.includeWarranty,
    includeOverdueMaintenance:
      updates.includeOverdueMaintenance !== undefined
        ? Boolean(updates.includeOverdueMaintenance)
        : existing.includeOverdueMaintenance,
    includePendingTransfers:
      updates.includePendingTransfers !== undefined
        ? Boolean(updates.includePendingTransfers)
        : existing.includePendingTransfers,
    lastRunDate: updates.lastRunDate !== undefined ? updates.lastRunDate : existing.lastRunDate,
    lastRunStatus: updates.lastRunStatus !== undefined ? updates.lastRunStatus : existing.lastRunStatus,
    lastRunSummary: updates.lastRunSummary !== undefined ? updates.lastRunSummary : existing.lastRunSummary,
    updatedAt: new Date().toISOString(),
  };

  await MasterSetting.findOneAndUpdate(
    { key: ALERT_CONFIG_KEY },
    { $set: { key: ALERT_CONFIG_KEY, categories: next } },
    { upsert: true, new: true }
  );

  return next;
}

/**
 * Compute alert digest counts and items for a single plant site.
 */
export async function buildSiteAlertDigest(site, warrantyDaysAhead = 30) {
  const now = new Date();
  const soonCutoff = new Date(now.getTime() + warrantyDaysAhead * 86400000);

  const [assets, tickets, transfers] = await Promise.all([
    Asset.find({ site, status: { $nin: ['Retired', 'Disposed'] } }),
    Maintenance.find({ site, status: { $nin: ['Returned', 'Cancelled', 'Resolved', 'Closed'] } }),
    Transfer.find({ site, status: { $in: ['Pending', 'Approved', 'Handover Pending', 'Acknowledgement Pending'] } }),
  ]);

  const expiringWarranties = assets
    .filter((a) => a.warrantyEndDate && new Date(a.warrantyEndDate) >= now && new Date(a.warrantyEndDate) <= soonCutoff)
    .map((a) => ({
      assetNo: a.assetNo || a.sr,
      device: `${a.make} ${a.model}`.trim(),
      department: a.department,
      userName: a.userName,
      warrantyEndDate: new Date(a.warrantyEndDate).toISOString().slice(0, 10),
    }));

  const overdueMaintenance = tickets
    .filter((t) => t.expectedReturnDate && new Date(t.expectedReturnDate) < now)
    .map((t) => ({
      maintenanceId: t.maintenanceId,
      assetTag: t.assetTag,
      status: t.status,
      vendor: t.vendor || 'Internal IT',
      expectedReturnDate: new Date(t.expectedReturnDate).toISOString().slice(0, 10),
    }));

  const pendingTransfers = transfers.map((tr) => ({
    transferId: tr.transferId,
    assetTag: tr.assetTag,
    from: tr.fromEmployeeName,
    to: tr.toEmployeeName,
    status: tr.status,
  }));

  return {
    site,
    generatedAt: now.toISOString(),
    expiringWarranties,
    overdueMaintenance,
    pendingTransfers,
    totalAlerts: expiringWarranties.length + overdueMaintenance.length + pendingTransfers.length,
  };
}

function renderDigestHtml(digest, cfg) {
  const section = (title, color, rows, emptyMsg) => {
    if (rows.length === 0) {
      return `<div style="margin:14px 0;"><h3 style="margin:0 0 6px;font-size:14px;color:${color};">${title} (0)</h3><p style="margin:0;color:#64748b;font-size:12px;">${emptyMsg}</p></div>`;
    }
    const listHtml = rows
      .slice(0, 25)
      .map((line) => `<li style="margin:3px 0;font-size:12px;color:#1e293b;">${line}</li>`)
      .join('');
    return `<div style="margin:14px 0;"><h3 style="margin:0 0 6px;font-size:14px;color:${color};">${title} (${rows.length})</h3><ul style="margin:0;padding-left:18px;">${listHtml}</ul></div>`;
  };

  return `
    <div style="font-family:Segoe UI,Arial,sans-serif;max-width:640px;margin:0 auto;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;">
      <div style="background:#0f172a;color:#fff;padding:16px 20px;">
        <h2 style="margin:0;font-size:16px;">AssetFlow Daily Alert Digest — ${digest.site}</h2>
        <p style="margin:4px 0 0;font-size:12px;color:#cbd5e1;">Generated ${new Date(digest.generatedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</p>
      </div>
      <div style="padding:18px 20px;background:#ffffff;">
        ${cfg.includeWarranty ? section(
          `Warranties Expiring Within ${cfg.warrantyDaysAhead} Days`,
          '#d97706',
          digest.expiringWarranties.map((w) => `<strong>${w.assetNo}</strong> — ${w.device} (${w.userName}, ${w.department}) • Ends ${w.warrantyEndDate}`),
          'No warranties expiring soon.'
        ) : ''}
        ${cfg.includeOverdueMaintenance ? section(
          'Overdue Maintenance Tickets',
          '#dc2626',
          digest.overdueMaintenance.map((m) => `<strong>${m.maintenanceId}</strong> — ${m.assetTag} [${m.status}] • Vendor: ${m.vendor} • Due ${m.expectedReturnDate}`),
          'No overdue maintenance tickets.'
        ) : ''}
        ${cfg.includePendingTransfers ? section(
          'Pending Transfer Acknowledgements',
          '#2563eb',
          digest.pendingTransfers.map((t) => `<strong>${t.transferId}</strong> — ${t.assetTag}: ${t.from} → ${t.to} [${t.status}]`),
          'No pending transfers.'
        ) : ''}
      </div>
    </div>
  `;
}

/**
 * Send digest emails for each configured plant (or dry-run preview).
 */
export async function runAlertDigest({ dryRun = false, force = false } = {}) {
  const cfg = await getAlertConfig();
  const smtp = await getSmtpConfig();
  const canSend = Boolean(smtp.enabled && smtp.host && smtp.user && smtp.pass);

  const results = [];
  let transporter = null;
  if (!dryRun && canSend) {
    transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: { user: smtp.user, pass: smtp.pass },
    });
  }

  for (const s of COMPANY_SITES) {
    const digest = await buildSiteAlertDigest(s.code, cfg.warrantyDaysAhead);
    const recipientsRaw = cfg.recipientsBySite?.[s.code] || '';
    const recipients = recipientsRaw
      .split(/[,;\s]+/)
      .map((e) => e.trim())
      .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));

    const entry = {
      site: s.code,
      totalAlerts: digest.totalAlerts,
      expiringWarranties: digest.expiringWarranties.length,
      overdueMaintenance: digest.overdueMaintenance.length,
      pendingTransfers: digest.pendingTransfers.length,
      recipients,
      sent: false,
      reason: null,
    };

    if (dryRun) {
      entry.reason = 'Preview only';
      entry.digest = digest;
      results.push(entry);
      continue;
    }

    if (!canSend) {
      entry.reason = 'SMTP not configured';
      results.push(entry);
      continue;
    }
    if (recipients.length === 0) {
      entry.reason = 'No recipient emails configured';
      results.push(entry);
      continue;
    }
    if (digest.totalAlerts === 0 && !force) {
      entry.reason = 'No active alerts to send';
      results.push(entry);
      continue;
    }

    try {
      await transporter.sendMail({
        from: smtp.from || smtp.user,
        to: recipients.join(', '),
        subject: `[AssetFlow] ${s.code} Alert Digest — ${digest.totalAlerts} item(s)`,
        html: renderDigestHtml(digest, cfg),
      });
      entry.sent = true;
      entry.reason = `Sent to ${recipients.length} recipient(s)`;
    } catch (err) {
      entry.reason = `Send failed: ${err.message}`;
    }
    results.push(entry);
  }

  if (!dryRun) {
    const todayKey = new Date().toISOString().slice(0, 10);
    const sentCount = results.filter((r) => r.sent).length;
    await saveAlertConfig({
      lastRunDate: todayKey,
      lastRunStatus: canSend ? (sentCount > 0 ? 'SENT' : 'NO_MAIL_SENT') : 'SMTP_NOT_CONFIGURED',
      lastRunSummary: results.map((r) => `${r.site}: ${r.reason}`).join(' | '),
    });
  }

  return { smtpConfigured: canSend, results };
}

let schedulerTimer = null;

export function startAlertScheduler() {
  if (schedulerTimer) return;
  const checkAndRun = async () => {
    try {
      const cfg = await getAlertConfig();
      if (!cfg.enabled) return;
      const now = new Date();
      const todayKey = now.toISOString().slice(0, 10);
      if (cfg.lastRunDate === todayKey) return;
      if (now.getHours() === cfg.dailyHour) {
        await runAlertDigest({ dryRun: false, force: false });
      }
    } catch (err) {
      console.warn('[AlertScheduler] Check failed:', err.message);
    }
  };
  schedulerTimer = setInterval(checkAndRun, 15 * 60 * 1000); // check every 15 minutes
  if (typeof schedulerTimer.unref === 'function') schedulerTimer.unref();
}
