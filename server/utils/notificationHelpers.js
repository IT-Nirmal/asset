import { Employee, Notification, User } from '../models/Asset.js';
import { normalizeRole } from '../middleware/auth.js';
import { escapeRegex, isNAOrDummy } from './textHelpers.js';
import { resolveUserHodDepartments } from './hodHelpers.js';

const cleanMatchValue = (val) => {
  const s = String(val || '').trim();
  if (!s || isNAOrDummy(s)) return '';
  return s.toLowerCase();
};

const cleanRawValue = (val) => {
  const s = String(val || '').trim();
  if (!s || isNAOrDummy(s)) return '';
  return s;
};

/**
 * Resolve all Employee IDs linked to a regular User account (excluding HOD slots).
 * Matches by employeeId/empCode first, then email, and only falls back to exact name
 * when there is a single unambiguous match in scope (prevents cross-user leaks on namesake employees).
 */
const resolveUserPersonalEmployeeIds = async (user) => {
  if (!user) return [];
  const baseQuery = { isHodAccount: { $ne: true } };
  if (normalizeRole(user.role) !== 'Super Admin') {
    baseQuery.site = user.site || 'Baisgodam';
  }

  const uEmpId = cleanRawValue(user.employeeId || user.empCode);
  if (uEmpId) {
    const rx = new RegExp(`^${escapeRegex(uEmpId)}$`, 'i');
    const empsByCode = await Employee.find({
      ...baseQuery,
      $or: [{ employeeId: { $regex: rx } }, { empCode: { $regex: rx } }],
    });
    if (empsByCode.length > 0) {
      return empsByCode.map((e) => String(e._id || e.id));
    }
  }

  const uEmail = cleanMatchValue(user.email);
  if (uEmail) {
    const empsByEmail = await Employee.find({
      ...baseQuery,
      email: { $regex: new RegExp(`^${escapeRegex(uEmail)}$`, 'i') },
    });
    if (empsByEmail.length > 0) {
      return empsByEmail.map((e) => String(e._id || e.id));
    }
  }

  const uName = cleanRawValue(user.name);
  if (uName) {
    const empsByName = await Employee.find({
      ...baseQuery,
      name: { $regex: new RegExp(`^${escapeRegex(uName)}$`, 'i') },
    });
    if (empsByName.length === 1) {
      return [String(empsByName[0]._id || empsByName[0].id)];
    }
  }

  return [];
};

/**
 * Resolve recipient identity fields (user account + employee record + code + email)
 * so an asset-issuance notification is visible ONLY to that recipient and Admins/Super Admins.
 */
export const resolveNotificationRecipient = async ({
  site = 'Baisgodam',
  employee = null,
  employeeId = null,
  empCode = '',
  email = '',
  userName = '',
} = {}) => {
  const targetSite = site || 'Baisgodam';
  let emp = employee || null;

  const rawEmpId = cleanRawValue(employeeId);
  const rawEmpCode = cleanRawValue(empCode || emp?.employeeId || emp?.empCode);
  const rawEmail = cleanRawValue(email || emp?.email);
  const rawName = cleanRawValue(userName || emp?.name);

  if (!emp) {
    if (rawEmpId) {
      emp = await Employee.findOne({
        site: targetSite,
        $or: [
          { _id: rawEmpId },
          { employeeId: { $regex: new RegExp(`^${escapeRegex(rawEmpId)}$`, 'i') } },
          { empCode: { $regex: new RegExp(`^${escapeRegex(rawEmpId)}$`, 'i') } },
        ],
      });
    }
    if (!emp && rawEmpCode) {
      const rx = new RegExp(`^${escapeRegex(rawEmpCode)}$`, 'i');
      emp = await Employee.findOne({
        site: targetSite,
        $or: [{ employeeId: { $regex: rx } }, { empCode: { $regex: rx } }],
      });
    }
    if (!emp && rawEmail) {
      emp = await Employee.findOne({
        site: targetSite,
        email: { $regex: new RegExp(`^${escapeRegex(rawEmail)}$`, 'i') },
      });
    }
    if (!emp && rawName && rawName.toLowerCase() !== 'unassigned') {
      const matches = await Employee.find({
        site: targetSite,
        isHodAccount: { $ne: true },
        name: { $regex: new RegExp(`^${escapeRegex(rawName)}$`, 'i') },
      });
      if (matches.length === 1) {
        emp = matches[0];
      }
    }
  }

  const finalEmpCode = cleanRawValue(emp?.employeeId || emp?.empCode || rawEmpCode);
  const finalEmail = cleanMatchValue(emp?.email || rawEmail);
  const finalName = cleanRawValue(emp?.name || rawName);
  const isHodSlot = Boolean(emp?.isHodAccount);

  let matchedUser = null;
  if (!isHodSlot) {
    if (finalEmpCode) {
      matchedUser = await User.findOne({
        site: targetSite,
        employeeId: { $regex: new RegExp(`^${escapeRegex(finalEmpCode)}$`, 'i') },
      });
    }
    if (!matchedUser && finalEmail) {
      matchedUser = await User.findOne({
        site: targetSite,
        email: { $regex: new RegExp(`^${escapeRegex(finalEmail)}$`, 'i') },
      });
    }
    if (!matchedUser && finalName && finalName.toLowerCase() !== 'unassigned') {
      const userMatches = await User.find({
        site: targetSite,
        name: { $regex: new RegExp(`^${escapeRegex(finalName)}$`, 'i') },
      });
      if (userMatches.length === 1) {
        const candidateCode = cleanMatchValue(userMatches[0].employeeId);
        // Never bind a namesake user account that explicitly belongs to a different employee code
        if (!finalEmpCode || !candidateCode || candidateCode === finalEmpCode.toLowerCase()) {
          matchedUser = userMatches[0];
        }
      }
    }
  }

  return {
    employee: emp,
    recipientUserId: matchedUser ? String(matchedUser._id || matchedUser.id) : null,
    recipientEmployeeId: emp ? String(emp._id || emp.id) : null,
    recipientEmpCode: finalEmpCode || null,
    recipientEmail: finalEmail || cleanMatchValue(matchedUser?.email) || null,
  };
};

/**
 * Create a scoped notification when an asset is issued/assigned/transferred/replaced for a user.
 * Visible only to the recipient (or department HOD slot if issued to a common slot) and Admin/Super Admin.
 */
export const createAssetIssuedNotification = async ({
  site = 'Baisgodam',
  title = 'Asset Issued',
  message,
  link = 'asset-assign',
  type = 'assignment',
  employee = null,
  employeeId = null,
  empCode = '',
  email = '',
  userName = '',
  department = null,
} = {}) => {
  try {
    const cleanName = cleanRawValue(userName || employee?.name);
    const hasIdentity =
      Boolean(employee) ||
      Boolean(cleanRawValue(employeeId)) ||
      Boolean(cleanRawValue(empCode)) ||
      Boolean(cleanRawValue(email)) ||
      (cleanName && cleanName.toLowerCase() !== 'unassigned');

    if (!hasIdentity || !message) return null;

    const targetSite = site || 'Baisgodam';
    const recipient = await resolveNotificationRecipient({
      site: targetSite,
      employee,
      employeeId,
      empCode,
      email,
      userName: cleanName,
    });

    return await Notification.create({
      site: targetSite,
      title,
      message,
      type,
      link,
      recipientUserId: recipient.recipientUserId,
      recipientEmployeeId: recipient.recipientEmployeeId,
      recipientEmpCode: recipient.recipientEmpCode,
      recipientEmail: recipient.recipientEmail,
      recipientRole: 'Admin',
      department: department || recipient.employee?.department || null,
    });
  } catch (err) {
    console.warn('[Notification] Failed to create asset issued notification:', err.message);
    return null;
  }
};

/**
 * Build a Prisma/Mongo-compatible query filter so each user ONLY sees notifications meant for them.
 * - Super Admin: sees all notifications (further scoped by active plant switcher at call site).
 * - Admin: sees all notifications belonging to their own plant.
 * - Regular User / HOD: sees only notifications in their own plant targeted to their personal
 *   user/employee identity OR any department HOD common-asset slot they currently hold.
 */
export const buildNotificationAudienceQuery = async (user) => {
  if (!user) return { id: '__NONE__' };

  const role = normalizeRole(user.role);
  if (role === 'Super Admin') {
    return {};
  }
  const userSite = user.site || 'Baisgodam';
  if (role === 'Admin') {
    return { site: userSite };
  }

  const [personalEmpIds, hodDepartments] = await Promise.all([
    resolveUserPersonalEmployeeIds(user),
    resolveUserHodDepartments(user),
  ]);

  const orConditions = [];

  if (user.id || user._id) {
    orConditions.push({ recipientUserId: String(user.id || user._id) });
  }

  const uEmail = cleanMatchValue(user.email);
  if (uEmail) {
    orConditions.push({ recipientEmail: { $regex: new RegExp(`^${escapeRegex(uEmail)}$`, 'i') } });
  }

  const uEmpId = String(user.employeeId || user.empCode || '').trim();
  if (uEmpId && !isNAOrDummy(uEmpId)) {
    orConditions.push({ recipientEmpCode: { $regex: new RegExp(`^${escapeRegex(uEmpId)}$`, 'i') } });
  }

  if (personalEmpIds.length > 0) {
    orConditions.push({ recipientEmployeeId: { $in: personalEmpIds } });
  }

  for (const hd of hodDepartments) {
    if (hd.hodAccountEmployeeId) {
      orConditions.push({ recipientEmployeeId: String(hd.hodAccountEmployeeId) });
    }
    if (hd.hodAccountCode) {
      orConditions.push({ recipientEmpCode: { $regex: new RegExp(`^${escapeRegex(hd.hodAccountCode)}$`, 'i') } });
    }
  }

  if (orConditions.length === 0) {
    return { id: '__NONE__' };
  }

  return { site: userSite, $or: orConditions };
};

/**
 * Check whether a single notification document is visible to the given user.
 */
export const canUserAccessNotification = async (notif, user) => {
  if (!notif || !user) return false;
  const role = normalizeRole(user.role);
  if (role === 'Super Admin') return true;
  const userSite = user.site || 'Baisgodam';
  const notifSite = notif.site || 'Baisgodam';
  if (notifSite !== userSite) return false;
  if (role === 'Admin') return true;

  const [personalEmpIds, hodDepartments] = await Promise.all([
    resolveUserPersonalEmployeeIds(user),
    resolveUserHodDepartments(user),
  ]);

  const userId = String(user.id || user._id || '');
  if (userId && notif.recipientUserId && String(notif.recipientUserId) === userId) return true;

  const uEmail = cleanMatchValue(user.email);
  if (uEmail && cleanMatchValue(notif.recipientEmail) === uEmail) return true;

  const uEmpId = cleanMatchValue(user.employeeId || user.empCode);
  if (uEmpId && cleanMatchValue(notif.recipientEmpCode) === uEmpId) return true;

  const nEmpId = notif.recipientEmployeeId ? String(notif.recipientEmployeeId) : '';
  if (nEmpId && personalEmpIds.includes(nEmpId)) return true;

  for (const hd of hodDepartments) {
    if (nEmpId && hd.hodAccountEmployeeId && nEmpId === String(hd.hodAccountEmployeeId)) return true;
    if (hd.hodAccountCode && cleanMatchValue(notif.recipientEmpCode) === cleanMatchValue(hd.hodAccountCode)) return true;
  }

  return false;
};
