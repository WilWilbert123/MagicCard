'use client';

import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import {
  Users,
  Search,
  Upload,
  Download,
  Plus,
  Edit,
  CreditCard,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Clock,
  RotateCcw,
  RefreshCw,
  Printer,
  X,
  FileSpreadsheet,
  User,
  AlertTriangle,
  HelpCircle,
  FileDown,
  Check,
  Eye,
  LockKeyhole,
  ChevronDown,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import { Employee, Branch, Department, DEFAULT_CR80_TEMPLATE } from '@/lib/data/enterpriseStore';
import { toast } from '@/components/ui/Toast';
import PhotoPreviewCrop from '@/components/employee/PhotoPreviewCrop';
import SignatureUpload from '@/components/employee/SignatureUpload';
import AdminPrintModal from '@/components/employee/AdminPrintModal';
import { checkLocalHardwareAgent, LocalHardwareAgentStatus } from '@/lib/services/cardPrintService';
import { EDITION_NAMES, hasFeature } from '@/lib/license/licenseValidator';
import { STORAGE_KEY_DEVICE_ID } from '@/lib/license/deviceFingerprint';
import Card2DViewer from '@/components/card/Card2DViewer';

const ThreeCardViewer = dynamic(() => import('@/components/three/ThreeCardViewer'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-[400px] rounded-2xl bg-slate-900 flex items-center justify-center text-slate-400 text-sm font-semibold">
      Rendering 3D Card Geometry...
    </div>
  ),
});

function JobTitleCombobox({
  value,
  onChange,
  positions,
  departmentId,
  departments = [],
}: {
  value: string;
  onChange: (val: string) => void;
  positions: any[];
  departmentId?: string;
  departments?: Department[];
}) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Department-specific positions & all other corporate positions
  const deptPositions = positions.filter((p) => departmentId && p.departmentId === departmentId);
  const otherPositions = positions.filter((p) => !departmentId || p.departmentId !== departmentId);

  const getDeptName = (deptId?: string) => {
    if (!deptId) return null;
    return departments.find((d) => d.id === deptId)?.name || null;
  };

  return (
    <div className="relative w-full" ref={containerRef}>
      <div className="relative flex items-center">
        <input
          type="text"
          required
          placeholder="Select or type job title..."
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
          className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg pl-2.5 pr-8 py-1.5 text-slate-900 dark:text-white focus:outline-none focus:border-red-500 text-xs sm:text-sm"
        />
        <button
          type="button"
          tabIndex={-1}
          onClick={() => setIsOpen((prev) => !prev)}
          className="absolute right-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition"
          title="Show all job positions"
        >
          <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {isOpen && (
        <div className="absolute z-50 mt-1 w-full max-h-60 overflow-y-auto rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 shadow-xl py-1 text-xs divide-y divide-slate-100 dark:divide-slate-800">
          {positions.length > 0 ? (
            <>
              {deptPositions.length > 0 && (
                <div className="p-1">
                  <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-red-600 dark:text-red-400">
                    {getDeptName(departmentId) || 'Department'} Positions
                  </div>
                  {deptPositions.map((p) => {
                    const isSelected = value?.toLowerCase().trim() === p.title.toLowerCase().trim();
                    return (
                      <button
                        key={`dept-${p.id}`}
                        type="button"
                        onClick={() => {
                          onChange(p.title);
                          setIsOpen(false);
                        }}
                        className={`w-full text-left px-2.5 py-1.5 rounded-md transition flex items-center justify-between ${isSelected
                          ? 'bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-400 font-bold'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                      >
                        <div className="flex items-center gap-1.5">
                          {isSelected && <Check className="w-3 h-3 text-red-500 shrink-0" />}
                          <span>{p.title}</span>
                        </div>
                        {p.level && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 font-mono">
                            {p.level}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {otherPositions.length > 0 && (
                <div className="p-1">
                  <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {deptPositions.length > 0 ? 'Other Corporate Positions' : 'All Corporate Positions'}
                  </div>
                  {otherPositions.map((p) => {
                    const isSelected = value?.toLowerCase().trim() === p.title.toLowerCase().trim();
                    const dName = getDeptName(p.departmentId);
                    return (
                      <button
                        key={`all-${p.id}`}
                        type="button"
                        onClick={() => {
                          onChange(p.title);
                          setIsOpen(false);
                        }}
                        className={`w-full text-left px-2.5 py-1.5 rounded-md transition flex items-center justify-between ${isSelected
                          ? 'bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-400 font-bold'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                      >
                        <div className="flex flex-col text-left">
                          <div className="flex items-center gap-1.5">
                            {isSelected && <Check className="w-3 h-3 text-red-500 shrink-0" />}
                            <span>{p.title}</span>
                          </div>
                          {dName && (
                            <span className="text-[10px] text-slate-400 dark:text-slate-500">
                              {dName}
                            </span>
                          )}
                        </div>
                        {p.level && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 font-mono shrink-0">
                            {p.level}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <div className="p-3 text-center text-slate-400 text-[11px]">
              No predefined positions found. Type any custom title above.
            </div>
          )}

          {value && !positions.some((p) => p.title.toLowerCase().trim() === value.toLowerCase().trim()) && (
            <div className="p-1.5 bg-slate-50 dark:bg-slate-900/60 border-t border-slate-100 dark:border-slate-800">
              <div className="px-2 py-1 text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between">
                <span>Custom Title: <strong className="text-slate-900 dark:text-white font-medium">"{value}"</strong></span>
                <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 font-bold">CUSTOM</span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function HrEmployeesPage() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [positions, setPositions] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedBranch, setSelectedBranch] = useState('ALL');
  const [selectedDept, setSelectedDept] = useState('ALL');
  const [selectedStatus, setSelectedStatus] = useState('ALL');
  const [selectedCardStatus, setSelectedCardStatus] = useState('ALL');
  const [selectedEmpIds, setSelectedEmpIds] = useState<Set<string>>(new Set());

  const handleSelectFirst20 = () => {
    const limit = filteredEmployees.length <= 20 ? filteredEmployees.length : 20;
    const ids = filteredEmployees.slice(0, limit).map((e) => e.id);
    setSelectedEmpIds(new Set(ids));
    toast.success(`Selected ${ids.length} employee${ids.length === 1 ? '' : 's'} for mass printing.`);
  };

  // Branch Security & Policy states
  const [restrictCrossBranchPrinting, setRestrictCrossBranchPrinting] = useState(false);
  const [userBranchId, setUserBranchId] = useState<string | null>(null);
  const [userBranchName, setUserBranchName] = useState<string | null>(null);
  const [isSuperAdmin, setIsSuperAdmin] = useState(true);

  const isPrintRestricted = (emp: Employee) => {
    if (!restrictCrossBranchPrinting) return false;
    if (isSuperAdmin) return false;
    if (!userBranchId || !emp.branchId) return false;
    return emp.branchId !== userBranchId;
  };

  // Modals
  const [showAddModal, setShowAddModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [importResult, setImportResult] = useState<{
    total: number;
    valid: number;
    imported: number;
    updated: number;
    created: number;
    failed: number;
  } | null>(null);
  const [parsedPreview, setParsedPreview] = useState<any[]>([]);
  const [parseError, setParseError] = useState('');
  const [showFormatGuide, setShowFormatGuide] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{
    current: number;
    total: number;
    updated: number;
    created: number;
    failed: number;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 3D Card Preview Modal state
  const [licenseEdition, setLicenseEdition] = useState<string>(EDITION_NAMES.proSmart);
  const [qrVerificationBaseUrl, setQrVerificationBaseUrl] = useState<string>('OFFLINE_CARD');
  const canUse3D = hasFeature(licenseEdition, 'preview3d');
  const [cardTemplates, setCardTemplates] = useState<any[]>([]);

  useEffect(() => {
    const savedDeviceId =
      typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEY_DEVICE_ID) || '' : '';
    const qs = savedDeviceId ? `?deviceId=${encodeURIComponent(savedDeviceId)}&t=${Date.now()}` : `?t=${Date.now()}`;
    fetch(`/api/license${qs}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((json) => {
        if (json?.data?.edition && json.data.edition !== 'Unlicensed') {
          setLicenseEdition(json.data.edition);
        }
      })
      .catch(() => { });
    fetch('/api/settings', { cache: 'no-store' })
      .then((r) => r.json())
      .then((json) => {
        if (json?.data?.verificationBaseUrl) {
          setQrVerificationBaseUrl(json.data.verificationBaseUrl);
        }
      })
      .catch(() => { });
  }, []);
  const [show3dPreviewModal, setShow3dPreviewModal] = useState(false);
  const [previewEmployee, setPreviewEmployee] = useState<Employee | null>(null);
  const [previewMode, setPreviewMode] = useState<'3D' | '2D'>('3D');
  const [previewCardSide, setPreviewCardSide] = useState<'front' | 'back'>('front');
  const [previewTemplate, setPreviewTemplate] = useState<any>(DEFAULT_CR80_TEMPLATE);

  // Admin Direct Card Print Modal state
  const [showAdminPrintModal, setShowAdminPrintModal] = useState(false);
  const [printingEmployee, setPrintingEmployee] = useState<Employee | null>(null);
  const [printModalTemplate, setPrintModalTemplate] = useState<any>(DEFAULT_CR80_TEMPLATE);
  const [adminHardwareStatus, setAdminHardwareStatus] = useState<LocalHardwareAgentStatus | null>(null);

  const getAssignedTemplateId = (emp: Employee) => {
    if (cardTemplates && cardTemplates.length > 0) {
      const matchingBranchTpl = cardTemplates.find(
        (t: any) =>
          (t.branchId && t.branchId === emp.branchId) ||
          (emp.branchName && (
            t.branchName?.toLowerCase() === emp.branchName?.toLowerCase() ||
            (emp.branchName.toLowerCase().includes('sorsogon') && t.branchName?.toLowerCase().includes('sorsogon'))
          )) ||
          ((emp as any).branchCode && t.branchCode === (emp as any).branchCode)
      );
      const defaultTpl = cardTemplates.find((t: any) => t.isDefault) || cardTemplates[0];
      const activeTpl = matchingBranchTpl || defaultTpl;
      return activeTpl?.id || 'template-acme-cr80';
    }
    return 'template-acme-cr80';
  };

  const handleOpenPreview3dModal = async (emp: Employee) => {
    // Reset modal states to new employee immediately
    setPreviewEmployee(emp);
    setPreviewMode(canUse3D ? '3D' : '2D');
    setPreviewCardSide('front');

    // Synchronously resolve template from pre-loaded cardTemplates cache if available
    let targetTpl: any = null;
    if (cardTemplates.length > 0) {
      const matchingBranchTpl = cardTemplates.find(
        (t: any) =>
        (t.branchId && (t.branchId === emp.branchId ||
          (emp.branchName && t.branchName?.toLowerCase() === emp.branchName?.toLowerCase()) ||
          ((emp as any).branchCode && t.branchCode === (emp as any).branchCode)))
      );
      targetTpl = matchingBranchTpl || cardTemplates.find((t: any) => t.isDefault) || cardTemplates[0];
    }

    if (targetTpl?.layout) {
      setPreviewTemplate(targetTpl.layout);
    } else {
      setPreviewTemplate(DEFAULT_CR80_TEMPLATE);
    }

    setShow3dPreviewModal(true);

    // Asynchronously fetch layout details if needed without blocking or leaking previous template
    try {
      const tplRes = await fetch('/api/card-templates');
      const tplJson = tplRes.ok ? await tplRes.json() : null;
      if (tplJson?.data && Array.isArray(tplJson.data)) {
        const templates = tplJson.data;
        setCardTemplates(templates);
        const matchingBranchTpl = templates.find(
          (t: any) =>
          (t.branchId && (t.branchId === emp.branchId ||
            (emp.branchName && t.branchName?.toLowerCase() === emp.branchName?.toLowerCase()) ||
            ((emp as any).branchCode && t.branchCode === (emp as any).branchCode)))
        );
        const defaultTpl = templates.find((t: any) => t.isDefault) || templates[0];
        const activeTpl = matchingBranchTpl || defaultTpl;

        if (activeTpl) {
          const detailRes = await fetch(`/api/card-templates/${activeTpl.id}`);
          const detailJson = detailRes.ok ? await detailRes.json() : null;
          if (detailJson?.data?.layout) {
            setPreviewTemplate(detailJson.data.layout);
          } else if (activeTpl.layout) {
            setPreviewTemplate(activeTpl.layout);
          }
        }
      }
    } catch { }
  };

  // New Employee Form
  const [formData, setFormData] = useState({
    employeeNumber: `EMP-${Math.floor(100000 + Math.random() * 900000)}`,
    firstName: '',
    middleName: '',
    lastName: '',
    suffix: '',
    callName: '',
    email: '',
    contactNumber: '',
    branchId: '',
    departmentId: '',
    positionTitle: 'Software Engineer',
    photoUrl: '',
    dateHired: new Date().toISOString().split('T')[0],
    address: '',
    sssNumber: '',
    tinNumber: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
    signatureUrl: '',
    hrSignatureUrl: '',
  });

  // Edit Employee Form state
  const [editFormData, setEditFormData] = useState({
    id: '',
    employeeNumber: '',
    firstName: '',
    middleName: '',
    lastName: '',
    suffix: '',
    callName: '',
    email: '',
    contactNumber: '',
    branchId: '',
    departmentId: '',
    positionTitle: '',
    photoUrl: '',
    dateHired: '',
    address: '',
    sssNumber: '',
    tinNumber: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
    signatureUrl: '',
    hrSignatureUrl: '',
    employmentStatus: 'ACTIVE' as 'ACTIVE' | 'INACTIVE' | 'SUSPENDED',
    cardStatus: 'NOT_ISSUED' as 'NOT_ISSUED' | 'PRINTED' | 'ISSUED' | 'REPRINT_REQUESTED',
  });

  const handleOpenEditModal = (emp: Employee) => {
    setEditFormData({
      id: emp.id,
      employeeNumber: emp.employeeNumber || '',
      firstName: emp.firstName || '',
      middleName: emp.middleName || '',
      lastName: emp.lastName || '',
      suffix: emp.suffix || '',
      callName: emp.callName || '',
      email: emp.email || '',
      contactNumber: emp.contactNumber || '',
      branchId: emp.branchId || branches[0]?.id || '',
      departmentId: emp.departmentId || departments[0]?.id || '',
      positionTitle: emp.positionTitle || '',
      photoUrl: emp.photoUrl || '',
      dateHired: emp.dateHired || '',
      address: emp.address || '',
      sssNumber: emp.sssNumber || '',
      tinNumber: emp.tinNumber || '',
      emergencyContactName: emp.emergencyContactName || '',
      emergencyContactPhone: emp.emergencyContactPhone || '',
      signatureUrl: emp.signatureUrl || '',
      hrSignatureUrl: emp.hrSignatureUrl || '',
      employmentStatus: emp.employmentStatus || 'ACTIVE',
      cardStatus: emp.cardStatus || 'NOT_ISSUED',
    });
    setShowEditModal(true);
  };

  const handleUpdateEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/employees', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editFormData),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to update employee');

      toast.success('Employee updated successfully.');
      setShowEditModal(false);
      loadData();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const loadData = async () => {
    setIsLoading(true);
    try {
      // 1. Instantly fetch employees (and embedded branch/dept maps) to render table in <250ms
      const empRes = await fetch('/api/employees').then((r) => r.ok ? r.json() : null);
      if (empRes?.data) {
        setEmployees(empRes.data);
        if (empRes.branches?.length) setBranches(empRes.branches);
        if (empRes.departments?.length) setDepartments(empRes.departments);
        setIsLoading(false); // Unblock UI table immediately!
      }

      // 2. Fetch auxiliary metadata in parallel
      const [brRes, deptRes, posRes, tplRes, setRes, profRes] = await Promise.all([
        fetch('/api/branches').then((r) => r.ok ? r.json() : null),
        fetch('/api/departments').then((r) => r.ok ? r.json() : null),
        fetch('/api/positions').then((r) => r.ok ? r.json() : null),
        fetch('/api/card-templates').then((r) => r.ok ? r.json() : null),
        fetch('/api/settings').then((r) => r.ok ? r.json() : null),
        fetch('/api/auth/profile').then((r) => r.ok ? r.json() : null),
      ]);

      const loadedBranches = brRes?.data?.length ? brRes.data : (empRes?.branches ?? []);
      const loadedDepartments = deptRes?.data?.length ? deptRes.data : (empRes?.departments ?? []);
      const loadedTemplates = tplRes?.data ?? [];

      if (posRes?.data) setPositions(posRes.data);
      if (setRes?.data) setRestrictCrossBranchPrinting(setRes.data.restrictCrossBranchPrinting ?? false);
      if (profRes?.data) {
        setUserBranchId(profRes.data.branchId || null);
        setUserBranchName(profRes.data.branchName || null);
        setIsSuperAdmin(profRes.data.isSuperAdmin ?? true);
      }

      if (loadedBranches.length > 0) setBranches(loadedBranches);
      if (loadedDepartments.length > 0) setDepartments(loadedDepartments);
      setCardTemplates(loadedTemplates);

      if (loadedBranches.length > 0 && !formData.branchId) {
        setFormData((prev) => ({
          ...prev,
          branchId: loadedBranches[0].id,
          departmentId: loadedDepartments[0]?.id || '',
        }));
      }
    } catch {
      toast.error('Failed to load employee directory from database.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleQuickCardStatusUpdate = async (empId: string, newStatus: 'NOT_ISSUED' | 'PRINTED' | 'REPRINT_REQUESTED') => {
    try {
      const res = await fetch('/api/employees', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: empId, cardStatus: newStatus }),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to update card status');

      const labelMap = { PRINTED: 'ISSUED', REPRINT_REQUESTED: 'REPRINT REQ', NOT_ISSUED: 'PENDING' };
      toast.success(`Card status updated to ${labelMap[newStatus]}.`);

      // Update local state immediately
      setEmployees((prev) =>
        prev.map((e) => (e.id === empId ? { ...e, cardStatus: newStatus } : e))
      );
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handlePrintCard = (emp: Employee) => {
    // Resolve matching template for employee
    let targetTpl = DEFAULT_CR80_TEMPLATE;
    if (cardTemplates && cardTemplates.length > 0) {
      const matchingBranchTpl = cardTemplates.find(
        (t: any) =>
          (t.branchId && t.branchId === emp.branchId) ||
          (emp.branchName && (
            t.branchName?.toLowerCase() === emp.branchName?.toLowerCase() ||
            (emp.branchName.toLowerCase().includes('sorsogon') && t.branchName?.toLowerCase().includes('sorsogon'))
          )) ||
          ((emp as any).branchCode && t.branchCode === (emp as any).branchCode)
      );
      const defaultTpl = cardTemplates.find((t: any) => t.isDefault) || cardTemplates[0];
      const activeTpl = matchingBranchTpl || defaultTpl;
      if (activeTpl?.layout) targetTpl = activeTpl.layout;
    }

    setPrintingEmployee(emp);
    setPrintModalTemplate(targetTpl);
    setShowAdminPrintModal(true);
  };

  const handleAdminPrintSuccess = (empId: string) => {
    // Update local employee card status immediately
    setEmployees((prev) =>
      prev.map((e) => (e.id === empId ? { ...e, cardStatus: 'PRINTED' } : e))
    );
    loadData();
  };

  // Real-time hardware status probe for standalone PC setup
  useEffect(() => {
    const probe = () => {
      checkLocalHardwareAgent()
        .then((st) => setAdminHardwareStatus(st))
        .catch(() => { });
    };
    probe();
    const interval = setInterval(probe, 15000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    loadData();

    // Auto-poll employee directory every 6 seconds to capture live KIOSK print job updates
    const interval = setInterval(() => {
      fetch('/api/employees', { cache: 'no-store' })
        .then((r) => r.ok ? r.json() : null)
        .then((json) => {
          if (json && Array.isArray(json.data)) {
            setEmployees(json.data);
          }
        })
        .catch(() => { });
    }, 6000);

    return () => clearInterval(interval);
  }, []);

  const filteredEmployees = employees.filter((emp) => {
    const matchesSearch =
      emp.fullName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      emp.employeeNumber.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesBranch = selectedBranch === 'ALL' || emp.branchId === selectedBranch;
    const matchesDept = selectedDept === 'ALL' || emp.departmentId === selectedDept;
    const matchesStatus = selectedStatus === 'ALL' || emp.employmentStatus === selectedStatus;

    const statusVal = (emp.cardStatus || 'NOT_ISSUED') as string;
    const matchesCardStatus =
      selectedCardStatus === 'ALL' ||
      (selectedCardStatus === 'ISSUED' && (statusVal === 'PRINTED' || statusVal === 'ISSUED')) ||
      (selectedCardStatus === 'PENDING' && (statusVal === 'NOT_ISSUED' || statusVal === 'PENDING')) ||
      (selectedCardStatus === 'REPRINT_REQUESTED' && statusVal === 'REPRINT_REQUESTED');

    return matchesSearch && matchesBranch && matchesDept && matchesStatus && matchesCardStatus;
  });

  const handleCreateEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/employees', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeNumber: formData.employeeNumber,
          firstName: formData.firstName,
          middleName: formData.middleName,
          lastName: formData.lastName,
          suffix: formData.suffix,
          callName: formData.callName,
          email: formData.email,
          contactNumber: formData.contactNumber,
          branchId: formData.branchId || branches[0]?.id,
          departmentId: formData.departmentId || departments[0]?.id,
          positionTitle: formData.positionTitle,
          photoUrl: formData.photoUrl,
          dateHired: formData.dateHired,
          address: formData.address,
          sssNumber: formData.sssNumber,
          tinNumber: formData.tinNumber,
          emergencyContactName: formData.emergencyContactName,
          emergencyContactPhone: formData.emergencyContactPhone,
          signatureUrl: formData.signatureUrl,
          hrSignatureUrl: formData.hrSignatureUrl,
        }),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to create employee');

      toast.success('Employee created successfully in Supabase.');
      setShowAddModal(false);
      setFormData({
        employeeNumber: `EMP-${Math.floor(100000 + Math.random() * 900000)}`,
        firstName: '',
        middleName: '',
        lastName: '',
        suffix: '',
        callName: '',
        email: '',
        contactNumber: '',
        branchId: branches[0]?.id || '',
        departmentId: departments[0]?.id || '',
        positionTitle: 'Specialist',
        photoUrl: '',
        dateHired: new Date().toISOString().split('T')[0],
        address: '',
        sssNumber: '',
        tinNumber: '',
        emergencyContactName: '',
        emergencyContactPhone: '',
        signatureUrl: '',
        hrSignatureUrl: '',
      });
      loadData();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  // Generate & Download standard CSV template with exact column headers
  const downloadCsvTemplate = () => {
    const headers = [
      'employeeNumber',
      'firstName',
      'middleName',
      'lastName',
      'suffix',
      'callName',
      'email',
      'contactNumber',
      'departmentName',
      'branchName',
      'positionTitle',
      'photoUrl',
      'cardStatus',
      'employmentStatus',
      'dateHired',
      'address',
      'sssNumber',
      'tinNumber',
      'emergencyContactName',
      'emergencyContactPhone',
      'signatureUrl',
      'hrSignatureUrl'
    ].join(',');

    const row1 = 'EMP-100001,John,Alexander,Smith,,Johnny,john.smith@magiccard.corp,+1 (555) 123-4567,Engineering & Technology,Global Headquarters (NYC),Senior Systems Architect,,NOT_ISSUED,ACTIVE,2024-01-15,"123 Main St, New York",05-1605331-4,654-117-898,Jane Smith,+1 (555) 999-1111,,';
    const row2 = 'EMP-100002,Maria,,Garcia,Jr,Maria,maria.garcia@magiccard.corp,+1 (555) 987-6543,Corporate Security,Global Headquarters (NYC),Security Operations Specialist,,NOT_ISSUED,ACTIVE,2024-02-01,"456 Oak Ave, NYC",05-9876543-1,987-654-321-000,Carlos Garcia,+1 (555) 888-2222,,';
    const row3 = 'EMP-100003,David,Robert,Chen,,Dave,david.chen@magiccard.corp,+1 (555) 456-7890,Operations & Facilities,West Coast Tech Campus (SF),Operations Lead,,NOT_ISSUED,ACTIVE,2024-03-10,"789 Pine Rd, SF",05-4567890-2,456-789-012-000,Sarah Chen,+1 (555) 777-3333,,';

    const csvContent = `${headers}\r\n${row1}\r\n${row2}\r\n${row3}\r\n`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'magiccard_employee_import_template.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Export current employees to CSV
  const handleExportCsv = () => {
    if (employees.length === 0) {
      toast.warning('No employee records available to export.');
      return;
    }

    const headers = [
      'employeeNumber',
      'firstName',
      'middleName',
      'lastName',
      'suffix',
      'callName',
      'email',
      'contactNumber',
      'departmentName',
      'branchName',
      'positionTitle',
      'photoUrl',
      'cardStatus',
      'employmentStatus',
      'dateHired',
      'address',
      'sssNumber',
      'tinNumber',
      'emergencyContactName',
      'emergencyContactPhone',
      'signatureUrl',
      'hrSignatureUrl'
    ].join(',');

    const rows = employees.map((e) =>
      [
        `"${e.employeeNumber || ''}"`,
        `"${e.firstName || ''}"`,
        `"${e.middleName || ''}"`,
        `"${e.lastName || ''}"`,
        `"${e.suffix || ''}"`,
        `"${e.callName || ''}"`,
        `"${e.email || ''}"`,
        `"${e.contactNumber || ''}"`,
        `"${e.departmentName || ''}"`,
        `"${e.branchName || ''}"`,
        `"${e.positionTitle || ''}"`,
        `"${e.photoUrl || ''}"`,
        `"${e.cardStatus || 'NOT_ISSUED'}"`,
        `"${e.employmentStatus || ''}"`,
        `"${e.dateHired || ''}"`,
        `"${(e.address || '').replace(/"/g, '""')}"`,
        `"${e.sssNumber || ''}"`,
        `"${e.tinNumber || ''}"`,
        `"${e.emergencyContactName || ''}"`,
        `"${e.emergencyContactPhone || ''}"`,
        `"${e.signatureUrl || ''}"`,
        `"${e.hrSignatureUrl || ''}"`
      ].join(',')
    );

    const csvContent = `${headers}\r\n${rows.join('\r\n')}\r\n`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `magiccard_employees_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Real CSV file parser
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    setParseError('');
    setImportResult(null);
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const text = evt.target?.result as string;
        if (!text) throw new Error('File content is empty.');

        const lines = text.split(/\r\n|\n/).filter((l) => l.trim().length > 0);
        if (lines.length < 2) {
          throw new Error('CSV must contain a header line and at least one data row.');
        }

        const rawHeaders = lines[0].split(',').map((h) => h.trim().replace(/^["']|["']$/g, ''));
        const reqHeaders = ['employeeNumber', 'firstName', 'lastName', 'email'];
        const missing = reqHeaders.filter((req) => !rawHeaders.some((h) => h.toLowerCase() === req.toLowerCase()));

        if (missing.length > 0) {
          throw new Error(`Missing required column headers: ${missing.join(', ')}. Click "Download Template" to see the exact format.`);
        }

        const headerMap: Record<string, number> = {};
        rawHeaders.forEach((h, idx) => {
          headerMap[h.toLowerCase()] = idx;
        });

        const parsed: any[] = [];
        for (let i = 1; i < lines.length; i++) {
          const rowLine = lines[i].trim();
          if (!rowLine) continue;

          // Simple comma splitter handling basic values
          const cols = rowLine.split(',').map((c) => c.trim().replace(/^["']|["']$/g, ''));
          const empNum = cols[headerMap['employeenumber']] || `EMP-${Date.now() + i}`;
          const firstName = cols[headerMap['firstname']] || '';
          const middleName = headerMap['middlename'] !== undefined ? cols[headerMap['middlename']] : '';
          const lastName = cols[headerMap['lastname']] || '';
          const suffix = headerMap['suffix'] !== undefined ? cols[headerMap['suffix']] : '';
          const callName = headerMap['callname'] !== undefined ? cols[headerMap['callname']] : '';
          const email = cols[headerMap['email']] || '';
          const contact = headerMap['contactnumber'] !== undefined ? cols[headerMap['contactnumber']] : '';
          const dept = headerMap['departmentname'] !== undefined ? cols[headerMap['departmentname']] : 'General';
          const branch = headerMap['branchname'] !== undefined ? cols[headerMap['branchname']] : 'Global Headquarters (NYC)';
          const position = headerMap['positiontitle'] !== undefined ? cols[headerMap['positiontitle']] : 'Staff';
          const photo = headerMap['photourl'] !== undefined ? cols[headerMap['photourl']] : '';
          const rawCardStatus = headerMap['cardstatus'] !== undefined ? cols[headerMap['cardstatus']]?.trim().toUpperCase() : '';
          const cardStatus = ['PRINTED', 'ISSUED', 'REPRINT_REQUESTED', 'NOT_ISSUED'].includes(rawCardStatus)
            ? rawCardStatus
            : 'NOT_ISSUED';
          const status = (headerMap['employmentstatus'] !== undefined && cols[headerMap['employmentstatus']]?.toUpperCase() === 'INACTIVE') ? 'INACTIVE' : 'ACTIVE';
          const dateHired = headerMap['datehired'] !== undefined ? cols[headerMap['datehired']] : new Date().toISOString().split('T')[0];
          const address = headerMap['address'] !== undefined ? cols[headerMap['address']] : '';
          const sssNumber = headerMap['sssnumber'] !== undefined ? cols[headerMap['sssnumber']] : '';
          const tinNumber = headerMap['tinnumber'] !== undefined ? cols[headerMap['tinnumber']] : '';
          const emergencyContactName = headerMap['emergencycontactname'] !== undefined ? cols[headerMap['emergencycontactname']] : '';
          const emergencyContactPhone = headerMap['emergencycontactphone'] !== undefined ? cols[headerMap['emergencycontactphone']] : '';
          const signatureUrl = headerMap['signatureurl'] !== undefined ? cols[headerMap['signatureurl']] : '';
          const hrSignatureUrl = headerMap['hrsignatureurl'] !== undefined ? cols[headerMap['hrsignatureurl']] : '';

          if (firstName && lastName) {
            parsed.push({
              employeeNumber: empNum,
              firstName,
              middleName,
              lastName,
              suffix,
              callName,
              fullName: `${firstName} ${lastName}`.trim(),
              email,
              contactNumber: contact,
              departmentName: dept,
              branchName: branch,
              branchId: 'branch-hq',
              departmentId: 'dept-eng',
              positionId: 'pos-gen',
              positionTitle: position,
              photoUrl: photo,
              employmentStatus: status,
              cardStatus,
              dateHired,
              address,
              sssNumber,
              tinNumber,
              emergencyContactName,
              emergencyContactPhone,
              signatureUrl,
              hrSignatureUrl,
            });
          }
        }

        if (parsed.length === 0) {
          throw new Error('No valid employee rows could be parsed from the CSV file.');
        }

        setParsedPreview(parsed);
      } catch (err: any) {
        setParseError(err.message || 'Error parsing CSV file.');
      }
    };
    reader.readAsText(file);
  };

  const handleCommitParsedImport = async () => {
    if (parsedPreview.length === 0 || isImporting) return;

    setIsImporting(true);
    setImportProgress({
      current: 0,
      total: parsedPreview.length,
      updated: 0,
      created: 0,
      failed: 0,
    });

    let updatedCount = 0;
    let createdCount = 0;
    let failedCount = 0;

    for (let i = 0; i < parsedPreview.length; i++) {
      const emp = parsedPreview[i];
      try {
        const res = await fetch('/api/employees', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(emp),
        });

        if (res.ok) {
          const json = await res.json();
          if (json.action === 'UPDATED' || emp.isExisting) {
            updatedCount++;
          } else {
            createdCount++;
          }
        } else {
          failedCount++;
        }
      } catch {
        failedCount++;
      }

      setImportProgress({
        current: i + 1,
        total: parsedPreview.length,
        updated: updatedCount,
        created: createdCount,
        failed: failedCount,
      });

      // Brief micro-pause so user can see smooth real-time progress
      if (parsedPreview.length > 3) {
        await new Promise((r) => setTimeout(r, 60));
      }
    }

    await loadData();
    setIsImporting(false);
    setImportResult({
      total: parsedPreview.length,
      valid: parsedPreview.length,
      imported: updatedCount + createdCount,
      updated: updatedCount,
      created: createdCount,
      failed: failedCount,
    });
    setParsedPreview([]);
    if (fileInputRef.current) fileInputRef.current.value = '';
    toast.success(
      `Import complete: ${createdCount} new created, ${updatedCount} existing updated${failedCount > 0 ? `, ${failedCount} failed` : ''
      }.`
    );
  };

  const handleDeleteEmployee = async (id: string) => {
    try {
      const res = await fetch(`/api/employees?id=${id}`, { method: 'DELETE' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to delete');
      setEmployees((prev) => prev.filter((e) => e.id !== id));
      toast.success('Employee record removed from Supabase.');
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Header & Main Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Employees</h1>
          <p className="text-slate-500 dark:text-slate-400 text-xs">Manage your corporate employee records and credentials.</p>
        </div>

        <div className="flex items-center gap-2.5">
          {hasFeature(licenseEdition, 'massPrint') && (
            <Link
              href="/hr/employees/mass-print"
              className="px-3.5 py-1.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-900/60 text-red-700 dark:text-red-300 text-xs font-semibold shadow-2xs transition flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
              <span>Mass Print ID</span>
              <span className="px-1.5 py-0.2 rounded text-[9px] bg-red-600 text-white font-bold">Group</span>
            </Link>
          )}
          <button
            onClick={() => { setShowImportModal(true); setParseError(''); setParsedPreview([]); }}
            className="px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold shadow-sm transition flex items-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5 text-slate-500" /> Import
          </button>
          <button
            onClick={handleExportCsv}
            className="px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold shadow-sm transition flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" /> Export
          </button>
          <button
            onClick={() => setShowAddModal(true)}
            className="px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold shadow-md shadow-red-600/20 transition flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" /> Add Employee
          </button>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-white dark:bg-[#111827]/90 border border-slate-200/80 dark:border-slate-800 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">Total Employees</span>
            <span className="text-2xl font-bold text-slate-900 dark:text-white mt-0.5 block">{employees.length}</span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300">
            <Users className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-[#111827]/90 border border-emerald-200/60 dark:border-emerald-900/40 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 block">Issued (Printed)</span>
            <span className="text-2xl font-bold text-emerald-700 dark:text-emerald-300 mt-0.5 block">
              {employees.filter((e) => e.cardStatus === 'PRINTED' || (e.cardStatus as string) === 'ISSUED').length}
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/80 border border-emerald-200/80 dark:border-emerald-800 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-[#111827]/90 border border-slate-200/80 dark:border-slate-800 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">Pending Kiosk Print</span>
            <span className="text-2xl font-bold text-slate-700 dark:text-slate-300 mt-0.5 block">
              {employees.filter((e) => !e.cardStatus || e.cardStatus === 'NOT_ISSUED' || (e.cardStatus as string) === 'PENDING').length}
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-900/60 flex items-center justify-center text-amber-600 dark:text-amber-400">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-[#111827]/90 border border-amber-200/60 dark:border-amber-900/40 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400 block">Reprint Requests</span>
            <span className="text-2xl font-bold text-amber-700 dark:text-amber-300 mt-0.5 block">
              {employees.filter((e) => e.cardStatus === 'REPRINT_REQUESTED').length}
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 flex items-center justify-center text-amber-600 dark:text-amber-400">
            <RotateCcw className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="p-4 rounded-xl bg-white dark:bg-[#111827]/90 border border-slate-200/80 dark:border-slate-800 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          {/* Search */}
          <div className="relative w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search by name or ID..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg pl-9 pr-4 py-1.5 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-red-500"
            />
          </div>

          {/* Branch Filter */}
          <select
            value={selectedBranch}
            onChange={(e) => setSelectedBranch(e.target.value)}
            className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-300 focus:outline-none focus:border-red-500 font-medium"
          >
            <option value="ALL">All Branches</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>

          {/* Department Filter */}
          <select
            value={selectedDept}
            onChange={(e) => setSelectedDept(e.target.value)}
            className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-300 focus:outline-none focus:border-red-500 font-medium"
          >
            <option value="ALL">All Departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>

          {/* Employment Status Filter */}
          <select
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value)}
            className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-300 focus:outline-none focus:border-red-500 font-medium"
          >
            <option value="ALL">All Employment</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
            <option value="SUSPENDED">Suspended</option>
          </select>

          {/* Card Status Filter */}
          <select
            value={selectedCardStatus}
            onChange={(e) => setSelectedCardStatus(e.target.value)}
            className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-300 focus:outline-none focus:border-red-500 font-semibold text-red-600 dark:text-red-400"
          >
            <option value="ALL">All Card Statuses</option>
            <option value="ISSUED">ISSUED (Printed at KIOSK)</option>
            <option value="PENDING">PENDING (Not Issued)</option>
            <option value="REPRINT_REQUESTED">REPRINT REQ</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleSelectFirst20}
            className="px-2.5 py-1 rounded-md bg-red-50 hover:bg-red-100 dark:bg-red-950/50 dark:hover:bg-red-900/50 text-red-700 dark:text-red-300 font-semibold text-xs border border-red-200 dark:border-red-900/60 transition flex items-center gap-1 shadow-2xs"
          >
            <span>
              {filteredEmployees.length <= 20
                ? `Select All (${filteredEmployees.length})`
                : 'Select 20'}
            </span>
          </button>
          {selectedEmpIds.size > 0 && (
            <button
              type="button"
              onClick={() => setSelectedEmpIds(new Set())}
              className="px-2 py-1 rounded-md text-xs text-slate-500 hover:text-red-600 transition"
            >
              Clear
            </button>
          )}
          <div className="text-xs text-slate-500 dark:text-slate-400 font-medium">
            Showing <span className="text-slate-900 dark:text-white font-bold">{filteredEmployees.length}</span> of {employees.length} employees
            {selectedEmpIds.size > 0 && (
              <span className="ml-2 text-red-600 dark:text-red-400 font-bold">
                ({selectedEmpIds.size} selected)
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Employees Table */}
      <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#111827]/90 overflow-hidden shadow-sm">
        <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
          <thead className="bg-slate-50 dark:bg-slate-900/80 border-b border-slate-200 dark:border-slate-800 uppercase tracking-wider text-[10px] text-slate-500 dark:text-slate-400">
            <tr>
              <th className="px-5 py-3 w-10">
                <input
                  type="checkbox"
                  checked={filteredEmployees.length > 0 && filteredEmployees.every((e) => selectedEmpIds.has(e.id))}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setSelectedEmpIds(new Set(filteredEmployees.map((e) => e.id)));
                    } else {
                      setSelectedEmpIds(new Set());
                    }
                  }}
                  className="rounded border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-red-600 focus:ring-0 cursor-pointer"
                />
              </th>
              <th className="px-5 py-3">Photo</th>
              <th className="px-5 py-3">Employee</th>
              <th className="px-5 py-3">Employee ID</th>
              <th className="px-5 py-3">Department</th>
              <th className="px-5 py-3">Job Title</th>
              <th className="px-5 py-3">Card Status</th>
              <th className="px-5 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/60">
            {isLoading ? (
              <tr>
                <td colSpan={8} className="text-center py-12 text-slate-500">
                  <div className="inline-flex items-center gap-2">
                    <div className="w-4 h-4 rounded-full border-2 border-slate-400 border-t-red-500 animate-spin" />
                    Loading employees from Supabase...
                  </div>
                </td>
              </tr>
            ) : filteredEmployees.length === 0 ? (
              <tr>
                <td colSpan={8} className="text-center py-12 text-slate-500">
                  <User className="w-8 h-8 mx-auto mb-2 text-slate-400 dark:text-slate-600" />
                  <div>No employee records found.</div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    Click <strong>&quot;Import&quot;</strong> or <strong>&quot;Add Employee&quot;</strong> above to get started.
                  </div>
                </td>
              </tr>
            ) : (
              filteredEmployees.map((emp) => {
                const isSuspended = emp.employmentStatus === 'SUSPENDED';
                const isInactive = emp.employmentStatus === 'INACTIVE';
                const isRowSelected = selectedEmpIds.has(emp.id);

                return (
                  <tr
                    key={emp.id}
                    className={`transition ${isRowSelected
                      ? 'bg-red-50/70 dark:bg-red-950/30 hover:bg-red-100/60 dark:hover:bg-red-950/40'
                      : isSuspended
                        ? 'bg-red-50/50 dark:bg-red-950/20 hover:bg-red-50 dark:hover:bg-red-950/30 border-l-4 border-l-red-500'
                        : isInactive
                          ? 'opacity-70 bg-slate-50/60 dark:bg-slate-900/40 hover:opacity-100 border-l-4 border-l-slate-400'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/30'
                      }`}
                  >
                    <td className="px-5 py-3">
                      <input
                        type="checkbox"
                        checked={isRowSelected}
                        onChange={() => {
                          setSelectedEmpIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(emp.id)) next.delete(emp.id);
                            else next.add(emp.id);
                            return next;
                          });
                        }}
                        className="rounded border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-red-600 focus:ring-0 cursor-pointer"
                      />
                    </td>
                    <td className="px-5 py-3">
                      {emp.photoUrl ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={emp.photoUrl}
                          alt={emp.fullName}
                          className="w-9 h-9 rounded-full object-cover border border-slate-200 dark:border-slate-700"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-red-100 dark:bg-red-950/60 border border-red-200 dark:border-red-800/60 flex items-center justify-center text-xs font-bold text-red-600 dark:text-red-400">
                          {emp.firstName?.[0] || 'E'}{emp.lastName?.[0] || 'M'}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-2">
                        <div className="font-semibold text-slate-900 dark:text-white">{emp.fullName}</div>
                        {isSuspended && (
                          <span className="px-2 py-0.5 rounded-full text-[9px] font-extrabold bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300 border border-red-300 dark:border-red-800 shrink-0 inline-flex items-center gap-1">
                            <AlertTriangle className="w-2.5 h-2.5 text-red-600 dark:text-red-400" />
                            SUSPENDED
                          </span>
                        )}
                        {isInactive && (
                          <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-400 border border-slate-300 dark:border-slate-700 shrink-0">
                            INACTIVE
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-500">{emp.email}</div>
                    </td>
                    <td className="px-5 py-3 font-mono text-slate-600 dark:text-slate-300">{emp.employeeNumber}</td>
                    <td className="px-5 py-3 text-slate-600 dark:text-slate-400">{emp.departmentName}</td>
                    <td className="px-5 py-3 text-slate-600 dark:text-slate-400">{emp.positionTitle}</td>
                    <td className="px-5 py-3">
                      {(() => {
                        const isIssued = emp.cardStatus === 'PRINTED' || (emp.cardStatus as string) === 'ISSUED';
                        const isReprint = emp.cardStatus === 'REPRINT_REQUESTED';
                        return (
                          <div className="inline-flex items-center gap-1 group relative">
                            <button
                              onClick={() => {
                                const nextStatus = isIssued ? 'REPRINT_REQUESTED' : isReprint ? 'NOT_ISSUED' : 'PRINTED';
                                handleQuickCardStatusUpdate(emp.id, nextStatus);
                              }}
                              title="Click to toggle status (Issued / Pending / Reprint)"
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold border transition cursor-pointer shadow-xs ${isIssued
                                ? 'bg-emerald-100 hover:bg-emerald-200 text-emerald-800 border-emerald-200 dark:bg-emerald-950/80 dark:hover:bg-emerald-900 dark:text-emerald-300 dark:border-emerald-800'
                                : isReprint
                                  ? 'bg-amber-100 hover:bg-amber-200 text-amber-800 border-amber-200 dark:bg-amber-950/80 dark:hover:bg-amber-900 dark:text-amber-300 dark:border-amber-800'
                                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 dark:border-slate-700'
                                }`}
                            >
                              {isIssued ? (
                                <>
                                  <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                                  ISSUED
                                </>
                              ) : isReprint ? (
                                <>
                                  <RotateCcw className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                                  REPRINT REQ
                                </>
                              ) : (
                                <>
                                  <Clock className="w-3 h-3 text-amber-500" />
                                  PENDING
                                </>
                              )}
                            </button>
                          </div>
                        );
                      })()}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {isPrintRestricted(emp) ? (
                          <button
                            type="button"
                            disabled
                            title={`Cross-branch card printing is restricted by admin policy. Employee belongs to ${emp.branchName || 'another branch'}.`}
                            className="p-1.5 text-slate-300 dark:text-slate-600 cursor-not-allowed rounded opacity-50"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                        ) : (
                          <button
                            onClick={() => handlePrintCard(emp)}
                            title={emp.cardStatus === 'REPRINT_REQUESTED' ? "Process Reprint Request (Prints & sets to ISSUED)" : "Print Badge (Sets status to ISSUED)"}
                            className="p-1.5 text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded transition"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          onClick={() => handleOpenPreview3dModal(emp)}
                          title={canUse3D ? 'View 3D ID Card Badge' : 'View 2D ID Card Preview'}
                          className="p-1.5 text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 rounded transition"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleOpenEditModal(emp)}
                          title="Edit Employee & Card Status"
                          className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition"
                        >
                          <Edit className="w-4 h-4" />
                        </button>
                        {(() => {
                          const targetTplId = getAssignedTemplateId(emp);
                          return (
                            <Link
                              href={`/hr/card-designs/${targetTplId}/designer?employeeNumber=${encodeURIComponent(emp.employeeNumber || emp.id)}`}
                              title={`Design / Edit Card in Designer for ${emp.fullName}`}
                              className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition"
                            >
                              <CreditCard className="w-4 h-4" />
                            </Link>
                          );
                        })()}
                        <button
                          onClick={() => handleDeleteEmployee(emp.id)}
                          title="Delete record"
                          className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Add Employee Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 shadow-2xl my-8 transition-colors duration-200">
            <div className="flex items-center justify-between mb-4 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Plus className="w-5 h-5 text-red-500" />
                  Add Corporate Employee
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Enter official employee details, government IDs, and signature images.
                </p>
              </div>
              <button onClick={() => setShowAddModal(false)} className="text-slate-400 hover:text-slate-700 dark:hover:text-white transition">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateEmployee} className="space-y-4 text-xs max-h-[75vh] overflow-y-auto pr-1">
              {/* Section 1: Basic Identity & Work */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3">
                <span className="text-[11px] font-bold text-red-600 dark:text-red-400 uppercase tracking-wider block">
                  1. Official Employee Identification
                </span>

                <div className="grid grid-cols-5 gap-2">
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">First Name *</label>
                    <input
                      type="text"
                      required
                      value={formData.firstName}
                      onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">Call / Nick Name</label>
                    <input
                      type="text"
                      placeholder="e.g. Wilbert"
                      value={formData.callName}
                      onChange={(e) => setFormData({ ...formData, callName: e.target.value })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white focus:outline-none focus:border-red-500 font-medium"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">Middle Name</label>
                    <input
                      type="text"
                      value={formData.middleName}
                      onChange={(e) => setFormData({ ...formData, middleName: e.target.value })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">Last Name *</label>
                    <input
                      type="text"
                      required
                      value={formData.lastName}
                      onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">Suffix</label>
                    <input
                      type="text"
                      placeholder="Jr / III"
                      value={formData.suffix}
                      onChange={(e) => setFormData({ ...formData, suffix: e.target.value })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">Employee ID *</label>
                    <input
                      type="text"
                      required
                      value={formData.employeeNumber}
                      onChange={(e) => setFormData({ ...formData, employeeNumber: e.target.value })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">Corporate Email *</label>
                    <input
                      type="email"
                      required
                      value={formData.email}
                      onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">Date Hired</label>
                    <input
                      type="date"
                      value={formData.dateHired}
                      onChange={(e) => setFormData({ ...formData, dateHired: e.target.value })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">Branch</label>
                    <select
                      value={formData.branchId}
                      onChange={(e) => setFormData({ ...formData, branchId: e.target.value })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                    >
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>{b.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">Department</label>
                    <select
                      value={formData.departmentId}
                      onChange={(e) => setFormData({ ...formData, departmentId: e.target.value })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                    >
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">Job Title</label>
                    <JobTitleCombobox
                      value={formData.positionTitle}
                      onChange={(val) => setFormData({ ...formData, positionTitle: val })}
                      positions={positions}
                      departmentId={formData.departmentId}
                      departments={departments}
                    />
                  </div>
                </div>
              </div>

              {/* Section 2: Address & Government IDs */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3">
                <span className="text-[11px] font-bold text-red-600 dark:text-red-400 uppercase tracking-wider block">
                  2. Residential Address & Government IDs (For ID Back side)
                </span>

                <div>
                  <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">Residential Address</label>
                  <input
                    type="text"
                    placeholder="123 Corporate Blvd, Suite 400, City, Country"
                    value={formData.address}
                    onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">SSS No.</label>
                    <input
                      type="text"
                      placeholder="01-2345678-9"
                      value={formData.sssNumber}
                      onChange={(e) => setFormData({ ...formData, sssNumber: e.target.value })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">TIN No.</label>
                    <input
                      type="text"
                      placeholder="123-456-789-000"
                      value={formData.tinNumber}
                      onChange={(e) => setFormData({ ...formData, tinNumber: e.target.value })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">In Case of Emergency (Contact Name)</label>
                    <input
                      type="text"
                      placeholder="Jane Doe (Spouse / Relative)"
                      value={formData.emergencyContactName}
                      onChange={(e) => setFormData({ ...formData, emergencyContactName: e.target.value })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">Emergency Phone</label>
                    <input
                      type="text"
                      placeholder="+1 (555) 999-0000"
                      value={formData.emergencyContactPhone}
                      onChange={(e) => setFormData({ ...formData, emergencyContactPhone: e.target.value })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                    />
                  </div>
                </div>
              </div>

              {/* Section 3: Photo & Signatures */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3">
                <span className="text-[11px] font-bold text-red-600 dark:text-red-400 uppercase tracking-wider block">
                  3. Employee Photo & Official Signatures
                </span>

                <PhotoPreviewCrop
                  photoUrl={formData.photoUrl}
                  onChange={(url) => setFormData({ ...formData, photoUrl: url })}
                />

                <div className="grid grid-cols-2 gap-3 pt-2">
                  <SignatureUpload
                    label="Employee Signature"
                    signatureUrl={formData.signatureUrl}
                    onChange={(url) => setFormData({ ...formData, signatureUrl: url })}
                  />
                  <SignatureUpload
                    label="HR Manager Signature"
                    signatureUrl={formData.hrSignatureUrl}
                    onChange={(url) => setFormData({ ...formData, hrSignatureUrl: url })}
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white font-semibold shadow-md shadow-red-600/30 transition"
                >
                  Save Employee
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Employee Modal */}
      {showEditModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 shadow-2xl my-8 transition-colors duration-200">
            <div className="flex items-center justify-between mb-4 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Edit className="w-5 h-5 text-red-500" />
                  Edit Employee Profile
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Update employee details, government numbers, and signatures.
                </p>
              </div>
              <button onClick={() => setShowEditModal(false)} className="text-slate-400 hover:text-slate-700 dark:hover:text-white transition">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleUpdateEmployee} className="space-y-4 text-xs max-h-[75vh] overflow-y-auto pr-1">
              {/* Section 1: Basic Identity & Status */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3">
                <span className="text-[11px] font-bold text-red-600 dark:text-red-400 uppercase tracking-wider block">
                  1. Identity & Card Status
                </span>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">Employment Status</label>
                    <select
                      value={editFormData.employmentStatus}
                      onChange={(e) => setEditFormData({ ...editFormData, employmentStatus: e.target.value as any })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                    >
                      <option value="ACTIVE">Active</option>
                      <option value="INACTIVE">Inactive</option>
                      <option value="SUSPENDED">Suspended</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">Card Status</label>
                    <select
                      value={editFormData.cardStatus}
                      onChange={(e) => setEditFormData({ ...editFormData, cardStatus: e.target.value as any })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white focus:outline-none focus:border-red-500 font-bold"
                    >
                      <option value="NOT_ISSUED">Pending / Not Issued</option>
                      <option value="PRINTED">Issued / Printed</option>
                      <option value="REPRINT_REQUESTED">Reprint Requested</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-5 gap-2">
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">First Name *</label>
                    <input
                      type="text"
                      required
                      value={editFormData.firstName}
                      onChange={(e) => setEditFormData({ ...editFormData, firstName: e.target.value })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">Call / Nick Name</label>
                    <input
                      type="text"
                      placeholder="e.g. Wilbert"
                      value={editFormData.callName}
                      onChange={(e) => setEditFormData({ ...editFormData, callName: e.target.value })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white focus:outline-none focus:border-red-500 font-medium"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">Middle Name</label>
                    <input
                      type="text"
                      value={editFormData.middleName}
                      onChange={(e) => setEditFormData({ ...editFormData, middleName: e.target.value })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">Last Name *</label>
                    <input
                      type="text"
                      required
                      value={editFormData.lastName}
                      onChange={(e) => setEditFormData({ ...editFormData, lastName: e.target.value })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">Suffix</label>
                    <input
                      type="text"
                      value={editFormData.suffix}
                      onChange={(e) => setEditFormData({ ...editFormData, suffix: e.target.value })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">Employee ID *</label>
                    <input
                      type="text"
                      required
                      value={editFormData.employeeNumber}
                      onChange={(e) => setEditFormData({ ...editFormData, employeeNumber: e.target.value })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">Corporate Email *</label>
                    <input
                      type="email"
                      required
                      value={editFormData.email}
                      onChange={(e) => setEditFormData({ ...editFormData, email: e.target.value })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">Date Hired</label>
                    <input
                      type="date"
                      value={editFormData.dateHired}
                      onChange={(e) => setEditFormData({ ...editFormData, dateHired: e.target.value })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">Branch</label>
                    <select
                      value={editFormData.branchId}
                      onChange={(e) => setEditFormData({ ...editFormData, branchId: e.target.value })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                    >
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>{b.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">Department</label>
                    <select
                      value={editFormData.departmentId}
                      onChange={(e) => setEditFormData({ ...editFormData, departmentId: e.target.value })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                    >
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">Job Title</label>
                    <JobTitleCombobox
                      value={editFormData.positionTitle}
                      onChange={(val) => setEditFormData({ ...editFormData, positionTitle: val })}
                      positions={positions}
                      departmentId={editFormData.departmentId}
                      departments={departments}
                    />
                  </div>
                </div>
              </div>

              {/* Section 2: Address & Government IDs */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3">
                <span className="text-[11px] font-bold text-red-600 dark:text-red-400 uppercase tracking-wider block">
                  2. Residential Address & Government IDs
                </span>

                <div>
                  <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">Residential Address</label>
                  <input
                    type="text"
                    value={editFormData.address}
                    onChange={(e) => setEditFormData({ ...editFormData, address: e.target.value })}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">SSS No.</label>
                    <input
                      type="text"
                      value={editFormData.sssNumber}
                      onChange={(e) => setEditFormData({ ...editFormData, sssNumber: e.target.value })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">TIN No.</label>
                    <input
                      type="text"
                      value={editFormData.tinNumber}
                      onChange={(e) => setEditFormData({ ...editFormData, tinNumber: e.target.value })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">In Case of Emergency (Contact Name)</label>
                    <input
                      type="text"
                      value={editFormData.emergencyContactName}
                      onChange={(e) => setEditFormData({ ...editFormData, emergencyContactName: e.target.value })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 mb-1 font-semibold">Emergency Phone</label>
                    <input
                      type="text"
                      value={editFormData.emergencyContactPhone}
                      onChange={(e) => setEditFormData({ ...editFormData, emergencyContactPhone: e.target.value })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                    />
                  </div>
                </div>
              </div>

              {/* Section 3: Photo & Signatures */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3">
                <span className="text-[11px] font-bold text-red-600 dark:text-red-400 uppercase tracking-wider block">
                  3. Photo & Signatures
                </span>

                <PhotoPreviewCrop
                  photoUrl={editFormData.photoUrl}
                  onChange={(url) => setEditFormData({ ...editFormData, photoUrl: url })}
                />

                <div className="grid grid-cols-2 gap-3 pt-2">
                  <SignatureUpload
                    label="Employee Signature"
                    signatureUrl={editFormData.signatureUrl}
                    onChange={(url) => setEditFormData({ ...editFormData, signatureUrl: url })}
                  />
                  <SignatureUpload
                    label="HR Manager Signature"
                    signatureUrl={editFormData.hrSignatureUrl}
                    onChange={(url) => setEditFormData({ ...editFormData, hrSignatureUrl: url })}
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowEditModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white font-semibold shadow-md shadow-red-600/30 transition"
                >
                  Update Employee
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Mass Import & Format Generator Modal */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 shadow-2xl my-8 transition-colors duration-200">
            <div className="flex items-center justify-between mb-4 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <FileSpreadsheet className="w-5 h-5 text-red-500" />
                  Import Employee Roster (CSV)
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Upload employee data in bulk using the standard CSV format.
                </p>
              </div>
              <button onClick={() => { setShowImportModal(false); setParsedPreview([]); setImportResult(null); }} className="text-slate-400 hover:text-slate-700 dark:hover:text-white transition">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              {/* Step 1: Download Format Template */}
              <div className="p-4 rounded-xl bg-red-50/60 dark:bg-gradient-to-r dark:from-red-950/30 dark:to-slate-900 border border-red-200 dark:border-red-800/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <FileDown className="w-4 h-4 text-red-500 dark:text-red-400" />
                    Step 1: Download Official CSV Template
                  </div>
                  <div className="text-slate-600 dark:text-slate-400 text-[11px] mt-0.5">
                    Pre-configured with exact column names and sample data rows.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={downloadCsvTemplate}
                  className="px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white font-semibold text-xs shadow-md shadow-red-600/30 flex items-center gap-1.5 shrink-0 transition"
                >
                  <Download className="w-3.5 h-3.5" />
                  Generate CSV Template
                </button>
              </div>

              {/* Format Guide Toggle */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3">
                <button
                  type="button"
                  onClick={() => setShowFormatGuide(!showFormatGuide)}
                  className="w-full flex items-center justify-between text-left font-semibold text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                >
                  <span className="flex items-center gap-1.5">
                    <HelpCircle className="w-4 h-4 text-slate-400" />
                    View Exact Column Headers & Format Guide
                  </span>
                  <span className="text-[11px] text-red-500 dark:text-red-400">{showFormatGuide ? 'Hide Guide ▲' : 'Show Guide ▼'}</span>
                </button>

                {showFormatGuide && (
                  <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 overflow-x-auto">
                    <table className="w-full text-left text-[11px] text-slate-700 dark:text-slate-300">
                      <thead className="bg-slate-100 dark:bg-slate-950 text-slate-500 dark:text-slate-400 uppercase text-[9px]">
                        <tr>
                          <th className="p-2">Column Header</th>
                          <th className="p-2">Requirement</th>
                          <th className="p-2">Example Value</th>
                          <th className="p-2">Description</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono">
                        <tr>
                          <td className="p-2 text-red-600 dark:text-red-400 font-bold">employeeNumber</td>
                          <td className="p-2 text-amber-600 dark:text-amber-400">Required</td>
                          <td className="p-2 text-slate-500 dark:text-slate-400">EMP-100001</td>
                          <td className="p-2 font-sans text-slate-500 dark:text-slate-400">Unique alphanumeric badge ID</td>
                        </tr>
                        <tr>
                          <td className="p-2 text-red-600 dark:text-red-400 font-bold">firstName</td>
                          <td className="p-2 text-amber-600 dark:text-amber-400">Required</td>
                          <td className="p-2 text-slate-500 dark:text-slate-400">John</td>
                          <td className="p-2 font-sans text-slate-500 dark:text-slate-400">Employee first name</td>
                        </tr>
                        <tr>
                          <td className="p-2 text-red-600 dark:text-red-400 font-bold">lastName</td>
                          <td className="p-2 text-amber-600 dark:text-amber-400">Required</td>
                          <td className="p-2 text-slate-500 dark:text-slate-400">Smith</td>
                          <td className="p-2 font-sans text-slate-500 dark:text-slate-400">Employee last name</td>
                        </tr>
                        <tr>
                          <td className="p-2 text-red-600 dark:text-red-400 font-bold">email</td>
                          <td className="p-2 text-amber-600 dark:text-amber-400">Required</td>
                          <td className="p-2 text-slate-500 dark:text-slate-400">john@magiccard.corp</td>
                          <td className="p-2 font-sans text-slate-500 dark:text-slate-400">Corporate work email</td>
                        </tr>
                        <tr>
                          <td className="p-2 text-slate-800 dark:text-white">departmentName</td>
                          <td className="p-2 text-slate-500 dark:text-slate-400">Optional</td>
                          <td className="p-2 text-slate-500 dark:text-slate-400">Engineering & Technology</td>
                          <td className="p-2 font-sans text-slate-500 dark:text-slate-400">Department / Division name</td>
                        </tr>
                        <tr>
                          <td className="p-2 text-slate-800 dark:text-white">branchName</td>
                          <td className="p-2 text-slate-500 dark:text-slate-400">Optional</td>
                          <td className="p-2 text-slate-500 dark:text-slate-400">Global Headquarters (NYC)</td>
                          <td className="p-2 font-sans text-slate-500 dark:text-slate-400">Branch office name</td>
                        </tr>
                        <tr>
                          <td className="p-2 text-slate-800 dark:text-white">positionTitle</td>
                          <td className="p-2 text-slate-500 dark:text-slate-400">Optional</td>
                          <td className="p-2 text-slate-500 dark:text-slate-400">Software Engineer</td>
                          <td className="p-2 font-sans text-slate-500 dark:text-slate-400">Official job title</td>
                        </tr>
                        <tr>
                          <td className="p-2 text-slate-800 dark:text-white">contactNumber</td>
                          <td className="p-2 text-slate-500 dark:text-slate-400">Optional</td>
                          <td className="p-2 text-slate-500 dark:text-slate-400">+1 (555) 123-4567</td>
                          <td className="p-2 font-sans text-slate-500 dark:text-slate-400">Phone contact</td>
                        </tr>
                        <tr>
                          <td className="p-2 text-slate-800 dark:text-white">dateHired</td>
                          <td className="p-2 text-slate-500 dark:text-slate-400">Optional</td>
                          <td className="p-2 text-slate-500 dark:text-slate-400">2024-01-15</td>
                          <td className="p-2 font-sans text-slate-500 dark:text-slate-400">Date hired (YYYY-MM-DD)</td>
                        </tr>
                        <tr>
                          <td className="p-2 text-slate-800 dark:text-white">photoUrl</td>
                          <td className="p-2 text-slate-500 dark:text-slate-400">Optional</td>
                          <td className="p-2 text-slate-500 dark:text-slate-400">https://...</td>
                          <td className="p-2 font-sans text-slate-500 dark:text-slate-400">Direct image URL for photo badge</td>
                        </tr>
                        <tr>
                          <td className="p-2 text-slate-800 dark:text-white">cardStatus</td>
                          <td className="p-2 text-slate-500 dark:text-slate-400">Optional</td>
                          <td className="p-2 text-slate-500 dark:text-slate-400">NOT_ISSUED</td>
                          <td className="p-2 font-sans text-slate-500 dark:text-slate-400">Card status (NOT_ISSUED, PRINTED, REPRINT_REQUESTED)</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Step 2: Upload CSV File */}
              <div>
                <div className="font-bold text-slate-900 dark:text-white mb-1.5">Step 2: Select Filled CSV File</div>
                <div className="p-6 border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-red-500/60 rounded-xl bg-slate-50 dark:bg-slate-900/60 text-center transition">
                  <Upload className="w-8 h-8 text-slate-400 mx-auto mb-2" />
                  <label className="cursor-pointer">
                    <span className="text-red-600 dark:text-red-400 hover:underline font-semibold">
                      Choose CSV file from computer
                    </span>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".csv"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </label>
                  <div className="text-slate-500 text-[11px] mt-1">Accepts standard .CSV files</div>
                </div>
              </div>

              {parseError && (
                <div className="p-3 rounded-lg bg-red-100 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 text-red-700 dark:text-red-200 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                  <span>{parseError}</span>
                </div>
              )}

              {/* Real-time Import Progress Bar */}
              {isImporting && importProgress && (
                <div className="p-4 rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/80 dark:bg-blue-950/40 space-y-2.5 shadow-sm">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-900 dark:text-white">
                    <span className="flex items-center gap-2">
                      <RefreshCw className="w-4 h-4 text-blue-600 animate-spin" />
                      Importing Records: {importProgress.current} / {importProgress.total}
                    </span>
                    <span className="font-mono text-xs font-bold text-blue-600 dark:text-blue-400">
                      {Math.round((importProgress.current / importProgress.total) * 100)}%
                    </span>
                  </div>

                  <div className="w-full h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      style={{ width: `${Math.round((importProgress.current / importProgress.total) * 100)}%` }}
                      className="h-full bg-red-600 rounded-full transition-all duration-200 ease-out"
                    />
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400 pt-0.5">
                    <div className="flex items-center gap-3">
                      <span className="flex items-center gap-1">
                        <Plus className="w-3 h-3 text-emerald-500" />
                        Created: <strong className="text-emerald-600 dark:text-emerald-400 font-mono">{importProgress.created}</strong>
                      </span>
                      <span className="flex items-center gap-1">
                        <RefreshCw className="w-3 h-3 text-blue-500" />
                        Updated: <strong className="text-blue-600 dark:text-blue-400 font-mono">{importProgress.updated}</strong>
                      </span>
                      {importProgress.failed > 0 && (
                        <span className="flex items-center gap-1 text-red-500 font-medium">
                          <AlertCircle className="w-3 h-3" />
                          Failed: <strong className="font-mono">{importProgress.failed}</strong>
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] text-slate-400">Syncing live with Supabase...</span>
                  </div>
                </div>
              )}

              {/* Parsed Preview Table with Existing vs New Record Indicators */}
              {parsedPreview.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-slate-800 dark:text-slate-200 font-bold flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                      Ready to Import: {parsedPreview.length} Record(s) Detected
                    </span>

                    <div className="flex items-center gap-2">
                      {parsedPreview.filter((p) => p.isExisting).length > 0 && (
                        <span className="px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-blue-100 text-blue-800 dark:bg-blue-950/80 dark:text-blue-300 border border-blue-200 dark:border-blue-800 flex items-center gap-1">
                          <RefreshCw className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                          {parsedPreview.filter((p) => p.isExisting).length} Existing (Will Update)
                        </span>
                      )}
                      {parsedPreview.filter((p) => !p.isExisting).length > 0 && (
                        <span className="px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 flex items-center gap-1">
                          <Plus className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                          {parsedPreview.filter((p) => !p.isExisting).length} New (Will Create)
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 shadow-inner">
                    <table className="w-full text-left text-[11px] text-slate-700 dark:text-slate-300">
                      <thead className="bg-slate-100 dark:bg-slate-900 sticky top-0 text-[10px] text-slate-500 dark:text-slate-400 uppercase tracking-wider z-10">
                        <tr>
                          <th className="p-2.5">Action / Status</th>
                          <th className="p-2.5">ID</th>
                          <th className="p-2.5">Name</th>
                          <th className="p-2.5">Email</th>
                          <th className="p-2.5">Department</th>
                          <th className="p-2.5">Position</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {parsedPreview.map((row, i) => (
                          <tr key={i} className="hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors">
                            <td className="p-2.5 whitespace-nowrap">
                              {row.isExisting ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                                  <RefreshCw className="w-2.5 h-2.5 text-blue-600 dark:text-blue-400" />
                                  Existing (Update)
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                  <Plus className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400" />
                                  New (Insert)
                                </span>
                              )}
                            </td>
                            <td className="p-2.5 font-mono font-semibold text-red-600 dark:text-red-400 whitespace-nowrap">{row.employeeNumber}</td>
                            <td className="p-2.5 font-semibold text-slate-900 dark:text-white whitespace-nowrap">{row.fullName}</td>
                            <td className="p-2.5 text-slate-500 dark:text-slate-400 truncate max-w-[150px]">{row.email || '—'}</td>
                            <td className="p-2.5 text-slate-500 dark:text-slate-400 whitespace-nowrap">{row.departmentName}</td>
                            <td className="p-2.5 text-slate-500 dark:text-slate-400 whitespace-nowrap">{row.positionTitle}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {importResult && !isImporting && (
                <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-emerald-900 dark:text-emerald-200 space-y-1.5 shadow-sm">
                  <div className="flex items-center gap-2 font-bold text-xs">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span>CSV Roster Import Completed Successfully!</span>
                  </div>
                  <div className="text-[11px] text-slate-700 dark:text-slate-300 pl-6 flex flex-wrap items-center gap-2">
                    <span>Total <strong>{importResult.total}</strong> records processed:</span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300 font-semibold font-mono text-[10px]">
                      <Plus className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400" />
                      {importResult.created} Created
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-blue-300 font-semibold font-mono text-[10px]">
                      <RefreshCw className="w-2.5 h-2.5 text-blue-600 dark:text-blue-400" />
                      {importResult.updated} Updated
                    </span>
                    {importResult.failed > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-100 text-red-800 dark:bg-red-900/60 dark:text-red-300 font-semibold font-mono text-[10px]">
                        <AlertCircle className="w-2.5 h-2.5 text-red-600 dark:text-red-400" />
                        {importResult.failed} Failed
                      </span>
                    )}
                  </div>
                </div>
              )}

              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={isImporting}
                  onClick={() => { setShowImportModal(false); setParsedPreview([]); setImportResult(null); }}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition disabled:opacity-50"
                >
                  Close
                </button>
                {parsedPreview.length > 0 && (
                  <button
                    type="button"
                    disabled={isImporting}
                    onClick={handleCommitParsedImport}
                    className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white font-semibold shadow-md shadow-red-600/30 flex items-center gap-1.5 transition disabled:opacity-50"
                  >
                    {isImporting ? (
                      <>
                        <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        Importing...
                      </>
                    ) : (
                      <>
                        <Check className="w-4 h-4" />
                        Commit Import ({parsedPreview.length} Records)
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2D / 3D ID Card Preview Modal (Rendered via Portal at document.body for true 100% full screen coverage) */}
      {mounted && show3dPreviewModal && previewEmployee && createPortal(
        <div className="fixed inset-0 z-[9999] bg-black/90 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-5xl bg-black border border-black rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[94vh] text-white">
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-900 bg-black">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-red-600/20 border border-red-500/30 flex items-center justify-center text-red-500">
                  <CreditCard className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-lg font-bold text-white leading-none">{previewEmployee.fullName}</h3>
                    <span className="font-mono text-xs text-red-400 font-semibold bg-red-500/10 px-2 py-0.5 rounded border border-red-500/20">
                      {previewEmployee.employeeNumber}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1">
                    {previewEmployee.departmentName} • {previewEmployee.branchName || 'Global Headquarters'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                {/* 2D / 3D View Switcher */}
                <div className="inline-flex items-center p-1 rounded-xl bg-zinc-950 border border-zinc-900">
                  <button
                    type="button"
                    onClick={() => setPreviewMode('2D')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                      !canUse3D || previewMode === '2D'
                        ? 'bg-red-600 text-white shadow-sm'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    2D
                  </button>
                  {canUse3D ? (
                    <button
                      type="button"
                      onClick={() => setPreviewMode('3D')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                        previewMode === '3D'
                          ? 'bg-red-600 text-white shadow-sm'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      3D
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled
                      title="3D Preview requires Pro or Pro Smart Edition"
                      className="px-3 py-1.5 rounded-lg text-xs font-bold text-slate-500 flex items-center gap-1 cursor-not-allowed opacity-70"
                    >
                      <LockKeyhole className="w-3 h-3 text-amber-500" />
                      3D
                    </button>
                  )}
                </div>

                <button
                  onClick={() => setShow3dPreviewModal(false)}
                  className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Stage Body */}
            <div className="p-4 bg-black flex flex-col items-center justify-center relative overflow-y-auto flex-1 min-h-[580px]">
              {canUse3D && previewMode === '3D' ? (
                <div className="w-full flex-1 flex">
                  <ThreeCardViewer
                    key={`${previewEmployee.id}-${previewTemplate?.id || 'tpl'}`}
                    template={previewTemplate}
                    employeeNumber={previewEmployee.employeeNumber}
                    employeeData={previewEmployee}
                    autoRotate={true}
                    className="h-[68vh] min-h-[560px] !border-black"
                  />
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 w-full max-w-5xl px-2 py-4 items-center justify-items-center">
                  <div className="flex flex-col items-center gap-3 w-full">
                    <span className="text-[11px] font-bold uppercase tracking-widest text-slate-400">Front Side</span>
                    <Card2DViewer
                      key={`${previewEmployee.id}-front-${previewTemplate?.id || 'tpl'}`}
                      template={previewTemplate}
                      side="front"
                      employeeNumber={previewEmployee.employeeNumber}
                      employeeData={previewEmployee}
                      baseUrl={qrVerificationBaseUrl}
                      className="w-full"
                    />
                  </div>
                  <div className="flex flex-col items-center gap-3 w-full">
                    <span className="text-[11px] font-bold uppercase tracking-widest text-slate-400">Back Side</span>
                    <Card2DViewer
                      key={`${previewEmployee.id}-back-${previewTemplate?.id || 'tpl'}`}
                      template={previewTemplate}
                      side="back"
                      employeeNumber={previewEmployee.employeeNumber}
                      employeeData={previewEmployee}
                      baseUrl={qrVerificationBaseUrl}
                      className="w-full"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Footer Summary */}
            <div className="px-6 py-4 border-t border-zinc-900 bg-black flex items-center justify-between text-xs">
              <div className="flex items-center gap-4 text-slate-400">
                <div>Job Title: <strong className="text-white">{previewEmployee.positionTitle || 'Staff'}</strong></div>
                <div>Card Status: <strong className="text-emerald-400">{previewEmployee.cardStatus === 'PRINTED' || (previewEmployee.cardStatus as string) === 'ISSUED' ? 'ISSUED' : 'PENDING'}</strong></div>
              </div>

              <div className="flex items-center gap-3">
                {isPrintRestricted(previewEmployee) ? (
                  <button
                    disabled
                    title={`Cross-branch printing is restricted by admin policy. Employee belongs to ${previewEmployee.branchName || 'another branch'}.`}
                    className="px-4 py-2 rounded-xl bg-slate-800 text-slate-400 font-semibold flex items-center gap-1.5 opacity-60 cursor-not-allowed border border-slate-700"
                  >
                    <LockKeyhole className="w-3.5 h-3.5 text-amber-500" />
                    Cross-Branch Printing Restricted
                  </button>
                ) : (
                  <button
                    onClick={() => {
                      handlePrintCard(previewEmployee);
                      setShow3dPreviewModal(false);
                    }}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center gap-1.5 transition shadow-md"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print / Reprint Badge
                  </button>
                )}
                <button
                  onClick={() => setShow3dPreviewModal(false)}
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white font-semibold shadow-md transition"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
      {/* Floating Action Dock for Selected Employees */}
      {selectedEmpIds.size > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 bg-[#0e1424]/95 text-white backdrop-blur-md border border-slate-700/80 rounded-2xl shadow-2xl px-6 py-3.5 flex items-center gap-4 animate-in fade-in slide-in-from-bottom-4 duration-200">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-red-600 flex items-center justify-center font-bold text-sm shadow-md shadow-red-600/30">
              {selectedEmpIds.size}
            </div>
            <div>
              <div className="text-xs font-bold leading-tight">
                {selectedEmpIds.size} Employee{selectedEmpIds.size === 1 ? '' : 's'} Selected
              </div>
              <div className="text-[10px] text-slate-400">
                Ready for Mass Print ID
              </div>
            </div>
          </div>

          <div className="h-6 w-px bg-slate-700/80 mx-1" />

          <Link
            href={`/hr/employees/mass-print?ids=${Array.from(selectedEmpIds).join(',')}`}
            className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold shadow-md shadow-red-600/30 flex items-center gap-1.5 transition"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Mass Print ID ({selectedEmpIds.size})</span>
          </Link>

          <button
            onClick={() => setSelectedEmpIds(new Set())}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg transition"
            title="Clear selection"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Real-time Admin Hardware Card Print Modal */}
      <AdminPrintModal
        isOpen={showAdminPrintModal}
        employee={printingEmployee}
        template={printModalTemplate}
        verificationBaseUrl={qrVerificationBaseUrl}
        onClose={() => {
          setShowAdminPrintModal(false);
          setPrintingEmployee(null);
        }}
        onPrintSuccess={(empId) => {
          handleAdminPrintSuccess(empId);
        }}
      />
    </div>
  );
}
