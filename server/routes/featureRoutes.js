import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Asset, Employee, Maintenance, Notification, Transfer, User } from '../models/Asset.js';
import {
  authenticateToken,
  requireAdmin,
  requireSuperAdmin,
  verifyJwtToken,
  normalizeRole,
} from '../middleware/auth.js';
import {
  COMPANY_SITES,
  DEFAULT_SITE,
  applySiteScope,
  canAccessSiteRecord,
  getSiteShortCode,
  getUserSite,
  isSuperAdminUser,
  normalizeSite,
  parseRequestedSite,
  sendCrossSiteDenied,
} from '../utils/siteScope.js';
import { recordAuditLog } from '../utils/auditService.js';
import { escapeRegex } from '../utils/textHelpers.js';
import { getAlertConfig, saveAlertConfig, runAlertDigest } from '../utils/alertScheduler.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const LOCALPIC_ROOT = path.resolve(__dirname, '../../localpic');

const router = express.Router();

const ALLOWED_IMAGE_MIME = new Map([
  ['image/png', 'png'],
  ['image/jpeg', 'jpg'],
  ['image/jpg', 'jpg'],
  ['image/webp', 'webp'],
  ['image/gif', 'gif'],
]);

const sanitizeSegment = (val, fallback = 'misc') => {
  const clean = String(val || '').replace(/[^a-zA-Z0-9_-]/g, '');
  return clean || fallback;
};

const ensureDir = (dirPath) => {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
};

// Ensure localpic root exists on startup
ensureDir(LOCALPIC_ROOT);

// ============================================================
// 1. ASSET PHOTOS (stored on disk inside ./localpic/<site>/<assetId>/)
// ============================================================

// Serve photo safely (accepts Bearer header OR ?token= for <img> tags; strictly plant-isolated)
router.get('/localpic/:site/:assetId/:filename', async (req, res) => {
  try {
    const authHeader = req.headers.authorization || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    const token = bearer || (typeof req.query.token === 'string' ? req.query.token.trim() : null);
    if (!token) {
      return res.status(401).json({ success: false, message: 'Authentication required' });
    }
    const payload = verifyJwtToken(token);
    if (!payload?.userId) {
      return res.status(401).json({ success: false, message: 'Invalid token' });
    }
    const user = await User.findById(payload.userId).select('-password');
    if (!user || user.active === false) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    const safeSite = sanitizeSegment(req.params.site);
    const safeAssetId = sanitizeSegment(req.params.assetId);
    const safeFilename = path.basename(req.params.filename || '');
    if (!safeFilename || safeFilename.includes('..')) {
      return res.status(400).json({ success: false, message: 'Invalid filename' });
    }

    // Enforce multi-plant isolation for non-Super Admin users
    if (normalizeRole(user.role) !== 'Super Admin') {
      const userSite = sanitizeSegment(getUserSite(user));
      if (safeSite.toLowerCase() !== userSite.toLowerCase()) {
        return res.status(404).json({ success: false, message: 'Image not found' });
      }
    }

    const resolved = path.resolve(LOCALPIC_ROOT, safeSite, safeAssetId, safeFilename);
    if (!resolved.startsWith(LOCALPIC_ROOT + path.sep) || !fs.existsSync(resolved)) {
      return res.status(404).json({ success: false, message: 'Image not found' });
    }

    return res.sendFile(resolved);
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

router.get('/assets/:id/photos', authenticateToken, async (req, res) => {
  try {
    const asset = await Asset.findById(req.params.id);
    if (!asset || !canAccessSiteRecord(asset, req)) return sendCrossSiteDenied(res, 'Asset');
    const photos = Array.isArray(asset.photos) ? asset.photos : [];
    return res.status(200).json({ success: true, data: photos });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

router.post('/assets/:id/photos', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const asset = await Asset.findById(req.params.id);
    if (!asset || !canAccessSiteRecord(asset, req)) return sendCrossSiteDenied(res, 'Asset');

    const { dataUrl, fileName = 'photo', label = 'Condition', stage = 'Inspection', notes = '' } = req.body || {};
    if (!dataUrl || typeof dataUrl !== 'string') {
      return res.status(400).json({ success: false, message: 'Image data is required' });
    }

    const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
    if (!match) {
      return res.status(400).json({ success: false, message: 'Invalid image format. Upload PNG, JPG, WEBP, or GIF.' });
    }
    const mime = match[1].toLowerCase();
    const ext = ALLOWED_IMAGE_MIME.get(mime);
    if (!ext) {
      return res.status(400).json({ success: false, message: `Unsupported image type "${mime}".` });
    }

    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length > 8 * 1024 * 1024) {
      return res.status(400).json({ success: false, message: 'Image must be 8 MB or smaller.' });
    }

    const safeSite = sanitizeSegment(asset.site || DEFAULT_SITE);
    const safeAssetId = sanitizeSegment(asset._id || asset.id);
    const photoId = `PH-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const baseClean = sanitizeSegment(path.parse(String(fileName)).name, 'asset').slice(0, 32);
    const diskFilename = `${photoId}-${baseClean}.${ext}`;

    const targetDir = path.join(LOCALPIC_ROOT, safeSite, safeAssetId);
    ensureDir(targetDir);
    const targetPath = path.resolve(targetDir, diskFilename);
    if (!targetPath.startsWith(LOCALPIC_ROOT + path.sep)) {
      return res.status(400).json({ success: false, message: 'Invalid storage path' });
    }

    fs.writeFileSync(targetPath, buffer);

    const photoMeta = {
      id: photoId,
      filename: diskFilename,
      originalName: String(fileName).slice(0, 120),
      label: String(label || 'Condition').slice(0, 40),
      stage: String(stage || 'Inspection').slice(0, 40),
      notes: String(notes || '').slice(0, 300),
      sizeBytes: buffer.length,
      mimeType: mime,
      url: `/api/localpic/${safeSite}/${safeAssetId}/${diskFilename}`,
      uploadedBy: req.user?.name || 'Admin',
      uploadedAt: new Date().toISOString(),
    };

    const existingPhotos = Array.isArray(asset.photos) ? asset.photos : [];
    const updatedPhotos = [photoMeta, ...existingPhotos];

    await Asset.findByIdAndUpdate(asset._id, { $set: { photos: updatedPhotos } });

    await recordAuditLog({
      req,
      site: asset.site || DEFAULT_SITE,
      action: 'UPDATE',
      module: 'Assets',
      recordId: asset._id,
      recordIdentifier: asset.assetNo || asset.sr,
      newValues: { photoAdded: photoMeta.label, filename: diskFilename },
      details: `Uploaded ${photoMeta.label} photo (${photoMeta.stage}) to localpic for ${asset.assetNo || asset.sr}`,
    });

    return res.status(201).json({ success: true, data: photoMeta, photos: updatedPhotos });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

router.delete('/assets/:id/photos/:photoId', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const asset = await Asset.findById(req.params.id);
    if (!asset || !canAccessSiteRecord(asset, req)) return sendCrossSiteDenied(res, 'Asset');

    const photos = Array.isArray(asset.photos) ? asset.photos : [];
    const target = photos.find((p) => p.id === req.params.photoId);
    if (!target) {
      return res.status(404).json({ success: false, message: 'Photo not found' });
    }

    const safeSite = sanitizeSegment(asset.site || DEFAULT_SITE);
    const safeAssetId = sanitizeSegment(asset._id || asset.id);
    const diskPath = path.resolve(LOCALPIC_ROOT, safeSite, safeAssetId, path.basename(target.filename || ''));
    if (diskPath.startsWith(LOCALPIC_ROOT + path.sep) && fs.existsSync(diskPath)) {
      fs.unlinkSync(diskPath);
    }

    const updatedPhotos = photos.filter((p) => p.id !== req.params.photoId);
    await Asset.findByIdAndUpdate(asset._id, { $set: { photos: updatedPhotos } });

    await recordAuditLog({
      req,
      site: asset.site || DEFAULT_SITE,
      action: 'UPDATE',
      module: 'Assets',
      recordId: asset._id,
      recordIdentifier: asset.assetNo || asset.sr,
      details: `Removed photo "${target.label}" from ${asset.assetNo || asset.sr}`,
    });

    return res.status(200).json({ success: true, photos: updatedPhotos, message: 'Photo deleted' });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// ============================================================
// 2. INTER-PLANT TRANSFER (Super Admin only: Baisgodam <-> Sitapura)
// ============================================================

router.get('/inter-plant-transfers', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const transfers = await Transfer.find({ reason: { $regex: /inter-plant/i } }).sort({ createdAt: -1 }).limit(100);
    return res.status(200).json({ success: true, data: transfers });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

router.post('/inter-plant-transfers', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const {
      assetId,
      destinationSite,
      destinationPlantLabel,
      destinationDepartment,
      remarks = '',
      vehicleNo = '',
      courierRef = '',
      handoverCondition = 'Good',
    } = req.body || {};

    if (!assetId) return res.status(400).json({ success: false, message: 'Asset ID is required' });
    const targetSite = parseRequestedSite(destinationSite);
    if (!targetSite || targetSite === 'ALL') {
      return res.status(400).json({ success: false, message: 'Valid destination plant (Baisgodam or Sitapura) is required' });
    }

    const asset = await Asset.findById(assetId);
    if (!asset) return res.status(404).json({ success: false, message: 'Asset not found' });

    const sourceSite = normalizeSite(asset.site, DEFAULT_SITE);
    if (sourceSite === targetSite) {
      return res.status(400).json({ success: false, message: `Asset is already located in ${targetSite}.` });
    }

    const fromCode = getSiteShortCode(sourceSite);
    const toCode = getSiteShortCode(targetSite);
    const gatePassNo = `GP-${fromCode}-${toCode}-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;
    const prevUser = asset.userName;
    const prevEmpId = asset.assignedEmployeeId;
    const prevDept = asset.department;
    const prevPlant = asset.plant;
    const actor = req.user?.name || 'Super Admin';
    const now = new Date();

    const destPlantName = (destinationPlantLabel || '').trim() || (targetSite === 'Sitapura' ? 'Sitapura' : 'Vitromed');
    const destDeptName = (destinationDepartment || '').trim() || asset.department || 'IT';

    // Update asset site & move to Available stock in destination plant
    asset.site = targetSite;
    asset.plant = destPlantName;
    asset.department = destDeptName;
    asset.assignedEmployeeId = null;
    asset.userName = 'Unassigned';
    asset.empCode = '';
    asset.mailId = '';
    asset.status = 'Available';
    asset.workingCondition = handoverCondition || asset.workingCondition || 'Good';
    asset.assignedDate = null;
    asset.expectedReturnDate = null;
    asset.receiptAcknowledged = false;
    asset.receiptAcknowledgedAt = null;
    asset.lastGatePass = { gatePassNo, fromSite: sourceSite, toSite: targetSite, transferredAt: now.toISOString(), by: actor, vehicleNo, courierRef };

    const history = Array.isArray(asset.history) ? [...asset.history] : [];
    history.unshift({
      action: 'Inter-Plant Transfer',
      date: now,
      user: actor,
      details: `Moved ${sourceSite} → ${targetSite} (Gate Pass: ${gatePassNo}). Previous custodian: ${prevUser || 'Unassigned'} (${prevDept}). Condition: ${handoverCondition}.${vehicleNo ? ` Vehicle: ${vehicleNo}.` : ''}${courierRef ? ` Ref: ${courierRef}.` : ''}${remarks ? ` Remarks: ${remarks}` : ''}`,
    });
    asset.history = history;
    await asset.save();

    // Sync previous employee asset count if previously assigned
    if (prevEmpId) {
      try {
        const count = await Asset.countDocuments({ assignedEmployeeId: prevEmpId });
        await Employee.findByIdAndUpdate(prevEmpId, { $set: { allocatedAssetsCount: count } });
      } catch {}
    }

    // Create transfer log entry in destination site
    const transferId = `TRF-IP-${fromCode}${toCode}-${String(Date.now()).slice(-6)}`;
    const transferRecord = await Transfer.create({
      site: targetSite,
      transferId,
      assetId: String(asset._id),
      assetTag: asset.assetNo || asset.sr,
      assetCategory: asset.category || asset.deviceType || 'Hardware',
      assetMake: asset.make,
      assetModel: asset.model,
      assetSerial: asset.sr,
      fromEmployeeId: prevEmpId || prevUser || sourceSite,
      fromEmployeeName: prevUser && prevUser !== 'Unassigned' ? `${prevUser} (${sourceSite})` : `${sourceSite} Stock`,
      fromDepartment: prevDept || '',
      fromLocation: `${sourceSite} (${prevPlant})`,
      toEmployeeId: `${targetSite}-STOCK`,
      toEmployeeName: `${targetSite} IT Stock`,
      toDepartment: destDeptName,
      toLocation: `${targetSite} (${destPlantName})`,
      transferDate: now,
      reason: `Inter-Plant Transfer (${gatePassNo})`,
      destinationLocation: `${targetSite} - ${destPlantName}`,
      remarks: [remarks, vehicleNo ? `Vehicle: ${vehicleNo}` : '', courierRef ? `Ref: ${courierRef}` : ''].filter(Boolean).join(' • '),
      assetCondition: handoverCondition || 'Good',
      status: 'Completed',
      approvedBy: actor,
      approvedDate: now,
      handedOverBy: actor,
      handoverDate: now,
      acknowledgedBy: actor,
      acknowledgementDate: now,
      history: [
        {
          date: now,
          action: 'Inter-Plant Transfer Completed',
          performedBy: actor,
          details: `Gate Pass ${gatePassNo}: ${sourceSite} → ${targetSite}`,
        },
      ],
      createdBy: actor,
      updatedBy: actor,
    });

    // Notify both plants
    await Promise.all([
      Notification.create({
        site: sourceSite,
        title: 'Asset Transferred Out (Inter-Plant)',
        message: `${asset.assetNo || asset.sr} moved to ${targetSite} under Gate Pass ${gatePassNo}.`,
        type: 'assignment',
        link: 'asset-transfer',
        recipientRole: 'Admin',
      }),
      Notification.create({
        site: targetSite,
        title: 'Asset Received (Inter-Plant)',
        message: `${asset.assetNo || asset.sr} received from ${sourceSite} stock under Gate Pass ${gatePassNo}.`,
        type: 'assignment',
        link: 'asset-transfer',
        recipientRole: 'Admin',
      }),
    ]);

    await recordAuditLog({
      req,
      site: targetSite,
      action: 'INTER_PLANT_TRANSFER',
      module: 'Transfers',
      recordId: asset._id,
      recordIdentifier: gatePassNo,
      oldValues: { site: sourceSite, plant: prevPlant, userName: prevUser },
      newValues: { site: targetSite, plant: destPlantName, status: 'Available', gatePassNo },
      details: `Inter-plant transfer ${gatePassNo}: ${asset.assetNo || asset.sr} moved ${sourceSite} → ${targetSite}`,
    });

    return res.status(201).json({
      success: true,
      message: `Asset transferred from ${sourceSite} to ${targetSite} (Gate Pass: ${gatePassNo})`,
      data: {
        gatePassNo,
        fromSite: sourceSite,
        toSite: targetSite,
        asset,
        transfer: transferRecord,
      },
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// ============================================================
// 3. LIVE MULTI-PLANT COMPARISON DASHBOARD (Super Admin only)
// ============================================================

router.get('/features/plant-comparison', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const now = new Date();
    const in30Days = new Date(now.getTime() + 30 * 86400000);

    const metrics = [];
    for (const siteInfo of COMPANY_SITES) {
      const site = siteInfo.code;
      const [assets, empCount, maintTickets, pendingTransfers] = await Promise.all([
        Asset.find({ site }),
        Employee.countDocuments({ site }),
        Maintenance.find({ site }),
        Transfer.countDocuments({
          site,
          status: { $in: ['Pending', 'Approved', 'Handover Pending', 'Acknowledgement Pending'] },
        }),
      ]);

      const totalAssets = assets.length;
      const assigned = assets.filter((a) => a.status === 'Assigned').length;
      const available = assets.filter((a) => a.status === 'Available').length;
      const maintenance = assets.filter((a) => a.status === 'Under Maintenance').length;
      const retired = assets.filter((a) => ['Retired', 'Disposed'].includes(a.status)).length;
      const activePool = Math.max(0, totalAssets - retired);
      const utilizationPct = activePool > 0 ? Math.round((assigned / activePool) * 100) : 0;

      const warrantyExpiring30d = assets.filter(
        (a) =>
          !['Retired', 'Disposed'].includes(a.status) &&
          a.warrantyEndDate &&
          new Date(a.warrantyEndDate) >= now &&
          new Date(a.warrantyEndDate) <= in30Days
      ).length;

      const activeMaintTickets = maintTickets.filter((t) => !['Returned', 'Cancelled', 'Resolved', 'Closed'].includes(t.status));
      const overdueMaintenance = activeMaintTickets.filter((t) => t.expectedReturnDate && new Date(t.expectedReturnDate) < now).length;
      const totalPurchaseValue = assets.reduce((sum, a) => sum + (Number(a.purchasePrice) || 0), 0);
      const totalRepairCost = maintTickets.reduce((sum, t) => sum + (Number(t.repairCost || t.cost) || 0), 0);

      const verifiedCount = assets.filter((a) => a.lastPhysicalAudit?.status === 'Verified').length;

      // Top 5 departments
      const deptMap = {};
      assets.forEach((a) => {
        const d = a.department || 'General';
        deptMap[d] = (deptMap[d] || 0) + 1;
      });
      const topDepartments = Object.entries(deptMap)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([name, count]) => ({ name, count }));

      metrics.push({
        site,
        label: siteInfo.label,
        totalAssets,
        assigned,
        available,
        maintenance,
        retired,
        utilizationPct,
        employees: empCount,
        pendingTransfers,
        activeMaintenanceTickets: activeMaintTickets.length,
        overdueMaintenance,
        warrantyExpiring30d,
        verifiedCount,
        totalPurchaseValue: Math.round(totalPurchaseValue),
        totalRepairCost: Math.round(totalRepairCost),
        topDepartments,
      });
    }

    return res.status(200).json({ success: true, data: metrics, generatedAt: now.toISOString() });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// ============================================================
// 4. PHYSICAL AUDIT / QR STOCK VERIFICATION MODE
// ============================================================

router.get('/features/physical-audit/summary', authenticateToken, async (req, res) => {
  try {
    const assets = await Asset.find(applySiteScope({ status: { $nin: ['Disposed'] } }, req)).sort({ department: 1, assetNo: 1 });
    let verified = 0;
    let mismatch = 0;
    let missing = 0;
    let damaged = 0;
    let unverified = 0;

    const items = assets.map((a) => {
      const audit = a.lastPhysicalAudit || null;
      const st = audit?.status || 'Unverified';
      if (st === 'Verified') verified++;
      else if (st === 'Location Mismatch' || st === 'User Mismatch') mismatch++;
      else if (st === 'Missing') missing++;
      else if (st === 'Damaged') damaged++;
      else unverified++;

      return {
        id: String(a._id || a.id),
        site: a.site || DEFAULT_SITE,
        plant: a.plant || '',
        assetNo: a.assetNo || '',
        sr: a.sr || '',
        deviceType: a.deviceType || '',
        make: a.make || '',
        model: a.model || '',
        department: a.department || '',
        userName: a.userName || 'Unassigned',
        floorCabin: a.floorCabin || '',
        status: a.status || '',
        auditStatus: st,
        lastAudit: audit,
      };
    });

    return res.status(200).json({
      success: true,
      summary: {
        total: assets.length,
        verified,
        mismatch,
        missing,
        damaged,
        unverified,
        completionPct: assets.length > 0 ? Math.round(((assets.length - unverified) / assets.length) * 100) : 0,
      },
      data: items,
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

router.post('/features/physical-audit/verify', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const {
      assetId,
      assetTag,
      status = 'Verified',
      scannedLocation = '',
      scannedUser = '',
      notes = '',
    } = req.body || {};

    const ALLOWED = ['Verified', 'Location Mismatch', 'User Mismatch', 'Damaged', 'Missing'];
    if (!ALLOWED.includes(status)) {
      return res.status(400).json({ success: false, message: `Invalid audit status "${status}".` });
    }

    let asset = null;
    if (assetId) {
      asset = await Asset.findById(assetId);
    } else if (assetTag && String(assetTag).trim()) {
      const q = String(assetTag).trim();
      const rx = new RegExp(`^${escapeRegex(q)}$`, 'i');
      asset = await Asset.findOne(applySiteScope({ $or: [{ assetNo: rx }, { sr: rx }, { hostName: rx }] }, req));
    }

    if (!asset || !canAccessSiteRecord(asset, req)) {
      return sendCrossSiteDenied(res, 'Asset');
    }

    const auditEntry = {
      status,
      scannedLocation: String(scannedLocation || '').trim(),
      scannedUser: String(scannedUser || '').trim(),
      notes: String(notes || '').trim(),
      verifiedBy: req.user?.name || 'Admin',
      verifiedAt: new Date().toISOString(),
    };

    const prevAudits = Array.isArray(asset.physicalAuditHistory) ? asset.physicalAuditHistory : [];
    const nextHistory = [auditEntry, ...prevAudits].slice(0, 20);

    await Asset.findByIdAndUpdate(asset._id, {
      $set: {
        lastPhysicalAudit: auditEntry,
        physicalAuditHistory: nextHistory,
      },
    });

    await recordAuditLog({
      req,
      site: asset.site || DEFAULT_SITE,
      action: 'PHYSICAL_AUDIT',
      module: 'Physical Audit',
      recordId: asset._id,
      recordIdentifier: asset.assetNo || asset.sr,
      newValues: auditEntry,
      details: `Physical audit marked "${status}" for ${asset.assetNo || asset.sr}${notes ? ` — ${notes}` : ''}`,
    });

    return res.status(200).json({
      success: true,
      message: `${asset.assetNo || asset.sr} marked as ${status}`,
      data: { assetId: asset._id, assetNo: asset.assetNo, sr: asset.sr, audit: auditEntry },
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// ============================================================
// 5. AUTOMATED EMAIL ALERTS (Super Admin only)
// ============================================================

router.get('/features/alerts/config', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const config = await getAlertConfig();
    return res.status(200).json({ success: true, data: config });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

router.put('/features/alerts/config', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const updated = await saveAlertConfig(req.body || {});
    await recordAuditLog({
      req,
      action: 'UPDATE',
      module: 'System Settings',
      recordIdentifier: 'alert_config',
      newValues: { enabled: updated.enabled, dailyHour: updated.dailyHour, warrantyDaysAhead: updated.warrantyDaysAhead },
      details: `Updated automated alert digest configuration (Enabled: ${updated.enabled})`,
    });
    return res.status(200).json({ success: true, data: updated, message: 'Alert schedule saved!' });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

router.get('/features/alerts/preview', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const out = await runAlertDigest({ dryRun: true });
    return res.status(200).json({ success: true, data: out });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

router.post('/features/alerts/run-now', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const out = await runAlertDigest({ dryRun: false, force: Boolean(req.body?.force) });
    return res.status(200).json({ success: true, data: out, message: 'Alert digest run completed.' });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// ============================================================
// 8. ASSET LIFECYCLE & TOTAL COST OF OWNERSHIP (TCO)
// ============================================================

router.get('/features/assets/:id/tco', authenticateToken, async (req, res) => {
  try {
    const asset = await Asset.findById(req.params.id);
    if (!asset || !canAccessSiteRecord(asset, req)) return sendCrossSiteDenied(res, 'Asset');

    const tickets = await Maintenance.find({ assetId: asset._id, site: asset.site || DEFAULT_SITE });
    const purchasePrice = Number(asset.purchasePrice) || 0;
    const maintenanceCost = tickets.reduce((sum, t) => sum + (Number(t.repairCost || t.cost) || 0), 0);
    const effectiveRepairCost = Math.max(maintenanceCost, Number(asset.lastMaintenanceCost) || 0);
    const totalCostOfOwnership = purchasePrice + effectiveRepairCost;
    const repairRatioPercent = purchasePrice > 0 ? Math.round((effectiveRepairCost / purchasePrice) * 100) : 0;
    const ageYears = asset.purchaseDate
      ? Math.max(0, (Date.now() - new Date(asset.purchaseDate).getTime()) / (365.25 * 86400000))
      : 0;
    const replaceRecommended =
      (purchasePrice > 0 && repairRatioPercent >= 40) || tickets.length >= 3 || (ageYears >= 5 && tickets.length >= 2);

    let recommendationReason = '';
    if (purchasePrice > 0 && repairRatioPercent >= 40) {
      recommendationReason = `Repair spend is ${repairRatioPercent}% of original purchase value (≥ 40% threshold).`;
    } else if (tickets.length >= 3) {
      recommendationReason = `${tickets.length} maintenance tickets logged — recurring hardware reliability issues.`;
    } else if (ageYears >= 5 && tickets.length >= 2) {
      recommendationReason = `Asset is ${ageYears.toFixed(1)} years old with ${tickets.length} repair incidents.`;
    }

    return res.status(200).json({
      success: true,
      data: {
        assetId: String(asset._id),
        purchasePrice: Math.round(purchasePrice),
        maintenanceCost: Math.round(effectiveRepairCost),
        totalCostOfOwnership: Math.round(totalCostOfOwnership),
        repairRatioPercent,
        maintenanceCount: tickets.length,
        ageYears: Number(ageYears.toFixed(1)),
        replaceRecommended,
        recommendationReason,
      },
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

export default router;
