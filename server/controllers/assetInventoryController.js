import {
  Asset,
  User,
  Employee,
  Department,
  Location,
  Vendor,
  Software,
  Maintenance,
  Transfer,
  Inward,
} from '../models/Asset.js';
import { isDBConnected } from '../config/db.js';
import { recordAuditLog, calculateDiff, sanitizeData } from '../utils/auditService.js';
import { normalizeRole } from '../middleware/auth.js';
import { generateNextDepartmentAssetTag } from '../utils/assetTag.js';
import { escapeRegex, isNAOrDummy, normalizeDepartmentName } from '../utils/textHelpers.js';
import {
  resolveUserHodDepartments,
  buildAssetOwnerAndHodConditions,
  classifyAssetForHod,
  checkAssetUserAccess,
} from '../utils/hodHelpers.js';
import {
  DEFAULT_SITE,
  applySiteScope,
  resolveWriteSite,
  canAccessSiteRecord,
  sanitizeSiteInUpdatePayload,
  sendCrossSiteDenied,
  getSiteDocPrefix,
} from '../utils/siteScope.js';
import {
  createAssetIssuedNotification,
  resolveNotificationRecipient,
} from '../utils/notificationHelpers.js';

export { isNAOrDummy };

const ensureUniqueFallbackSerial = async (baseSr) => {
  let candidate = String(baseSr || '').trim();
  if (!candidate) candidate = `SR-AST-${Date.now().toString().slice(-6)}`;
  let exists = await Asset.findOne({ sr: candidate }, { _id: 1 }).lean();
  if (!exists) return candidate;
  let suffix = 2;
  while (suffix <= 500) {
    const nextCandidate = `${candidate}-${suffix}`;
    exists = await Asset.findOne({ sr: nextCandidate }, { _id: 1 }).lean();
    if (!exists) return nextCandidate;
    suffix++;
  }
  return `${candidate}-${Date.now().toString().slice(-6)}`;
};

const handleAssetWriteError = async (res, error, fallbackStatus = 400, serialValue = '') => {
  const isUniqueViolation =
    error?.code === 'P2002' || /unique constraint failed/i.test(String(error?.message || ''));
  if (isUniqueViolation) {
    const target = Array.isArray(error?.meta?.target)
      ? error.meta.target
      : String(error?.meta?.target || '');
    const isSrConflict =
      (Array.isArray(target) && target.includes('sr')) ||
      String(target).includes('sr') ||
      /\(`sr`\)|\bsr\b/i.test(String(error?.message || ''));
    if (isSrConflict) {
      const sr = String(serialValue || '').trim();
      let existing = null;
      if (sr) {
        try {
          existing = await Asset.findOne(
            { sr },
            { assetNo: 1, make: 1, model: 1, site: 1 }
          ).lean();
        } catch {}
      }
      const ownerInfo = existing
        ? ` (already used by ${existing.assetNo || 'another asset'} — ${[existing.make, existing.model].filter(Boolean).join(' ')}, site: ${existing.site || 'unknown'})`
        : '';
      return res.status(409).json({
        success: false,
        message: `Serial Number "${sr || 'entered'}" already exists${ownerInfo}. Please enter a unique serial number or leave it as N/A to auto-generate one.`,
      });
    }
    return res.status(409).json({
      success: false,
      message: 'A record with the same unique identifier already exists.',
    });
  }
  return res.status(fallbackStatus).json({ success: false, message: error.message });
};

// ==========================================
// ASSETINVENTORYCONTROLLER
// ==========================================

export const sanitizeAssetCategoryFields = (assetData) => {
  const type = (assetData.deviceType || assetData.category || '').toLowerCase();
  const isPower = type.includes('ups') || type.includes('inverter') || type.includes('power') || type.includes('battery') || type.includes('pdu') || type.includes('stabilizer') || type.includes('servo') || type.includes('biometric');
  const isNetwork = type.includes('switch') || type.includes('router') || type.includes('firewall') || type.includes('access point') || type.includes('network');
  const isPrinter = type.includes('printer') || type.includes('scanner') || type.includes('copier') || type.includes('mfp');
  const isDisplay = type.includes('monitor') || type.includes('display') || type.includes('screen') || type.includes('projector');
  const isCctv = type.includes('cctv') || type.includes('camera') || type.includes('nvr') || type.includes('dvr') || type.includes('surveillance');

  if (isPower) {
    assetData.ramSize = '';
    assetData.osVersion = '';
    assetData.windowsType = '';
    assetData.windowsKey = '';
    assetData.officeSoftware = '';
    assetData.officeKey = '';
    assetData.mailSoftware = '';
    assetData.loginUserName = '';
    assetData.loginPassword = '';
    assetData.antivirus = '';
    if (assetData.accessories) {
      assetData.accessories = assetData.accessories
        .split(',')
        .map((s) => s.trim())
        .filter((s) => !/laptop bag|bag|mouse|k\/b|keyboard|headphone|headset/i.test(s))
        .join(', ');
    }
  } else if (isNetwork) {
    assetData.ramSize = '';
    assetData.windowsType = '';
    assetData.windowsKey = '';
    assetData.officeSoftware = '';
    assetData.officeKey = '';
    assetData.mailSoftware = '';
    if (assetData.accessories) {
      assetData.accessories = assetData.accessories
        .split(',')
        .map((s) => s.trim())
        .filter((s) => !/laptop bag|bag|mouse|headphone/i.test(s))
        .join(', ');
    }
  } else if (isPrinter) {
    assetData.ramSize = '';
    assetData.osVersion = '';
    assetData.windowsType = '';
    assetData.windowsKey = '';
    assetData.officeSoftware = '';
    assetData.officeKey = '';
    if (assetData.accessories) {
      assetData.accessories = assetData.accessories
        .split(',')
        .map((s) => s.trim())
        .filter((s) => !/laptop bag|bag|mouse|headphone/i.test(s))
        .join(', ');
    }
  } else if (isDisplay) {
    assetData.ramSize = '';
    assetData.osVersion = '';
    assetData.windowsType = '';
    assetData.windowsKey = '';
    assetData.officeSoftware = '';
    assetData.officeKey = '';
    if (assetData.accessories) {
      assetData.accessories = assetData.accessories
        .split(',')
        .map((s) => s.trim())
        .filter((s) => !/laptop bag|bag|mouse|headphone/i.test(s))
        .join(', ');
    }
  } else if (isCctv) {
    assetData.ramSize = '';
    assetData.windowsType = '';
    assetData.windowsKey = '';
    assetData.officeSoftware = '';
    assetData.officeKey = '';
    assetData.mailSoftware = '';
    assetData.loginUserName = '';
    assetData.loginPassword = '';
    assetData.antivirus = '';
    if (assetData.accessories) {
      assetData.accessories = assetData.accessories
        .split(',')
        .map((s) => s.trim())
        .filter((s) => !/laptop bag|bag|mouse|k\/b|keyboard|headphone|headset/i.test(s))
        .join(', ');
    }
  }

  return assetData;
};

// @desc    Get all assets (with multi-field search and filters)
// @route   GET /api/assets
export const getAssets = async (req, res) => {
  try {
    if (!isDBConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database is not connected. Please verify PostgreSQL connection.',
        data: [],
      });
    }

    const { search, status, plant, category, deviceType, department, vendor } = req.query;
    let query = {};

    // RBAC: If caller is regular 'User', restrict data view to their own assigned assets + any HOD common-asset slots they manage
    let userHodDepts = [];
    if (req.user && normalizeRole(req.user.role) === 'User') {
      userHodDepts = await resolveUserHodDepartments(req.user);
      const userConditions = buildAssetOwnerAndHodConditions(req.user, userHodDepts);
      if (userConditions.length > 0) {
        query.$and = [{ $or: userConditions }];
      } else {
        query.userName = req.user.name || 'Unassigned';
      }
    }

    if (search) {
      const escapedSearch = escapeRegex(search);
      query.$or = [
        { assetNo: { $regex: escapedSearch, $options: 'i' } },
        { sr: { $regex: escapedSearch, $options: 'i' } },
        { make: { $regex: escapedSearch, $options: 'i' } },
        { model: { $regex: escapedSearch, $options: 'i' } },
        { userName: { $regex: escapedSearch, $options: 'i' } },
        { empCode: { $regex: escapedSearch, $options: 'i' } },
        { mailId: { $regex: escapedSearch, $options: 'i' } },
        { hostName: { $regex: escapedSearch, $options: 'i' } },
        { ipAddress: { $regex: escapedSearch, $options: 'i' } },
        { department: { $regex: escapedSearch, $options: 'i' } },
        { plant: { $regex: escapedSearch, $options: 'i' } },
      ];
    }

    if (status && status !== 'All') {
      query.status = status;
    }

    if (plant && plant !== 'All') {
      query.plant = plant;
    }

    if (category && category !== 'All') {
      query.category = category;
    }

    if (deviceType && deviceType !== 'All') {
      query.deviceType = deviceType;
    }

    if (department && department !== 'All') {
      query.department = department;
    }

    if (vendor && vendor !== 'All') {
      query.vendorName = vendor;
    }

    const page = parseInt(req.query.page, 10);
    const limit = parseInt(req.query.limit, 10);
    const isPaginated = !isNaN(page) && !isNaN(limit) && page > 0 && limit > 0;

    const scopedQuery = applySiteScope(query, req);
    const total = await Asset.countDocuments(scopedQuery);
    let assetQuery = Asset.find(scopedQuery).sort({ sn: 1, createdAt: -1 });

    if (isPaginated) {
      assetQuery = assetQuery.skip((page - 1) * limit).limit(limit);
    }

    const rawAssets = await assetQuery;
    const hodSlots = await Employee.find(applySiteScope({ isHodAccount: true }, req));
    const allHodSlotMeta = hodSlots.map((s) => ({
      hodAccountEmployeeId: String(s._id || s.id),
      hodAccountCode: s.employeeId,
      hodAccountName: s.name,
      name: s.department,
    }));
    const assets = rawAssets.map((doc) => {
      const obj = sanitizeAssetCategoryFields(doc.toObject());
      const hodInfo = classifyAssetForHod(obj, allHodSlotMeta);
      if (hodInfo.isDepartmentCommonAsset) {
        obj.isDepartmentCommonAsset = true;
        obj.commonAssetDepartment = hodInfo.commonAssetDepartment;
        obj.hodAccountCode = hodInfo.hodAccountCode;
      } else {
        obj.isDepartmentCommonAsset = false;
      }
      return obj;
    });

    res.status(200).json({
      success: true,
      count: assets.length,
      data: assets,
      pagination: isPaginated
        ? {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
            hasMore: page * limit < total,
          }
        : {
            total,
            page: 1,
            limit: total,
            totalPages: 1,
            hasMore: false,
          },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// @desc    Get single asset by ID
// @route   GET /api/assets/:id
export const getAssetById = async (req, res) => {
  try {
    const rawAsset = await Asset.findById(req.params.id);
    if (!rawAsset || !canAccessSiteRecord(rawAsset, req)) {
      return sendCrossSiteDenied(res, 'Asset');
    }
    const asset = sanitizeAssetCategoryFields(rawAsset.toObject());

    // RBAC: If caller is regular 'User', verify personal ownership or HOD access
    if (req.user && normalizeRole(req.user.role) === 'User') {
      const hodDepts = await resolveUserHodDepartments(req.user);
      const access = checkAssetUserAccess(asset, req.user, hodDepts);
      if (!access.allowed) {
        return res.status(403).json({
          success: false,
          message: 'Forbidden: You only have permission to view your own or your department common assets.',
        });
      }
      if (access.isCommon) {
        asset.isDepartmentCommonAsset = true;
        asset.commonAssetDepartment = access.departmentName;
        asset.hodAccountCode = access.hodAccountCode;
      }
    }

    res.status(200).json({ success: true, data: asset });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Create new asset
// @route   POST /api/assets
export const createAsset = async (req, res) => {
  try {
    const targetSite = resolveWriteSite(req, req.body?.site);
    const assetData = sanitizeAssetCategoryFields({ ...req.body, site: targetSite });
    // Normalize legacy procurement field aliases to canonical Asset schema fields
    if (assetData.vendor !== undefined && !assetData.vendorName) assetData.vendorName = assetData.vendor;
    if (assetData.poNumber !== undefined && !assetData.po) assetData.po = assetData.poNumber;
    if (assetData.warranty !== undefined && !assetData.warrantyDetails) assetData.warrantyDetails = assetData.warranty;
    if (assetData.purchaseCost !== undefined && assetData.purchasePrice === undefined) {
      assetData.purchasePrice = Number(assetData.purchaseCost) || 0;
    }
    if (assetData.billDate !== undefined && !assetData.purchaseDate) {
      assetData.purchaseDate = assetData.billDate;
      if (!assetData.billCopyDate) assetData.billCopyDate = String(assetData.billDate).slice(0, 10);
    }
    delete assetData.vendor;
    delete assetData.poNumber;
    delete assetData.warranty;
    delete assetData.purchaseCost;
    delete assetData.billDate;

    // Auto-fill missing procurement fields from a matching Inward Register record (by inwardNumber or invoiceNumber)
    const inwardMatchConds = [];
    if (assetData.inwardNumber && !isNAOrDummy(assetData.inwardNumber)) {
      inwardMatchConds.push({ inwardNumber: { $regex: new RegExp(`^${escapeRegex(String(assetData.inwardNumber).trim())}$`, 'i') } });
    }
    if (assetData.billNo && !isNAOrDummy(assetData.billNo)) {
      inwardMatchConds.push({ invoiceNumber: { $regex: new RegExp(`^${escapeRegex(String(assetData.billNo).trim())}$`, 'i') } });
    }
    if (inwardMatchConds.length > 0) {
      try {
        const matchedInward = await Inward.findOne({ site: targetSite, $or: inwardMatchConds }).sort({ createdAt: -1 });
        if (matchedInward) {
          if (!assetData.inwardNumber) assetData.inwardNumber = matchedInward.inwardNumber;
          if (!assetData.vendorName && matchedInward.vendor) assetData.vendorName = matchedInward.vendor;
          if (!assetData.po && (matchedInward.purchaseOrderNumber || matchedInward.poNumber)) {
            assetData.po = matchedInward.purchaseOrderNumber || matchedInward.poNumber;
          }
          if (!assetData.billNo && matchedInward.invoiceNumber) assetData.billNo = matchedInward.invoiceNumber;
          if (!assetData.billCopyDate && matchedInward.invoiceDate) {
            assetData.billCopyDate = matchedInward.invoiceDate.toISOString?.().split('T')[0] || String(matchedInward.invoiceDate).slice(0, 10);
          }
          if (!assetData.purchaseDate && (matchedInward.invoiceDate || matchedInward.inwardDate)) {
            assetData.purchaseDate = matchedInward.invoiceDate || matchedInward.inwardDate;
          }
          if (!assetData.invoiceImage) {
            const invAtt =
              (matchedInward.attachments || []).find((a) => a.fileType?.toLowerCase() === 'invoice' || a.fileName?.toLowerCase().includes('invoice') || a.fileName?.toLowerCase().includes('bill')) ||
              (matchedInward.documents || []).find((d) => d.docType?.toLowerCase() === 'invoice' || d.fileType?.toLowerCase() === 'invoice' || d.fileName?.toLowerCase().includes('invoice') || d.fileName?.toLowerCase().includes('bill')) ||
              matchedInward.attachments?.[0] ||
              matchedInward.documents?.[0];
            if (invAtt?.fileUrl) assetData.invoiceImage = invAtt.fileUrl;
          }
        }
      } catch {}
    }

    if (assetData.department) {
      assetData.department = normalizeDepartmentName(assetData.department);
    }
    if (assetData.pairedWithAssetId || assetData.pairedWithAssetNo) {
      assetData.specifications = {
        ...(assetData.specifications || {}),
        ...(assetData.pairedWithAssetId ? { pairedWithAssetId: assetData.pairedWithAssetId } : {}),
        ...(assetData.pairedWithAssetNo ? { pairedWithAssetNo: assetData.pairedWithAssetNo } : {}),
      };
    }
    if (!assetData.sn) {
      const highest = await Asset.findOne({ site: targetSite, sn: { $ne: null } }).sort({ sn: -1 });
      assetData.sn = (highest?.sn || 0) + 1;
    }

    if (!assetData.assetNo || isNAOrDummy(assetData.assetNo)) {
      const existingAssets = await Asset.find({ site: targetSite }, { assetNo: 1, department: 1 }).lean();
      assetData.assetNo = generateNextDepartmentAssetTag({
        deviceType: assetData.deviceType,
        category: assetData.category,
        department: assetData.department,
        existingAssets,
      });
    }

    // Auto-generate unique fallback serial number if S/N was entered as N/A, N\A, or empty
    if (isNAOrDummy(assetData.sr)) {
      const cleanPlant = (assetData.plant || targetSite || 'Vitromed').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const baseSr = assetData.assetNo
        ? `SR-${cleanPlant}-${assetData.assetNo}`
        : `SR-${cleanPlant}-${Date.now().toString().slice(-6)}`;
      assetData.sr = await ensureUniqueFallbackSerial(baseSr);
    } else {
      assetData.sr = String(assetData.sr).trim();
    }

    // Treat dummy N/A custodian names as Unassigned so asset is Available in stock
    if (isNAOrDummy(assetData.userName)) {
      assetData.userName = 'Unassigned';
      if (!req.body.status) assetData.status = 'Available';
    }
    if (isNAOrDummy(assetData.empCode)) {
      assetData.empCode = '';
    }

    const actor = req.user?.name || req.body.actorName || 'IT Admin';

    if (!assetData.history || assetData.history.length === 0) {
      assetData.history = [
        {
          action: 'Created',
          date: new Date(),
          user: actor,
          details: `Initial asset inward created in ${assetData.plant || 'Vitromed'}`,
        },
      ];
    }

    const asset = await Asset.create(assetData);

    if (
      asset.status === 'Assigned' &&
      !isNAOrDummy(asset.userName) &&
      String(asset.userName).trim().toLowerCase() !== 'unassigned'
    ) {
      await createAssetIssuedNotification({
        site: asset.site || targetSite,
        title: 'Asset Issued',
        message: `${asset.assetNo || asset.sr} (${asset.make} ${asset.model}) issued to ${asset.userName}${asset.department ? ` (${asset.department})` : ''}.`,
        link: 'asset-assign',
        employeeId: asset.assignedEmployeeId || null,
        empCode: asset.empCode || '',
        email: asset.mailId || '',
        userName: asset.userName,
        department: asset.department || null,
      });
    }

    try {
      await recordAuditLog({
        req,
        action: 'CREATE',
        module: 'Assets',
        recordId: asset._id,
        recordIdentifier: asset.assetNo || asset.sr,
        newValues: sanitizeData(asset),
        details: `Created ${asset.make} ${asset.model} (S/N: ${asset.sr})`,
      });
    } catch {}

    res.status(201).json({ success: true, data: asset, message: 'Asset created successfully' });
  } catch (error) {
    return handleAssetWriteError(res, error, 400, req.body?.sr);
  }
};

// @desc    Update asset
// @route   PUT /api/assets/:id
export const updateAsset = async (req, res) => {
  try {
    const asset = await Asset.findById(req.params.id);
    if (!asset || !canAccessSiteRecord(asset, req)) {
      return sendCrossSiteDenied(res, 'Asset');
    }

    const oldState = asset.toObject();
    const payload = sanitizeSiteInUpdatePayload(sanitizeAssetCategoryFields({ ...req.body }), req);
    // Normalize legacy procurement field aliases to canonical Asset schema fields
    if (payload.vendor !== undefined && payload.vendorName === undefined) payload.vendorName = payload.vendor;
    if (payload.poNumber !== undefined && payload.po === undefined) payload.po = payload.poNumber;
    if (payload.warranty !== undefined && payload.warrantyDetails === undefined) payload.warrantyDetails = payload.warranty;
    if (payload.purchaseCost !== undefined && payload.purchasePrice === undefined) {
      payload.purchasePrice = payload.purchaseCost === '' || payload.purchaseCost === null ? 0 : Number(payload.purchaseCost) || 0;
    }
    if (payload.billDate !== undefined && payload.purchaseDate === undefined) {
      payload.purchaseDate = payload.billDate || null;
      if (payload.billCopyDate === undefined) payload.billCopyDate = payload.billDate ? String(payload.billDate).slice(0, 10) : '';
    }
    delete payload.vendor;
    delete payload.poNumber;
    delete payload.warranty;
    delete payload.purchaseCost;
    delete payload.billDate;

    // Auto-fill still-blank procurement fields from matching Inward Register record
    const effectiveSite = oldState.site || DEFAULT_SITE;
    const effectiveInwardNo = payload.inwardNumber ?? oldState.inwardNumber;
    const effectiveBillNo = payload.billNo ?? oldState.billNo;
    const updInwardConds = [];
    if (effectiveInwardNo && !isNAOrDummy(effectiveInwardNo)) {
      updInwardConds.push({ inwardNumber: { $regex: new RegExp(`^${escapeRegex(String(effectiveInwardNo).trim())}$`, 'i') } });
    }
    if (effectiveBillNo && !isNAOrDummy(effectiveBillNo)) {
      updInwardConds.push({ invoiceNumber: { $regex: new RegExp(`^${escapeRegex(String(effectiveBillNo).trim())}$`, 'i') } });
    }
    if (updInwardConds.length > 0) {
      try {
        const matchedInward = await Inward.findOne({ site: effectiveSite, $or: updInwardConds }).sort({ createdAt: -1 });
        if (matchedInward) {
          if (!effectiveInwardNo) payload.inwardNumber = matchedInward.inwardNumber;
          if (!(payload.vendorName ?? oldState.vendorName) && matchedInward.vendor) payload.vendorName = matchedInward.vendor;
          if (!(payload.po ?? oldState.po) && (matchedInward.purchaseOrderNumber || matchedInward.poNumber)) {
            payload.po = matchedInward.purchaseOrderNumber || matchedInward.poNumber;
          }
          if (!(payload.billNo ?? oldState.billNo) && matchedInward.invoiceNumber) payload.billNo = matchedInward.invoiceNumber;
          if (!(payload.billCopyDate ?? oldState.billCopyDate) && matchedInward.invoiceDate) {
            payload.billCopyDate = matchedInward.invoiceDate.toISOString?.().split('T')[0] || String(matchedInward.invoiceDate).slice(0, 10);
          }
          if (!(payload.invoiceImage ?? oldState.invoiceImage)) {
            const invAtt =
              (matchedInward.attachments || []).find((a) => a.fileType?.toLowerCase() === 'invoice' || a.fileName?.toLowerCase().includes('invoice') || a.fileName?.toLowerCase().includes('bill')) ||
              (matchedInward.documents || []).find((d) => d.docType?.toLowerCase() === 'invoice' || d.fileType?.toLowerCase() === 'invoice' || d.fileName?.toLowerCase().includes('invoice') || d.fileName?.toLowerCase().includes('bill')) ||
              matchedInward.attachments?.[0] ||
              matchedInward.documents?.[0];
            if (invAtt?.fileUrl) payload.invoiceImage = invAtt.fileUrl;
          }
        }
      } catch {}
    }

    if (payload.department) {
      payload.department = normalizeDepartmentName(payload.department);
    }
    if ('pairedWithAssetId' in payload || 'pairedWithAssetNo' in payload) {
      const nextSpecs = { ...(oldState.specifications || {}), ...(payload.specifications || {}) };
      if (payload.pairedWithAssetId) nextSpecs.pairedWithAssetId = payload.pairedWithAssetId;
      else delete nextSpecs.pairedWithAssetId;
      if (payload.pairedWithAssetNo) nextSpecs.pairedWithAssetNo = payload.pairedWithAssetNo;
      else delete nextSpecs.pairedWithAssetNo;
      payload.specifications = nextSpecs;
      delete payload.pairedWithAssetId;
      delete payload.pairedWithAssetNo;
    }
    if (typeof payload.sr === 'string') {
      payload.sr = payload.sr.trim();
    }
    const updated = await Asset.findByIdAndUpdate(req.params.id, payload, { new: true, runValidators: true });
    const diff = calculateDiff(oldState, updated.toObject());

    const isNowAssigned =
      updated.status === 'Assigned' &&
      !isNAOrDummy(updated.userName) &&
      String(updated.userName).trim().toLowerCase() !== 'unassigned';
    const recipientChanged =
      oldState.status !== 'Assigned' ||
      String(oldState.assignedEmployeeId || '') !== String(updated.assignedEmployeeId || '') ||
      String(oldState.empCode || '').trim().toLowerCase() !== String(updated.empCode || '').trim().toLowerCase() ||
      String(oldState.userName || '').trim().toLowerCase() !== String(updated.userName || '').trim().toLowerCase();

    if (isNowAssigned && recipientChanged) {
      await createAssetIssuedNotification({
        site: updated.site || DEFAULT_SITE,
        title: 'Asset Issued',
        message: `${updated.assetNo || updated.sr} (${updated.make} ${updated.model}) issued to ${updated.userName}${updated.department ? ` (${updated.department})` : ''}.`,
        link: 'asset-assign',
        employeeId: updated.assignedEmployeeId || null,
        empCode: updated.empCode || '',
        email: updated.mailId || '',
        userName: updated.userName,
        department: updated.department || null,
      });
    }

    try {
      await recordAuditLog({
        req,
        action: 'UPDATE',
        module: 'Assets',
        recordId: updated._id,
        recordIdentifier: updated.assetNo || updated.sr,
        oldValues: diff.oldValues,
        newValues: diff.newValues,
        details: `Updated details for ${updated.make} ${updated.model} (${updated.assetNo || updated.sr})`,
      });
    } catch {}

    res.status(200).json({ success: true, data: updated, message: 'Asset updated successfully' });
  } catch (error) {
    return handleAssetWriteError(res, error, 400, req.body?.sr);
  }
};

// @desc    Delete asset
// @route   DELETE /api/assets/:id
export const deleteAsset = async (req, res) => {
  try {
    const existing = await Asset.findById(req.params.id);
    if (!existing || !canAccessSiteRecord(existing, req)) {
      return sendCrossSiteDenied(res, 'Asset');
    }
    const asset = await Asset.findByIdAndDelete(req.params.id);
    if (!asset) {
      return res.status(404).json({ success: false, message: 'Asset not found' });
    }

    if (asset.assignedEmployeeId) {
      try {
        const count = await Asset.countDocuments({ assignedEmployeeId: asset.assignedEmployeeId });
        await Employee.findByIdAndUpdate(asset.assignedEmployeeId, { $set: { allocatedAssetsCount: count } });
      } catch {}
    }

    try {
      await recordAuditLog({
        req,
        action: 'DELETE',
        module: 'Assets',
        recordId: asset._id,
        recordIdentifier: asset.assetNo || asset.sr,
        oldValues: sanitizeData(asset),
        details: `Deleted asset record ${asset.make} ${asset.model} (S/N: ${asset.sr})`,
      });
    } catch {}

    res.status(200).json({ success: true, message: 'Asset deleted successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Assign asset to user/custodian
// @route   POST /api/assets/:id/assign
export const assignAsset = async (req, res) => {
  try {
    const {
      assignedEmployeeId,
      userName,
      empCode,
      mailId,
      department,
      plant,
      assignedDate,
      expectedReturnDate,
      remarks,
      actorName,
      pairedWithAssetId,
      pairedWithAssetNo,
    } = req.body;
    const asset = await Asset.findById(req.params.id);
    if (!asset || !canAccessSiteRecord(asset, req)) return sendCrossSiteDenied(res, 'Asset');
    const targetSite = asset.site || DEFAULT_SITE;

    const oldState = {
      status: asset.status,
      userName: asset.userName,
      empCode: asset.empCode,
      mailId: asset.mailId,
      department: asset.department,
    };

    const actor = req.user?.name || actorName || 'IT Admin';

    const recipient = await resolveNotificationRecipient({
      site: targetSite,
      employeeId: assignedEmployeeId || null,
      empCode: empCode || '',
      email: mailId || '',
      userName: userName || '',
    });

    asset.status = 'Assigned';
    asset.assignedEmployeeId = recipient.recipientEmployeeId || assignedEmployeeId || asset.assignedEmployeeId || null;
    asset.userName = userName || recipient.employee?.name || asset.userName;
    asset.empCode = empCode || recipient.recipientEmpCode || asset.empCode;
    asset.mailId = mailId || recipient.recipientEmail || asset.mailId;
    asset.department = department || recipient.employee?.department || asset.department;
    asset.plant = plant || asset.plant;
    const recipientChanged =
      oldState.status !== 'Assigned' ||
      String(oldState.empCode || '').trim().toLowerCase() !== String(asset.empCode || '').trim().toLowerCase() ||
      String(oldState.userName || '').trim().toLowerCase() !== String(asset.userName || '').trim().toLowerCase();
    if (recipientChanged) {
      asset.receiptAcknowledged = false;
      asset.receiptAcknowledgedAt = null;
    }
    asset.assignedDate = assignedDate ? new Date(assignedDate) : new Date();
    asset.expectedReturnDate = expectedReturnDate ? new Date(expectedReturnDate) : null;
    if (pairedWithAssetId || pairedWithAssetNo) {
      asset.specifications = {
        ...(asset.specifications || {}),
        ...(pairedWithAssetId ? { pairedWithAssetId } : {}),
        ...(pairedWithAssetNo ? { pairedWithAssetNo } : {}),
      };
    }
    if (remarks) asset.remarks = remarks;

    asset.history.unshift({
      action: 'Assigned',
      date: new Date(),
      user: actor,
      details: `Assigned to ${asset.userName} (${asset.empCode || 'N/A'}) in ${asset.department}`,
    });

    await asset.save();

    await recordAuditLog({
      req,
      action: 'ALLOCATE',
      module: 'Assets',
      recordId: asset._id,
      recordIdentifier: asset.assetNo || asset.sr,
      oldValues: oldState,
      newValues: {
        status: asset.status,
        userName: asset.userName,
        empCode: asset.empCode,
        mailId: asset.mailId,
        department: asset.department,
      },
      details: `Issued ${asset.assetNo || asset.sr} to ${asset.userName} (${asset.department})`,
    });

    await createAssetIssuedNotification({
      site: targetSite,
      title: 'Asset Issued',
      message: `${asset.assetNo || asset.sr} (${asset.make} ${asset.model}) issued to ${asset.userName}${asset.department ? ` (${asset.department})` : ''}.`,
      link: 'asset-assign',
      employee: recipient.employee,
      employeeId: asset.assignedEmployeeId || null,
      empCode: asset.empCode || '',
      email: asset.mailId || '',
      userName: asset.userName,
      department: asset.department || null,
    });

    res.status(200).json({ success: true, data: asset, message: `Asset assigned to ${asset.userName}` });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Return asset to available stock
// @route   POST /api/assets/:id/return
export const returnAsset = async (req, res) => {
  try {
    const { returnDate, returnCondition, remarks, actorName } = req.body;
    const asset = await Asset.findById(req.params.id);
    if (!asset || !canAccessSiteRecord(asset, req)) return sendCrossSiteDenied(res, 'Asset');

    const prevUser = asset.userName;
    const actor = req.user?.name || actorName || 'IT Admin';

    asset.status = 'Available';
    asset.userName = 'Unassigned';
    asset.empCode = '';
    asset.mailId = '';
    asset.workingCondition = returnCondition || asset.workingCondition || 'Good';
    asset.assignedDate = null;
    asset.expectedReturnDate = null;
    if (asset.specifications && (asset.specifications.pairedWithAssetId || asset.specifications.pairedWithAssetNo)) {
      const nextSpecs = { ...asset.specifications };
      delete nextSpecs.pairedWithAssetId;
      delete nextSpecs.pairedWithAssetNo;
      asset.specifications = nextSpecs;
    }
    if (remarks) asset.remarks = remarks;

    asset.history.unshift({
      action: 'Returned',
      date: returnDate ? new Date(returnDate) : new Date(),
      user: actor,
      details: `Returned from ${prevUser} to Available inventory stock. Condition: ${asset.workingCondition}`,
    });

    await asset.save();

    await recordAuditLog({
      req,
      action: 'RETURN',
      module: 'Assets',
      recordId: asset._id,
      recordIdentifier: asset.assetNo || asset.sr,
      oldValues: { status: 'Assigned', userName: prevUser },
      newValues: { status: 'Available', userName: 'Unassigned', workingCondition: asset.workingCondition },
      details: `Returned by ${prevUser} to central stock. Condition: ${asset.workingCondition}`,
    });

    res.status(200).json({ success: true, data: asset, message: 'Asset returned to available inventory' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Transfer asset to new custodian / department
// @route   POST /api/assets/:id/transfer
export const transferAsset = async (req, res) => {
  try {
    const { newUserName, newEmpCode, newMailId, newDepartment, newPlant, remarks, actorName } = req.body;
    const asset = await Asset.findById(req.params.id);
    if (!asset || !canAccessSiteRecord(asset, req)) return sendCrossSiteDenied(res, 'Asset');

    const oldUser = asset.userName;
    const oldDept = asset.department;
    const actor = req.user?.name || actorName || 'IT Admin';

    asset.userName = newUserName;
    asset.empCode = newEmpCode || '';
    asset.mailId = newMailId || '';
    asset.department = newDepartment || asset.department;
    asset.plant = newPlant || asset.plant;
    asset.status = 'Assigned';
    asset.assignedDate = new Date();
    asset.receiptAcknowledged = false;
    asset.receiptAcknowledgedAt = null;
    if (remarks) asset.remarks = remarks;

    asset.history.unshift({
      action: 'Transferred',
      date: new Date(),
      user: actor,
      details: `Transferred from ${oldUser} (${oldDept}) to ${newUserName} (${asset.department})`,
    });

    await asset.save();

    await recordAuditLog({
      req,
      action: 'TRANSFER',
      module: 'Assets',
      recordId: asset._id,
      recordIdentifier: asset.assetNo || asset.sr,
      oldValues: { userName: oldUser, department: oldDept },
      newValues: { userName: newUserName, department: asset.department },
      details: `Transferred from ${oldUser} to ${newUserName}`,
    });

    await createAssetIssuedNotification({
      site: asset.site || DEFAULT_SITE,
      title: 'Asset Issued (Transferred)',
      message: `${asset.assetNo || asset.sr} (${asset.make} ${asset.model}) transferred from ${oldUser} to ${newUserName}${asset.department ? ` (${asset.department})` : ''}.`,
      link: 'asset-transfer',
      empCode: asset.empCode || '',
      email: asset.mailId || '',
      userName: newUserName,
      department: asset.department || null,
    });

    res.status(200).json({ success: true, data: asset, message: `Asset transferred to ${newUserName}` });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Return asset from maintenance (legacy route)
// @route   POST /api/assets/:id/maintenance-return
export const returnFromMaintenance = async (req, res) => {
  try {
    const {
      maintenanceEndDate,
      lastMaintenanceCost,
      lastMaintenanceResolution,
      serviceVendor,
      actorName,
      isOutsideRepair,
      poNumber,
      poAttachment,
    } = req.body;
    const asset = await Asset.findById(req.params.id);
    if (!asset || !canAccessSiteRecord(asset, req)) return sendCrossSiteDenied(res, 'Asset');

    const outside = Boolean(isOutsideRepair);
    const cleanPoNumber = (poNumber || '').trim();
    const cleanPoAttachment = poAttachment && poAttachment.fileUrl ? poAttachment : null;

    if (outside) {
      if (!cleanPoNumber) {
        return res.status(400).json({
          success: false,
          message: 'PO Number is required for outside repairs. Please specify the PO number.',
        });
      }
      if (!cleanPoAttachment) {
        return res.status(400).json({
          success: false,
          message: 'Purchase Order (PO) document attachment is required for outside repairs.',
        });
      }
    }

    const actor = req.user?.name || actorName || 'IT Admin';
    const oldStatus = asset.status;
    asset.status = asset.userName && asset.userName !== 'Unassigned' ? 'Assigned' : 'Available';
    asset.maintenanceEndDate = maintenanceEndDate ? new Date(maintenanceEndDate) : new Date();
    if (lastMaintenanceCost !== undefined) asset.lastMaintenanceCost = Number(lastMaintenanceCost) || 0;
    if (lastMaintenanceResolution) asset.lastMaintenanceResolution = lastMaintenanceResolution;
    if (serviceVendor) asset.serviceVendor = serviceVendor;

    if (outside) {
      asset.lastMaintenanceIsOutside = true;
      asset.lastMaintenancePoNumber = cleanPoNumber;
      asset.lastMaintenancePoAttachment = {
        fileName: cleanPoAttachment.fileName,
        fileUrl: cleanPoAttachment.fileUrl,
      };
    } else {
      asset.lastMaintenanceIsOutside = false;
    }

    const outsideNote = outside
      ? ` [Outside Repair | Vendor: ${serviceVendor || 'OEM'} | PO: ${cleanPoNumber}]`
      : ' [Internal IT Repair]';

    asset.history.unshift({
      action: 'Maintenance Returned',
      date: new Date(),
      user: actor,
      details: `Returned from maintenance (${serviceVendor || 'Internal IT'}). Resolution: ${lastMaintenanceResolution || 'Repairs completed'}${outsideNote}`,
    });

    await asset.save();

    // Also update any active maintenance ticket for this asset
    try {
      const activeTicket = await Maintenance.findOne({
        assetId: asset._id,
        status: { $nin: ['Returned', 'Cancelled', 'Resolved', 'Closed'] },
      });
      if (activeTicket) {
        activeTicket.status = 'Returned';
        activeTicket.finalDisposition = asset.status === 'Assigned' ? 'Return to Employee' : 'Return to Stock';
        activeTicket.completedDate = new Date();
        activeTicket.returnedDate = new Date();
        activeTicket.isOutsideRepair = outside;
        if (outside) {
          activeTicket.poNumber = cleanPoNumber;
          activeTicket.poAttachment = cleanPoAttachment;
          if (cleanPoAttachment && !activeTicket.attachments.some((a) => a.fileUrl === cleanPoAttachment.fileUrl)) {
            activeTicket.attachments.push({
              fileName: cleanPoAttachment.fileName,
              fileUrl: cleanPoAttachment.fileUrl,
              fileType: 'Purchase Order',
              uploadedAt: new Date(),
            });
          }
        }
        if (serviceVendor) activeTicket.vendor = serviceVendor;
        if (lastMaintenanceCost !== undefined) activeTicket.repairCost = Number(lastMaintenanceCost) || 0;
        if (lastMaintenanceResolution) activeTicket.serviceNotes = lastMaintenanceResolution;
        activeTicket.history.unshift({
          date: new Date(),
          action: 'Maintenance Finalized',
          performedBy: actor,
          details: `Asset returned from maintenance${outsideNote}`,
        });
        await activeTicket.save();
      }
    } catch (ticketErr) {
      console.warn('Failed to auto-update maintenance ticket upon asset return:', ticketErr.message);
    }

    await recordAuditLog({
      req,
      action: 'MAINTENANCE_RETURN',
      module: 'Assets',
      recordId: asset._id,
      recordIdentifier: asset.assetNo || asset.sr,
      oldValues: { status: oldStatus },
      newValues: { status: asset.status, lastMaintenanceCost: asset.lastMaintenanceCost, serviceVendor: asset.serviceVendor, lastMaintenancePoNumber: asset.lastMaintenancePoNumber },
      details: `Returned from maintenance (${serviceVendor || 'OEM'}). Resolution: ${lastMaintenanceResolution || 'Repairs completed'}${outsideNote}`,
    });

    res.status(200).json({ success: true, data: asset, message: 'Asset returned from maintenance successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Replace an assigned asset with a stock item or new unit
// @route   POST /api/assets/:id/replace
export const replaceAsset = async (req, res) => {
  try {
    const {
      replacementAssetId,
      quickNewReplacement,
      oldDisposition = 'Retired',
      reason = 'Hardware Fault / Replaced',
      remarks,
      actorName,
    } = req.body;

    const oldAsset = await Asset.findById(req.params.id);
    if (!oldAsset || !canAccessSiteRecord(oldAsset, req)) {
      return sendCrossSiteDenied(res, 'Original asset');
    }
    const targetSite = oldAsset.site || DEFAULT_SITE;

    const allowedDispositions = ['Retired', 'Damaged', 'Under Maintenance', 'Available'];
    const targetDisposition = allowedDispositions.includes(oldDisposition) ? oldDisposition : 'Retired';
    const actor = req.user?.name || actorName || 'IT Admin';
    const now = new Date();
    const formattedDate = now.toLocaleDateString('en-GB');

    const prevCustodian = {
      assignedEmployeeId: oldAsset.assignedEmployeeId || null,
      userName: oldAsset.userName || 'Unassigned',
      empCode: oldAsset.empCode || '',
      mailId: oldAsset.mailId || '',
      officialNumber: oldAsset.officialNumber || '',
      department: oldAsset.department || 'General',
      plant: oldAsset.plant || 'Vitromed',
      floorCabin: oldAsset.floorCabin || 'Main Floor',
      pairedWithAssetId: oldAsset.specifications?.pairedWithAssetId || '',
      pairedWithAssetNo: oldAsset.specifications?.pairedWithAssetNo || '',
    };

    let newAsset = null;

    if (replacementAssetId) {
      newAsset = await Asset.findById(replacementAssetId);
      if (!newAsset || !canAccessSiteRecord(newAsset, req) || (newAsset.site || DEFAULT_SITE) !== targetSite) {
        return res.status(404).json({ success: false, message: 'Replacement asset not found in this plant inventory' });
      }
      if (String(newAsset._id) === String(oldAsset._id)) {
        return res.status(400).json({ success: false, message: 'Replacement asset must be different from the original asset' });
      }
      if (newAsset.status !== 'Available' && newAsset.status !== 'In Stock') {
        return res.status(400).json({
          success: false,
          message: `Replacement asset ${newAsset.assetNo || newAsset.sr} is currently "${newAsset.status}" and not Available`,
        });
      }
      if ((newAsset.deviceType || '').trim().toLowerCase() !== (oldAsset.deviceType || '').trim().toLowerCase()) {
        return res.status(400).json({
          success: false,
          message: `Replacement asset must be the same device type (${oldAsset.deviceType}). Selected unit is "${newAsset.deviceType}".`,
        });
      }

      newAsset.status = prevCustodian.userName !== 'Unassigned' ? 'Assigned' : 'Available';
      newAsset.assignedEmployeeId = prevCustodian.assignedEmployeeId;
      newAsset.userName = prevCustodian.userName;
      newAsset.empCode = prevCustodian.empCode;
      newAsset.mailId = prevCustodian.mailId;
      newAsset.officialNumber = prevCustodian.officialNumber;
      newAsset.department = prevCustodian.department;
      newAsset.plant = prevCustodian.plant;
      newAsset.floorCabin = prevCustodian.floorCabin;
      newAsset.assignedDate = now;
      newAsset.receiptAcknowledged = false;
      newAsset.receiptAcknowledgedAt = null;
      if (prevCustodian.pairedWithAssetId || prevCustodian.pairedWithAssetNo) {
        newAsset.specifications = {
          ...(newAsset.specifications || {}),
          ...(prevCustodian.pairedWithAssetId ? { pairedWithAssetId: prevCustodian.pairedWithAssetId } : {}),
          ...(prevCustodian.pairedWithAssetNo ? { pairedWithAssetNo: prevCustodian.pairedWithAssetNo } : {}),
        };
      }
      newAsset.remarks = [
        `Replacement for ${oldAsset.assetNo || oldAsset.sr} (${reason})`,
        remarks || '',
      ].filter(Boolean).join(' • ');
      newAsset.history.unshift({
        action: 'Assigned (Replacement)',
        date: now,
        user: actor,
        details: `Issued as replacement for ${oldAsset.assetNo || oldAsset.sr} (${oldAsset.make} ${oldAsset.model}) to ${prevCustodian.userName} on ${formattedDate}. Reason: ${reason}`,
      });
      await newAsset.save();
    } else if (quickNewReplacement && typeof quickNewReplacement === 'object') {
      const existingAssets = await Asset.find({ site: targetSite }, { assetNo: 1, department: 1, sn: 1 }).lean();
      const highestSn = existingAssets.reduce((m, a) => (a.sn && a.sn > m ? a.sn : m), 0);
      const deviceType = quickNewReplacement.deviceType || oldAsset.deviceType;
      const category = deriveCategoryFromDeviceType(deviceType, quickNewReplacement.category || oldAsset.category);
      const assetNo = generateNextDepartmentAssetTag({
        deviceType,
        category,
        department: prevCustodian.department,
        existingAssets,
      });
      const cleanPlant = (prevCustodian.plant || targetSite || 'Vitromed').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const sr = !isNAOrDummy(quickNewReplacement.sr)
        ? quickNewReplacement.sr.trim()
        : await ensureUniqueFallbackSerial(`SR-${cleanPlant}-${assetNo}`);

      newAsset = await Asset.create({
        sn: highestSn + 1,
        site: targetSite,
        plant: prevCustodian.plant,
        assetNo,
        assignedEmployeeId: prevCustodian.assignedEmployeeId,
        userStatus: 'Active',
        userName: prevCustodian.userName,
        empCode: prevCustodian.empCode,
        mailId: prevCustodian.mailId,
        department: prevCustodian.department,
        officialNumber: prevCustodian.officialNumber,
        floorCabin: prevCustodian.floorCabin,
        deviceType,
        category,
        make: (quickNewReplacement.make || oldAsset.make || 'Generic').trim(),
        model: (quickNewReplacement.model || oldAsset.model || deviceType).trim(),
        sr,
        processor: quickNewReplacement.processor || oldAsset.processor || '',
        storage: quickNewReplacement.storage || oldAsset.storage || '',
        osVersion: quickNewReplacement.connectivity || oldAsset.osVersion || '',
        status: prevCustodian.userName !== 'Unassigned' ? 'Assigned' : 'Available',
        workingCondition: 'Good',
        assignedDate: now,
        specifications: {
          ...(oldAsset.specifications || {}),
          ...(quickNewReplacement.connectivity ? { connectivity: quickNewReplacement.connectivity } : {}),
          ...(prevCustodian.pairedWithAssetId ? { pairedWithAssetId: prevCustodian.pairedWithAssetId } : {}),
          ...(prevCustodian.pairedWithAssetNo ? { pairedWithAssetNo: prevCustodian.pairedWithAssetNo } : {}),
          replacedAssetNo: oldAsset.assetNo || oldAsset.sr,
        },
        remarks: [
          `Replacement for ${oldAsset.assetNo || oldAsset.sr} (${reason})`,
          remarks || '',
        ].filter(Boolean).join(' • '),
        history: [
          {
            action: 'Created & Assigned (Replacement)',
            date: now,
            user: actor,
            details: `New replacement unit created and issued for ${oldAsset.assetNo || oldAsset.sr} (${oldAsset.make} ${oldAsset.model}) to ${prevCustodian.userName}. Reason: ${reason}`,
          },
        ],
      });
    } else {
      return res.status(400).json({
        success: false,
        message: 'Select an Available replacement asset or provide new replacement details.',
      });
    }

    // Update old asset disposition
    const oldStatus = oldAsset.status;
    oldAsset.status = targetDisposition;
    oldAsset.workingCondition =
      targetDisposition === 'Retired' || targetDisposition === 'Damaged'
        ? 'Damaged / Faulty'
        : targetDisposition === 'Under Maintenance'
        ? 'Needs Repair'
        : 'Good';
    oldAsset.assignedEmployeeId = null;
    oldAsset.userName = 'Unassigned';
    oldAsset.empCode = '';
    oldAsset.mailId = '';
    oldAsset.assignedDate = null;
    if (oldAsset.specifications) {
      const nextOldSpecs = { ...oldAsset.specifications, replacedByAssetNo: newAsset.assetNo || newAsset.sr };
      delete nextOldSpecs.pairedWithAssetId;
      delete nextOldSpecs.pairedWithAssetNo;
      oldAsset.specifications = nextOldSpecs;
    }
    oldAsset.remarks = `Replaced on ${formattedDate} by ${newAsset.assetNo || newAsset.sr} (${reason})${remarks ? ` • ${remarks}` : ''}`;
    oldAsset.history.unshift({
      action: `Replaced (${targetDisposition})`,
      date: now,
      user: actor,
      details: `Replaced for ${prevCustodian.userName} with ${newAsset.assetNo || newAsset.sr} (${newAsset.make} ${newAsset.model}). Disposition: ${targetDisposition}. Reason: ${reason}`,
    });
    await oldAsset.save();

    if (prevCustodian.assignedEmployeeId) {
      try {
        const count = await Asset.countDocuments({ assignedEmployeeId: prevCustodian.assignedEmployeeId });
        await Employee.findByIdAndUpdate(prevCustodian.assignedEmployeeId, { $set: { allocatedAssetsCount: count } });
      } catch {}
    }

    await recordAuditLog({
      req,
      action: 'REPLACE',
      module: 'Assets',
      recordId: oldAsset._id,
      recordIdentifier: oldAsset.assetNo || oldAsset.sr,
      oldValues: { status: oldStatus, userName: prevCustodian.userName },
      newValues: {
        oldAssetStatus: targetDisposition,
        replacementAssetNo: newAsset.assetNo || newAsset.sr,
        custodian: prevCustodian.userName,
        reason,
      },
      details: `Replaced ${oldAsset.assetNo || oldAsset.sr} (${oldAsset.deviceType}) with ${newAsset.assetNo || newAsset.sr} for ${prevCustodian.userName}. Reason: ${reason}`,
    });

    if (prevCustodian.userName && prevCustodian.userName.toLowerCase() !== 'unassigned') {
      await createAssetIssuedNotification({
        site: targetSite,
        title: 'Replacement Asset Issued',
        message: `${newAsset.assetNo || newAsset.sr} (${newAsset.make} ${newAsset.model}) issued to ${prevCustodian.userName} replacing ${oldAsset.assetNo || oldAsset.sr}.`,
        link: 'inventory-all',
        employeeId: prevCustodian.assignedEmployeeId || null,
        empCode: prevCustodian.empCode || '',
        email: prevCustodian.mailId || '',
        userName: prevCustodian.userName,
        department: prevCustodian.department || null,
      });
    }

    res.status(200).json({
      success: true,
      message: `Replaced ${oldAsset.assetNo || oldAsset.sr} with ${newAsset.assetNo || newAsset.sr} for ${prevCustodian.userName}`,
      data: { oldAsset, newAsset },
    });
  } catch (error) {
    return handleAssetWriteError(res, error, 500, req.body?.quickNewReplacement?.sr);
  }
};

// @desc    Retire / Decommission asset
// @route   POST /api/assets/:id/retire
export const retireAsset = async (req, res) => {
  try {
    const { retireReason, actorName } = req.body;
    const asset = await Asset.findById(req.params.id);
    if (!asset || !canAccessSiteRecord(asset, req)) return sendCrossSiteDenied(res, 'Asset');

    const actor = req.user?.name || actorName || 'IT Admin';
    const reasonText = retireReason || req.body.reason || 'End of Lifecycle';
    const oldStatus = asset.status;
    const prevEmpId = asset.assignedEmployeeId;
    asset.status = 'Retired';
    asset.assignedEmployeeId = null;
    asset.userName = 'Unassigned';
    asset.empCode = '';
    asset.mailId = '';
    if (asset.specifications && (asset.specifications.pairedWithAssetId || asset.specifications.pairedWithAssetNo)) {
      const nextSpecs = { ...asset.specifications };
      delete nextSpecs.pairedWithAssetId;
      delete nextSpecs.pairedWithAssetNo;
      asset.specifications = nextSpecs;
    }
    asset.remarks = `Retired on ${new Date().toLocaleDateString('en-GB')}: ${reasonText}`;

    asset.history.unshift({
      action: 'Retired',
      date: new Date(),
      user: actor,
      details: `Asset decommissioned/retired: ${reasonText}`,
    });

    await asset.save();

    if (prevEmpId) {
      try {
        const count = await Asset.countDocuments({ assignedEmployeeId: prevEmpId });
        await Employee.findByIdAndUpdate(prevEmpId, { $set: { allocatedAssetsCount: count } });
      } catch {}
    }

    await recordAuditLog({
      req,
      action: 'RETIRE',
      module: 'Assets',
      recordId: asset._id,
      recordIdentifier: asset.assetNo || asset.sr,
      oldValues: { status: oldStatus },
      newValues: { status: 'Retired', remarks: asset.remarks },
      details: `Asset decommissioned/retired: ${reasonText}`,
    });

    res.status(200).json({ success: true, data: asset, message: 'Asset retired successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Get retired/disposed/damaged assets and deleted asset snapshots
// @route   GET /api/assets/retired-deleted
export const getRetiredAndDeletedAssets = async (req, res) => {
  try {
    const retiredAssetsRaw = await Asset.find(applySiteScope({
      status: { $in: ['Retired', 'Disposed', 'Damaged', 'Lost', 'Stolen'] },
    }, req)).sort({ updatedAt: -1 });
    const retiredAssets = retiredAssetsRaw.map((doc) => sanitizeAssetCategoryFields(doc.toObject()));

    const { AuditLog } = await import('../models/AuditLog.js');
    const deleteLogs = await AuditLog.find(applySiteScope({
      module: 'Assets',
      action: 'DELETE',
    }, req)).sort({ timestamp: -1 });

    const restoreLogs = await AuditLog.find(applySiteScope({
      module: 'Assets',
      action: 'RESTORE',
    }, req));

    const restoredAuditIds = new Set(
      restoreLogs
        .map((l) => l.newValues?.restoredFromAuditId)
        .filter(Boolean)
        .map(String)
    );

    const deletedAssets = deleteLogs
      .filter((log) => !restoredAuditIds.has(String(log._id)))
      .map((log) => {
        const snap = log.oldValues || {};
        return {
          _id: `DEL-${log._id}`,
          auditLogId: log._id,
          recordId: log.recordId || '',
          assetNo: snap.assetNo || log.recordIdentifier || 'N/A',
          sr: snap.sr || 'N/A',
          make: snap.make || 'Unknown',
          model: snap.model || 'Unknown',
          deviceType: snap.deviceType || 'Hardware',
          category: snap.category || 'computing',
          plant: snap.plant || 'Vitromed',
          department: snap.department || 'General',
          userName: snap.userName || 'Unassigned',
          empCode: snap.empCode || '',
          hostName: snap.hostName || '',
          ipAddress: snap.ipAddress || '',
          previousStatus: snap.status || 'Unknown',
          status: 'Deleted',
          remarks: snap.remarks || log.details || '',
          deletedBy: log.userFullName || log.username || 'Admin',
          deletedAt: log.timestamp || log.createdAt,
          deleteDetails: log.details || '',
          snapshot: snap,
        };
      });

    res.status(200).json({
      success: true,
      data: {
        retiredAssets,
        deletedAssets,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Restore a retired/disposed/damaged asset back to Available stock
// @route   POST /api/assets/:id/restore
export const restoreRetiredAsset = async (req, res) => {
  try {
    const asset = await Asset.findById(req.params.id);
    if (!asset || !canAccessSiteRecord(asset, req)) return sendCrossSiteDenied(res, 'Asset');

    const actor = req.user?.name || req.body.actorName || 'IT Admin';
    const oldStatus = asset.status;
    const notes = (req.body.remarks || req.body.reason || 'Reactivated back to Available inventory').trim();

    asset.status = 'Available';
    asset.workingCondition = 'Good';
    asset.assignedEmployeeId = null;
    asset.userName = 'Unassigned';
    asset.empCode = '';
    asset.mailId = '';
    asset.remarks = `Restored from ${oldStatus} on ${new Date().toLocaleDateString('en-GB')}: ${notes}`;
    asset.history.unshift({
      action: 'Restored to Stock',
      date: new Date(),
      user: actor,
      details: `Restored from "${oldStatus}" to Available stock. Note: ${notes}`,
    });

    await asset.save();

    await recordAuditLog({
      req,
      action: 'RESTORE',
      module: 'Assets',
      recordId: asset._id,
      recordIdentifier: asset.assetNo || asset.sr,
      oldValues: { status: oldStatus },
      newValues: { status: 'Available', workingCondition: 'Good' },
      details: `Restored ${asset.assetNo || asset.sr} from ${oldStatus} back to Available stock`,
    });

    res.status(200).json({ success: true, data: asset, message: `${asset.assetNo || asset.sr} restored to Available stock` });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Restore a deleted asset from its AuditLog snapshot
// @route   POST /api/assets/restore-deleted/:auditLogId
export const restoreDeletedAsset = async (req, res) => {
  try {
    const { AuditLog } = await import('../models/AuditLog.js');
    const log = await AuditLog.findById(req.params.auditLogId);
    if (!log || log.module !== 'Assets' || log.action !== 'DELETE' || !log.oldValues || !canAccessSiteRecord(log, req)) {
      return res.status(404).json({ success: false, message: 'Deleted asset snapshot not found' });
    }
    const targetSite = log.site || DEFAULT_SITE;

    const restoreLogs = await AuditLog.find({
      site: targetSite,
      module: 'Assets',
      action: 'RESTORE',
    });
    const alreadyRestored = restoreLogs.some(
      (r) => String(r.newValues?.restoredFromAuditId || '') === String(log._id)
    );
    if (alreadyRestored) {
      return res.status(400).json({ success: false, message: 'This deleted asset snapshot has already been restored' });
    }

    const snap = { ...log.oldValues };
    delete snap.id;
    delete snap._id;

    const existingAll = await Asset.find({ site: targetSite }, { assetNo: 1, sr: 1, department: 1, sn: 1 }).lean();
    const usedTags = new Set(existingAll.map((a) => String(a.assetNo || '').toUpperCase()).filter(Boolean));
    const usedSerials = new Set(existingAll.map((a) => String(a.sr || '').toUpperCase()).filter(Boolean));
    const maxSn = existingAll.reduce((m, a) => (a.sn && a.sn > m ? a.sn : m), 0);

    let assetNo = snap.assetNo || '';
    if (!assetNo || usedTags.has(assetNo.toUpperCase())) {
      assetNo = generateNextDepartmentAssetTag({
        deviceType: snap.deviceType || 'Laptop',
        category: snap.category || 'computing',
        department: snap.department || 'General',
        existingAssets: existingAll,
      });
    }

    let sr = snap.sr || `SR-${assetNo}`;
    if (usedSerials.has(sr.toUpperCase())) {
      let suffix = 2;
      while (usedSerials.has(`${sr}-R${suffix}`.toUpperCase())) suffix++;
      sr = `${sr}-R${suffix}`;
    }

    const actor = req.user?.name || req.body?.actorName || 'IT Admin';
    const history = Array.isArray(snap.history) ? [...snap.history] : [];
    history.unshift({
      action: 'Restored (From Deleted)',
      date: new Date(),
      user: actor,
      details: `Restored from deleted archive (originally deleted on ${new Date(log.timestamp || log.createdAt).toLocaleDateString('en-GB')})`,
    });

    const restored = await Asset.create({
      ...snap,
      site: targetSite,
      sn: maxSn + 1,
      assetNo,
      sr,
      status: 'Available',
      workingCondition: 'Good',
      assignedEmployeeId: null,
      userName: 'Unassigned',
      empCode: '',
      mailId: '',
      assignedDate: null,
      remarks: `Restored from deleted archive on ${new Date().toLocaleDateString('en-GB')}${snap.remarks ? ` • ${snap.remarks}` : ''}`,
      history,
    });

    await recordAuditLog({
      req,
      action: 'RESTORE',
      module: 'Assets',
      recordId: restored._id,
      recordIdentifier: restored.assetNo || restored.sr,
      oldValues: { deletedRecordId: log.recordId, originalTag: snap.assetNo },
      newValues: { status: 'Available', restoredFromAuditId: String(log._id), assetNo: restored.assetNo },
      details: `Restored deleted asset ${restored.make} ${restored.model} as ${restored.assetNo} (${restored.sr})`,
    });

    res.status(201).json({
      success: true,
      data: restored,
      message: `Deleted asset restored as ${restored.assetNo} (Available in Stock)`,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Get asset stats summary
// @route   GET /api/assets/stats/summary
export const getAssetStats = async (req, res) => {
  try {
    const scope = applySiteScope({}, req);
    const totalAssets = await Asset.countDocuments(scope);
    const assignedAssets = await Asset.countDocuments({ ...scope, status: 'Assigned' });
    const availableAssets = await Asset.countDocuments({ ...scope, status: 'Available' });
    const maintenanceAssets = await Asset.countDocuments({ ...scope, status: 'Under Maintenance' });
    const retiredAssets = await Asset.countDocuments({ ...scope, status: 'Retired' });
    const totalEmployees = await Employee.countDocuments(scope);

    res.status(200).json({
      success: true,
      data: {
        totalAssets,
        assignedAssets,
        availableAssets,
        maintenanceAssets,
        retiredAssets,
        totalEmployees,
        dbConnected: isDBConnected(),
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Bulk Import Assets
// @route   POST /api/assets/bulk-import
/**
 * Normalizes raw Excel/CSV spreadsheet rows into valid Mongoose Asset documents.
 * Handles exact column names, template header typos ('Assest No.'), variations,
 * and preserves user's exact Asset Numbers and Serial Numbers instead of falling back to preseeded tags.
 */
const deriveCategoryFromDeviceType = (deviceType = '', rawCategory = '') => {
  const raw = String(rawCategory || '').trim().toLowerCase();
  const validCategories = ['computing', 'servers', 'network', 'cctv', 'printers', 'displays', 'mobile', 'power', 'other'];
  if (validCategories.includes(raw)) return raw;
  if (raw.includes('server')) return 'servers';
  if (raw.includes('network') || raw.includes('switch') || raw.includes('router')) return 'network';
  if (raw.includes('cctv') || raw.includes('surveillance')) return 'cctv';
  if (raw.includes('printer') || raw.includes('imaging')) return 'printers';
  if (raw.includes('monitor') || raw.includes('display')) return 'displays';
  if (raw.includes('mobile') || raw.includes('handheld')) return 'mobile';
  if (raw.includes('power') || raw.includes('ups')) return 'power';
  if (raw.includes('comput') || raw.includes('laptop') || raw.includes('desktop')) return 'computing';

  const t = String(deviceType || '').toLowerCase();
  if (!t) return 'computing';
  if (t.includes('server') || t.includes('nas')) return 'servers';
  if (t.includes('cctv') || t.includes('camera') || t.includes('nvr') || t.includes('dvr') || t.includes('surveillance')) return 'cctv';
  if (t.includes('switch') || t.includes('router') || t.includes('firewall') || t.includes('access point') || t.includes('wireless') || t.includes('network')) return 'network';
  if (t.includes('printer') || t.includes('scanner') || t.includes('copier') || t.includes('mfp')) return 'printers';
  if (t.includes('monitor') || t.includes('display') || t.includes('projector') || t.includes('signage')) return 'displays';
  if (t.includes('phone') || t.includes('tablet') || t.includes('smartphone') || t.includes('pda') || t.includes('handheld')) return 'mobile';
  if (t.includes('ups') || t.includes('inverter') || t.includes('battery') || t.includes('pdu') || t.includes('stabilizer') || t.includes('servo') || t.includes('biometric')) return 'power';
  if (
    t.includes('mouse') ||
    t.includes('keyboard') ||
    t.includes('headphone') ||
    t.includes('headset') ||
    t.includes('earphone') ||
    t.includes('hdd') ||
    t.includes('ssd') ||
    t.includes('peripheral') ||
    t.includes('cable') ||
    t.includes('adapter') ||
    t.includes('dongle') ||
    t.includes('webcam') ||
    t.includes('accessory')
  ) return 'other';
  return 'computing';
};

const parseFlexibleDate = (val) => {
  if (!val) return undefined;
  if (val instanceof Date && !isNaN(val.getTime())) return val;
  const s = String(val).trim();
  if (!s || isNAOrDummy(s)) return undefined;

  // Excel serial number
  if (/^\d{4,6}(\.\d+)?$/.test(s)) {
    const serial = Number(s);
    if (serial > 20000 && serial < 100000) {
      const utcMs = Math.round((serial - 25569) * 86400 * 1000);
      const d = new Date(utcMs);
      if (!isNaN(d.getTime())) return d;
    }
  }

  const buildValidUtcDate = (year, month, day) => {
    if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1970 || year > 2100) return undefined;
    const d = new Date(Date.UTC(year, month - 1, day));
    if (
      isNaN(d.getTime()) ||
      d.getUTCFullYear() !== year ||
      d.getUTCMonth() !== month - 1 ||
      d.getUTCDate() !== day
    ) {
      return undefined; // reject invalid calendar dates like 31-02-2026
    }
    return d;
  };

  // ISO YYYY-MM-DD (or with time)
  const iso = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/);
  if (iso) {
    return buildValidUtcDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  }

  // Named month: e.g. 15-Jan-2024, 15 Jan 2024, Jan 15, 2024
  const MONTHS = {
    jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
    may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9,
    september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
  };
  const dMonY = s.match(/^(\d{1,2})[\s\-/.]+([a-zA-Z]{3,9})[\s\-/.,]+(\d{2,4})$/);
  if (dMonY) {
    const mon = MONTHS[dMonY[2].toLowerCase()];
    if (mon) {
      let year = Number(dMonY[3]);
      if (year < 100) year += 2000;
      return buildValidUtcDate(year, mon, Number(dMonY[1]));
    }
  }
  const monDY = s.match(/^([a-zA-Z]{3,9})[\s\-/.]+(\d{1,2})[\s\-/.,]+(\d{2,4})$/);
  if (monDY) {
    const mon = MONTHS[monDY[1].toLowerCase()];
    if (mon) {
      let year = Number(monDY[3]);
      if (year < 100) year += 2000;
      return buildValidUtcDate(year, mon, Number(monDY[2]));
    }
  }

  // Numeric DD-MM-YYYY / DD/MM/YYYY / DD.MM.YYYY (India default)
  const dmy = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (dmy) {
    let day = Number(dmy[1]);
    let month = Number(dmy[2]);
    let year = Number(dmy[3]);
    if (year < 100) year += 2000;
    // If first part <= 12 and second part > 12, it must be MM/DD/YYYY
    if (day <= 12 && month > 12) {
      [day, month] = [month, day];
    }
    return buildValidUtcDate(year, month, day);
  }

  const parsed = new Date(s);
  return isNaN(parsed.getTime()) ? undefined : parsed;
};

export const normalizeExcelAssetRecord = (rawItem, fallbackSn = 1, options = {}) => {
  if (!rawItem || typeof rawItem !== 'object') return null;

  const targetSite = options?.targetSite || 'Baisgodam';
  const defaultPlant = targetSite === 'Sitapura' ? 'Sitapura' : 'Vitromed';
  const presentFields = new Set();
  const rawKeys = Object.keys(rawItem);

  const findHeaderKey = (...possibleKeys) => {
    for (const key of possibleKeys) {
      if (Object.prototype.hasOwnProperty.call(rawItem, key)) return key;
    }
    for (const targetKey of possibleKeys) {
      const normalizedTarget = targetKey.toLowerCase().replace(/[^a-z0-9]/g, '');
      const matchedKey = rawKeys.find(
        (rk) => rk.toLowerCase().replace(/[^a-z0-9]/g, '') === normalizedTarget
      );
      if (matchedKey) return matchedKey;
    }
    return null;
  };

  // Flexible lookup helper across raw keys (exact key, then case-insensitive punctuation-stripped match)
  const getVal = (...possibleKeys) => {
    for (const key of possibleKeys) {
      if (rawItem[key] !== undefined && rawItem[key] !== null) {
        const strVal = String(rawItem[key]).trim();
        if (strVal !== '') return strVal;
      }
    }
    for (const targetKey of possibleKeys) {
      const normalizedTarget = targetKey.toLowerCase().replace(/[^a-z0-9]/g, '');
      const matchedKey = rawKeys.find(
        (rk) => rk.toLowerCase().replace(/[^a-z0-9]/g, '') === normalizedTarget
      );
      if (matchedKey && rawItem[matchedKey] !== undefined && rawItem[matchedKey] !== null) {
        const strVal = String(rawItem[matchedKey]).trim();
        if (strVal !== '') return strVal;
      }
    }
    return '';
  };

  // Mark a field as explicitly provided in the Excel row (used for non-destructive overwrite updates)
  const getTrackedVal = (fieldName, ...possibleKeys) => {
    const val = getVal(...possibleKeys);
    if (val !== '') {
      presentFields.add(fieldName);
    }
    return val;
  };

  // 1. Asset Number / Tag (Preserve user's exact asset number!)
  const assetNo = getTrackedVal(
    'assetNo',
    'assetNo', 'Asset No.', 'Assest No.', 'Asset No', 'Asset Tag',
    'Asset Number', 'AssetId', 'Asset ID', 'Asset Code', 'Tag', 'Barcode', 'IT Tag'
  );

  // 2. Serial Number
  const sr = getTrackedVal(
    'sr',
    'sr', 'Serial Number', 'Serial No.', 'Serial No', 'Sr No', 'Sr. No.',
    'serialNumber', 'Serial', 'Service Tag', 'S/N Number', 'IMEI', 'Hardware Serial'
  );

  // 3. Make / Brand & Model
  const rawMake = getTrackedVal('make', 'make', 'System Brand', 'Brand', 'Make', 'Manufacturer', 'SystemBrand', 'OEM');
  const make = rawMake || 'Standard';
  const rawModel = getTrackedVal('model', 'model', 'Model No.', 'Model No', 'Model', 'Model Number', 'ModelNo', 'System Model');
  const model = rawModel || 'Standard';

  // 4. Sequence Number
  const rawSn = getVal('sn', 'S/N', 'SN', 'Sl No', 'S.No', 'No', 'Seq', 'Sr');
  const parsedSn = Number(rawSn);
  const sn = !isNaN(parsedSn) && parsedSn > 0 ? parsedSn : fallbackSn;
  if (!isNaN(parsedSn) && parsedSn > 0) presentFields.add('sn');

  // 5. Custodian & User Details (check explicit custodian columns before User Name)
  let userName = getVal(
    'Custodian', 'Employee Name', 'Assigned To', 'Staff Name', 'Assigned User',
    'userName', 'User Name', 'Full Name', 'Emp Name'
  );
  if (!userName || ['vitromed', 'jppl', 'sitapura'].includes(userName.trim().toLowerCase())) {
    const altCustodian = getVal('User Name_0', 'Custodian', 'Employee Name', 'Staff Name', 'Full Name', 'Assigned To');
    if (altCustodian && !['vitromed', 'jppl', 'sitapura', 'unassigned', 'n/a', 'none'].includes(altCustodian.trim().toLowerCase())) {
      userName = altCustodian;
    }
  }
  if (!userName) {
    const rawUser = getVal('User');
    if (
      rawUser &&
      !['vitromed', 'jppl', 'biotech', 'sitapura', 'active', 'inactive', 'user left', 'status'].includes(
        rawUser.trim().toLowerCase()
      )
    ) {
      userName = rawUser;
    }
  }
  if (userName) presentFields.add('userName');

  const DUMMY_USER_VALUES = [
    'n/a', 'na', 'none', '-', '--', 'null', 'nil',
    'unassigned', 'stock', 'spare', 'available',
    'available in stock', 'in stock', 'pool', 'it stock',
    'it spare', 'scrap', 'retired', 'pending', 'vitromed', 'jppl', 'sitapura'
  ];
  if (!userName || DUMMY_USER_VALUES.includes(userName.trim().toLowerCase())) {
    userName = 'Unassigned';
  }

  let empCode = getTrackedVal('empCode', 'empCode', 'Emp. Code', 'Emp Code', 'Employee Code', 'Employee ID', 'Emp ID', 'Staff ID', 'Badge');
  if (['n/a', 'na', 'none', '-', 'null'].includes((empCode || '').trim().toLowerCase())) {
    empCode = '';
  }
  const normalizeOptionalField = (val) => {
    const s = String(val || '').trim();
    if (!s || ['-', '--', 'null', 'none', 'nil'].includes(s.toLowerCase())) return '';
    return /^n\/?a$/i.test(s) ? 'N/A' : s;
  };
  const mailId = normalizeOptionalField(getTrackedVal('mailId', 'mailId', "Mail Id's", 'Mail Id', 'Email', 'Email ID', 'Official Email', 'Corporate Email', 'Mail', 'Mail ID'));
  const rawUserStatus = getTrackedVal('userStatus', 'userStatus', 'User Status', 'Status (User)', 'Emp Status');
  const userStatus = rawUserStatus || 'Active';
  let department = normalizeDepartmentName(getTrackedVal('department', 'department', 'Department', 'Dept', 'Dept.', 'Division', 'Unit') || '');
  if (['n/a', 'na', 'none', '-', 'null'].includes(department.toLowerCase())) {
    department = '';
  }
  const rawPlant = getTrackedVal('plant', 'plant', 'Plant', 'Location', 'Facility', 'Plant Location', 'Site', 'Branch');
  const plant = rawPlant || defaultPlant;
  const officialNumber = normalizeOptionalField(
    getTrackedVal('officialNumber', 'officialNumber', 'Official Number', 'Mobile', 'Mobile No', 'Mob No', 'Phone', 'Contact Number', 'Contact No')
  );

  // 6. Device Identity & Hardware Specs
  const rawDeviceType = getTrackedVal('deviceType', 'deviceType', 'System Type', 'Device Type', 'Asset Type', 'Equipment Type', 'Type');
  const deviceType = rawDeviceType || 'Laptop';
  const rawCategory = getTrackedVal('category', 'category', 'Category', 'Asset Category', 'Group');
  const category = deriveCategoryFromDeviceType(deviceType, rawCategory);
  if (rawDeviceType || rawCategory) presentFields.add('category');

  const hostName = getTrackedVal('hostName', 'hostName', 'Host-Name', 'Host Name', 'Hostname', 'Computer Name', 'PC Name');
  const ipAddress = getTrackedVal('ipAddress', 'ipAddress', 'IP Address', 'IP', 'IPv4');
  const macAddress = getTrackedVal('macAddress', 'macAddress', 'MAC Address', 'MAC');
  const managementIp = getTrackedVal('managementIp', 'managementIp', 'Management IP', 'Mgmt IP');
  const managementVlan = getTrackedVal('managementVlan', 'managementVlan', 'Management VLAN', 'VLAN');
  const rawFloor = getTrackedVal('floorCabin', 'floorCabin', 'Floor / Cabin', 'Floor', 'Cabin', 'Room', 'Bay');
  const floorCabin = rawFloor || 'Main Floor';
  const rawPcGroup = getTrackedVal('pcGroup', 'pcGroup', 'PC Group', 'Workgroup', 'Domain');
  const pcGroup = rawPcGroup || 'Workgroup';
  const escanPolicy = getTrackedVal('escanPolicy', 'escanPolicy', 'eScan Policy', 'AV Policy');
  const processor = getTrackedVal('processor', 'processor', "Processor Full Detail's", 'Processor', 'CPU', 'CPU Details');
  const ramSize = getTrackedVal('ramSize', 'ramSize', 'RAM', 'Memory', 'RAM (GB)');
  const storage = getTrackedVal('storage', 'storage', 'HDD', 'Hard Disk', 'SSD', 'Storage', 'HDD/SSD', 'Disk');
  const monitorDetails = getTrackedVal('monitorDetails', 'monitorDetails', 'LCD Screen', 'Monitor', 'Screen', 'Monitor Details');
  const monitorSerialNo = getTrackedVal('monitorSerialNo', 'monitorSerialNo', 'LCD Sr. No', 'Monitor Serial No', 'Monitor Serial', 'LCD Serial');
  const dataBackup = getTrackedVal('dataBackup', 'dataBackup', 'Data Backup', 'Backup');
  const accessories = getTrackedVal('accessories', 'accessories', 'Mobiles, Accessories & Other', 'Accessories', 'Peripherals');
  const remarks = getTrackedVal('remarks', 'remarks', 'Remark', 'Remarks', 'Notes', 'Comment', 'Comments');

  // 7. Operating System & Software
  const osVersion = getTrackedVal('osVersion', 'osVersion', 'Windows', 'OS', 'Operating System', 'OS Version');
  const windowsType = getTrackedVal('windowsType', 'windowsType', 'Windows Type', 'OS License Type');
  const windowsKey = getTrackedVal('windowsKey', 'windowsKey', 'Windows License Keys', 'Windows Key', 'OS Key');
  const officeSoftware = getTrackedVal('officeSoftware', 'officeSoftware', "Office Software's", 'Office Software', 'MS Office', 'Office');
  const officeKey = getTrackedVal('officeKey', 'officeKey', 'Office License Keys', 'Office Key');
  const mailSoftware = getTrackedVal('mailSoftware', 'mailSoftware', 'Mail Software', 'Email Client');
  const sapId = getTrackedVal('sapId', 'sapId', 'SAP ID', 'SAP User ID');
  const loginUserName = getTrackedVal('loginUserName', 'loginUserName', 'User Name (Login)', 'Windows Login', 'Login ID', 'User Name_1');
  const loginPassword = getTrackedVal('loginPassword', 'loginPassword', 'New ID/Login Password', 'Login Password', 'PC Password');
  const antivirus = getTrackedVal('antivirus', 'antivirus', 'Antivirus', 'AV');
  const otherSoftware = getTrackedVal('otherSoftware', 'otherSoftware', 'Other Software', 'Installed Software');

  // 8. Financial & Procurement
  const billCopyDate = getTrackedVal('billCopyDate', 'billCopyDate', 'Bill Copy & Date', 'Bill Date');
  const billNo = getTrackedVal('billNo', 'billNo', 'Bill No', 'Bill Number', 'Invoice No', 'Invoice Number');
  const po = getTrackedVal('po', 'po', 'PO', 'PO No', 'PO Number', 'Purchase Order');
  const indentNo = getTrackedVal('indentNo', 'indentNo', 'Indent No', 'Indent Number');
  const inwardNumber = getTrackedVal('inwardNumber', 'inwardNumber', 'Inward Number', 'Inward No');
  const vendorName = getTrackedVal('vendorName', 'vendorName', 'Vendor Name', 'Vendor', 'Supplier', 'OEM Supplier');
  const rawPurchaseDate = getVal('purchaseDate', 'Purchase Date', 'Invoice Date', 'Date of Purchase');
  const purchaseDate = parseFlexibleDate(rawPurchaseDate);
  if (purchaseDate) presentFields.add('purchaseDate');
  const rawWarrantyEnd = getVal('warrantyEndDate', 'Warranty End Date', 'Warranty Expiry', 'Warranty Till');
  const warrantyEndDate = parseFlexibleDate(rawWarrantyEnd);
  if (warrantyEndDate) presentFields.add('warrantyEndDate');
  const rawPrice = getVal('purchasePrice', 'Purchase Price', 'Price', 'Cost', 'Amount', 'Unit Price');
  const parsedPrice = rawPrice ? Number(String(rawPrice).replace(/[^0-9.-]/g, '')) : NaN;
  const purchasePrice = !isNaN(parsedPrice) && parsedPrice >= 0 ? parsedPrice : undefined;
  if (purchasePrice !== undefined) presentFields.add('purchasePrice');
  const rawWarrantyDetails = getTrackedVal('warrantyDetails', 'warrantyDetails', 'Warranty Details', 'Warranty');
  const warrantyDetails = rawWarrantyDetails || '3 Years On-Site';

  // 9. Status Determination & Robust Enum Normalization
  const VALID_STATUSES = [
    'Available', 'Assigned', 'In Stock', 'Reserved', 'Under Maintenance',
    'Under QC', 'Damaged', 'Lost', 'Stolen', 'Retired', 'Disposed',
  ];

  let rawStatus = getVal('status', 'Status', 'Asset Status', 'Device Status', 'Hardware Status');
  if (!rawStatus && rawUserStatus) {
    const us = rawUserStatus.toLowerCase().trim();
    if (
      [
        'available', 'in stock', 'instock', 'spare', 'reserved', 'under maintenance',
        'maintenance', 'repair', 'under qc', 'qc', 'damaged', 'faulty', 'lost',
        'stolen', 'retired', 'scrap', 'scrapped', 'disposed', 'decommissioned',
      ].includes(us)
    ) {
      rawStatus = rawUserStatus;
    }
  }
  if (rawStatus) presentFields.add('status');
  let status = 'Available';

  if (rawStatus) {
    const s = rawStatus.toLowerCase().trim();
    if (['active', 'in use', 'in-use', 'assigned', 'allocated', 'issued', 'deployed', 'working', 'in service'].includes(s)) {
      status = (userName && userName !== 'Unassigned') ? 'Assigned' : 'Available';
    } else if (['available', 'in stock', 'instock', 'free', 'spare', 'inventory', 'ready', 'unassigned', 'stock'].includes(s)) {
      status = 'Available';
    } else if (['under maintenance', 'maintenance', 'repair', 'repairing', 'broken'].includes(s)) {
      status = 'Under Maintenance';
    } else if (['under qc', 'qc', 'testing', 'inspecting', 'verification'].includes(s)) {
      status = 'Under QC';
    } else if (['reserved', 'hold', 'on hold'].includes(s)) {
      status = 'Reserved';
    } else if (['damaged', 'faulty'].includes(s)) {
      status = 'Damaged';
    } else if (['lost'].includes(s)) {
      status = 'Lost';
    } else if (['stolen'].includes(s)) {
      status = 'Stolen';
    } else if (['retired', 'scrap', 'scrapped', 'disposed', 'obsolete', 'decommissioned'].includes(s)) {
      status = 'Retired';
    } else {
      const match = VALID_STATUSES.find((vs) => vs.toLowerCase() === s);
      if (match) status = match;
      else status = (userName && userName !== 'Unassigned') ? 'Assigned' : 'Available';
    }
  } else {
    status = (userName && userName !== 'Unassigned') ? 'Assigned' : 'Available';
  }

  const rawWorkingCond = getTrackedVal('workingCondition', 'workingCondition', 'Working Condition', 'Condition');
  const workingCondition = rawWorkingCond || 'Good';

  // Ensure unique deterministic serial number if Excel row had no serial specified or dummy "N/A"
  const isSrNA = isNAOrDummy(sr);
  const cleanPlant = (plant || defaultPlant).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const finalSerial = isSrNA
    ? (assetNo && !isNAOrDummy(assetNo)
        ? `SR-${cleanPlant}-${assetNo}`
        : `SR-${cleanPlant}-${String(sn).padStart(4, '0')}`)
    : sr;
  const finalAssetNo = assetNo && !isNAOrDummy(assetNo) ? assetNo : '';

  // Also record explicit date parse warnings for caller visibility
  const warnings = [];
  if (rawPurchaseDate && !isNAOrDummy(rawPurchaseDate) && !purchaseDate) {
    warnings.push(`Invalid Purchase Date "${rawPurchaseDate}" ignored`);
  }
  if (rawWarrantyEnd && !isNAOrDummy(rawWarrantyEnd) && !warrantyEndDate) {
    warnings.push(`Invalid Warranty End Date "${rawWarrantyEnd}" ignored`);
  }

  // Flag whether this row had at least one meaningful hardware/custodian column
  const hasRealContent = Boolean(
    findHeaderKey('sr', 'Serial Number', 'assetNo', 'Asset No.', 'make', 'System Brand', 'model', 'Model No.', 'deviceType', 'System Type', 'userName', 'User Name') &&
    (rawMake || rawModel || rawDeviceType || !isSrNA || finalAssetNo || (userName && userName !== 'Unassigned'))
  );
  if (!hasRealContent && !rawMake && !rawModel && isSrNA && !finalAssetNo) {
    return null;
  }

  const record = {
    sn,
    plant,
    assetNo: finalAssetNo,
    sr: finalSerial,
    make,
    model,
    deviceType,
    category,
    userName,
    empCode,
    mailId,
    userStatus,
    department: department || 'IT',
    officialNumber,
    floorCabin,
    pcGroup,
    hostName,
    ipAddress,
    ...(macAddress ? { macAddress } : {}),
    ...(managementIp ? { managementIp } : {}),
    ...(managementVlan ? { managementVlan } : {}),
    escanPolicy,
    processor,
    ramSize,
    storage,
    monitorDetails,
    monitorSerialNo,
    dataBackup,
    accessories,
    remarks,
    osVersion,
    windowsType,
    windowsKey,
    officeSoftware,
    officeKey,
    mailSoftware,
    sapId,
    loginUserName,
    loginPassword,
    antivirus,
    otherSoftware,
    billCopyDate,
    ...(billNo ? { billNo } : {}),
    ...(po ? { po } : {}),
    ...(indentNo ? { indentNo } : {}),
    ...(inwardNumber ? { inwardNumber } : {}),
    ...(vendorName ? { vendorName } : {}),
    ...(purchaseDate ? { purchaseDate } : {}),
    ...(warrantyEndDate ? { warrantyEndDate } : {}),
    ...(purchasePrice !== undefined ? { purchasePrice } : {}),
    warrantyDetails,
    status,
    workingCondition,
  };

  Object.defineProperty(record, '__presentFields', { value: presentFields, enumerable: false });
  Object.defineProperty(record, '__warnings', { value: warnings, enumerable: false });
  return record;
};

/**
 * Matches an asset's custodian strictly by user name and department only.
 * Never matches solely by empCode to prevent misguided/misassigned asset linking.
 * Supports multi-person slash/comma names and within-department typo tolerance.
 */
function levenshtein(a, b) {
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  const matrix = [];
  for (let i = 0; i <= b.length; i++) matrix[i] = [i];
  for (let j = 0; j <= a.length; j++) matrix[0][j] = j;
  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      if (b.charAt(i - 1) === a.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1,
          matrix[i][j - 1] + 1,
          matrix[i - 1][j] + 1
        );
      }
    }
  }
  return matrix[b.length][a.length];
}

export const findMatchingEmployee = (userName, department, allEmployees = [], empCode = '') => {
  const stripHonorifics = (name) => {
    if (!name) return '';
    let n = name.trim();
    n = n.replace(/\s*\([^)]*\)\s*/g, ' ');
    n = n.replace(/^(mr|mrs|ms|sh|smt|dr|er)\.?\s+/i, '');
    return n.trim().replace(/\s+/g, ' ');
  };

  const unassignedKeys = [
    'unassigned', 'na', 'none', '', 'null', 'nil', 'available', 'stock',
    'spare', 'instock', 'availableinstock', 'pool', 'itstock', 'itspare',
    'scrap', 'retired', 'pending', 'vitromed', 'jppl', 'sitapura'
  ];
  const userAlpha = (userName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const hasRealName = Boolean(userName && !unassignedKeys.includes(userAlpha));

  // Helper: verify two names share at least one meaningful token (avoids wrong copy-pasted empCode links)
  const namesAreCompatible = (a, b) => {
    const tokensA = stripHonorifics(a).toLowerCase().split(/\s+/).filter((t) => t.length >= 3);
    const tokensB = stripHonorifics(b).toLowerCase().split(/\s+/).filter((t) => t.length >= 3);
    if (tokensA.length === 0 || tokensB.length === 0) return true;
    return tokensA.some((ta) => tokensB.some((tb) => ta === tb || (ta.length >= 5 && tb.length >= 5 && levenshtein(ta, tb) <= 1)));
  };

  // 1. Direct Employee Code match (verify name compatibility when Excel row also specifies a name)
  if (empCode && !isNAOrDummy(empCode)) {
    const cleanCode = empCode.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    if (cleanCode && !['os1110', 'admin'].includes(cleanCode)) {
      const matchedByCode = allEmployees.find((e) => {
        const eCode = (e.employeeId || e.empCode || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
        return eCode && eCode === cleanCode;
      });
      if (matchedByCode) {
        if (!hasRealName) return matchedByCode;
        const segments = userName.split(/[\/,&]+/).map((s) => s.trim()).filter(Boolean);
        if (namesAreCompatible(matchedByCode.name, userName) || segments.some((s) => namesAreCompatible(matchedByCode.name, s))) {
          return matchedByCode;
        }
      }
    }
  }

  if (!hasRealName) return null;
  const userClean = userName.toLowerCase().trim().replace(/\s+/g, ' ');
  const userCore = stripHonorifics(userName).toLowerCase();
  const userCoreAlpha = userCore.replace(/[^a-z0-9]/g, '');
  const deptAlpha = (department || '').toLowerCase().replace(/[^a-z0-9]/g, '');

  // Split multi-person names e.g. "Name A / Name B"
  const rawSegments = userName.split(/[\/,&]+/).map((s) => s.trim()).filter(Boolean);
  const segments = rawSegments.map((s) => ({
    clean: s.toLowerCase().trim().replace(/\s+/g, ' '),
    alpha: s.toLowerCase().replace(/[^a-z0-9]/g, ''),
    core: stripHonorifics(s).toLowerCase(),
    coreAlpha: stripHonorifics(s).toLowerCase().replace(/[^a-z0-9]/g, ''),
  }));

  // Whole-word containment check (prevents "Raj" matching "Rajesh")
  const hasWholeWordMatch = (shorter, longer) => {
    if (!shorter || !longer || shorter.length < 4) return false;
    const escaped = escapeRegex(shorter);
    return new RegExp(`(?:^|\\s)${escaped}(?:\\s|$)`, 'i').test(longer);
  };

  const candidates = [];

  for (const emp of allEmployees) {
    if (!emp || !emp.name) continue;
    const empNameClean = emp.name.toLowerCase().trim().replace(/\s+/g, ' ');
    const empNameAlpha = emp.name.toLowerCase().replace(/[^a-z0-9]/g, '');
    const empCore = stripHonorifics(emp.name).toLowerCase();
    const empCoreAlpha = empCore.replace(/[^a-z0-9]/g, '');
    const empDeptAlpha = (emp.department || '').toLowerCase().replace(/[^a-z0-9]/g, '');

    let deptMatched = false;
    if (deptAlpha && empDeptAlpha) {
      deptMatched =
        deptAlpha === empDeptAlpha ||
        (deptAlpha.length >= 3 && empDeptAlpha.length >= 3 && (empDeptAlpha.includes(deptAlpha) || deptAlpha.includes(empDeptAlpha)));
    }

    let nameMatched = false;
    let nameConfidence = 0; // 4 = exact full name, 3 = exact core / segment 0, 2 = secondary segment exact, 1 = word-boundary or typo

    if (empNameClean === userClean || empNameAlpha === userAlpha) {
      nameMatched = true;
      nameConfidence = 4;
    } else if (empCore && userCore && (empCore === userCore || empCoreAlpha === userCoreAlpha)) {
      nameMatched = true;
      nameConfidence = 3;
    } else {
      for (let sIdx = 0; sIdx < segments.length; sIdx++) {
        const seg = segments[sIdx];
        const isPrimary = sIdx === 0;
        if (seg.clean === empNameClean || seg.alpha === empNameAlpha || (seg.core && empCore && (seg.core === empCore || seg.coreAlpha === empCoreAlpha))) {
          nameMatched = true;
          nameConfidence = isPrimary ? 3 : 2;
          break;
        }
        if (deptMatched && seg.core.length >= 6 && empCore.length >= 6) {
          const maxDist = Math.max(seg.core.length, empCore.length) >= 10 ? 2 : 1;
          if (levenshtein(seg.core, empCore) <= maxDist) {
            nameMatched = true;
            nameConfidence = 1;
            break;
          }
        }
        if (deptMatched && (hasWholeWordMatch(seg.core, empCore) || hasWholeWordMatch(empCore, seg.core))) {
          nameMatched = true;
          nameConfidence = 1;
          break;
        }
      }
    }

    if (!nameMatched) continue;
    candidates.push({ emp, nameConfidence, deptMatched });
  }

  if (candidates.length === 0) return null;

  // 1. Both Name AND Department match -> pick strictly highest confidence (refuse tie!)
  const bothMatched = candidates.filter((c) => c.deptMatched).sort((a, b) => b.nameConfidence - a.nameConfidence);
  if (bothMatched.length === 1) {
    return bothMatched[0].emp;
  }
  if (bothMatched.length > 1) {
    if (bothMatched[0].nameConfidence > bothMatched[1].nameConfidence) {
      return bothMatched[0].emp;
    }
    return null; // ambiguous tie within same department
  }

  // 2. No department match -> ONLY accept strictly unique exact full/core name match
  const exactCandidates = candidates.filter((c) => c.nameConfidence >= 3);
  if (exactCandidates.length === 1) {
    return exactCandidates[0].emp;
  }

  return null;
};

// @desc    Bulk Import Assets
// @route   POST /api/assets/bulk-import
export const bulkImportAssets = async (req, res) => {
  try {
    const { items = [], overwrite = false, actorName, actor, site } = req.body;
    const targetSite = resolveWriteSite(req, site);
    const resolvedActor = req.user?.name || actorName || actor || 'IT Admin';
    let insertedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    let errorCount = 0;
    const errors = [];
    const warnings = [];

    const highestSnDoc = await Asset.findOne({ site: targetSite, sn: { $ne: null } }).sort({ sn: -1 });
    let nextSn = (highestSnDoc?.sn || 0) + 1;

    // Load employees within the target plant only
    const Employee = (await import('../models/Employee.js')).default;
    const allEmployees = await Employee.find({ site: targetSite }).lean();
    const existingAssetsForTags = await Asset.find({ site: targetSite }, { assetNo: 1, department: 1, sr: 1 }).lean();
    const usedAssetTags = new Set(
      existingAssetsForTags.map((a) => String(a.assetNo || '').trim().toUpperCase()).filter(Boolean)
    );
    const usedSerials = new Set(
      existingAssetsForTags.map((a) => String(a.sr || '').trim().toUpperCase()).filter(Boolean)
    );
    const processedIdsInBatch = new Set();

    const extractRawSerial = (rawItem) => {
      if (!rawItem || typeof rawItem !== 'object') return '';
      const keys = ['sr', 'Serial Number', 'Serial No.', 'Serial No', 'Sr No', 'Sr. No.', 'serialNumber', 'Serial', 'Service Tag', 'S/N Number', 'IMEI', 'Hardware Serial'];
      for (const k of keys) {
        if (rawItem[k] !== undefined && rawItem[k] !== null && String(rawItem[k]).trim() !== '') {
          return String(rawItem[k]).trim();
        }
      }
      const rawKeys = Object.keys(rawItem);
      for (const k of keys) {
        const norm = k.toLowerCase().replace(/[^a-z0-9]/g, '');
        const match = rawKeys.find((rk) => rk.toLowerCase().replace(/[^a-z0-9]/g, '') === norm);
        if (match && rawItem[match] !== undefined && rawItem[match] !== null && String(rawItem[match]).trim() !== '') {
          return String(rawItem[match]).trim();
        }
      }
      return '';
    };

    for (let i = 0; i < items.length; i++) {
      const rawItem = items[i];
      const rowLabel = rawItem?.__excelRow ? `Excel Row ${rawItem.__excelRow}` : `Row ${i + 1}`;
      try {
        const rawSr = extractRawSerial(rawItem);
        const hasRealSerial = Boolean(rawSr && !isNAOrDummy(rawSr));
        const normalized = normalizeExcelAssetRecord(rawItem, nextSn, { targetSite });
        if (!normalized) {
          skippedCount++;
          continue;
        }
        const presentFields = normalized.__presentFields || new Set();
        const rowWarnings = normalized.__warnings || [];
        for (const w of rowWarnings) {
          warnings.push(`${rowLabel}: ${w}`);
        }
        normalized.site = targetSite;
        const hasExplicitAssetNo = Boolean(normalized.assetNo);
        const idTag = normalized.assetNo || (hasRealSerial ? normalized.sr : `${normalized.make} ${normalized.model}`);

        // Auto-link employee strictly inside the same plant
        const matchedEmp = findMatchingEmployee(normalized.userName, normalized.department, allEmployees, normalized.empCode);
        if (matchedEmp) {
          normalized.assignedEmployeeId = matchedEmp._id;
          normalized.departmentId = matchedEmp.departmentId || null;
          normalized.locationId = matchedEmp.locationId || null;
          normalized.userName = matchedEmp.name;
          normalized.empCode = matchedEmp.employeeId || matchedEmp.empCode || '';
          if (!presentFields.has('department') && matchedEmp.department) {
            normalized.department = matchedEmp.department;
            presentFields.add('department');
          } else if (matchedEmp.department) {
            normalized.department = matchedEmp.department;
          }
          if (!presentFields.has('plant') && (matchedEmp.plant || matchedEmp.location)) {
            normalized.plant = matchedEmp.plant || matchedEmp.location;
          }
          const empMail = (matchedEmp.email || '').trim();
          const hasValidEmpMail = empMail && !isNAOrDummy(empMail);
          if (hasValidEmpMail && (!normalized.mailId || normalized.mailId === 'Unassigned')) {
            normalized.mailId = empMail;
            presentFields.add('mailId');
          }
          const empPhone = (matchedEmp.phone || '').trim();
          const hasValidEmpPhone = empPhone && !isNAOrDummy(empPhone);
          if (hasValidEmpPhone && !normalized.officialNumber) {
            normalized.officialNumber = empPhone;
            presentFields.add('officialNumber');
          }
          if (!normalized.status || normalized.status === 'Available') {
            normalized.status = 'Assigned';
            presentFields.add('status');
          }
          presentFields.add('assignedEmployeeId');
          presentFields.add('userName');
          presentFields.add('empCode');
        } else {
          normalized.assignedEmployeeId = null;
          if (normalized.userName && normalized.userName !== 'Unassigned') {
            warnings.push(`${rowLabel} (${idTag}): Custodian "${normalized.userName}" not uniquely matched in Employee Directory — kept text name unlinked.`);
          } else if (normalized.userName === 'Unassigned') {
            normalized.empCode = '';
            if (['Assigned', 'allocated', 'in use'].includes((normalized.status || '').toLowerCase())) {
              normalized.status = 'Available';
            }
          }
        }

        // Find existing record (case-insensitive matching for accuracy)
        let existing = null;
        if (hasRealSerial) {
          existing = await Asset.findOne({
            site: targetSite,
            sr: { $regex: new RegExp(`^${escapeRegex(normalized.sr)}$`, 'i') },
          });
          // Check if serial belongs to a DIFFERENT plant so we give an actionable error
          if (!existing) {
            const crossSiteAsset = await Asset.findOne({
              sr: { $regex: new RegExp(`^${escapeRegex(normalized.sr)}$`, 'i') },
            });
            if (crossSiteAsset && (crossSiteAsset.site || 'Baisgodam') !== targetSite) {
              errorCount++;
              errors.push(`${rowLabel} (${idTag}): Serial "${normalized.sr}" already exists in "${crossSiteAsset.site || 'Baisgodam'}" plant and cannot be imported into "${targetSite}".`);
              continue;
            }
          }
        } else if (normalized.sr && !isNAOrDummy(normalized.sr)) {
          existing = await Asset.findOne({
            site: targetSite,
            sr: { $regex: new RegExp(`^${escapeRegex(normalized.sr)}$`, 'i') },
          });
        }
        if (!existing && normalized.assetNo && !isNAOrDummy(normalized.assetNo)) {
          existing = await Asset.findOne({
            site: targetSite,
            assetNo: { $regex: new RegExp(`^${escapeRegex(normalized.assetNo)}$`, 'i') },
          });
        }
        if (!existing && normalized.sr && normalized.sr.startsWith('SR-')) {
          const defaultPlant = targetSite === 'Sitapura' ? 'Sitapura' : 'Vitromed';
          const cleanPlant = (normalized.plant || defaultPlant).toUpperCase().replace(/[^A-Z0-9]/g, '');
          const paddedSn = String(normalized.sn).padStart(4, '0');
          existing = await Asset.findOne({
            site: targetSite,
            sn: normalized.sn,
            plant: normalized.plant,
            sr: { $regex: new RegExp(`^SR-${cleanPlant}-${paddedSn}(?:-\\d+)?$`, 'i') },
          });
        }

        if (!hasRealSerial && !hasExplicitAssetNo && existing) {
          // Only match an existing N/A-serial asset without assetNo if it looks like the same item
          const sameType = String(existing.deviceType || '').trim().toLowerCase() === String(normalized.deviceType || '').trim().toLowerCase();
          const sameMake = String(existing.make || '').trim().toLowerCase() === String(normalized.make || '').trim().toLowerCase();
          const sameModel = String(existing.model || '').trim().toLowerCase() === String(normalized.model || '').trim().toLowerCase();
          if (!(sameType && sameMake && sameModel)) {
            existing = null;
          }
        }

        if (existing && processedIdsInBatch.has(String(existing._id))) {
          if (!hasRealSerial) {
            // Same S/N or missing S/N repeated inside the same spreadsheet: treat as a distinct new asset
            existing = null;
            normalized.sn = nextSn;
          } else {
            warnings.push(`${rowLabel} (${idTag}): Duplicate serial "${normalized.sr}" appears multiple times in this file.`);
            if (!overwrite) {
              skippedCount++;
              continue;
            }
          }
        }

        const isStructuredTag = (tag) => /^AST-[A-Z0-9]+-[A-Z0-9]+-\d+$/i.test(tag || '');
        const isLegacyNumericOrBlank = (tag) => !tag || /^\d+$/.test(String(tag).trim());

        if (existing) {
          if (overwrite) {
            // Build NON-DESTRUCTIVE partial update: only overwrite fields that were actually present in Excel!
            const updatePayload = {};
            for (const [k, v] of Object.entries(normalized)) {
              if (k === 'site' || k === 'sn') continue;
              if (presentFields.has(k)) {
                updatePayload[k] = v;
              }
            }

            // Preserve existing real serial if Excel row had placeholder SR-..., same serial with different case, or collides with another asset
            if (updatePayload.sr) {
              if (
                (updatePayload.sr.startsWith('SR-') && existing.sr) ||
                (existing.sr && updatePayload.sr.toLowerCase() === existing.sr.toLowerCase()) ||
                (existing.sr &&
                  updatePayload.sr.toUpperCase() !== existing.sr.toUpperCase() &&
                  usedSerials.has(updatePayload.sr.toUpperCase()))
              ) {
                updatePayload.sr = existing.sr;
              }
            }

            // Preserve existing structured asset tag unless spreadsheet explicitly provides a structured tag
            if (isStructuredTag(existing.assetNo) && (!updatePayload.assetNo || !isStructuredTag(updatePayload.assetNo))) {
              delete updatePayload.assetNo;
            } else if (!existing.assetNo && isLegacyNumericOrBlank(updatePayload.assetNo)) {
              updatePayload.assetNo = generateNextDepartmentAssetTag({
                deviceType: updatePayload.deviceType || existing.deviceType,
                category: updatePayload.category || existing.category,
                department: updatePayload.department || existing.department,
                existingAssets: existingAssetsForTags,
                usedTags: usedAssetTags,
              });
              usedAssetTags.add(updatePayload.assetNo.toUpperCase());
              existingAssetsForTags.push({ assetNo: updatePayload.assetNo, department: updatePayload.department || existing.department });
            }

            if (Object.keys(updatePayload).length > 0) {
              await Asset.findByIdAndUpdate(existing._id, { $set: updatePayload }, { new: true });
            }
            usedSerials.add(String(updatePayload.sr || existing.sr || '').trim().toUpperCase());
            processedIdsInBatch.add(String(existing._id));
            updatedCount++;
          } else {
            skippedCount++;
          }
        } else {
          if (usedSerials.has(String(normalized.sr || '').trim().toUpperCase())) {
            const baseSr = normalized.sr;
            let suffix = 2;
            while (usedSerials.has(`${baseSr}-${suffix}`.toUpperCase())) {
              suffix++;
            }
            normalized.sr = `${baseSr}-${suffix}`;
            warnings.push(`${rowLabel} (${idTag}): Placeholder serial collided, assigned "${normalized.sr}".`);
          }
          usedSerials.add(String(normalized.sr || '').trim().toUpperCase());

          if (isLegacyNumericOrBlank(normalized.assetNo)) {
            normalized.assetNo = generateNextDepartmentAssetTag({
              deviceType: normalized.deviceType,
              category: normalized.category,
              department: normalized.department,
              existingAssets: existingAssetsForTags,
              usedTags: usedAssetTags,
            });
          }
          usedAssetTags.add(normalized.assetNo.toUpperCase());
          existingAssetsForTags.push({ assetNo: normalized.assetNo, department: normalized.department });
          const created = await Asset.create(normalized);
          processedIdsInBatch.add(String(created._id));
          insertedCount++;
          nextSn++;
        }
      } catch (rowErr) {
        errorCount++;
        errors.push(`${rowLabel}: ${rowErr.message}`);
      }
    }

    // Re-synchronize allocatedAssetsCount accurately across all employees
    try {
      const counts = await Asset.aggregate([
        { $match: { site: targetSite, assignedEmployeeId: { $ne: null } } },
        { $group: { _id: '$assignedEmployeeId', count: { $sum: 1 } } },
      ]);
      const countMap = new Map(counts.map((c) => [String(c._id), c.count]));
      const bulkOps = allEmployees.map((emp) => ({
        updateOne: {
          filter: { _id: emp._id },
          update: { $set: { allocatedAssetsCount: countMap.get(String(emp._id)) || 0 } },
        },
      }));
      if (bulkOps.length > 0) {
        await Employee.bulkWrite(bulkOps);
      }
    } catch (_) {}

    await recordAuditLog({
      req,
      action: 'BULK_IMPORT',
      module: 'Assets',
      details: `Bulk imported ${insertedCount} new assets, updated ${updatedCount}, skipped ${skippedCount} (${errorCount} errors) by ${resolvedActor}`,
    });

    res.status(200).json({
      success: true,
      message: `Bulk import completed! Created: ${insertedCount}, Updated: ${updatedCount}, Skipped: ${skippedCount}, Errors: ${errorCount}${warnings.length ? `, Warnings: ${warnings.length}` : ''}`,
      summary: {
        total: items.length,
        inserted: insertedCount,
        updated: updatedCount,
        skipped: skippedCount,
        errors: errorCount,
        errorDetails: errors,
        warningCount: warnings.length,
        warnings,
      },
      data: {
        createdCount: insertedCount,
        updatedCount: updatedCount,
        skippedCount: skippedCount,
        errorCount: errorCount,
        errors,
        warningCount: warnings.length,
        warnings,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};


// @desc    Export Assets into CSV (Full 38-Column Master + Asset Status)
// @route   GET /api/assets/export-master-csv
export const exportAssetsCSV = async (req, res) => {
  try {
    const assets = await Asset.find(applySiteScope({}, req)).sort({ sn: 1, createdAt: -1 });
    const headers = [
      'S/N',
      'Plant',
      'Asset No.',
      'User Status',
      'User Name',
      'Emp. Code',
      "Mail Id's",
      'Department',
      'Official Number',
      'PC Group',
      'Host-Name',
      'IP Address',
      'eScan Policy',
      'System Type',
      'System Brand',
      'Model No.',
      'Serial Number',
      'Bill Copy & Date',
      'Warranty Details',
      'Windows',
      'Windows Type',
      'Windows License Keys',
      "Office Software's",
      'Office License Keys',
      'Mail Software',
      'SAP ID',
      'User Name (Login)',
      'New ID/Login Password',
      'Antivirus',
      'Other Software',
      "Processor Full Detail's",
      'RAM',
      'HDD',
      'LCD Screen',
      'LCD Sr. No',
      'Data Backup',
      'Mobiles, Accessories & Other',
      'Remark',
      'Asset Status',
    ];
    const escapeCSV = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = [headers.join(',')];

    assets.forEach((a, idx) => {
      rows.push([
        escapeCSV(a.sn || idx + 1),
        escapeCSV(a.plant),
        escapeCSV(a.assetNo),
        escapeCSV(a.userStatus),
        escapeCSV(a.userName),
        escapeCSV(a.empCode),
        escapeCSV(a.mailId),
        escapeCSV(a.department),
        escapeCSV(a.officialNumber),
        escapeCSV(a.pcGroup),
        escapeCSV(a.hostName),
        escapeCSV(a.ipAddress),
        escapeCSV(a.escanPolicy),
        escapeCSV(a.deviceType),
        escapeCSV(a.make),
        escapeCSV(a.model),
        escapeCSV(a.sr),
        escapeCSV(a.billCopyDate),
        escapeCSV(a.warrantyDetails),
        escapeCSV(a.osVersion),
        escapeCSV(a.windowsType),
        escapeCSV(a.windowsKey),
        escapeCSV(a.officeSoftware),
        escapeCSV(a.officeKey),
        escapeCSV(a.mailSoftware),
        escapeCSV(a.sapId),
        escapeCSV(a.loginUserName),
        escapeCSV(a.loginPassword),
        escapeCSV(a.antivirus),
        escapeCSV(a.otherSoftware),
        escapeCSV(a.processor),
        escapeCSV(a.ramSize),
        escapeCSV(a.storage),
        escapeCSV(a.monitorDetails),
        escapeCSV(a.monitorSerialNo),
        escapeCSV(a.dataBackup),
        escapeCSV(a.accessories),
        escapeCSV(a.remarks),
        escapeCSV(a.status),
      ].join(','));
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="Company_Asset_Master.csv"');
    res.status(200).send(rows.join('\r\n'));
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Seed the Exact Master Sample Row
// @route   POST /api/assets/seed/sample-master-row
export const seedSampleMasterRow = async (req, res) => {
  try {
    const sampleRecord = {
      sn: 109,
      plant: 'Vitromed',
      assetNo: '21',
      userStatus: 'Active',
      userName: 'CCTV / Mahendra Yadav / Rajnath Singh',
      empCode: 'OS1130',
      mailId: 'cctvit@vitromed.co.in',
      department: 'IT',
      deviceType: 'Laptop',
      make: 'HP',
      model: 'HP Laptop 15-bs1xx',
      sr: 'CND744D8ZH',
      status: 'Assigned',
      workingCondition: 'Good',
    };

    const saved = await Asset.findOneAndUpdate(
      { sr: sampleRecord.sr },
      { $set: sampleRecord },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    res.status(200).json({ success: true, data: saved, message: 'Sample master row seeded' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Get warranty analytics summary
// @route   GET /api/assets/warranty/summary
export const getWarrantySummary = async (req, res) => {
  try {
    const assets = await Asset.find(applySiteScope({}, req));
    const now = new Date();
    const in90Days = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);

    let active = 0;
    let expiringSoon = 0;
    let expired = 0;
    let unknown = 0;

    assets.forEach((a) => {
      if (!a.warrantyEndDate) {
        unknown++;
      } else {
        const end = new Date(a.warrantyEndDate);
        if (end < now) {
          expired++;
        } else if (end <= in90Days) {
          expiringSoon++;
          active++;
        } else {
          active++;
        }
      }
    });

    res.status(200).json({
      success: true,
      data: { total: assets.length, active, expiringSoon, expired, unknown },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ==========================================
// 2. EMPLOYEE & USER DIRECTORY CONTROLLERS
// ==========================================

export const getAvailableAssets = async (req, res) => {
  try {
    const { search, category, deviceType, location } = req.query;
    const filter = { status: 'Available' };

    if (category && category !== 'All') {
      filter.category = new RegExp(`^${category}$`, 'i');
    }
    if (deviceType && deviceType !== 'All') {
      filter.deviceType = new RegExp(`^${deviceType}$`, 'i');
    }
    if (location && location !== 'All') {
      filter.plant = new RegExp(`^${location}$`, 'i');
    }

    if (search && search.trim()) {
      const q = search.trim();
      filter.$or = [
        { assetNo: { $regex: q, $options: 'i' } },
        { sr: { $regex: q, $options: 'i' } },
        { make: { $regex: q, $options: 'i' } },
        { model: { $regex: q, $options: 'i' } },
        { deviceType: { $regex: q, $options: 'i' } },
        { category: { $regex: q, $options: 'i' } },
      ];
    }

    const availableAssets = await Asset.find(applySiteScope(filter, req)).sort({ assetNo: 1, createdAt: -1 });
    res.status(200).json({
      success: true,
      count: availableAssets.length,
      data: availableAssets,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

export const allocateAssets = async (req, res) => {
  try {
    const {
      employeeId,
      employeeName,
      employeeCode,
      email,
      department,
      location,
      plant,
      assetIds = [],
      assetId,
      allocationDate,
      assignedDate,
      purpose,
      expectedReturnDate,
      remarks,
      actorName,
    } = req.body;

    const targetAssetIds = Array.isArray(assetIds) && assetIds.length > 0 
      ? assetIds 
      : (assetId ? [assetId] : []);

    if (targetAssetIds.length === 0) {
      return res.status(400).json({ success: false, message: 'At least one asset must be selected for allocation' });
    }

    const targetSite = resolveWriteSite(req, req.body?.site);
    let targetEmployee = null;
    if (employeeId) {
      targetEmployee = await Employee.findOne({
        site: targetSite,
        $or: [
          { _id: String(employeeId) },
          { employeeId: String(employeeId) },
          { email: String(employeeId).toLowerCase() },
        ],
      });
    }

    if (!targetEmployee && employeeCode) {
      targetEmployee = await Employee.findOne({ site: targetSite, employeeId: employeeCode });
    }

    if (!targetEmployee && employeeName) {
      targetEmployee = await Employee.findOne({ site: targetSite, name: employeeName });
    }

    const finalName = targetEmployee?.name || employeeName?.trim();
    const finalCode = targetEmployee?.employeeId || employeeCode?.trim() || '';
    const finalEmail = targetEmployee?.email || email?.trim() || '';
    const finalDept = targetEmployee?.department || department?.trim() || 'General';
    const finalLocation = targetEmployee?.location || location?.trim() || plant?.trim() || 'Vitromed';

    if (!finalName) {
      return res.status(400).json({ success: false, message: 'Valid employee name or ID is required' });
    }

    if (targetEmployee && ['Resigned', 'Inactive', 'Terminated'].includes(targetEmployee.status)) {
      return res.status(400).json({
        success: false,
        message: `Employee "${finalName}" is marked as ${targetEmployee.status} and cannot receive new equipment allocations.`,
      });
    }

    const requestedAssets = await Asset.find(applySiteScope({ _id: { $in: targetAssetIds } }, req));
    if (requestedAssets.length !== targetAssetIds.length) {
      return res.status(404).json({
        success: false,
        message: 'One or more selected asset records could not be found in this plant inventory.',
      });
    }

    const unavailableAssets = requestedAssets.filter((a) => a.status !== 'Available');
    if (unavailableAssets.length > 0) {
      const busyList = unavailableAssets.map((a) => `${a.assetNo || a.sr} (${a.status})`).join(', ');
      return res.status(400).json({
        success: false,
        message: `The following asset(s) are no longer available for allocation: ${busyList}. Please refresh inventory.`,
      });
    }

    const effectiveDate = allocationDate ? new Date(allocationDate) : (assignedDate ? new Date(assignedDate) : new Date());
    const formattedDate = effectiveDate.toLocaleDateString('en-GB');
    const allocationPurpose = purpose || 'Regular Work';

    const allocationRef = `ALC-${getSiteDocPrefix(targetSite)}-${Math.floor(100000 + Math.random() * 900000)}`;

    const updatedAssets = [];

    for (const asset of requestedAssets) {
      asset.status = 'Assigned';
      asset.assignedEmployeeId = targetEmployee ? (targetEmployee._id || targetEmployee.id) : asset.assignedEmployeeId || null;
      asset.userName = finalName;
      asset.empCode = finalCode;
      asset.mailId = finalEmail;
      asset.department = finalDept;
      asset.plant = finalLocation;
      asset.assignedDate = effectiveDate;
      asset.expectedReturnDate = expectedReturnDate ? new Date(expectedReturnDate) : null;
      asset.purpose = allocationPurpose;
      asset.receiptAcknowledged = false;
      asset.receiptAcknowledgedAt = null;
      if (remarks) asset.remarks = remarks;

      const historyEntry = {
        action: 'Assigned',
        date: effectiveDate,
        user: actorName || 'IT Admin',
        details: `Allocated to ${finalName} (${finalCode || 'N/A'}) [${finalDept} - ${finalLocation}] on ${formattedDate}. Purpose: ${allocationPurpose}${remarks ? ` (${remarks})` : ''} [Ref: ${allocationRef}]`,
      };

      asset.history.unshift(historyEntry);
      await asset.save();
      updatedAssets.push(asset);

      await recordAuditLog({
        req,
        action: 'ALLOCATE',
        module: 'Allocation',
        recordId: asset._id,
        recordIdentifier: asset.assetNo || asset.sr,
        newValues: {
          status: asset.status,
          userName: finalName,
          empCode: finalCode,
          department: finalDept,
          plant: finalLocation,
          purpose: allocationPurpose,
        },
        details: `Allocated to ${finalName} (${finalDept}) - Ref: ${allocationRef}`,
      });
    }

    if (!targetEmployee) {
      try {
        targetEmployee = await Employee.create({
          site: targetSite,
          employeeId: finalCode || `VIT-${Math.floor(1000 + Math.random() * 9000)}`,
          name: finalName,
          email: finalEmail || '',
          department: finalDept,
          plant: targetSite === 'Sitapura' ? (finalLocation || 'Sitapura') : 'Vitromed',
          location: finalLocation,
          status: 'Active',
        });
      } catch {}
    }

    const assetTags = updatedAssets.map((a) => a.assetNo || a.sr).join(', ');
    await createAssetIssuedNotification({
      site: targetSite,
      title: updatedAssets.length === 1 ? 'Asset Issued' : 'Assets Issued',
      message:
        updatedAssets.length === 1
          ? `${assetTags} (${updatedAssets[0].make} ${updatedAssets[0].model}) issued to ${finalName} (${finalDept}). Ref: ${allocationRef}`
          : `${updatedAssets.length} assets (${assetTags}) issued to ${finalName} (${finalDept}). Ref: ${allocationRef}`,
      link: 'asset-assign',
      employee: targetEmployee,
      employeeId: targetEmployee ? (targetEmployee._id || targetEmployee.id) : null,
      empCode: finalCode,
      email: finalEmail,
      userName: finalName,
      department: finalDept,
    });

    res.status(200).json({
      success: true,
      message: `Successfully allocated ${updatedAssets.length} asset(s) to ${finalName}`,
      allocationId: allocationRef,
      employee: {
        id: targetEmployee?._id,
        name: finalName,
        employeeCode: finalCode,
        department: finalDept,
        location: finalLocation,
      },
      assets: updatedAssets,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

export const acknowledgeAsset = async (req, res) => {
  try {
    const { id } = req.params;
    const { acknowledgementNotes, notes, actorName } = req.body;

    const asset = await Asset.findById(id);
    if (!asset || !canAccessSiteRecord(asset, req)) return sendCrossSiteDenied(res, 'Asset');

    let hodActorLabel = null;
    if (req.user && normalizeRole(req.user.role) === 'User') {
      const hodDepts = await resolveUserHodDepartments(req.user);
      const access = checkAssetUserAccess(asset, req.user, hodDepts);
      if (!access.allowed) {
        return res.status(403).json({
          success: false,
          message: 'Forbidden: You can only acknowledge your own or your department common assets.',
        });
      }
      if (access.isCommon) {
        hodActorLabel = `${req.user.name} (HOD - ${access.departmentName})`;
      }
    }

    const resolvedActor = hodActorLabel || actorName || req.user?.name || asset.userName || 'Employee';
    const resolvedNotes = acknowledgementNotes || notes || 'Asset received in good working condition';

    // Also finalize any pending transfer for this asset targeted to the current custodian
    const pendingTransfers = await Transfer.find({
      site: asset.site || DEFAULT_SITE,
      assetId: asset._id,
      status: 'Acknowledgement Pending',
    });
    let completedTransferCount = 0;

    for (const transfer of pendingTransfers) {
      transfer.status = 'Completed';
      transfer.acknowledgedBy = resolvedActor || transfer.toEmployeeName || asset.userName;
      transfer.acknowledgementDate = new Date();
      transfer.acknowledgementNotes = resolvedNotes;
      if (Array.isArray(transfer.history)) {
        transfer.history.push({
          date: new Date(),
          action: 'Acknowledgement Received',
          performedBy: resolvedActor,
          details: `Custody confirmed and receipt acknowledged for ${asset.assetNo || asset.sr}.`,
        });
      }
      await transfer.save();
      completedTransferCount++;
    }

    if (asset.receiptAcknowledged && completedTransferCount === 0) {
      return res.status(200).json({
        success: true,
        alreadyAcknowledged: true,
        message: `Receipt already confirmed for asset ${asset.assetNo || asset.sr}`,
        data: asset,
      });
    }

    asset.receiptAcknowledged = true;
    asset.receiptAcknowledgedAt = new Date();
    asset.acknowledgementNotes = resolvedNotes;

    asset.history.unshift({
      action: 'Receipt Acknowledged',
      date: new Date(),
      user: resolvedActor,
      details: `Receipt acknowledged by ${resolvedActor} for ${asset.userName} (${asset.empCode || 'Staff'}): "${asset.acknowledgementNotes}"`,
    });

    await asset.save();

    if (completedTransferCount === 0 && asset.userName && asset.userName.toLowerCase() !== 'unassigned') {
      await createAssetIssuedNotification({
        site: asset.site || DEFAULT_SITE,
        title: 'Asset Accepted',
        message: `${asset.assetNo || asset.sr} (${asset.make} ${asset.model}) accepted and added to ${asset.userName}'s assets.`,
        link: 'asset-assign',
        employeeId: asset.assignedEmployeeId || null,
        empCode: asset.empCode || '',
        email: asset.mailId || '',
        userName: asset.userName,
        department: asset.department || null,
      });
    }

    await recordAuditLog({
      req,
      action: 'ACKNOWLEDGE',
      module: 'Assets',
      recordId: asset._id,
      recordIdentifier: asset.assetNo || asset.sr,
      newValues: {
        receiptAcknowledged: true,
        acknowledgementNotes: asset.acknowledgementNotes,
        completedTransfers: completedTransferCount,
      },
      details: `${resolvedActor} acknowledged receipt for ${asset.assetNo || asset.sr}`,
    });

    res.status(200).json({
      success: true,
      message: `Receipt acknowledged for asset ${asset.assetNo || asset.sr}`,
      data: asset,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ==========================================
// 17. ASSET TRANSFER & HANDOVER CONTROLLERS
// ==========================================

