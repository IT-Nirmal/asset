import {
  Asset,
  Vendor,
  Inward,
} from '../models/Asset.js';
import { recordAuditLog, calculateDiff, sanitizeData } from '../utils/auditService.js';
import { generateNextDepartmentAssetTag } from '../utils/assetTag.js';
import {
  DEFAULT_SITE,
  applySiteScope,
  resolveWriteSite,
  canAccessSiteRecord,
  sanitizeSiteInUpdatePayload,
  sendCrossSiteDenied,
  getSiteDocPrefix,
} from '../utils/siteScope.js';

// ==========================================
// INWARDCONTROLLER
// ==========================================

const normalizeInwardAssetCategory = (rawCategory = '', deviceType = '') => {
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
  if (t.includes('server') || t.includes('nas')) return 'servers';
  if (t.includes('cctv') || t.includes('camera') || t.includes('nvr') || t.includes('dvr')) return 'cctv';
  if (t.includes('switch') || t.includes('router') || t.includes('firewall') || t.includes('access point')) return 'network';
  if (t.includes('printer') || t.includes('scanner') || t.includes('copier') || t.includes('mfp')) return 'printers';
  if (t.includes('monitor') || t.includes('display') || t.includes('projector')) return 'displays';
  if (t.includes('phone') || t.includes('tablet') || t.includes('smartphone') || t.includes('pda')) return 'mobile';
  if (t.includes('ups') || t.includes('inverter') || t.includes('battery') || t.includes('pdu') || t.includes('stabilizer') || t.includes('biometric')) return 'power';
  if (t.includes('laptop') || t.includes('desktop') || t.includes('workstation')) return 'computing';
  return 'other';
};

export const getInwards = async (req, res) => {
  try {
    const { status, vendor, category, search } = req.query;
    const query = {};
    if (status && status !== 'All') query.status = status;
    if (vendor && vendor !== 'All') query.vendor = vendor;
    if (category && category !== 'All') query.category = category;

    if (search && search.trim()) {
      const q = search.trim();
      query.$or = [
        { inwardNumber: { $regex: q, $options: 'i' } },
        { vendor: { $regex: q, $options: 'i' } },
        { invoiceNumber: { $regex: q, $options: 'i' } },
        { purchaseOrderNumber: { $regex: q, $options: 'i' } },
        { poNumber: { $regex: q, $options: 'i' } },
        { manufacturer: { $regex: q, $options: 'i' } },
        { model: { $regex: q, $options: 'i' } },
        { remarks: { $regex: q, $options: 'i' } },
      ];
    }

    const inwards = await Inward.find(applySiteScope(query, req))
      .populate('createdAssets')
      .sort({ receivedDate: -1, createdAt: -1 });
    res.status(200).json({ success: true, data: inwards });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getInwardById = async (req, res) => {
  try {
    const inward = await Inward.findById(req.params.id).populate('createdAssets');
    if (!inward || !canAccessSiteRecord(inward, req)) return sendCrossSiteDenied(res, 'Inward entry');
    res.status(200).json({ success: true, data: inward });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createInward = async (req, res) => {
  try {
    const site = resolveWriteSite(req, req.body?.site);
    let { inwardNumber } = req.body;
    if (!inwardNumber) {
      const year = new Date().getFullYear();
      const prefix = getSiteDocPrefix(site);
      const count = await Inward.countDocuments({ site });
      let seq = count + 1;
      inwardNumber = `INW-${prefix}-${year}-${String(seq).padStart(4, '0')}`;
      while (await Inward.findOne({ inwardNumber })) {
        seq++;
        inwardNumber = `INW-${prefix}-${year}-${String(seq).padStart(4, '0')}`;
      }
    }
    const inward = await Inward.create({ ...req.body, site, inwardNumber });

    await recordAuditLog({
      req,
      action: 'CREATE',
      module: 'Inward',
      recordId: inward._id,
      recordIdentifier: inward.inwardNumber,
      newValues: sanitizeData(inward),
      details: `Created Inward procurement record ${inward.inwardNumber} (Vendor: ${inward.vendor})`,
    });

    res.status(201).json({ success: true, data: inward, message: 'Inward procurement entry logged successfully' });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

export const updateInward = async (req, res) => {
  try {
    const oldInward = await Inward.findById(req.params.id);
    if (!oldInward || !canAccessSiteRecord(oldInward, req)) return sendCrossSiteDenied(res, 'Inward entry');

    const inward = await Inward.findByIdAndUpdate(req.params.id, sanitizeSiteInUpdatePayload(req.body, req), { new: true });
    const diff = calculateDiff(oldInward.toObject(), inward.toObject());

    await recordAuditLog({
      req,
      action: 'UPDATE',
      module: 'Inward',
      recordId: inward._id,
      recordIdentifier: inward.inwardNumber,
      oldValues: diff.oldValues,
      newValues: diff.newValues,
      details: `Updated Inward entry ${inward.inwardNumber}`,
    });

    res.status(200).json({ success: true, data: inward, message: 'Inward entry updated successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const verifyInward = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      verifiedBy = 'IT Admin',
      verificationNotes = '',
      items = [],
      hasDiscrepancy = false,
      discrepancyReason = '',
    } = req.body;

    const inward = await Inward.findById(id);
    if (!inward || !canAccessSiteRecord(inward, req)) return sendCrossSiteDenied(res, 'Inward entry');

    inward.status = hasDiscrepancy ? 'Discrepancy' : 'Verified';
    inward.verificationDetails = {
      verifiedBy,
      verifiedAt: new Date(),
      verificationNotes,
      hasDiscrepancy,
      discrepancyReason,
    };
    if (items && items.length > 0) {
      inward.items = items;
    }
    await inward.save();

    await recordAuditLog({
      req,
      action: 'VERIFY',
      module: 'Inward',
      recordId: inward._id,
      recordIdentifier: inward.inwardNumber,
      newValues: { status: inward.status, verificationDetails: inward.verificationDetails },
      details: `Inward ${inward.inwardNumber} verified as ${inward.status}`,
    });

    res.status(200).json({
      success: true,
      data: inward,
      message: `Inward entry marked as ${inward.status}`,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createAssetsFromInward = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      assetList = [],
      customSerials = [],
      condition = 'Good',
      department: bodyDepartment,
      actorName = 'IT Admin',
    } = req.body;

    const inward = await Inward.findById(id);
    if (!inward || !canAccessSiteRecord(inward, req)) return sendCrossSiteDenied(res, 'Inward entry');
    const targetSite = inward.site || DEFAULT_SITE;

    // Accept both structured `assetList` and simple `customSerials` sent by InwardDetailModal
    let normalizedAssetList = Array.isArray(assetList) && assetList.length > 0 ? assetList : [];
    if (normalizedAssetList.length === 0) {
      const qty = Math.max(1, Number(inward.quantity) || 1);
      const serials = Array.isArray(customSerials) ? customSerials : [];
      normalizedAssetList = Array.from({ length: Math.max(qty, serials.length) }).map((_, idx) => ({
        serialNumber: String(serials[idx] || '').trim(),
        condition,
        department: bodyDepartment || inward.department || 'IT',
      }));
    }

    const createdAssets = [];
    const linkedExistingAssets = [];
    const highestSnDoc = await Asset.findOne({ site: targetSite }).sort({ sn: -1 });
    let nextSn = (highestSnDoc?.sn || 0) + 1;
    const existingAssetsForTags = await Asset.find({ site: targetSite }, { assetNo: 1, department: 1 }).lean();
    const usedAssetTags = new Set(
      existingAssetsForTags.map((a) => String(a.assetNo || '').trim().toUpperCase()).filter(Boolean)
    );

    // Extract invoice bill attachment from inward documents/attachments if present
    const invoiceAttachment =
      (inward.attachments || []).find((a) => a.fileType?.toLowerCase() === 'invoice' || a.fileName?.toLowerCase().includes('invoice') || a.fileName?.toLowerCase().includes('bill')) ||
      (inward.documents || []).find((d) => d.docType?.toLowerCase() === 'invoice' || d.fileType?.toLowerCase() === 'invoice' || d.fileName?.toLowerCase().includes('invoice') || d.fileName?.toLowerCase().includes('bill')) ||
      inward.attachments?.[0] ||
      inward.documents?.[0];
    const invoiceImageUrl = invoiceAttachment?.fileUrl || '';

    for (const item of normalizedAssetList) {
      const assetDeviceType = item.deviceType || inward.deviceType || 'Laptop';
      const assetCategory = item.category || inward.category || 'computing';
      const assetDept = item.department || inward.department || 'IT';
      const rawSerial = String(item.serialNumber || item.sr || '').trim();
      const serial = rawSerial || `SR-${Math.floor(100000 + Math.random() * 900000)}`;
      const existingAsset = await Asset.findOne({ sr: serial });
      if (existingAsset) {
        // Backfill missing procurement fields from this Inward Register entry and link them
        const backfill = {};
        if (!existingAsset.inwardNumber && inward.inwardNumber) backfill.inwardNumber = inward.inwardNumber;
        if (!existingAsset.vendorName && inward.vendor) backfill.vendorName = inward.vendor;
        if (!existingAsset.billNo && inward.invoiceNumber) backfill.billNo = inward.invoiceNumber;
        if (!existingAsset.billCopyDate && inward.invoiceDate) {
          backfill.billCopyDate = inward.invoiceDate.toISOString?.().split('T')[0] || String(inward.invoiceDate).slice(0, 10);
        }
        if (!existingAsset.invoiceImage && invoiceImageUrl) backfill.invoiceImage = invoiceImageUrl;
        if (!existingAsset.po && (inward.purchaseOrderNumber || inward.poNumber)) {
          backfill.po = inward.purchaseOrderNumber || inward.poNumber;
        }
        if (!existingAsset.purchaseDate && (inward.invoiceDate || inward.inwardDate)) {
          backfill.purchaseDate = inward.invoiceDate || inward.inwardDate;
        }
        if (!existingAsset.deliveryDate && inward.receivedDate) {
          backfill.deliveryDate = inward.receivedDate;
        }
        if (Object.keys(backfill).length > 0) {
          await Asset.findByIdAndUpdate(existingAsset._id, { $set: backfill });
        }
        const existingIdStr = String(existingAsset._id || existingAsset.id);
        if (!inward.createdAssets.some((cid) => String(cid) === existingIdStr)) {
          inward.createdAssets.push(existingAsset._id);
        }
        linkedExistingAssets.push(existingAsset);
        continue;
      }

      const assetTag =
        item.assetTag ||
        generateNextDepartmentAssetTag({
          deviceType: assetDeviceType,
          category: assetCategory,
          department: assetDept,
          existingAssets: existingAssetsForTags,
          usedTags: usedAssetTags,
        });
      usedAssetTags.add(assetTag.toUpperCase());
      existingAssetsForTags.push({ assetNo: assetTag, department: assetDept });

      const mergedSpecs = { ...(inward.specifications || {}), ...(item.specifications || {}) };
      const isHdd = String(assetDeviceType).toLowerCase().includes('hdd');
      const isSsd = String(assetDeviceType).toLowerCase().includes('ssd');
      const storageSummary = (isHdd || isSsd)
        ? [mergedSpecs.storageCapacity, mergedSpecs.storageInterface, mergedSpecs.storageFormFactor].filter(Boolean).join(' • ')
        : undefined;
      const processorSummary = isHdd
        ? (mergedSpecs.hddType ? `${mergedSpecs.hddType} HDD` : 'HDD')
        : isSsd
        ? 'SSD'
        : undefined;

      const newAsset = await Asset.create({
        sn: nextSn++,
        site: targetSite,
        plant: inward.receivedAt || (targetSite === 'Sitapura' ? 'Sitapura' : 'Vitromed'),
        assetNo: assetTag,
        deviceType: assetDeviceType,
        category: (isHdd || isSsd) ? 'other' : normalizeInwardAssetCategory(assetCategory, assetDeviceType),
        department: assetDept,
        make: item.make || item.manufacturer || inward.manufacturer || 'Dell',
        model: item.model || inward.model || 'Standard',
        sr: serial,
        ...(processorSummary ? { processor: processorSummary } : {}),
        ...(storageSummary ? { storage: storageSummary } : {}),
        vendorName: inward.vendor,
        inwardNumber: inward.inwardNumber,
        billNo: inward.invoiceNumber,
        billCopyDate: inward.invoiceDate ? (inward.invoiceDate.toISOString?.().split('T')[0] || String(inward.invoiceDate).slice(0, 10)) : '',
        invoiceImage: invoiceImageUrl,
        po: inward.purchaseOrderNumber || inward.poNumber,
        purchaseDate: inward.invoiceDate || inward.inwardDate || new Date(),
        deliveryDate: inward.receivedDate || new Date(),
        status: 'Available',
        workingCondition: item.condition || condition || 'Good',
        remarks: `Inwarded via ${inward.inwardNumber}`,
        specifications: mergedSpecs,
        history: [
          {
            action: 'Inward Created',
            date: new Date(),
            user: actorName,
            details: `Asset auto-created from Inward Receipt ${inward.inwardNumber} (Vendor: ${inward.vendor})`,
          },
        ],
      });

      createdAssets.push(newAsset);
      inward.createdAssets.push(newAsset._id);
    }

    if (createdAssets.length === 0 && linkedExistingAssets.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No assets were created from this inward entry. Please provide serial numbers or verify item details.',
      });
    }

    inward.status = 'Asset Created';
    await inward.save();

    await recordAuditLog({
      req,
      action: 'INWARD_ASSET_CREATION',
      module: 'Inward',
      recordId: inward._id,
      recordIdentifier: inward.inwardNumber,
      details: `Generated ${createdAssets.length} asset record(s)${linkedExistingAssets.length ? ` and linked ${linkedExistingAssets.length} existing asset(s)` : ''} from inward ${inward.inwardNumber}`,
    });

    res.status(201).json({
      success: true,
      count: createdAssets.length,
      linkedCount: linkedExistingAssets.length,
      data: createdAssets,
      linkedAssets: linkedExistingAssets,
      inward,
      message: createdAssets.length > 0
        ? `Successfully created ${createdAssets.length} new inventory asset(s)!`
        : `Linked ${linkedExistingAssets.length} existing inventory asset(s) to ${inward.inwardNumber}.`,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteInward = async (req, res) => {
  try {
    const existing = await Inward.findById(req.params.id);
    if (!existing || !canAccessSiteRecord(existing, req)) return sendCrossSiteDenied(res, 'Inward entry');
    const inward = await Inward.findByIdAndDelete(req.params.id);
    if (!inward) return res.status(404).json({ success: false, message: 'Inward entry not found' });

    await recordAuditLog({
      req,
      action: 'DELETE',
      module: 'Inward',
      recordId: inward._id,
      recordIdentifier: inward.inwardNumber,
      oldValues: sanitizeData(inward),
      details: `Deleted inward procurement entry ${inward.inwardNumber}`,
    });

    res.status(200).json({ success: true, message: `Inward entry ${inward.inwardNumber} deleted` });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ==========================================
// 10. PURCHASE ORDER CONTROLLERS
// ==========================================

