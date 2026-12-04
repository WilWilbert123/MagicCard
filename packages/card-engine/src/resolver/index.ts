import { ALLOWED_DATA_BINDINGS, AllowedDataBinding } from '../schema';

export interface EmployeeResolutionContext {
  id?: string;
  employeeNumber: string;
  firstName: string;
  middleName?: string | null;
  lastName: string;
  suffix?: string | null;
  callName?: string | null;
  nickname?: string | null;
  fullName?: string;
  department?: string;
  position?: string;
  branch?: string;
  email?: string;
  contactNumber?: string;
  dateHired?: string;
  photoUrl?: string;
  address?: string;
  sssNumber?: string;
  tinNumber?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  signatureUrl?: string;
  hrSignatureUrl?: string;
  verificationToken?: string;
}

export function encodeVerificationToken(employeeNumber: string): string {
  if (!employeeNumber) return '';
  const clean = employeeNumber.trim();
  try {
    const raw = `SEAL_2028:${clean}`;
    let base64 = '';
    if (typeof Buffer !== 'undefined') {
      base64 = Buffer.from(raw, 'utf-8').toString('base64');
    } else if (typeof btoa !== 'undefined') {
      base64 = btoa(raw);
    } else {
      return clean;
    }
    const safe = base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return `v1_${safe}`;
  } catch {
    return clean;
  }
}

export function decodeVerificationToken(token: string): string {
  if (!token) return '';
  const clean = token.trim();
  if (clean.startsWith('v1_')) {
    try {
      let base64 = clean.slice(3).replace(/-/g, '+').replace(/_/g, '/');
      while (base64.length % 4 !== 0) {
        base64 += '=';
      }
      let decoded = '';
      if (typeof Buffer !== 'undefined') {
        decoded = Buffer.from(base64, 'base64').toString('utf-8');
      } else if (typeof atob !== 'undefined') {
        decoded = atob(base64);
      }
      if (decoded.startsWith('SEAL_2028:')) {
        return decoded.slice(10);
      }
    } catch {
      // Fallback to raw token
    }
  }
  return clean;
}

export function formatOfflineIdCardQr(employee: EmployeeResolutionContext): string {
  const empAny = employee as any;
  const fullName =
    employee.fullName ||
    [employee.firstName, employee.middleName, employee.lastName, employee.suffix].filter(Boolean).join(' ') ||
    'N/A';
  const empNum = employee.employeeNumber || 'N/A';
  const role = employee.position || empAny.positionTitle || 'Employee';
  const dept = employee.department || empAny.departmentName || 'N/A';
  const branch = employee.branch || empAny.branchName || 'Main Office';
  const rawStatus = String(empAny.employmentStatus || empAny.status || 'ACTIVE').toUpperCase();
  const status = rawStatus === 'ACTIVE' ? 'VERIFIED ACTIVE' : rawStatus;

  const rows: Array<[string, string]> = [
    ['ID', empNum],
    ['Name', fullName],
    ['Role', role],
    ['Dept', dept],
    ['Branch', branch],
  ];
  if (employee.contactNumber) rows.push(['Phone', employee.contactNumber]);
  if (employee.email) rows.push(['Email', employee.email]);
  rows.push(['Status', status]);

  const maxValLen = 22;
  const lines = rows.map(([k, v]) => {
    const cleanVal = String(v || 'N/A').replace(/\s+/g, ' ').trim();
    const clipped = cleanVal.length > maxValLen ? cleanVal.slice(0, maxValLen - 1) + '…' : cleanVal;
    return `${k.padEnd(6, ' ')} : ${clipped}`;
  });

  const innerWidth = Math.max(26, ...lines.map((l) => l.length));
  const top = `┌${'─'.repeat(innerWidth + 2)}┐`;
  const title = 'OFFICIAL ID CARD';
  const padTotal = Math.max(0, innerWidth - title.length);
  const padLeft = Math.floor(padTotal / 2);
  const padRight = padTotal - padLeft;
  const header = `│ ${' '.repeat(padLeft)}${title}${' '.repeat(padRight)} │`;
  const sep = `├${'─'.repeat(innerWidth + 2)}┤`;
  const body = lines.map((l) => `│ ${l.padEnd(innerWidth, ' ')} │`).join('\n');
  const bottom = `└${'─'.repeat(innerWidth + 2)}┘`;

  return `${top}\n${header}\n${sep}\n${body}\n${bottom}`;
}

export function formatOfflineVCardQr(employee: EmployeeResolutionContext): string {
  const empAny = employee as any;
  const fullName =
    employee.fullName ||
    [employee.firstName, employee.middleName, employee.lastName, employee.suffix].filter(Boolean).join(' ') ||
    'Employee';
  const role = employee.position || empAny.positionTitle || 'Employee';
  const dept = employee.department || empAny.departmentName || '';
  const branch = employee.branch || empAny.branchName || '';
  const lines = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `FN:${fullName}`,
    `N:${employee.lastName || ''};${employee.firstName || ''};;;`,
    `TITLE:${role}`,
    `ORG:${[branch, dept].filter(Boolean).join(' - ') || 'Company'}`,
    employee.email ? `EMAIL:${employee.email}` : '',
    employee.contactNumber ? `TEL:${employee.contactNumber}` : '',
    `NOTE:Employee ID: ${employee.employeeNumber || 'N/A'} | Status: VERIFIED ACTIVE`,
    'END:VCARD',
  ].filter(Boolean);
  return lines.join('\n');
}

/**
 * Builds the canonical lookup dictionary from an employee record.
 */
export function buildResolutionDictionary(
  employee: EmployeeResolutionContext,
  baseUrl = 'OFFLINE_CARD'
): Record<string, string> {
  const constructedFullName = employee.fullName || 
    [employee.firstName, employee.middleName, employee.lastName, employee.suffix]
      .filter(Boolean)
      .join(' ');

  const empAny = employee as any;
  const resolvedCallName = employee.callName || empAny.call_name || empAny.callName || employee.nickname || empAny.nickname || employee.firstName || '';
  const trimmedBase = (baseUrl || '').trim();
  let verificationUrl = '';

  if (!trimmedBase || trimmedBase === 'OFFLINE_CARD') {
    verificationUrl = formatOfflineIdCardQr(employee);
  } else if (trimmedBase === 'OFFLINE_VCARD') {
    verificationUrl = formatOfflineVCardQr(employee);
  } else {
    const rawBase = trimmedBase !== 'https://verify.acmecorp.com'
      ? trimmedBase
      : 'https://magic-card-trust-id.vercel.app';
    const cleanBase = rawBase.replace(/\/+$/, '');
    const token = encodeVerificationToken(employee.employeeNumber || '');

    if (cleanBase.endsWith('/verify')) {
      verificationUrl = `${cleanBase}/${encodeURIComponent(token)}`;
    } else if (cleanBase.includes('/verify/')) {
      verificationUrl = cleanBase.replace(/\/verify\/.*$/, `/verify/${encodeURIComponent(token)}`);
    } else {
      verificationUrl = `${cleanBase}/verify/${encodeURIComponent(token)}`;
    }
  }

  return {
    'employee.fullName': constructedFullName,
    'employee.firstName': employee.firstName || '',
    'employee.lastName': employee.lastName || '',
    'employee.callName': resolvedCallName,
    'employee.nickname': resolvedCallName,
    'employee.employeeNumber': employee.employeeNumber || '',
    'employee.department': employee.department || empAny.departmentName || 'N/A',
    'employee.position': employee.position || empAny.positionTitle || 'Employee',
    'employee.branch': employee.branch || empAny.branchName || 'Headquarters',
    'employee.email': employee.email || '',
    'employee.contactNumber': employee.contactNumber || '',
    'employee.dateHired': employee.dateHired || new Date().toISOString().split('T')[0],
    'employee.photoUrl': employee.photoUrl || '',
    'employee.address': employee.address || empAny.address || '',
    'employee.sssNumber': employee.sssNumber || empAny.sss_number || empAny.sssNumber || '',
    'employee.tinNumber': employee.tinNumber || empAny.tin_number || empAny.tinNumber || '',
    'employee.emergencyContactName': employee.emergencyContactName || empAny.emergency_contact_name || empAny.emergencyContactName || '',
    'employee.emergencyContactPhone': employee.emergencyContactPhone || empAny.emergency_contact_phone || empAny.emergencyContactPhone || '',
    'employee.signatureUrl': employee.signatureUrl || empAny.signature_url || empAny.signatureUrl || '',
    'employee.hrSignatureUrl': employee.hrSignatureUrl || empAny.hr_signature_url || empAny.hrSignatureUrl || '',
    'company.logoUrl': empAny.companyLogoUrl || empAny.logoUrl || '',
    'system.currentDate': new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }),
    'system.verificationUrl': verificationUrl,
  };
}

/**
 * Resolves template strings containing `{{placeholder}}` using whitelisted bindings.
 * Does NOT execute any JavaScript, guaranteeing absolute injection safety.
 */
export function resolveDataBinding(
  templateString: string,
  employee: EmployeeResolutionContext,
  baseUrl?: string
): string {
  if (!templateString) {
    return '';
  }

  const effectiveBaseUrl = (baseUrl && baseUrl !== 'https://verify.acmecorp.com')
    ? baseUrl.trim()
    : 'OFFLINE_CARD';

  const dict = buildResolutionDictionary(employee, effectiveBaseUrl);
  let result = templateString;

  // Dynamically replace legacy hardcoded domain strings with the dynamic Vercel domain setting
  if (
    result.includes('verify.acmecorp.com') ||
    result.includes('verify.magiccard.corp') ||
    result.includes('verify.corp.com')
  ) {
    const customUrl = dict['system.verificationUrl'];

    // If the template string is a direct link or verification URL, substitute the target URL
    if (result.includes('/{{') || result.includes('/id') || result.endsWith('/id') || !result.includes(' ')) {
      return customUrl;
    }

    result = result
      .replace(/https?:\/\/verify\.(acmecorp\.com|magiccard\.corp|corp\.com)\/id/gi, customUrl)
      .replace(/https?:\/\/verify\.(acmecorp\.com|magiccard\.corp|corp\.com)\/\{\{\s*employee\.employeeNumber\s*\}\}/gi, customUrl)
      .replace(/https?:\/\/verify\.(acmecorp\.com|magiccard\.corp|corp\.com)/gi, effectiveBaseUrl);
  }

  if (!result.includes('{{')) {
    return result;
  }

  return result.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (match, key) => {
    // Only resolve keys present in our whitelist
    if (ALLOWED_DATA_BINDINGS.includes(key as AllowedDataBinding) && key in dict) {
      return dict[key];
    }
    // Return unchanged if key is unrecognized/disallowed
    return match;
  });
}
