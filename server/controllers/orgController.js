import {
  Department,
  Employee,
  Location,
  Vendor,
  Maintenance,
} from '../models/Asset.js';
import { normalizeDepartmentName } from '../utils/textHelpers.js';
import { recordAuditLog } from '../utils/auditService.js';
import {
  ensureDepartmentHodAccount,
  ensureAllDepartmentHodAccounts,
  enrichDepartmentsWithHod,
} from '../utils/hodHelpers.js';
import {
  DEFAULT_SITE,
  applySiteScope,
  resolveActiveSiteFilter,
  resolveWriteSite,
  canAccessSiteRecord,
  sanitizeSiteInUpdatePayload,
  sendCrossSiteDenied,
} from '../utils/siteScope.js';

// ==========================================
// ORGCONTROLLER
// ==========================================

export const COMPANY_DEPARTMENTS = [
  'Vitromed Baisgodam 3rd Floor',
  'Vitromed Baisgodam 2nd Floor',
  'Accounts',
  'Production',
  'Vitromed Baisgodam 1st Floor',
  'JPPL',
  'Quality Lab',
  'HRD',
  'ETO & Dispatch',
  'Tool Room',
  'Maintenance',
  'Purchase',
  'Moulding',
  'IT',
  'Admin',
  'Avacara',
  'Audit',
  'Store',
  'OPEX',
  'Tubing',
  'Trocar',
  'Marketing',
  'Bio Tech & Marketing',
];

let departmentsEnsured = false;
let hodSlotsEnsured = false;
let locationsEnsured = false;

export const getDepartments = async (req, res) => {
  try {
    const scope = resolveActiveSiteFilter(req);
    const shouldCheckDefaultSeed = scope.mode === 'all' || scope.site === DEFAULT_SITE;
    if (shouldCheckDefaultSeed && !departmentsEnsured) {
      const existingCount = await Department.countDocuments({ site: DEFAULT_SITE });
      if (existingCount === 0) {
        for (let i = 0; i < COMPANY_DEPARTMENTS.length; i++) {
          const name = COMPANY_DEPARTMENTS[i];
          await Department.findOneAndUpdate(
            { site: DEFAULT_SITE, name },
            { site: DEFAULT_SITE, name, code: `DEPT-${String(i + 1).padStart(2, '0')}`, location: 'Vitromed' },
            { upsert: true }
          );
        }
      }
      departmentsEnsured = true;
    }
    if (shouldCheckDefaultSeed && !hodSlotsEnsured) {
      await ensureAllDepartmentHodAccounts(DEFAULT_SITE);
      hodSlotsEnsured = true;
    }
    const departments = await Department.find(applySiteScope({}, req)).sort({ name: 1 });
    const enriched = await enrichDepartmentsWithHod(departments);
    res.status(200).json({ success: true, data: enriched });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

export const getDepartmentById = async (req, res) => {
  try {
    const dept = await Department.findById(req.params.id);
    if (!dept || !canAccessSiteRecord(dept, req)) return sendCrossSiteDenied(res, 'Department');
    await ensureDepartmentHodAccount(dept);
    const [enriched] = await enrichDepartmentsWithHod([dept]);
    res.status(200).json({ success: true, data: enriched });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

export const createDepartment = async (req, res) => {
  try {
    const { name, manager, location, code, site } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: 'Department name is required' });
    }
    const targetSite = resolveWriteSite(req, site);
    const cleanName = normalizeDepartmentName(name);
    const cleanCode = code?.trim() || `DEPT-${Math.floor(100 + Math.random() * 900)}`;
    const defaultLoc = targetSite === 'Sitapura' ? 'Sitapura' : 'Vitromed';
    const dept = await Department.findOneAndUpdate(
      { site: targetSite, name: cleanName },
      { site: targetSite, name: cleanName, manager: manager || 'Head of Department', location: location || defaultLoc, code: cleanCode },
      { upsert: true, new: true }
    );
    await ensureDepartmentHodAccount(dept);
    const [enriched] = await enrichDepartmentsWithHod([dept]);
    res.status(201).json({ success: true, data: enriched, message: 'Department saved successfully' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

export const updateDepartment = async (req, res) => {
  try {
    const existing = await Department.findById(req.params.id);
    if (!existing || !canAccessSiteRecord(existing, req)) return sendCrossSiteDenied(res, 'Department');
    const payload = sanitizeSiteInUpdatePayload({ ...req.body }, req);
    delete payload.hodAccountEmployeeId;
    if (payload.name) payload.name = normalizeDepartmentName(payload.name);
    const dept = await Department.findByIdAndUpdate(req.params.id, payload, { new: true });
    if (!dept) return res.status(404).json({ success: false, message: 'Department not found' });
    await ensureDepartmentHodAccount(dept);
    const [enriched] = await enrichDepartmentsWithHod([dept]);
    res.status(200).json({ success: true, data: enriched, message: 'Department updated successfully' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * Assign, replace, or clear the employee currently holding the HOD position for a department.
 * Common assets remain assigned to the fixed department HOD slot without needing reassignment.
 */
export const assignDepartmentHod = async (req, res) => {
  try {
    const { employeeId } = req.body;
    const dept = await Department.findById(req.params.id);
    if (!dept || !canAccessSiteRecord(dept, req)) return sendCrossSiteDenied(res, 'Department');

    const hodAccount = await ensureDepartmentHodAccount(dept);
    const oldHodId = dept.hodEmployeeId || null;
    const oldManager = dept.manager || 'Head of Department';

    let newEmp = null;
    if (employeeId) {
      newEmp = await Employee.findById(employeeId);
      if (!newEmp || !canAccessSiteRecord(newEmp, req) || (newEmp.site || DEFAULT_SITE) !== (dept.site || DEFAULT_SITE)) {
        return res.status(404).json({ success: false, message: 'Selected employee not found in this plant' });
      }
      if (newEmp.isHodAccount) {
        return res.status(400).json({
          success: false,
          message: 'Please select an individual employee, not a Department HOD slot.',
        });
      }
      if (newEmp.status === 'Resigned' || newEmp.status === 'Inactive') {
        return res.status(400).json({
          success: false,
          message: `Cannot assign ${newEmp.name} as HOD because their status is ${newEmp.status}.`,
        });
      }
    }

    dept.hodEmployeeId = newEmp ? String(newEmp._id || newEmp.id) : null;
    dept.manager = newEmp ? newEmp.name : 'Head of Department';
    await dept.save();

    await recordAuditLog({
      req,
      action: 'UPDATE',
      module: 'Departments',
      recordId: dept._id,
      recordIdentifier: dept.code,
      oldValues: { hodEmployeeId: oldHodId, manager: oldManager },
      newValues: {
        hodEmployeeId: dept.hodEmployeeId,
        manager: dept.manager,
        hodAccountCode: hodAccount?.employeeId,
      },
      details: newEmp
        ? `Assigned "${newEmp.name}" (${newEmp.employeeId}) as HOD of "${dept.name}" (slot: ${hodAccount?.employeeId})`
        : `Cleared HOD assignment for "${dept.name}" (slot: ${hodAccount?.employeeId})`,
    });

    const [enriched] = await enrichDepartmentsWithHod([dept]);
    res.status(200).json({
      success: true,
      data: enriched,
      message: newEmp
        ? `${newEmp.name} is now assigned as HOD for ${dept.name}.`
        : `HOD position cleared for ${dept.name}.`,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

export const ensureHodAccounts = async (req, res) => {
  try {
    const scope = resolveActiveSiteFilter(req);
    const targetSite = scope.mode === 'single' ? scope.site : null;
    const pairs = await ensureAllDepartmentHodAccounts(targetSite);
    const departments = await Department.find(applySiteScope({}, req)).sort({ name: 1 });
    const enriched = await enrichDepartmentsWithHod(departments);
    res.status(200).json({
      success: true,
      count: pairs.length,
      data: enriched,
      message: `Verified HOD common-asset accounts for ${pairs.length} department(s).`,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

export const deleteDepartment = async (req, res) => {
  try {
    const existing = await Department.findById(req.params.id);
    if (!existing || !canAccessSiteRecord(existing, req)) return sendCrossSiteDenied(res, 'Department');
    const dept = await Department.findByIdAndDelete(req.params.id);
    if (!dept) return res.status(404).json({ success: false, message: 'Department not found' });
    res.status(200).json({ success: true, message: `Department "${dept.name}" deleted successfully` });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ==========================================
// 4. LOCATION CONTROLLERS
// ==========================================

export const getLocations = async (req, res) => {
  try {
    const scope = resolveActiveSiteFilter(req);
    const shouldCheckDefaultSeed = scope.mode === 'all' || scope.site === DEFAULT_SITE;
    if (shouldCheckDefaultSeed && !locationsEnsured) {
      const defaultPlants = ['Vitromed', 'Biotech'];
      for (const p of defaultPlants) {
        const exists = await Location.findOne({ site: DEFAULT_SITE, name: p });
        if (!exists) {
          await Location.create({
            site: DEFAULT_SITE,
            name: p,
            address: `${p} Operations & Facility`,
            building: 'Main Facility',
          });
        }
      }
      locationsEnsured = true;
    }
    const locations = await Location.find(applySiteScope({}, req)).sort({ name: 1 });
    res.status(200).json({ success: true, data: locations });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

export const getLocationById = async (req, res) => {
  try {
    const location = await Location.findById(req.params.id);
    if (!location || !canAccessSiteRecord(location, req)) return sendCrossSiteDenied(res, 'Location');
    res.status(200).json({ success: true, data: location });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

export const createLocation = async (req, res) => {
  try {
    const site = resolveWriteSite(req, req.body?.site);
    const location = await Location.create({ ...req.body, site });
    res.status(201).json({ success: true, data: location, message: 'Location added successfully' });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

export const updateLocation = async (req, res) => {
  try {
    const existing = await Location.findById(req.params.id);
    if (!existing || !canAccessSiteRecord(existing, req)) return sendCrossSiteDenied(res, 'Location');
    const payload = sanitizeSiteInUpdatePayload(req.body, req);
    const location = await Location.findByIdAndUpdate(req.params.id, payload, { new: true });
    if (!location) return res.status(404).json({ success: false, message: 'Location not found' });
    res.status(200).json({ success: true, data: location, message: 'Location updated successfully' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

export const deleteLocation = async (req, res) => {
  try {
    const existing = await Location.findById(req.params.id);
    if (!existing || !canAccessSiteRecord(existing, req)) return sendCrossSiteDenied(res, 'Location');
    const location = await Location.findByIdAndDelete(req.params.id);
    if (!location) return res.status(404).json({ success: false, message: 'Location not found' });
    res.status(200).json({ success: true, message: `Location "${location.name}" deleted successfully` });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ==========================================
// 5. VENDOR CONTROLLERS
// ==========================================

export const getVendors = async (req, res) => {
  try {
    const vendors = await Vendor.find().sort({ name: 1 });
    res.status(200).json({ success: true, data: vendors });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

export const getVendorById = async (req, res) => {
  try {
    const vendor = await Vendor.findById(req.params.id);
    if (!vendor) return res.status(404).json({ success: false, message: 'Vendor not found' });
    res.status(200).json({ success: true, data: vendor });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

export const createVendor = async (req, res) => {
  try {
    const vendor = await Vendor.create(req.body);
    res.status(201).json({ success: true, data: vendor, message: 'Vendor registered successfully' });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

export const updateVendor = async (req, res) => {
  try {
    const vendor = await Vendor.findByIdAndUpdate(req.params.id, req.body, { new: true });
    if (!vendor) return res.status(404).json({ success: false, message: 'Vendor not found' });
    res.status(200).json({ success: true, data: vendor, message: 'Vendor updated successfully' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

export const deleteVendor = async (req, res) => {
  try {
    const vendor = await Vendor.findByIdAndDelete(req.params.id);
    if (!vendor) return res.status(404).json({ success: false, message: 'Vendor not found' });
    res.status(200).json({ success: true, message: `Vendor "${vendor.name}" deleted successfully` });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ==========================================
// 6. SOFTWARE (SAM) CONTROLLERS
// ==========================================

