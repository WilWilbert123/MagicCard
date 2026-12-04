import { NextResponse } from 'next/server';
import { createServerSupabaseClient, createAdminSupabaseClient } from '@/lib/supabase/server';
import { requireAuth } from '@/lib/auth/require-auth';
import { recordAuditLog } from '@/lib/audit/logger';
import { getActiveServerEdition } from '@/lib/license/serverEdition';

// In-memory cache for reference tables to eliminate duplicate database round-trips
let cachedBranches: { data: any[]; timestamp: number } | null = null;
let cachedDepartments: { data: any[]; timestamp: number } | null = null;
const CACHE_TTL_MS = 60 * 1000; // 60 seconds

async function getCachedBranchesAndDepartments(admin: any) {
  const now = Date.now();
  const branchValid = cachedBranches && (now - cachedBranches.timestamp < CACHE_TTL_MS);
  const deptValid = cachedDepartments && (now - cachedDepartments.timestamp < CACHE_TTL_MS);

  if (branchValid && deptValid) {
    return { branches: cachedBranches!.data, departments: cachedDepartments!.data };
  }

  const [bRes, dRes] = await Promise.all([
    branchValid ? Promise.resolve({ data: cachedBranches!.data }) : admin.from('branches').select('id, name, code'),
    deptValid ? Promise.resolve({ data: cachedDepartments!.data }) : admin.from('departments').select('id, name, code'),
  ]);

  if (bRes.data) cachedBranches = { data: bRes.data, timestamp: now };
  if (dRes.data) cachedDepartments = { data: dRes.data, timestamp: now };

  return { branches: bRes.data || [], departments: dRes.data || [] };
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const branchId = searchParams.get('branchId');
  const deptId = searchParams.get('departmentId');
  const query = searchParams.get('q');
  const employeeNumber = searchParams.get('employeeNumber');
  const isKioskHeader = request.headers.get('x-kiosk-request') === 'true';

  // Require admin session ONLY for general un-queried employee listings (protecting bulk dumps)
  if (!employeeNumber && !query && !isKioskHeader) {
    const auth = await requireAuth();
    if (!auth.authenticated) return auth.response;
  }

  try {
    const admin = createAdminSupabaseClient();
    let employees: any[] = [];

    const cleanEmpNo = employeeNumber?.trim();
    const cleanQ = query?.trim();

    // Fast indexed path for employee lookups (Kiosk search, single employee, or query)
    if (cleanEmpNo || cleanQ) {
      const term = cleanEmpNo || cleanQ || '';
      // 1. Try exact or case-insensitive employee_number match first (fastest indexed query)
      const { data: exactEmps } = await admin
        .from('employees')
        .select('*')
        .ilike('employee_number', term)
        .limit(5);

      if (exactEmps && exactEmps.length > 0) {
        employees = exactEmps;
      } else {
        // 2. Fuzzy search across employee_number, names, and email
        const { data: fuzzyEmps } = await admin
          .from('employees')
          .select('*')
          .or(`employee_number.ilike.%${term}%,first_name.ilike.%${term}%,last_name.ilike.%${term}%,email.ilike.%${term}%`)
          .limit(10);

        if (fuzzyEmps && fuzzyEmps.length > 0) {
          employees = fuzzyEmps;
        }
      }
    } else {
      // General full directory list
      let queryBuilder = admin
        .from('employees')
        .select('*')
        .order('created_at', { ascending: false });

      if (branchId && branchId !== 'ALL') queryBuilder = queryBuilder.eq('branch_id', branchId);
      if (deptId && deptId !== 'ALL') queryBuilder = queryBuilder.eq('department_id', deptId);

      const { data: allEmps } = await queryBuilder;
      if (allEmps) employees = allEmps;
    }

    // Short-circuit: If no employees matched, return immediately without loading branches/print-jobs
    if (!employees || employees.length === 0) {
      return NextResponse.json({
        data: [],
        total: 0,
      });
    }

    // Fetch branches and departments from fast memory cache
    const { branches, departments } = await getCachedBranchesAndDepartments(admin);

    // Fetch completed print jobs specifically for the matched employee(s) to optimize latency
    const targetEmpIds = employees.map((e) => e.id);
    const targetEmpNums = employees.map((e) => e.employee_number).filter(Boolean);

    let completedJobs: any[] = [];
    if (employees.length <= 25) {
      const { data: specificJobs } = await admin
        .from('print_jobs')
        .select('employee_id, printer_metadata, status')
        .eq('status', 'COMPLETED')
        .in('employee_id', targetEmpIds);
      completedJobs = specificJobs || [];
    } else {
      const { data: allJobs } = await admin
        .from('print_jobs')
        .select('employee_id, printer_metadata, status')
        .eq('status', 'COMPLETED');
      completedJobs = allJobs || [];
    }

    const branchMap = new Map((branches || []).map((b: any) => [b.id, b.name]));
    const deptMap = new Map((departments || []).map((d: any) => [d.id, d.name]));

    const printedEmpIds = new Set((completedJobs || []).map((j: any) => j.employee_id).filter(Boolean));
    const printedEmpNums = new Set(
      (completedJobs || []).map((j: any) => j.printer_metadata?.employeeNumber).filter(Boolean)
    );

    const staleCardStatusEmpIds: string[] = [];

    const mapped = employees.map((e: any) => {
      const hasCompletedJob = printedEmpIds.has(e.id) || (e.employee_number && printedEmpNums.has(e.employee_number));
      let status = e.card_status || 'NOT_ISSUED';
      if (status === 'ISSUED') status = 'PRINTED';

      // Only override NOT_ISSUED if completed print job exists. Never overwrite REPRINT_REQUESTED.
      if (hasCompletedJob && status === 'NOT_ISSUED') {
        status = 'PRINTED';
        staleCardStatusEmpIds.push(e.id);
      }

      return {
        id: e.id,
        employeeNumber: e.employee_number,
        firstName: e.first_name,
        middleName: e.middle_name || '',
        lastName: e.last_name,
        suffix: e.suffix || '',
        callName: e.call_name || '',
        fullName: `${e.first_name || ''} ${e.last_name || ''}`.trim(),
        branchId: e.branch_id || '',
        branchName: branchMap.get(e.branch_id) || 'Unassigned',
        departmentId: e.department_id || '',
        departmentName: deptMap.get(e.department_id) || 'General',
        positionId: e.position_id || '',
        positionTitle: e.metadata?.positionTitle || 'Staff',
        email: e.email || '',
        contactNumber: e.contact_number || '',
        photoUrl: e.photo_url || '',
        address: e.address || '',
        sssNumber: e.sss_number || '',
        tinNumber: e.tin_number || '',
        emergencyContactName: e.emergency_contact_name || '',
        emergencyContactPhone: e.emergency_contact_phone || '',
        signatureUrl: e.signature_url || '',
        hrSignatureUrl: e.hr_signature_url || '',
        employmentStatus: e.employment_status || 'ACTIVE',
        cardStatus: status,
        dateHired: e.date_hired || '',
        createdAt: e.created_at || '',
      };
    });

    // Asynchronously backfill card_status = 'PRINTED' in Supabase for employees with completed print jobs
    if (staleCardStatusEmpIds.length > 0) {
      admin
        .from('employees')
        .update({ card_status: 'PRINTED', updated_at: new Date().toISOString() })
        .in('id', staleCardStatusEmpIds)
        .then();
    }

    return NextResponse.json({
      data: mapped,
      total: mapped.length,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message, data: [], total: 0 }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (!auth.authenticated) return auth.response;

  try {
    const body = await request.json();
    if (!body.employeeNumber || !body.firstName || !body.lastName) {
      return NextResponse.json({ error: 'Missing required employee fields: employeeNumber, firstName, lastName' }, { status: 400 });
    }

    const admin = createAdminSupabaseClient();

    // Enforce license edition employee record cap (Classic Edition = max 200 records)
    const editionInfo = await getActiveServerEdition();
    if (Number.isFinite(editionInfo.maxRecords)) {
      const { count } = await admin.from('employees').select('*', { count: 'exact', head: true });
      if ((count ?? 0) >= editionInfo.maxRecords) {
        return NextResponse.json(
          {
            error: `Employee limit reached (${editionInfo.maxRecords} records max in ${editionInfo.edition}). Upgrade to Pro or Pro Smart Edition for unlimited employee records.`,
            code: 'EDITION_LIMIT_REACHED',
            currentEdition: editionInfo.edition,
            maxRecords: editionInfo.maxRecords,
          },
          { status: 403 }
        );
      }
    }

    // Get default company_id if not provided
    let companyId = body.companyId;
    if (!companyId) {
      const { data: comp } = await admin.from('companies').select('id').limit(1).single();
      companyId = comp?.id;
    }

    const empNum = body.employeeNumber.trim().toUpperCase();
    const fName = body.firstName.trim();
    const lName = body.lastName.trim();

    const newRecord: any = {
      employee_number: empNum,
      first_name: fName,
      last_name: lName,
      middle_name: body.middleName?.trim() || null,
      suffix: body.suffix?.trim() || null,
      call_name: body.callName?.trim() || null,
      email: body.email?.trim() || null,
      contact_number: body.contactNumber?.trim() || null,
      photo_url: body.photoUrl || null,
      address: body.address?.trim() || null,
      sss_number: body.sssNumber?.trim() || null,
      tin_number: body.tinNumber?.trim() || null,
      emergency_contact_name: body.emergencyContactName?.trim() || null,
      emergency_contact_phone: body.emergencyContactPhone?.trim() || null,
      signature_url: body.signatureUrl || null,
      hr_signature_url: body.hrSignatureUrl || null,
      employment_status: body.employmentStatus || 'ACTIVE',
      card_status: body.cardStatus || 'NOT_ISSUED',
      date_hired: body.dateHired || new Date().toISOString().split('T')[0],
      branch_id: body.branchId || null,
      department_id: body.departmentId || null,
      position_id: body.positionId || null,
      metadata: { positionTitle: body.positionTitle || 'Staff' },
    };

    if (companyId) {
      newRecord.company_id = companyId;
    }

    // Check if employee already exists by employee_number (allows clean CSV mass updates without unique constraint collision)
    const { data: existingEmp } = await admin
      .from('employees')
      .select('id, employee_number')
      .eq('employee_number', empNum)
      .maybeSingle();

    let data: any;
    let isUpdate = false;

    if (existingEmp) {
      isUpdate = true;
      const { data: updated, error: updateErr } = await admin
        .from('employees')
        .update(newRecord)
        .eq('id', existingEmp.id)
        .select()
        .single();

      if (updateErr) throw updateErr;
      data = updated;
    } else {
      const { data: inserted, error: insertErr } = await admin
        .from('employees')
        .insert([newRecord])
        .select()
        .single();

      if (insertErr) throw insertErr;
      data = inserted;
    }

    if (data.photo_url) {
      try {
        await admin
          .from('employee_photos')
          .update({ is_active: false })
          .eq('employee_id', data.id);

        await admin.from('employee_photos').insert({
          employee_id: data.id,
          storage_path: data.photo_url,
          file_name: data.photo_url.split('/').pop() || 'photo.jpg',
          file_size_bytes: 0,
          mime_type: 'image/jpeg',
          is_active: true,
          uploaded_by: auth.user.id || null,
        });
      } catch (photoErr) {
        console.warn('Could not sync employee_photos record on create/update:', photoErr);
      }
    }

    await recordAuditLog({
      actorId: auth.user.id,
      actorEmail: auth.user.email,
      action: isUpdate ? 'UPDATE_EMPLOYEE' : 'CREATE_EMPLOYEE',
      entityType: 'Employee',
      entityId: data.id,
      entityName: `${fName} ${lName} (${empNum})`,
      details: isUpdate 
        ? `Updated corporate employee record for "${fName} ${lName}" (Employee ID: ${empNum}).`
        : `Added new corporate employee record for "${fName} ${lName}" (Employee ID: ${empNum}).`,
    });

    return NextResponse.json({
      action: isUpdate ? 'UPDATED' : 'CREATED',
      data: {
        id: data.id,
        employeeNumber: data.employee_number,
        firstName: data.first_name,
        lastName: data.last_name,
        callName: data.call_name,
        fullName: `${data.first_name} ${data.last_name}`.trim(),
        branchId: data.branch_id,
        departmentId: data.department_id,
        email: data.email,
        contactNumber: data.contact_number,
        photoUrl: data.photo_url,
        address: data.address,
        sssNumber: data.sss_number,
        tinNumber: data.tin_number,
        emergencyContactName: data.emergency_contact_name,
        emergencyContactPhone: data.emergency_contact_phone,
        signatureUrl: data.signature_url,
        hrSignatureUrl: data.hr_signature_url,
        employmentStatus: data.employment_status,
        cardStatus: data.card_status,
        dateHired: data.date_hired,
        createdAt: data.created_at,
      },
    }, { status: isUpdate ? 200 : 201 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const auth = await requireAuth();
  if (!auth.authenticated) return auth.response;

  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'id parameter is required' }, { status: 400 });

    const admin = createAdminSupabaseClient();
    const { data: existing } = await admin
      .from('employees')
      .select('first_name, last_name, employee_number')
      .eq('id', id)
      .maybeSingle();

    const { error } = await admin.from('employees').delete().eq('id', id);

    if (error) throw error;

    await recordAuditLog({
      actorId: auth.user.id,
      actorEmail: auth.user.email,
      action: 'DELETE_EMPLOYEE',
      entityType: 'Employee',
      entityId: id,
      entityName: existing ? `${existing.first_name} ${existing.last_name} (${existing.employee_number})` : 'Employee',
      details: existing
        ? `Removed employee record for "${existing.first_name} ${existing.last_name}" (ID: ${existing.employee_number}).`
        : `Removed employee record.`,
    });

    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const auth = await requireAuth();
  if (!auth.authenticated) return auth.response;

  try {
    const body = await request.json();
    const { id, ...updateFields } = body;
    if (!id) {
      return NextResponse.json({ error: 'Employee id parameter is required' }, { status: 400 });
    }

    const admin = createAdminSupabaseClient();

    const updateRecord: any = {};
    if (updateFields.employeeNumber !== undefined) updateRecord.employee_number = updateFields.employeeNumber.trim().toUpperCase();
    if (updateFields.firstName !== undefined) updateRecord.first_name = updateFields.firstName.trim();
    if (updateFields.lastName !== undefined) updateRecord.last_name = updateFields.lastName.trim();
    if (updateFields.middleName !== undefined) updateRecord.middle_name = updateFields.middleName?.trim() || null;
    if (updateFields.suffix !== undefined) updateRecord.suffix = updateFields.suffix?.trim() || null;
    if (updateFields.callName !== undefined) updateRecord.call_name = updateFields.callName?.trim() || null;
    if (updateFields.email !== undefined) updateRecord.email = updateFields.email?.trim() || null;
    if (updateFields.contactNumber !== undefined) updateRecord.contact_number = updateFields.contactNumber?.trim() || null;
    if (updateFields.photoUrl !== undefined) updateRecord.photo_url = updateFields.photoUrl || null;
    if (updateFields.address !== undefined) updateRecord.address = updateFields.address?.trim() || null;
    if (updateFields.sssNumber !== undefined) updateRecord.sss_number = updateFields.sssNumber?.trim() || null;
    if (updateFields.tinNumber !== undefined) updateRecord.tin_number = updateFields.tinNumber?.trim() || null;
    if (updateFields.emergencyContactName !== undefined) updateRecord.emergency_contact_name = updateFields.emergencyContactName?.trim() || null;
    if (updateFields.emergencyContactPhone !== undefined) updateRecord.emergency_contact_phone = updateFields.emergencyContactPhone?.trim() || null;
    if (updateFields.signatureUrl !== undefined) updateRecord.signature_url = updateFields.signatureUrl || null;
    if (updateFields.hrSignatureUrl !== undefined) updateRecord.hr_signature_url = updateFields.hrSignatureUrl || null;
    if (updateFields.employmentStatus !== undefined) updateRecord.employment_status = updateFields.employmentStatus;
    if (updateFields.cardStatus !== undefined) {
      let st = String(updateFields.cardStatus).trim().toUpperCase();
      if (st === 'ISSUED') st = 'PRINTED';
      if (st === 'PENDING') st = 'NOT_ISSUED';
      if (st === 'REPRINT' || st === 'REPRINT REQ' || st === 'REPRINT_REQUEST') st = 'REPRINT_REQUESTED';
      updateRecord.card_status = st;
    }
    if (updateFields.dateHired !== undefined) updateRecord.date_hired = updateFields.dateHired;
    if (updateFields.branchId !== undefined) updateRecord.branch_id = updateFields.branchId || null;
    if (updateFields.departmentId !== undefined) updateRecord.department_id = updateFields.departmentId || null;
    if (updateFields.positionId !== undefined) updateRecord.position_id = updateFields.positionId || null;
    if (updateFields.positionTitle !== undefined) {
      updateRecord.metadata = { positionTitle: updateFields.positionTitle || 'Staff' };
    }

    const { data, error } = await admin
      .from('employees')
      .update(updateRecord)
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;

    if (updateFields.photoUrl !== undefined && data.photo_url) {
      try {
        await admin
          .from('employee_photos')
          .update({ is_active: false })
          .eq('employee_id', id);

        await admin.from('employee_photos').insert({
          employee_id: id,
          storage_path: data.photo_url,
          file_name: data.photo_url.split('/').pop() || 'photo.jpg',
          file_size_bytes: 0,
          mime_type: 'image/jpeg',
          is_active: true,
          uploaded_by: auth.user.id || null,
        });
      } catch (photoErr) {
        console.warn('Could not sync employee_photos record on update:', photoErr);
      }
    }

    const empName = `${data.first_name} ${data.last_name}`.trim();
    await recordAuditLog({
      actorId: auth.user.id,
      actorEmail: auth.user.email,
      action: 'UPDATE_EMPLOYEE',
      entityType: 'Employee',
      entityId: id,
      entityName: `${empName} (${data.employee_number})`,
      details: `Updated corporate employee profile details for "${empName}" (ID: ${data.employee_number}).`,
    });

    return NextResponse.json({
      success: true,
      data,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
