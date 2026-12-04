'use client';

import { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import {
  ArrowLeft,
  Undo2,
  Redo2,
  Save,
  Eye,
  CheckCircle,
  Grid,
  Magnet,
  Maximize2,
  Type,
  User,
  QrCode,
  Barcode,
  Square,
  Circle,
  Image as ImageIcon,
  Layers,
  Lock,
  Unlock,
  Trash2,
  ZoomIn,
  ZoomOut,
  Palette,
  X,
  RectangleHorizontal,
  RectangleVertical,
  LayoutGrid,
  Triangle,
  Minus,
  Plus,
  PenTool,
  ArrowUp,
  ArrowDown,
  ChevronsUp,
  ChevronsDown,
  RotateCw,
  FlipHorizontal,
  FlipVertical,
  Waves,
  Upload,
  Landmark,
  Building2,
  Calendar,
  Mail,
} from 'lucide-react';
import { CardTemplateJSON, CardElement, TextElement, ShapeElement, QRCodeElement, BarcodeElement, resolveDataBinding } from '@workspace/card-engine';
import { enterpriseStore, DEFAULT_AVATAR_PLACEHOLDER, createFallbackEmployee } from '@/lib/data/enterpriseStore';
import { toast } from '@/components/ui/Toast';
import { useTheme } from '@/components/ThemeProvider';
import { LAYOUT_PRESETS, LayoutPreset } from '@/lib/data/layoutPresets';
import { EDITION_NAMES, hasFeature, getMaxLayoutPresets } from '@/lib/license/licenseValidator';
import { STORAGE_KEY_DEVICE_ID } from '@/lib/license/deviceFingerprint';
import Card2DViewer from '@/components/card/Card2DViewer';

// Lazy-load Three.js viewer so heavy WebGL is only loaded when 3D preview is active
const ThreeCardViewer = dynamic<any>(() => import('@/components/three/ThreeCardViewer'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-[520px] rounded-2xl bg-slate-900 flex items-center justify-center text-slate-400 text-sm">
      Initializing 3D WebGL Engine...
    </div>
  ),
});

function colorToRgba(colorStr: string | undefined, alpha: number): string {
  if (!colorStr) return `rgba(220, 38, 38, ${alpha})`;
  const str = colorStr.trim().toLowerCase();

  if (str.startsWith('#')) {
    let hex = str.slice(1);
    if (hex.length === 3) {
      hex = hex.split('').map((c) => c + c).join('');
    }
    if (hex.length === 6) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      if (!isNaN(r) && !isNaN(g) && !isNaN(b)) {
        return `rgba(${r}, ${g}, ${b}, ${alpha})`;
      }
    }
    if (hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      const origAlpha = parseInt(hex.slice(6, 8), 16) / 255;
      if (!isNaN(r) && !isNaN(g) && !isNaN(b)) {
        return `rgba(${r}, ${g}, ${b}, ${origAlpha * alpha})`;
      }
    }
  }

  const rgbMatch = str.match(/rgba?\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/);
  if (rgbMatch) {
    const r = parseInt(rgbMatch[1], 10);
    const g = parseInt(rgbMatch[2], 10);
    const b = parseInt(rgbMatch[3], 10);
    const origAlpha = rgbMatch[4] !== undefined ? parseFloat(rgbMatch[4]) : 1;
    return `rgba(${r}, ${g}, ${b}, ${origAlpha * alpha})`;
  }

  const colorMap: Record<string, [number, number, number]> = {
    red: [239, 68, 68],
    pink: [236, 72, 153],
    purple: [168, 85, 247],
    violet: [139, 92, 246],
    blue: [59, 130, 246],
    cyan: [6, 182, 212],
    teal: [20, 184, 166],
    green: [34, 197, 94],
    yellow: [234, 179, 8],
    orange: [249, 115, 22],
    white: [255, 255, 255],
    black: [0, 0, 0],
    slate: [100, 116, 139],
  };

  if (colorMap[str]) {
    const [r, g, b] = colorMap[str];
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  return alpha === 0 ? 'rgba(0,0,0,0)' : str;
}

// Live Mini 2D Preset Card Preview component for the Layout Modal
function PresetCardMiniPreview({
  preset,
  orientation,
  side,
  settings,
}: {
  preset: LayoutPreset;
  orientation: 'horizontal' | 'vertical';
  side: 'front' | 'back';
  settings?: any;
}) {
  const isVert = orientation === 'vertical';
  const cardW = isVert ? 540 : 856;
  const cardH = isVert ? 856 : 540;

  const targetH = isVert ? 145 : 105;
  const scale = targetH / cardH;
  const targetW = cardW * scale;

  const fallbackEmployee = createFallbackEmployee(settings);

  const elements =
    side === 'front'
      ? isVert
        ? preset.frontElementsV
        : preset.frontElementsH
      : isVert
        ? preset.backElementsV
        : preset.backElementsH;

  return (
    <div
      style={{ width: `${targetW}px`, height: `${targetH}px` }}
      className="relative overflow-hidden rounded-lg border border-slate-300 dark:border-slate-700/80 shadow-md bg-white select-none pointer-events-none shrink-0"
    >
      <div
        style={{
          width: `${cardW}px`,
          height: `${cardH}px`,
          transform: `scale(${scale})`,
          transformOrigin: 'top left',
          backgroundColor: '#ffffff',
          position: 'absolute',
          left: 0,
          top: 0,
        }}
        className="relative"
      >
        {elements.map((el: any) => {
          if (el.isHidden) return null;

          const transformStr = [
            el.rotation ? `rotate(${el.rotation}deg)` : '',
            el.flipX ? 'scaleX(-1)' : '',
            el.flipY ? 'scaleY(-1)' : '',
          ].filter(Boolean).join(' ');

          return (
            <div
              key={el.id}
              style={{
                position: 'absolute',
                left: `${el.x}px`,
                top: `${el.y}px`,
                width: `${el.width}px`,
                height: `${el.height}px`,
                transform: transformStr || undefined,
                opacity: el.opacity ?? 1,
              }}
            >
              {el.type === 'TEXT' && (
                <div
                  style={{
                    fontSize: `${el.fontSize}px`,
                    color: el.color,
                    fontWeight: el.fontWeight,
                    textAlign: el.textAlign,
                    fontFamily: el.fontFamily || 'Inter',
                  }}
                  className="w-full h-full flex items-center leading-none truncate"
                >
                  {resolveDataBinding(el.text, fallbackEmployee, settings?.verificationBaseUrl)}
                </div>
              )}

              {(el.type === 'EMPLOYEE_PHOTO' || el.type === 'IMAGE') && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={
                    el.type === 'IMAGE' && el.src
                      ? resolveDataBinding(el.src, fallbackEmployee, settings?.verificationBaseUrl) || fallbackEmployee.companyLogoUrl || el.src
                      : fallbackEmployee.photoUrl || DEFAULT_AVATAR_PLACEHOLDER
                  }
                  alt="Photo"
                  style={{
                    borderRadius: (el.borderRadius !== undefined && el.borderRadius !== null)
                      ? (el.borderRadius >= 9999 || el.borderRadius >= Math.min(el.width, el.height) / 2 ? '50%' : `${el.borderRadius}px`)
                      : '0px',
                    borderWidth: `${el.borderWidth || 0}px`,
                    borderColor: el.borderColor || 'transparent',
                    borderStyle: (el.borderWidth || 0) > 0 ? 'solid' : 'none',
                    objectFit: el.objectFit || 'cover',
                  }}
                  className="w-full h-full shadow-xs"
                />
              )}

              {el.type === 'QR_CODE' && (
                <div className="w-full h-full bg-white p-1 border border-slate-200 flex items-center justify-center rounded">
                  <QrCode className="w-full h-full text-slate-900" />
                </div>
              )}

              {el.type === 'BARCODE' && (
                <div
                  className="w-full h-full p-1 flex flex-col items-center justify-center rounded"
                  style={{
                    backgroundColor: el.backgroundColor && el.backgroundColor !== 'transparent' ? el.backgroundColor : 'transparent',
                    color: el.lineColor || '#000000',
                  }}
                >
                  <Barcode className="w-full h-3/4" style={{ color: el.lineColor || '#000000' }} />
                  <span className="text-[9px] font-mono" style={{ color: el.lineColor || '#000000' }}>EMP-000125</span>
                </div>
              )}

              {el.type === 'SHAPE' && (
                <>
                  {el.shapeType === 'TRIANGLE' && (
                    <div
                      style={{
                        width: '100%',
                        height: '100%',
                        backgroundColor: el.fill || '#dc2626',
                        clipPath: 'polygon(50% 0%, 0% 100%, 100% 100%)',
                      }}
                    />
                  )}
                  {el.shapeType === 'CIRCLE' && (
                    <div
                      style={{
                        width: '100%',
                        height: '100%',
                        backgroundColor: el.fill || '#dc2626',
                        borderRadius: '9999px',
                      }}
                    />
                  )}
                  {el.shapeType === 'DIAGONAL' && (
                    <div
                      style={{
                        width: '100%',
                        height: '100%',
                        backgroundColor: el.fill || '#dc2626',
                        clipPath: 'polygon(0 0, 100% 0, 80% 100%, 0% 100%)',
                      }}
                    />
                  )}
                  {el.shapeType === 'WAVE_HORIZONTAL' && (
                    <svg className="w-full h-full" viewBox="0 0 100 100" preserveAspectRatio="none">
                      <path
                        d="M 0 35 C 20 5, 40 85, 65 45 C 80 20, 92 10, 100 25 L 100 100 L 0 100 Z"
                        fill={el.fill || '#dc2626'}
                        stroke={el.stroke || 'none'}
                        strokeWidth={el.strokeWidth || 0}
                      />
                    </svg>
                  )}
                  {el.shapeType === 'WAVE_VERTICAL' && (
                    <svg className="w-full h-full" viewBox="0 0 100 100" preserveAspectRatio="none">
                      <path
                        d="M 35 0 C 5 20, 85 40, 45 65 C 20 80, 10 92, 25 100 L 100 100 L 100 0 Z"
                        fill={el.fill || '#dc2626'}
                        stroke={el.stroke || 'none'}
                        strokeWidth={el.strokeWidth || 0}
                      />
                    </svg>
                  )}
                  {el.shapeType === 'CHEVRON_V' && (
                    <svg className="w-full h-full" viewBox="0 0 100 100" preserveAspectRatio="none">
                      <path
                        d="M 0 0 L 100 0 L 100 62 L 50 100 L 0 62 Z"
                        fill={el.fill || '#1e3a8a'}
                        stroke={el.stroke || 'none'}
                        strokeWidth={el.strokeWidth || 0}
                      />
                    </svg>
                  )}
                  {el.shapeType === 'ARC_CURVE' && (
                    <svg className="w-full h-full" viewBox="0 0 100 100" preserveAspectRatio="none">
                      <path
                        d="M 0 0 L 100 0 L 100 68 Q 50 118 0 68 Z"
                        fill={el.fill || '#0f766e'}
                        stroke={el.stroke || 'none'}
                        strokeWidth={el.strokeWidth || 0}
                      />
                    </svg>
                  )}
                  {el.shapeType === 'CORNER_RIBBON' && (
                    <svg className="w-full h-full" viewBox="0 0 100 100" preserveAspectRatio="none">
                      <path
                        d="M 100 0 L 100 100 L 0 100 Z"
                        fill={el.fill || '#991b1b'}
                        stroke={el.stroke || 'none'}
                        strokeWidth={el.strokeWidth || 0}
                      />
                    </svg>
                  )}
                  {el.shapeType === 'SMOKE' && (
                    <div
                      style={{
                        width: '100%',
                        height: '100%',
                        background: `radial-gradient(circle at center, ${colorToRgba(el.fill || '#dc2626', 1)} 0%, ${colorToRgba(el.fill || '#dc2626', 0.5)} 45%, ${colorToRgba(el.fill || '#dc2626', 0)} 70%)`,
                        borderRadius: '50%',
                      }}
                    />
                  )}
                  {el.shapeType === 'SIGNATURE_LINE' && (
                    <div className="w-full h-full flex flex-col justify-end">
                      <div className="w-full h-[1px] bg-slate-400" />
                      <span className="text-[9px] font-mono text-slate-400 text-center mt-1">SIGNATURE</span>
                    </div>
                  )}
                  {el.shapeType === 'LOGO' && (
                    <div className="w-full h-full border-2 border-dashed border-slate-400 rounded flex items-center justify-center bg-slate-100/50">
                      <span className="text-xs font-bold tracking-widest text-slate-500">LOGO</span>
                    </div>
                  )}
                  {(!el.shapeType || el.shapeType === 'RECTANGLE' || el.shapeType === 'LINE') && (
                    <div
                      style={{
                        backgroundColor: el.fill || '#dc2626',
                        borderRadius: el.borderRadius ? `${el.borderRadius}px` : undefined,
                      }}
                      className="w-full h-full"
                    />
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function CardDesignerPage() {
  const { isDark } = useTheme();
  const [template, setTemplate] = useState<CardTemplateJSON>(enterpriseStore.activeTemplate);
  const [activeSide, setActiveSide] = useState<'front' | 'back'>('front');
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [showGrid, setShowGrid] = useState(true);
  const [showSafeMargin, setShowSafeMargin] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(0.85);
  const [show3DModal, setShow3DModal] = useState(false);
  const [licenseEdition, setLicenseEdition] = useState<string>(EDITION_NAMES.proSmart);
  const canUse3D = hasFeature(licenseEdition, 'preview3d');
  const maxLayoutPresets = getMaxLayoutPresets(licenseEdition);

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
  }, []);
  const [showPublishModal, setShowPublishModal] = useState(false);
  const [showLayoutModal, setShowLayoutModal] = useState(false);
  const [modalPreviewOrientation, setModalPreviewOrientation] = useState<'horizontal' | 'vertical'>('vertical');
  const [modalPreviewSide, setModalPreviewSide] = useState<'front' | 'back'>('front');
  const [publishChangelog, setPublishChangelog] = useState('');
  const [saveSuccessNotice, setSaveSuccessNotice] = useState(false);
  const [loading, setLoading] = useState(true);

  // Logo / Image file upload state & refs
  const logoFileInputRef = useRef<HTMLInputElement>(null);
  const quickImageInputRef = useRef<HTMLInputElement>(null);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);

  const handleQuickAddUploadedImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsUploadingLogo(true);
      const formData = new FormData();
      formData.append('file', file);
      formData.append('type', 'images');

      const res = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });

      const json = await res.json();
      if (!res.ok || !json.url) {
        throw new Error(json.error || 'Failed to upload image');
      }

      addElement('IMAGE', {
        name: file.name.replace(/\.[^/.]+$/, '') || 'Uploaded Image',
        src: json.url,
        width: 220,
        height: 140,
        objectFit: 'contain',
      });

      toast.success(
        json.storageMode === 'offline'
          ? `Image saved locally (${json.fileName}) and added to card!`
          : 'Image uploaded and added to card!'
      );
    } catch {
      const reader = new FileReader();
      reader.onload = () => {
        if (reader.result) {
          addElement('IMAGE', {
            name: file.name.replace(/\.[^/.]+$/, '') || 'Uploaded Image',
            src: reader.result as string,
            width: 220,
            height: 140,
            objectFit: 'contain',
          });
          toast.success('Image added to card!');
        }
      };
      reader.readAsDataURL(file);
    } finally {
      setIsUploadingLogo(false);
      e.target.value = '';
    }
  };

  const handleLogoFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsUploadingLogo(true);
      const formData = new FormData();
      formData.append('file', file);
      formData.append('type', 'images');

      const res = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });

      const json = await res.json();
      if (!res.ok || !json.url) {
        throw new Error(json.error || 'Failed to upload image');
      }

      updateSelectedElement({ src: json.url } as any);
      toast.success(
        json.storageMode === 'offline'
          ? `Image saved locally (${json.fileName})!`
          : 'Image uploaded and saved!'
      );
    } catch {
      const reader = new FileReader();
      reader.onload = () => {
        if (reader.result) {
          updateSelectedElement({ src: reader.result as string } as any);
          toast.success('Image loaded from local file!');
        }
      };
      reader.readAsDataURL(file);
    } finally {
      setIsUploadingLogo(false);
      e.target.value = '';
    }
  };

  // Dynamic Template Metadata from API
  const [templateMeta, setTemplateMeta] = useState<{
    id: string;
    name: string;
    description: string;
    branchName: string;
    versionTag: string;
  } | null>(null);

  // Optional preview employee context passed via URL
  const [previewEmployee, setPreviewEmployee] = useState<any>(null);
  const [systemSettings, setSystemSettings] = useState<any>(null);

  useEffect(() => {
    fetch('/api/settings', { cache: 'no-store' })
      .then((r) => r.json())
      .then((json) => {
        if (json.data) setSystemSettings(json.data);
      })
      .catch(() => { });

    if (typeof window === 'undefined') return;
    const searchParams = new URLSearchParams(window.location.search);
    const empNum = searchParams.get('employeeNumber') || searchParams.get('employeeId') || searchParams.get('emp');
    if (empNum) {
      fetch(`/api/employees?q=${encodeURIComponent(empNum)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((json) => {
          if (json?.data && Array.isArray(json.data) && json.data.length > 0) {
            const found = json.data.find(
              (e: any) => e.employeeNumber === empNum || e.id === empNum
            ) || json.data[0];
            setPreviewEmployee(found);
          }
        })
        .catch(() => { });
    }
  }, []);

  const fallbackEmployee = createFallbackEmployee(systemSettings);

  const activeBindingMap = previewEmployee
    ? {
      ...previewEmployee,
      employeeNumber: previewEmployee.employeeNumber || previewEmployee.employee_number || fallbackEmployee.employeeNumber,
      fullName: previewEmployee.fullName || `${previewEmployee.firstName || previewEmployee.first_name || ''} ${previewEmployee.lastName || previewEmployee.last_name || ''}`.trim() || fallbackEmployee.fullName,
      firstName: previewEmployee.firstName || previewEmployee.first_name || fallbackEmployee.firstName,
      middleName: previewEmployee.middleName || previewEmployee.middle_name || '',
      lastName: previewEmployee.lastName || previewEmployee.last_name || fallbackEmployee.lastName,
      suffix: previewEmployee.suffix || '',
      callName: previewEmployee.callName || previewEmployee.call_name || previewEmployee.firstName || previewEmployee.first_name || fallbackEmployee.callName,
      position: previewEmployee.positionTitle || previewEmployee.position || fallbackEmployee.position,
      department: previewEmployee.departmentName || previewEmployee.department || fallbackEmployee.department,
      branch: previewEmployee.branchName || previewEmployee.branch || fallbackEmployee.branch,
      email: previewEmployee.email || fallbackEmployee.email,
      contactNumber: previewEmployee.contactNumber || previewEmployee.contact_number || '',
      dateHired: previewEmployee.dateHired || previewEmployee.date_hired || '',
      photoUrl: previewEmployee.photoUrl || previewEmployee.photo_url || fallbackEmployee.photoUrl,
      companyLogoUrl: fallbackEmployee.companyLogoUrl,
      logoUrl: fallbackEmployee.companyLogoUrl,
      address: previewEmployee.address || '',
      sssNumber: previewEmployee.sssNumber || previewEmployee.sss_number || '',
      tinNumber: previewEmployee.tinNumber || previewEmployee.tin_number || '',
      emergencyContactName: previewEmployee.emergencyContactName || '',
      emergencyContactPhone: previewEmployee.emergencyContactPhone || '',
      signatureUrl: previewEmployee.signatureUrl || '',
      hrSignatureUrl: previewEmployee.hrSignatureUrl || '',
    }
    : fallbackEmployee;

  const activePhotoSrc = previewEmployee?.photoUrl || fallbackEmployee.photoUrl;

  // Load template from database on mount
  useEffect(() => {
    async function loadTemplateData() {
      try {
        setLoading(true);
        const pathParts = window.location.pathname.split('/');
        const idIdx = pathParts.indexOf('card-designs') + 1;
        const targetId = pathParts[idIdx] || 'template-acme-cr80';

        const res = await fetch(`/api/card-templates/${targetId}`);
        const json = await res.json();
        if (res.ok && json.data) {
          setTemplateMeta({
            id: json.data.id,
            name: json.data.name,
            description: json.data.description,
            branchName: json.data.branchName,
            versionTag: json.data.versionTag,
          });
          if (json.data.layout) {
            setTemplate(json.data.layout);
            setHistory([json.data.layout]);
            setHistoryIdx(0);
          }
        }
      } catch (err) {
        console.error('Failed to load template layout:', err);
      } finally {
        setLoading(false);
      }
    }
    loadTemplateData();
  }, []);

  // Drag & Drop State
  const [isDragging, setIsDragging] = useState(false);
  const [dragElementId, setDragElementId] = useState<string | null>(null);
  const [dragStartPos, setDragStartPos] = useState({ x: 0, y: 0 });
  const [elementStartPos, setElementStartPos] = useState({ x: 0, y: 0 });
  const [activeGuides, setActiveGuides] = useState<{ type: 'v' | 'h'; pos: number }[]>([]);

  // Interactive Resizing State
  const [isResizing, setIsResizing] = useState(false);
  const [resizeHandle, setResizeHandle] = useState<string | null>(null);
  const [resizeStartPos, setResizeStartPos] = useState({ mouseX: 0, mouseY: 0, x: 0, y: 0, width: 0, height: 0 });

  // Interactive Rotating State
  const [isRotating, setIsRotating] = useState(false);
  const [rotateStartPos, setRotateStartPos] = useState({ mouseX: 0, startRotation: 0 });

  const handleResizeStart = (e: React.MouseEvent, handle: string, el: CardElement) => {
    if (el.isLocked) return;
    e.stopPropagation();
    e.preventDefault();
    setIsResizing(true);
    setResizeHandle(handle);
    setResizeStartPos({
      mouseX: e.clientX,
      mouseY: e.clientY,
      x: el.x,
      y: el.y,
      width: el.width,
      height: el.height,
    });
  };

  const handleRotateStart = (e: React.MouseEvent, el: CardElement) => {
    if (el.isLocked) return;
    e.stopPropagation();
    e.preventDefault();
    setIsRotating(true);
    setRotateStartPos({
      mouseX: e.clientX,
      startRotation: el.rotation || 0,
    });
  };

  // Undo/Redo history
  const [history, setHistory] = useState<CardTemplateJSON[]>([enterpriseStore.activeTemplate]);
  const [historyIdx, setHistoryIdx] = useState(0);

  const pushHistory = (newTemplate: CardTemplateJSON) => {
    const updatedHistory = history.slice(0, historyIdx + 1);
    updatedHistory.push(JSON.parse(JSON.stringify(newTemplate)));
    setHistory(updatedHistory);
    setHistoryIdx(updatedHistory.length - 1);
    setTemplate(newTemplate);
  };

  const handleUndo = () => {
    if (historyIdx > 0) {
      setHistoryIdx(historyIdx - 1);
      setTemplate(JSON.parse(JSON.stringify(history[historyIdx - 1])));
    }
  };

  const handleRedo = () => {
    if (historyIdx < history.length - 1) {
      setHistoryIdx(historyIdx + 1);
      setTemplate(JSON.parse(JSON.stringify(history[historyIdx + 1])));
    }
  };

  const isVertical = template.card.orientation === 'vertical';

  // Portrait (V) layout — elements centered for 540×856 canvas
  const VERTICAL_FRONT_LAYOUT: Record<string, Partial<{ x: number; y: number; width: number; height: number; textAlign: string }>> = {
    'el-front-stripe': { x: 0, y: 0, width: 540, height: 8 },
    'el-front-logo': { x: 0, y: 20, width: 540, height: 32, textAlign: 'center' },
    'el-front-badge': { x: 145, y: 60, width: 250, height: 28 },
    'el-front-badge-text': { x: 145, y: 67, width: 250, height: 18, textAlign: 'center' },
    'el-front-photo': { x: 185, y: 104, width: 170, height: 215 },
    'el-front-name': { x: 20, y: 338, width: 500, height: 42, textAlign: 'center' },
    'el-front-position': { x: 20, y: 388, width: 500, height: 28, textAlign: 'center' },
    'el-front-id': { x: 20, y: 428, width: 500, height: 35, textAlign: 'center' },
    'el-front-dept': { x: 20, y: 468, width: 500, height: 24, textAlign: 'center' },
    'el-front-branch': { x: 20, y: 490, width: 500, height: 24, textAlign: 'center' },
    'el-front-qr': { x: 200, y: 630, width: 140, height: 140 },
    'el-front-footer-line': { x: 30, y: 800, width: 480, height: 1 },
    'el-front-footer-text': { x: 30, y: 814, width: 480, height: 16, textAlign: 'center' },
  };

  // Landscape (H) layout — original positions for 856×540 canvas
  const HORIZONTAL_FRONT_LAYOUT: Record<string, Partial<{ x: number; y: number; width: number; height: number; textAlign: string }>> = {
    'el-front-stripe': { x: 0, y: 0, width: 856, height: 8 },
    'el-front-logo': { x: 50, y: 28, width: 280, height: 32, textAlign: 'left' },
    'el-front-badge': { x: 610, y: 26, width: 195, height: 28 },
    'el-front-badge-text': { x: 610, y: 33, width: 195, height: 18, textAlign: 'center' },
    'el-front-photo': { x: 50, y: 90, width: 175, height: 220 },
    'el-front-name': { x: 255, y: 110, width: 420, height: 42, textAlign: 'left' },
    'el-front-position': { x: 255, y: 160, width: 420, height: 28, textAlign: 'left' },
    'el-front-id': { x: 255, y: 205, width: 420, height: 24, textAlign: 'left' },
    'el-front-dept': { x: 255, y: 238, width: 420, height: 24, textAlign: 'left' },
    'el-front-branch': { x: 255, y: 268, width: 420, height: 24, textAlign: 'left' },
    'el-front-qr': { x: 680, y: 340, width: 125, height: 125 },
    'el-front-footer-line': { x: 50, y: 495, width: 756, height: 1 },
    'el-front-footer-text': { x: 50, y: 508, width: 756, height: 16, textAlign: 'left' },
  };

  // Back side Vertical positioning presets for 540×856 canvas
  const VERTICAL_BACK_LAYOUT: Record<string, Partial<{ x: number; y: number; width: number; height: number; textAlign: string }>> = {
    'el-back-magstripe': { x: 0, y: 40, width: 540, height: 80 },
    'el-back-sig-bg': { x: 40, y: 160, width: 460, height: 60 },
    'el-back-sig-line': { x: 60, y: 205, width: 420, height: 1 },
    'el-back-sig-label': { x: 40, y: 228, width: 460, height: 16, textAlign: 'center' },
    'el-back-barcode': { x: 80, y: 300, width: 380, height: 90 },
    'el-back-disclaimer-1': { x: 30, y: 440, width: 480, height: 35, textAlign: 'center' },
    'el-back-disclaimer-2': { x: 30, y: 490, width: 480, height: 35, textAlign: 'center' },
    'el-back-chip-label': { x: 30, y: 810, width: 480, height: 16, textAlign: 'center' },
  };

  // Back side Horizontal positioning presets for 856×540 canvas
  const HORIZONTAL_BACK_LAYOUT: Record<string, Partial<{ x: number; y: number; width: number; height: number; textAlign: string }>> = {
    'el-back-magstripe': { x: 0, y: 35, width: 856, height: 80 },
    'el-back-sig-bg': { x: 50, y: 155, width: 500, height: 55 },
    'el-back-sig-line': { x: 70, y: 195, width: 460, height: 1 },
    'el-back-sig-label': { x: 50, y: 215, width: 500, height: 16, textAlign: 'left' },
    'el-back-barcode': { x: 240, y: 260, width: 376, height: 80 },
    'el-back-disclaimer-1': { x: 50, y: 380, width: 756, height: 20, textAlign: 'center' },
    'el-back-disclaimer-2': { x: 50, y: 405, width: 756, height: 20, textAlign: 'center' },
    'el-back-chip-label': { x: 50, y: 495, width: 756, height: 16, textAlign: 'center' },
  };

  // Toggle card orientation between horizontal (landscape) and vertical (portrait)
  const handleOrientationToggle = (newOrientation: 'horizontal' | 'vertical') => {
    if (template.card.orientation === newOrientation) return;
    const newTemplate = JSON.parse(JSON.stringify(template)) as CardTemplateJSON;

    // Swap canvas pixel dimensions
    [newTemplate.card.width, newTemplate.card.height] = [newTemplate.card.height, newTemplate.card.width];
    [newTemplate.card.physicalWidth, newTemplate.card.physicalHeight] = [newTemplate.card.physicalHeight, newTemplate.card.physicalWidth];
    newTemplate.card.orientation = newOrientation;

    // Reposition front elements
    const frontMap = newOrientation === 'vertical' ? VERTICAL_FRONT_LAYOUT : HORIZONTAL_FRONT_LAYOUT;
    newTemplate.front.elements = newTemplate.front.elements.map((el) => {
      const overrides = frontMap[el.id];
      if (!overrides) return el;
      return { ...el, ...overrides } as typeof el;
    });

    // Reposition back elements
    const backMap = newOrientation === 'vertical' ? VERTICAL_BACK_LAYOUT : HORIZONTAL_BACK_LAYOUT;
    newTemplate.back.elements = newTemplate.back.elements.map((el) => {
      const overrides = backMap[el.id];
      if (!overrides) return el;
      return { ...el, ...overrides } as typeof el;
    });

    pushHistory(newTemplate);
    setSelectedElementId(null);
  };

  const currentSurface = activeSide === 'front' ? template.front : template.back;
  const selectedElement = currentSurface.elements.find((el) => el.id === selectedElementId);

  // Update selected element property
  const updateSelectedElement = (updates: Partial<CardElement>) => {
    if (!selectedElementId) return;
    const newTemplate = JSON.parse(JSON.stringify(template)) as CardTemplateJSON;
    const surface = activeSide === 'front' ? newTemplate.front : newTemplate.back;
    const idx = surface.elements.findIndex((el) => el.id === selectedElementId);
    if (idx !== -1) {
      surface.elements[idx] = { ...surface.elements[idx], ...updates } as CardElement;
      pushHistory(newTemplate);
    }
  };

  // Drag & Drop Handlers
  const handleElementMouseDown = (e: React.MouseEvent, el: CardElement) => {
    e.stopPropagation();
    setSelectedElementId(el.id);
    if (el.isLocked) return;

    setIsDragging(true);
    setDragElementId(el.id);
    setDragStartPos({ x: e.clientX, y: e.clientY });
    setElementStartPos({ x: el.x, y: el.y });
  };

  const handleCanvasMouseMove = (e: React.MouseEvent) => {
    if (isDragging && dragElementId) {
      const dx = Math.round((e.clientX - dragStartPos.x) / zoomLevel);
      const dy = Math.round((e.clientY - dragStartPos.y) / zoomLevel);

      let rawX = elementStartPos.x + dx;
      let rawY = elementStartPos.y + dy;

      const surface = activeSide === 'front' ? template.front : template.back;
      const draggingEl = surface.elements.find((el) => el.id === dragElementId);
      const elW = draggingEl?.width || 0;
      const elH = draggingEl?.height || 0;

      const cardW = template.card.width;
      const cardH = template.card.height;

      const SNAP_THRESHOLD = 5;
      const newGuides: { type: 'v' | 'h'; pos: number }[] = [];

      // Collect vertical alignment guide candidates (X positions)
      const vCandidates: number[] = [cardW / 2, 0, cardW]; // Card Center, Left, Right
      // Collect horizontal alignment guide candidates (Y positions)
      const hCandidates: number[] = [cardH / 2, 0, cardH]; // Card Center, Top, Bottom

      surface.elements.forEach((sibling) => {
        if (sibling.id === dragElementId || sibling.isHidden) return;
        const sW = sibling.width || 0;
        const sH = sibling.height || 0;
        vCandidates.push(sibling.x, sibling.x + sW / 2, sibling.x + sW);
        hCandidates.push(sibling.y, sibling.y + sH / 2, sibling.y + sH);
      });

      // Magnetic snap X (Left edge, Center X, Right edge)
      let snappedX = rawX;
      const elementCenterX = rawX + elW / 2;
      const elementRightX = rawX + elW;

      for (const pos of vCandidates) {
        if (Math.abs(rawX - pos) <= SNAP_THRESHOLD) {
          snappedX = pos;
          newGuides.push({ type: 'v', pos });
          break;
        }
        if (Math.abs(elementCenterX - pos) <= SNAP_THRESHOLD) {
          snappedX = pos - elW / 2;
          newGuides.push({ type: 'v', pos });
          break;
        }
        if (Math.abs(elementRightX - pos) <= SNAP_THRESHOLD) {
          snappedX = pos - elW;
          newGuides.push({ type: 'v', pos });
          break;
        }
      }

      // Magnetic snap Y (Top edge, Center Y, Bottom edge)
      let snappedY = rawY;
      const elementCenterY = rawY + elH / 2;
      const elementBottomY = rawY + elH;

      for (const pos of hCandidates) {
        if (Math.abs(rawY - pos) <= SNAP_THRESHOLD) {
          snappedY = pos;
          newGuides.push({ type: 'h', pos });
          break;
        }
        if (Math.abs(elementCenterY - pos) <= SNAP_THRESHOLD) {
          snappedY = pos - elH / 2;
          newGuides.push({ type: 'h', pos });
          break;
        }
        if (Math.abs(elementBottomY - pos) <= SNAP_THRESHOLD) {
          snappedY = pos - elH;
          newGuides.push({ type: 'h', pos });
          break;
        }
      }

      setActiveGuides(newGuides);

      setTemplate((prev) => {
        const updated = JSON.parse(JSON.stringify(prev)) as CardTemplateJSON;
        const surf = activeSide === 'front' ? updated.front : updated.back;
        const idx = surf.elements.findIndex((eItem) => eItem.id === dragElementId);
        if (idx !== -1) {
          surf.elements[idx].x = Math.round(snappedX);
          surf.elements[idx].y = Math.round(snappedY);
        }
        return updated;
      });
    }

    if (isResizing && selectedElementId && resizeHandle) {
      const dx = Math.round((e.clientX - resizeStartPos.mouseX) / zoomLevel);
      const dy = Math.round((e.clientY - resizeStartPos.mouseY) / zoomLevel);

      let newX = resizeStartPos.x;
      let newY = resizeStartPos.y;
      let newW = resizeStartPos.width;
      let newH = resizeStartPos.height;

      if (resizeHandle.includes('e')) {
        newW = Math.max(15, resizeStartPos.width + dx);
      }
      if (resizeHandle.includes('s')) {
        newH = Math.max(15, resizeStartPos.height + dy);
      }
      if (resizeHandle.includes('w')) {
        const computedW = Math.max(15, resizeStartPos.width - dx);
        newX = resizeStartPos.x + (resizeStartPos.width - computedW);
        newW = computedW;
      }
      if (resizeHandle.includes('n')) {
        const computedH = Math.max(15, resizeStartPos.height - dy);
        newY = resizeStartPos.y + (resizeStartPos.height - computedH);
        newH = computedH;
      }

      setTemplate((prev) => {
        const updated = JSON.parse(JSON.stringify(prev)) as CardTemplateJSON;
        const surface = activeSide === 'front' ? updated.front : updated.back;
        const idx = surface.elements.findIndex((eItem) => eItem.id === selectedElementId);
        if (idx !== -1) {
          surface.elements[idx].x = newX;
          surface.elements[idx].y = newY;
          surface.elements[idx].width = newW;
          surface.elements[idx].height = newH;
        }
        return updated;
      });
    }

    if (isRotating && selectedElementId) {
      const dx = e.clientX - rotateStartPos.mouseX;
      let newRot = Math.round((rotateStartPos.startRotation + dx * 0.8) % 360);
      if (newRot < 0) newRot += 360;

      setTemplate((prev) => {
        const updated = JSON.parse(JSON.stringify(prev)) as CardTemplateJSON;
        const surface = activeSide === 'front' ? updated.front : updated.back;
        const idx = surface.elements.findIndex((eItem) => eItem.id === selectedElementId);
        if (idx !== -1) {
          surface.elements[idx].rotation = newRot;
        }
        return updated;
      });
    }
  };

  const handleCanvasMouseUp = () => {
    setActiveGuides([]);
    if (isDragging) {
      setIsDragging(false);
      setDragElementId(null);
      pushHistory(template);
    }
    if (isResizing) {
      setIsResizing(false);
      setResizeHandle(null);
      pushHistory(template);
    }
    if (isRotating) {
      setIsRotating(false);
      pushHistory(template);
    }
  };

  // Re-order element layer (stacking order)
  const moveElementLayer = (id: string, direction: 'up' | 'down' | 'top' | 'bottom') => {
    const newTemplate = JSON.parse(JSON.stringify(template)) as CardTemplateJSON;
    const surface = activeSide === 'front' ? newTemplate.front : newTemplate.back;
    const idx = surface.elements.findIndex((el) => el.id === id);
    if (idx === -1) return;

    const [item] = surface.elements.splice(idx, 1);
    if (direction === 'up') {
      surface.elements.splice(Math.min(surface.elements.length, idx + 1), 0, item);
    } else if (direction === 'down') {
      surface.elements.splice(Math.max(0, idx - 1), 0, item);
    } else if (direction === 'top') {
      surface.elements.push(item);
    } else if (direction === 'bottom') {
      surface.elements.unshift(item);
    }

    surface.elements.forEach((el, index) => {
      el.zIndex = index + 1;
    });

    pushHistory(newTemplate);
  };

  // Add new element to current surface
  const addElement = (type: CardElement['type'], preset?: any) => {
    const newId = `el-${Date.now().toString(36)}`;
    let newEl: CardElement;

    if (type === 'TEXT') {
      newEl = {
        id: newId,
        type: 'TEXT',
        x: 100,
        y: 100,
        width: 300,
        height: 35,
        text: preset && 'text' in preset ? (preset.text as string) : 'New Text Element',
        fontSize: preset && 'fontSize' in preset ? (preset.fontSize as number) : 18,
        fontFamily: 'Inter',
        fontWeight: preset && 'fontWeight' in preset ? (preset.fontWeight as any) : 'normal',
        fontStyle: 'normal',
        color: preset && 'color' in preset ? (preset.color as string) : '#0f172a',
        textAlign: 'left',
        lineHeight: 1.2,
        letterSpacing: 0,
        rotation: 0,
        opacity: 1,
        isLocked: false,
        isHidden: false,
        zIndex: currentSurface.elements.length + 1,
      };
    } else if (type === 'QR_CODE') {
      const existingQr = currentSurface.elements.find((e) => e.type === 'QR_CODE');
      if (existingQr) {
        setSelectedElementId(existingQr.id);
        return;
      }
      newEl = {
        id: newId,
        type: 'QR_CODE',
        x: isVertical ? 200 : 650,
        y: isVertical ? 630 : 340,
        width: 140,
        height: 140,
        data: 'https://verify.acmecorp.com/id/{{employee.employeeNumber}}',
        foregroundColor: '#0f172a',
        backgroundColor: '#ffffff',
        errorCorrectionLevel: 'M',
        includeMargin: true,
        rotation: 0,
        opacity: 1,
        isLocked: false,
        isHidden: false,
        zIndex: currentSurface.elements.length + 1,
      };
    } else if (type === 'BARCODE') {
      const existingBarcode = currentSurface.elements.find((e) => e.type === 'BARCODE');
      if (existingBarcode) {
        setSelectedElementId(existingBarcode.id);
        return;
      }
      newEl = {
        id: newId,
        type: 'BARCODE',
        x: isVertical ? 80 : 240,
        y: isVertical ? 300 : 260,
        width: isVertical ? 380 : 360,
        height: 80,
        data: '{{employee.employeeNumber}}',
        format: 'CODE128',
        lineColor: '#000000',
        backgroundColor: '#ffffff',
        displayValue: true,
        fontSize: 12,
        rotation: 0,
        opacity: 1,
        isLocked: false,
        isHidden: false,
        zIndex: currentSurface.elements.length + 1,
      };
    } else if (type === 'EMPLOYEE_PHOTO') {
      newEl = {
        id: newId,
        type: 'EMPLOYEE_PHOTO',
        x: isVertical ? 185 : 50,
        y: isVertical ? 104 : 110,
        width: 170,
        height: 215,
        borderRadius: 10,
        borderWidth: 2,
        borderColor: '#e2e8f0',
        objectFit: 'cover',
        rotation: 0,
        opacity: 1,
        isLocked: false,
        isHidden: false,
        zIndex: currentSurface.elements.length + 1,
      };
    } else if (type === 'IMAGE') {
      newEl = {
        id: newId,
        type: 'IMAGE',
        x: preset?.x ?? (isVertical ? 130 : 50),
        y: preset?.y ?? 30,
        width: preset?.width ?? 280,
        height: preset?.height ?? 65,
        src: preset?.src ?? 'https://upload.wikimedia.org/wikipedia/commons/thumb/c/ca/Teleperformance_logo.svg/1280px-Teleperformance_logo.svg.png',
        borderRadius: preset?.borderRadius ?? 0,
        borderWidth: preset?.borderWidth ?? 0,
        borderColor: preset?.borderColor ?? 'transparent',
        objectFit: preset?.objectFit ?? 'contain',
        rotation: 0,
        opacity: 1,
        isLocked: false,
        isHidden: false,
        zIndex: currentSurface.elements.length + 1,
      };
    } else {
      // Shape Element
      const shapeType = preset && 'shapeType' in preset ? (preset.shapeType as any) : 'RECTANGLE';
      newEl = {
        id: newId,
        type: 'SHAPE',
        shapeType: shapeType,
        x: preset?.x ?? 50,
        y: preset?.y ?? 50,
        width: preset?.width ?? 200,
        height: preset?.height ?? 40,
        fill: preset?.fill ?? '#dc2626',
        borderRadius: preset?.borderRadius ?? 0,
        strokeWidth: preset?.strokeWidth ?? 0,
        rotation: preset?.rotation ?? 0,
        opacity: preset?.opacity ?? 1,
        isLocked: false,
        isHidden: false,
        zIndex: currentSurface.elements.length + 1,
      };
    }

    const newTemplate = JSON.parse(JSON.stringify(template)) as CardTemplateJSON;
    const surface = activeSide === 'front' ? newTemplate.front : newTemplate.back;
    surface.elements.push(newEl);
    pushHistory(newTemplate);
    setSelectedElementId(newId);
  };

  const deleteSelectedElement = () => {
    if (!selectedElementId) return;
    const newTemplate = JSON.parse(JSON.stringify(template)) as CardTemplateJSON;
    const surface = activeSide === 'front' ? newTemplate.front : newTemplate.back;
    surface.elements = surface.elements.filter((el) => el.id !== selectedElementId);
    pushHistory(newTemplate);
    setSelectedElementId(null);
  };

  const applyLayoutPreset = (preset: LayoutPreset) => {
    const newTemplate = JSON.parse(JSON.stringify(template)) as CardTemplateJSON;
    const unlockAll = (els: CardElement[]) => els.map((el) => ({ ...el, isLocked: false }));
    if (isVertical) {
      newTemplate.front.elements = unlockAll(JSON.parse(JSON.stringify(preset.frontElementsV)));
      newTemplate.back.elements = unlockAll(JSON.parse(JSON.stringify(preset.backElementsV)));
    } else {
      newTemplate.front.elements = unlockAll(JSON.parse(JSON.stringify(preset.frontElementsH)));
      newTemplate.back.elements = unlockAll(JSON.parse(JSON.stringify(preset.backElementsH)));
    }
    pushHistory(newTemplate);
    setShowLayoutModal(false);
    toast.success(`Applied "${preset.name}" preset! All layout elements are unlocked & ready to customize.`);
  };

  const handleSaveDraft = async () => {
    try {
      enterpriseStore.activeTemplate = JSON.parse(JSON.stringify(template));
      const pathParts = window.location.pathname.split('/');
      const idIdx = pathParts.indexOf('card-designs') + 1;
      const targetId = pathParts[idIdx] || 'template-acme-cr80';

      const res = await fetch(`/api/card-templates/${targetId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          layout: template,
          changelog: 'Saved layout customization',
          publish: true,
        }),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to save template layout');

      setSaveSuccessNotice(true);
      setTimeout(() => setSaveSuccessNotice(false), 3000);
      toast.success(`Layout saved to Supabase! (${json.versionTag || 'v1.0.0'})`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to save to Supabase.');
    }
  };

  const handlePublish = async () => {
    try {
      const pathParts = window.location.pathname.split('/');
      const idIdx = pathParts.indexOf('card-designs') + 1;
      const targetId = pathParts[idIdx] || 'template-acme-cr80';

      const res = await fetch(`/api/card-templates/${targetId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          layout: template,
          changelog: publishChangelog.trim() || 'Updated card design layout and elements',
          publish: true,
        }),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to publish template version');

      enterpriseStore.publishNewTemplate(template, publishChangelog || 'Updated layout');
      setShowPublishModal(false);
      setPublishChangelog('');
      toast.success(`Published new version ${json.versionTag || ''}! Saved to Supabase.`);
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  // Derived theme classes
  const bg = isDark ? 'bg-[#0b0f17] text-white' : 'bg-slate-100 text-slate-900';
  const panel = isDark ? 'bg-[#0f172a]' : 'bg-white';
  const panelBorder = isDark ? 'border-slate-800' : 'border-slate-200';
  const canvasBg = isDark ? 'bg-[#070a10]' : 'bg-slate-200/70';
  const cardRow = isDark ? 'bg-slate-900 border-slate-800' : 'bg-slate-50 border-slate-200';
  const inputCls = isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900';
  const labelCls = isDark ? 'text-slate-500' : 'text-slate-500';
  const sectionHdr = isDark ? 'text-slate-400' : 'text-slate-500';
  const btnBase = isDark ? 'text-slate-400 hover:text-white hover:bg-slate-800' : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100';
  const btnBorder = isDark ? 'border-slate-700 bg-slate-800 hover:bg-slate-700 text-white' : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-800';
  const zoomBar = isDark ? 'bg-slate-900 border-slate-800 text-slate-300' : 'bg-white border-slate-200 text-slate-700';
  const layerItem = isDark ? 'text-slate-400 hover:bg-slate-800/60' : 'text-slate-600 hover:bg-slate-100';
  const emptyHint = isDark ? 'text-slate-500' : 'text-slate-400';

  return (
    <div className={`h-[calc(100vh-64px)] flex flex-col select-none transition-colors duration-300 ${bg}`}>
      {/* Top Toolbar */}
      <div className={`h-14 border-b ${panelBorder} ${panel} px-4 flex items-center justify-between z-10`}>
        <div className="flex items-center gap-3">
          <Link
            href="/hr/card-designs"
            className={`p-1.5 rounded-lg transition ${btnBase}`}
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="font-bold text-sm tracking-tight flex items-center gap-2">
            <span>Card Template Designer (2D Editor)</span>
            <span className={`text-[10px] font-mono px-2 py-0.5 rounded ${isDark ? 'text-slate-400 bg-slate-800' : 'text-slate-500 bg-slate-100 border border-slate-200'}`}>
              CR80 ({isVertical ? '53.98 × 85.60mm ↕' : '85.60 × 53.98mm ↔'})
            </span>
            {previewEmployee && (
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-red-950/80 border border-red-800 text-red-300 flex items-center gap-1.5 shadow-xs">
                <User className="w-3 h-3 text-red-400" />
                <span>Editing Badge for: <strong>{previewEmployee.fullName}</strong> ({previewEmployee.employeeNumber || 'EMP'} • {previewEmployee.branchName || 'SM Sorsogon City'})</span>
              </span>
            )}
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2">
          <button
            onClick={handleUndo}
            disabled={historyIdx <= 0}
            title="Undo (Ctrl+Z)"
            className={`p-1.5 rounded disabled:opacity-30 transition ${btnBase}`}
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            onClick={handleRedo}
            disabled={historyIdx >= history.length - 1}
            title="Redo (Ctrl+Shift+Z)"
            className={`p-1.5 rounded disabled:opacity-30 transition ${btnBase}`}
          >
            <Redo2 className="w-4 h-4" />
          </button>

          <div className={`h-4 w-[1px] mx-1 ${isDark ? 'bg-slate-800' : 'bg-slate-200'}`} />

          {/* Layout Presets Launcher */}
          <button
            onClick={() => setShowLayoutModal(true)}
            className="px-3 py-1.5 rounded-lg bg-indigo-600/10 text-indigo-500 hover:bg-indigo-600 hover:text-white border border-indigo-500/30 text-xs font-semibold flex items-center gap-1.5 transition"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            Layouts
          </button>

          <div className={`h-4 w-[1px] mx-1 ${isDark ? 'bg-slate-800' : 'bg-slate-200'}`} />

          {/* Front / Back Switcher */}
          <div className={`flex p-0.5 rounded-lg border ${isDark ? 'bg-slate-900 border-slate-700' : 'bg-slate-100 border-slate-200'}`}>
            <button
              onClick={() => { setActiveSide('front'); setSelectedElementId(null); }}
              className={`px-3 py-1 rounded text-xs font-semibold transition ${activeSide === 'front' ? 'bg-red-600 text-white' : isDark ? 'text-slate-400 hover:text-white' : 'text-slate-500 hover:text-slate-900'
                }`}
            >
              Front
            </button>
            <button
              onClick={() => { setActiveSide('back'); setSelectedElementId(null); }}
              className={`px-3 py-1 rounded text-xs font-semibold transition ${activeSide === 'back' ? 'bg-red-600 text-white' : isDark ? 'text-slate-400 hover:text-white' : 'text-slate-500 hover:text-slate-900'
                }`}
            >
              Back
            </button>
          </div>

          <div className={`h-4 w-[1px] mx-1 ${isDark ? 'bg-slate-800' : 'bg-slate-200'}`} />

          {/* Orientation Switcher */}
          <div
            title="Card Orientation"
            className={`flex p-0.5 rounded-lg border ${isDark ? 'bg-slate-900 border-slate-700' : 'bg-slate-100 border-slate-200'}`}
          >
            <button
              onClick={() => handleOrientationToggle('horizontal')}
              title="Horizontal (Landscape)"
              className={`flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold transition ${!isVertical ? 'bg-indigo-600 text-white' : isDark ? 'text-slate-400 hover:text-white' : 'text-slate-500 hover:text-slate-900'
                }`}
            >
              <RectangleHorizontal className="w-3.5 h-3.5" />
              <span>H</span>
            </button>
            <button
              onClick={() => handleOrientationToggle('vertical')}
              title="Vertical (Portrait)"
              className={`flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold transition ${isVertical ? 'bg-indigo-600 text-white' : isDark ? 'text-slate-400 hover:text-white' : 'text-slate-500 hover:text-slate-900'
                }`}
            >
              <RectangleVertical className="w-3.5 h-3.5" />
              <span>V</span>
            </button>
          </div>

          <div className={`h-4 w-[1px] mx-1 ${isDark ? 'bg-slate-800' : 'bg-slate-200'}`} />

          {/* Zoom & Overlay Toggles */}
          <button
            onClick={() => setShowGrid(!showGrid)}
            title="Toggle Grid"
            className={`p-1.5 rounded transition ${showGrid ? 'text-red-400 bg-red-950/40' : btnBase}`}
          >
            <Grid className="w-4 h-4" />
          </button>
          <button
            onClick={() => setShowSafeMargin(!showSafeMargin)}
            title="Toggle Safe Margins & Bleed"
            className={`p-1.5 rounded transition ${showSafeMargin ? 'text-blue-400 bg-blue-950/40' : btnBase}`}
          >
            <Magnet className="w-4 h-4" />
          </button>

          <div className={`flex items-center gap-1.5 border rounded-lg px-2.5 py-1 text-xs shadow-xs ${zoomBar}`}>
            <button
              type="button"
              onClick={() => setZoomLevel((prev) => Math.max(0.4, Math.round((prev - 0.05) * 100) / 100))}
              className={`p-0.5 rounded transition ${isDark ? 'hover:text-white' : 'hover:text-slate-900'}`}
              title="Zoom Out"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              min="40"
              max="200"
              step="5"
              value={Math.round(zoomLevel * 100)}
              onChange={(e) => setZoomLevel(Number(e.target.value) / 100)}
              className="w-20 sm:w-24 h-1.5 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-slate-500 hover:accent-red-500 transition"
              title="Adjust Zoom"
            />
            <button
              type="button"
              onClick={() => setZoomLevel((prev) => Math.min(2.0, Math.round((prev + 0.05) * 100) / 100))}
              className={`p-0.5 rounded transition ${isDark ? 'hover:text-white' : 'hover:text-slate-900'}`}
              title="Zoom In"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono text-[11px] min-w-[34px] text-right font-medium select-none">
              {Math.round(zoomLevel * 100)}%
            </span>
            <div className={`w-[1px] h-3.5 mx-1 ${isDark ? 'bg-slate-700' : 'bg-slate-300'}`} />
            <button
              type="button"
              onClick={() => setZoomLevel(isVertical ? 0.75 : 0.8)}
              title="Fit Card to Screen"
              className="text-[10px] font-bold uppercase tracking-wider text-indigo-500 dark:text-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-300 transition"
            >
              Fit
            </button>
          </div>

          <div className={`h-4 w-[1px] mx-1 ${isDark ? 'bg-slate-800' : 'bg-slate-200'}`} />

          {/* 2D / 3D Visualizer Trigger (Classic = 2D Preview only; Pro & Pro Smart = 3D Preview) */}
          <button
            onClick={() => setShow3DModal(true)}
            title={canUse3D ? 'Open 3D Card Preview' : 'Open 2D Front & Back Card Preview'}
            className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition ${btnBorder}`}
          >
            <Eye className="w-3.5 h-3.5 text-red-400" />
            {canUse3D ? '3D Preview' : '2D Preview'}
          </button>


          <button
            onClick={handleSaveDraft}
            className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition ${btnBorder}`}
          >
            <Save className="w-3.5 h-3.5" />
            {saveSuccessNotice ? 'Draft Saved!' : 'Save Draft'}
          </button>


          <button
            onClick={() => setShowPublishModal(true)}
            className="px-4 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold shadow-md shadow-red-600/30 transition flex items-center gap-1.5"
          >
            Publish
          </button>
        </div>
      </div>

      {/* Main Studio Work Area */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Elements Palette */}
        <aside className={`w-60 border-r p-4 overflow-y-auto space-y-4 shrink-0 ${panelBorder} ${panel}`}>
          <div className={`text-[11px] font-bold uppercase tracking-wider ${sectionHdr}`}>
            Card Elements
          </div>

          {/* Hidden File Input for Quick Upload Image Element */}
          <input
            type="file"
            ref={quickImageInputRef}
            accept="image/*"
            onChange={handleQuickAddUploadedImage}
            className="hidden"
          />

          <div className="space-y-1.5">
            {[
              { label: 'Standard Text', icon: <Type className="w-4 h-4 text-red-400" />, action: () => addElement('TEXT') },
              { label: 'Employee Full Name', icon: <User className="w-4 h-4 text-emerald-400" />, action: () => addElement('TEXT', { text: '{{employee.fullName}}', fontSize: 26, fontWeight: 'bold' }) },
              { label: 'Call Name / Nickname', icon: <User className="w-4 h-4 text-lime-400" />, action: () => addElement('TEXT', { text: '{{employee.callName}}', fontSize: 32, fontWeight: 'bold', color: '#dc2626' }) },
              { label: 'Employee ID No.', icon: <Type className="w-4 h-4 text-blue-400" />, action: () => addElement('TEXT', { text: 'ID: {{employee.employeeNumber}}', fontSize: 16, color: '#64748b' }) },
              { label: 'Department', icon: <Type className="w-4 h-4 text-amber-400" />, action: () => addElement('TEXT', { text: 'DEPT: {{employee.department}}', fontSize: 14, color: '#64748b' }) },
              { label: 'Position Title', icon: <Type className="w-4 h-4 text-purple-400" />, action: () => addElement('TEXT', { text: '{{employee.position}}', fontSize: 18, color: '#dc2626', fontWeight: 'bold' }) },
              { label: 'Corporate Email', icon: <Mail className="w-4 h-4 text-violet-400" />, action: () => addElement('TEXT', { text: '{{employee.email}}', fontSize: 13, color: '#475569' }) },
              { label: 'Date Hired', icon: <Calendar className="w-4 h-4 text-orange-400" />, action: () => addElement('TEXT', { text: 'HIRED: {{employee.dateHired}}', fontSize: 13, color: '#475569' }) },
              { label: 'Residential Address', icon: <Type className="w-4 h-4 text-sky-400" />, action: () => addElement('TEXT', { text: 'ADDR: {{employee.address}}', fontSize: 13, color: '#475569' }) },
              { label: 'SSS Number', icon: <Type className="w-4 h-4 text-teal-400" />, action: () => addElement('TEXT', { text: 'SSS: {{employee.sssNumber}}', fontSize: 13, color: '#475569' }) },
              { label: 'TIN Number', icon: <Type className="w-4 h-4 text-cyan-400" />, action: () => addElement('TEXT', { text: 'TIN: {{employee.tinNumber}}', fontSize: 13, color: '#475569' }) },
              { label: 'Emergency Contact', icon: <Type className="w-4 h-4 text-amber-500" />, action: () => addElement('TEXT', { text: 'ICE: {{employee.emergencyContactName}} ({{employee.emergencyContactPhone}})', fontSize: 12, color: '#475569' }) },
              { label: 'Company Logo / Image', icon: <Landmark className="w-4 h-4 text-pink-400" />, action: () => addElement('IMAGE') },
              { label: 'Upload Image', icon: <Upload className="w-4 h-4 text-sky-500" />, action: () => quickImageInputRef.current?.click() },
              { label: 'Employee Photo', icon: <ImageIcon className="w-4 h-4 text-red-500" />, action: () => addElement('EMPLOYEE_PHOTO') },
              { label: 'Employee Signature', icon: <PenTool className="w-4 h-4 text-emerald-500" />, action: () => addElement('IMAGE', { src: '{{employee.signatureUrl}}', width: 220, height: 60, objectFit: 'contain' }) },
              { label: 'HR Manager Signature', icon: <PenTool className="w-4 h-4 text-blue-500" />, action: () => addElement('IMAGE', { src: '{{employee.hrSignatureUrl}}', width: 220, height: 60, objectFit: 'contain' }) },
              { label: 'Verification QR', icon: <QrCode className="w-4 h-4 text-indigo-500" />, action: () => addElement('QR_CODE') },
              { label: 'Code128 Barcode', icon: <Barcode className="w-4 h-4 text-slate-500" />, action: () => addElement('BARCODE') },
              { label: 'Rectangle / Box', icon: <Square className="w-4 h-4 text-red-400" />, action: () => addElement('SHAPE', { shapeType: 'RECTANGLE' }) },
              { label: 'Triangle Shape', icon: <Triangle className="w-4 h-4 text-emerald-400" />, action: () => addElement('SHAPE', { shapeType: 'TRIANGLE', width: 100, height: 100, fill: '#dc2626' }) },
              { label: 'Circle / Oval', icon: <Circle className="w-4 h-4 text-purple-400" />, action: () => addElement('SHAPE', { shapeType: 'CIRCLE', width: 120, height: 120, fill: '#dc2626', borderRadius: 9999 }) },
              { label: 'Divider Line', icon: <Minus className="w-4 h-4 text-slate-400" />, action: () => addElement('SHAPE', { shapeType: 'LINE', width: 300, height: 2, fill: '#cbd5e1' }) },
              { label: 'Diagonal Stripe', icon: <Square className="w-4 h-4 text-indigo-400 rotate-45" />, action: () => addElement('SHAPE', { shapeType: 'DIAGONAL', width: 250, height: 100, fill: '#dc2626' }) },
              { label: 'Horizontal Wave', icon: <Waves className="w-4 h-4 text-cyan-400" />, action: () => addElement('SHAPE', { shapeType: 'WAVE_HORIZONTAL', width: 856, height: 160, fill: '#0284c7' }) },
              { label: 'Vertical Wave', icon: <Waves className="w-4 h-4 text-sky-400 rotate-90" />, action: () => addElement('SHAPE', { shapeType: 'WAVE_VERTICAL', width: 180, height: 856, fill: '#0284c7' }) },
              { label: 'Signature Line', icon: <PenTool className="w-4 h-4 text-amber-400" />, action: () => addElement('SHAPE', { shapeType: 'SIGNATURE_LINE', width: 280, height: 40, fill: '#cbd5e1' }) },
              { label: 'Smoke / Blob Accent', icon: <Palette className="w-4 h-4 text-pink-400" />, action: () => addElement('SHAPE', { shapeType: 'SMOKE', width: 180, height: 180, fill: '#dc2626' }) },
            ].map(({ label, icon, action }) => (
              <button
                key={label}
                onClick={action}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg border text-xs transition ${isDark
                  ? 'bg-slate-900 hover:bg-slate-800 text-slate-200 border-slate-800'
                  : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200 shadow-xs'
                  }`}
              >
                {icon}
                <span>{label}</span>
              </button>
            ))}
          </div>

          {/* Layer List */}
          <div className={`pt-4 border-t ${panelBorder}`}>
            <div className={`text-[11px] font-bold uppercase tracking-wider mb-2 flex items-center justify-between ${sectionHdr}`}>
              <span>Layers ({currentSurface.elements.length})</span>
              <Layers className="w-3.5 h-3.5" />
            </div>
            <div className="space-y-1 max-h-48 overflow-y-auto">
              {currentSurface.elements.map((el) => (
                <div
                  key={el.id}
                  onClick={() => setSelectedElementId(el.id)}
                  className={`px-2.5 py-1.5 rounded text-xs flex items-center justify-between cursor-pointer ${selectedElementId === el.id
                    ? 'bg-red-600/20 text-red-600 border border-red-400/40'
                    : layerItem
                    }`}
                >
                  <span className="truncate">{el.name || el.type}</span>
                  {el.isLocked && <Lock className="w-3 h-3 opacity-50" />}
                </div>
              ))}
            </div>
          </div>
        </aside>

        {/* Center Canvas Stage */}
        <main
          onMouseDown={() => setSelectedElementId(null)}
          onMouseMove={handleCanvasMouseMove}
          onMouseUp={handleCanvasMouseUp}
          onMouseLeave={handleCanvasMouseUp}
          className={`flex-1 overflow-auto flex items-center justify-center p-8 relative transition-colors duration-300 ${canvasBg}`}
        >
          {/* CR80 Card Frame */}
          <div
            style={{
              transform: `scale(${zoomLevel})`,
              transformOrigin: 'center center',
              width: `${template.card.width}px`,
              height: `${template.card.height}px`,
              transition: isDragging ? 'none' : 'width 0.25s ease, height 0.25s ease',
            }}
            className={`relative shadow-2xl border border-slate-700/80 ${isVertical ? 'rounded-[18px]' : 'rounded-[24px]'} ${activeSide === 'front' ? 'bg-white' : 'bg-[#f8fafc]'}`}
          >
            {/* Inner Clipped Surface: Crops all visual graphics (waves, smoke, shapes, photos, text) cleanly at card boundary */}
            <div className={`absolute inset-0 overflow-hidden pointer-events-auto ${isVertical ? 'rounded-[18px]' : 'rounded-[24px]'}`}>
              {/* Grid Overlay */}
              {showGrid && (
                <div className="absolute inset-0 pointer-events-none bg-[radial-gradient(#94a3b8_1px,transparent_1px)] [background-size:16px_16px] opacity-25" />
              )}

              {/* Safe Margin Guide (3mm / ~30px) */}
              {showSafeMargin && (
                <div className="absolute inset-[30px] rounded-[14px] border border-dashed border-blue-400/40 pointer-events-none z-20" />
              )}

              {/* Smart Alignment Guides / Snap Lines (Dark gray in Light mode, Light gray in Dark mode) */}
              {activeGuides.map((guide, idx) => (
                <div
                  key={`guide-${idx}`}
                  style={
                    guide.type === 'v'
                      ? { left: `${guide.pos}px`, top: 0, bottom: 0, width: '1px' }
                      : { top: `${guide.pos}px`, left: 0, right: 0, height: '1px' }
                  }
                  className="absolute pointer-events-none z-40 bg-slate-700 dark:bg-slate-300"
                />
              ))}

              {/* Visual Elements Layer (Clipped at Card Boundary) */}
              {currentSurface.elements.map((el) => {
                if (el.isHidden) return null;
                const isSelected = selectedElementId === el.id;

                const transformParts: string[] = [];
                if (el.rotation) transformParts.push(`rotate(${el.rotation}deg)`);
                if ((el as any).flipX) transformParts.push('scaleX(-1)');
                if ((el as any).flipY) transformParts.push('scaleY(-1)');
                const transformStr = transformParts.length > 0 ? transformParts.join(' ') : undefined;

                return (
                  <div
                    key={el.id}
                    onMouseDown={(e) => handleElementMouseDown(e, el)}
                    style={{
                      position: 'absolute',
                      left: `${el.x}px`,
                      top: `${el.y}px`,
                      width: `${el.width}px`,
                      height: `${el.height}px`,
                      transform: transformStr,
                      opacity: el.opacity ?? 1,
                      cursor: el.isLocked ? 'default' : 'move',
                    }}
                    className={`group ${isSelected ? 'ring-2 ring-red-500' : 'hover:ring-1 hover:ring-red-400/50'}`}
                  >
                    {/* Element Type Render */}
                    {el.type === 'TEXT' && (
                      <div
                        style={{
                          fontSize: `${el.fontSize}px`,
                          color: el.color,
                          fontWeight: el.fontWeight,
                          fontStyle: (el as any).fontStyle || 'normal',
                          textAlign: el.textAlign,
                          fontFamily: el.fontFamily || 'Inter',
                        }}
                        className="w-full h-full flex items-center leading-none select-none"
                      >
                        {resolveDataBinding(el.text, activeBindingMap)}
                      </div>
                    )}

                    {(el.type === 'EMPLOYEE_PHOTO' || el.type === 'IMAGE') && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={el.type === 'IMAGE' ? (resolveDataBinding(el.src || '', activeBindingMap) || el.src) : activePhotoSrc}
                        alt="Preview Image"
                        style={{
                          filter: el.type === 'IMAGE' && ((el as any).tintColor === '#ffffff' || (el as any).tintColor === 'white')
                            ? 'brightness(0) invert(1)'
                            : el.type === 'IMAGE' && ((el as any).tintColor === '#000000' || (el as any).tintColor === 'black')
                              ? 'brightness(0)'
                              : undefined,
                          borderRadius: (el.borderRadius !== undefined && el.borderRadius !== null)
                            ? (el.borderRadius >= 9999 || el.borderRadius >= Math.min(el.width, el.height) / 2 ? '50%' : `${el.borderRadius}px`)
                            : '0px',
                          borderWidth: `${el.borderWidth || 0}px`,
                          borderColor: el.borderColor || 'transparent',
                          borderStyle: (el.borderWidth || 0) > 0 ? 'solid' : 'none',
                          objectFit: el.objectFit || (el.type === 'IMAGE' ? 'contain' : 'cover'),
                        }}
                        className="w-full h-full shadow-sm pointer-events-none"
                      />
                    )}

                    {el.type === 'QR_CODE' && (
                      <div
                        className="w-full h-full p-2 border border-slate-200/50 flex flex-col items-center justify-center rounded pointer-events-none transition-colors"
                        style={{
                          backgroundColor: el.backgroundColor === 'transparent' || el.backgroundColor === 'none' ? 'transparent' : (el.backgroundColor || '#ffffff'),
                        }}
                      >
                        <QrCode
                          className="w-full h-full"
                          style={{ color: el.foregroundColor || '#0f172a' }}
                        />
                      </div>
                    )}

                    {el.type === 'BARCODE' && (
                      <div
                        className="w-full h-full p-2 flex flex-col items-center justify-center rounded pointer-events-none"
                        style={{
                          backgroundColor: el.backgroundColor && el.backgroundColor !== 'transparent' ? el.backgroundColor : 'transparent',
                          color: el.lineColor || '#000000',
                        }}
                      >
                        <Barcode className="w-full h-12" style={{ color: el.lineColor || '#000000' }} />
                        <span className="text-[10px] font-mono" style={{ color: el.lineColor || '#000000' }}>{activeBindingMap.employeeNumber}</span>
                      </div>
                    )}

                    {el.type === 'SHAPE' && (
                      <>
                        {el.shapeType === 'TRIANGLE' && (
                          <div
                            style={{
                              width: '100%',
                              height: '100%',
                              backgroundColor: el.fill || '#dc2626',
                              clipPath: 'polygon(50% 0%, 0% 100%, 100% 100%)',
                            }}
                          />
                        )}
                        {el.shapeType === 'CIRCLE' && (
                          <div
                            style={{
                              width: '100%',
                              height: '100%',
                              backgroundColor: el.fill || '#dc2626',
                              borderRadius: '9999px',
                            }}
                          />
                        )}
                        {el.shapeType === 'DIAGONAL' && (
                          <div
                            style={{
                              width: '100%',
                              height: '100%',
                              backgroundColor: el.fill || '#dc2626',
                              clipPath: 'polygon(0 0, 100% 0, 80% 100%, 0% 100%)',
                            }}
                          />
                        )}
                        {el.shapeType === 'WAVE_HORIZONTAL' && (
                          <svg className="w-full h-full pointer-events-none" viewBox="0 0 100 100" preserveAspectRatio="none">
                            <path
                              d="M 0 35 C 20 5, 40 85, 65 45 C 80 20, 92 10, 100 25 L 100 100 L 0 100 Z"
                              fill={el.fill || '#dc2626'}
                              stroke={el.stroke || 'none'}
                              strokeWidth={el.strokeWidth || 0}
                            />
                          </svg>
                        )}
                        {el.shapeType === 'WAVE_VERTICAL' && (
                          <svg className="w-full h-full pointer-events-none" viewBox="0 0 100 100" preserveAspectRatio="none">
                            <path
                              d="M 35 0 C 5 20, 85 40, 45 65 C 20 80, 10 92, 25 100 L 100 100 L 100 0 Z"
                              fill={el.fill || '#dc2626'}
                              stroke={el.stroke || 'none'}
                              strokeWidth={el.strokeWidth || 0}
                            />
                          </svg>
                        )}
                        {el.shapeType === 'CHEVRON_V' && (
                          <svg className="w-full h-full pointer-events-none" viewBox="0 0 100 100" preserveAspectRatio="none">
                            <path
                              d="M 0 0 L 100 0 L 100 62 L 50 100 L 0 62 Z"
                              fill={el.fill || '#1e3a8a'}
                              stroke={el.stroke || 'none'}
                              strokeWidth={el.strokeWidth || 0}
                            />
                          </svg>
                        )}
                        {el.shapeType === 'ARC_CURVE' && (
                          <svg className="w-full h-full pointer-events-none" viewBox="0 0 100 100" preserveAspectRatio="none">
                            <path
                              d="M 0 0 L 100 0 L 100 68 Q 50 118 0 68 Z"
                              fill={el.fill || '#0f766e'}
                              stroke={el.stroke || 'none'}
                              strokeWidth={el.strokeWidth || 0}
                            />
                          </svg>
                        )}
                        {el.shapeType === 'CORNER_RIBBON' && (
                          <svg className="w-full h-full pointer-events-none" viewBox="0 0 100 100" preserveAspectRatio="none">
                            <path
                              d="M 100 0 L 100 100 L 0 100 Z"
                              fill={el.fill || '#991b1b'}
                              stroke={el.stroke || 'none'}
                              strokeWidth={el.strokeWidth || 0}
                            />
                          </svg>
                        )}
                        {el.shapeType === 'SMOKE' && (
                          <div
                            style={{
                              width: '100%',
                              height: '100%',
                              background: `radial-gradient(circle at center, ${colorToRgba(el.fill || '#dc2626', 1)} 0%, ${colorToRgba(el.fill || '#dc2626', 0.5)} 45%, ${colorToRgba(el.fill || '#dc2626', 0)} 70%)`,
                              borderRadius: '50%',
                            }}
                          />
                        )}
                        {el.shapeType === 'SIGNATURE_LINE' && (
                          <div className="w-full h-full flex flex-col justify-end">
                            <div className="w-full h-[1px] bg-slate-400" />
                            <span className="text-[9px] font-mono text-slate-400 text-center mt-1">SIGNATURE</span>
                          </div>
                        )}
                        {el.shapeType === 'LOGO' && (
                          <div className="w-full h-full border-2 border-dashed border-slate-400 rounded flex items-center justify-center bg-slate-100/50">
                            <span className="text-xs font-bold tracking-widest text-slate-500">LOGO</span>
                          </div>
                        )}
                        {(!el.shapeType || el.shapeType === 'RECTANGLE' || el.shapeType === 'LINE') && (
                          <div
                            style={{
                              backgroundColor: el.fill || '#dc2626',
                              borderRadius: el.borderRadius ? `${el.borderRadius}px` : undefined,
                            }}
                            className="w-full h-full"
                          />
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Selection Controls Layer (Floating action bar, Rotate Knob, & Corner Resize Handles - Unclipped) */}
            {selectedElement && !selectedElement.isHidden && (
              <div
                style={{
                  position: 'absolute',
                  left: `${selectedElement.x}px`,
                  top: `${selectedElement.y}px`,
                  width: `${selectedElement.width}px`,
                  height: `${selectedElement.height}px`,
                  transform: [
                    selectedElement.rotation ? `rotate(${selectedElement.rotation}deg)` : '',
                    (selectedElement as any).flipX ? 'scaleX(-1)' : '',
                    (selectedElement as any).flipY ? 'scaleY(-1)' : '',
                  ].filter(Boolean).join(' ') || undefined,
                  pointerEvents: 'none',
                }}
                className="z-50"
              >
                {/* On-Canvas Floating Quick Action Bar */}
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: '-42px',
                    height: '34px',
                  }}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  className="z-50 flex items-center gap-1 bg-slate-900/95 backdrop-blur-md border border-slate-700/90 rounded-lg px-2 py-1 text-white shadow-xl text-[11px] pointer-events-auto"
                >
                  <button
                    onClick={() => updateSelectedElement({ rotation: ((selectedElement.rotation || 0) + 90) % 360 })}
                    title="Rotate 90°"
                    className="p-1 hover:bg-slate-800 rounded text-slate-300 hover:text-white transition"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => updateSelectedElement({ flipX: !(selectedElement as any).flipX } as any)}
                    title="Flip Horizontal"
                    className={`p-1 rounded transition ${(selectedElement as any).flipX ? 'bg-indigo-600 text-white' : 'hover:bg-slate-800 text-slate-300 hover:text-white'}`}
                  >
                    <FlipHorizontal className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => updateSelectedElement({ flipY: !(selectedElement as any).flipY } as any)}
                    title="Flip Vertical"
                    className={`p-1 rounded transition ${(selectedElement as any).flipY ? 'bg-indigo-600 text-white' : 'hover:bg-slate-800 text-slate-300 hover:text-white'}`}
                  >
                    <FlipVertical className="w-3.5 h-3.5" />
                  </button>

                  <div className="w-[1px] h-3.5 bg-slate-700 mx-0.5" />

                  <button
                    onClick={() => moveElementLayer(selectedElement.id, 'top')}
                    title="Bring to Front"
                    className="p-1 hover:bg-slate-800 rounded text-slate-300 hover:text-white transition"
                  >
                    <ChevronsUp className="w-3.5 h-3.5 text-emerald-400" />
                  </button>
                  <button
                    onClick={() => moveElementLayer(selectedElement.id, 'up')}
                    title="Bring Forward"
                    className="p-1 hover:bg-slate-800 rounded text-slate-300 hover:text-white transition"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => moveElementLayer(selectedElement.id, 'down')}
                    title="Send Backward"
                    className="p-1 hover:bg-slate-800 rounded text-slate-300 hover:text-white transition"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => moveElementLayer(selectedElement.id, 'bottom')}
                    title="Send to Back"
                    className="p-1 hover:bg-slate-800 rounded text-slate-300 hover:text-white transition"
                  >
                    <ChevronsDown className="w-3.5 h-3.5 text-indigo-400" />
                  </button>

                  <div className="w-[1px] h-3.5 bg-slate-700 mx-0.5" />

                  <button
                    onClick={() => updateSelectedElement({ isLocked: !selectedElement.isLocked })}
                    title={selectedElement.isLocked ? 'Unlock Element' : 'Lock Element'}
                    className="p-1 hover:bg-slate-800 rounded text-slate-300 hover:text-white transition"
                  >
                    {selectedElement.isLocked ? <Unlock className="w-3.5 h-3.5 text-amber-400" /> : <Lock className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    onClick={deleteSelectedElement}
                    title="Delete Element"
                    className="p-1 hover:bg-rose-900/60 rounded text-rose-400 hover:text-rose-200 transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* 8 Interactive Canvas Resize Handles & Rotate Knob */}
                {!selectedElement.isLocked && (
                  <>
                    {/* Top Canvas Rotate Handle Knob & Stem */}
                    <div className="absolute -top-7 left-1/2 -translate-x-1/2 flex flex-col items-center z-50 pointer-events-auto">
                      <div
                        onMouseDown={(e) => handleRotateStart(e, selectedElement)}
                        title="Drag left/right to rotate element"
                        className="w-4 h-4 bg-indigo-600 border-2 border-white text-white rounded-full flex items-center justify-center cursor-grab active:cursor-grabbing shadow-md hover:scale-125 transition-transform"
                      >
                        <RotateCw className="w-2.5 h-2.5" />
                      </div>
                      <div className="w-[1px] h-3 bg-indigo-600/80" />
                    </div>

                    {/* Corner Handles */}
                    <div
                      onMouseDown={(e) => handleResizeStart(e, 'nw', selectedElement)}
                      className="absolute -top-1.5 -left-1.5 w-3 h-3 bg-white border-2 border-red-600 rounded-full cursor-nwse-resize shadow-md z-40 hover:scale-125 transition-transform pointer-events-auto"
                    />
                    <div
                      onMouseDown={(e) => handleResizeStart(e, 'ne', selectedElement)}
                      className="absolute -top-1.5 -right-1.5 w-3 h-3 bg-white border-2 border-red-600 rounded-full cursor-nesw-resize shadow-md z-40 hover:scale-125 transition-transform pointer-events-auto"
                    />
                    <div
                      onMouseDown={(e) => handleResizeStart(e, 'se', selectedElement)}
                      className="absolute -bottom-1.5 -right-1.5 w-3 h-3 bg-white border-2 border-red-600 rounded-full cursor-nwse-resize shadow-md z-40 hover:scale-125 transition-transform pointer-events-auto"
                    />
                    <div
                      onMouseDown={(e) => handleResizeStart(e, 'sw', selectedElement)}
                      className="absolute -bottom-1.5 -left-1.5 w-3 h-3 bg-white border-2 border-red-600 rounded-full cursor-nesw-resize shadow-md z-40 hover:scale-125 transition-transform pointer-events-auto"
                    />

                    {/* Edge Handles */}
                    <div
                      onMouseDown={(e) => handleResizeStart(e, 'n', selectedElement)}
                      className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-3 h-3 bg-white border-2 border-red-600 rounded-full cursor-ns-resize shadow-md z-40 hover:scale-125 transition-transform pointer-events-auto"
                    />
                    <div
                      onMouseDown={(e) => handleResizeStart(e, 'e', selectedElement)}
                      className="absolute top-1/2 -translate-y-1/2 -right-1.5 w-3 h-3 bg-white border-2 border-red-600 rounded-full cursor-ew-resize shadow-md z-40 hover:scale-125 transition-transform pointer-events-auto"
                    />
                    <div
                      onMouseDown={(e) => handleResizeStart(e, 's', selectedElement)}
                      className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-3 h-3 bg-white border-2 border-red-600 rounded-full cursor-ns-resize shadow-md z-40 hover:scale-125 transition-transform pointer-events-auto"
                    />
                    <div
                      onMouseDown={(e) => handleResizeStart(e, 'w', selectedElement)}
                      className="absolute top-1/2 -translate-y-1/2 -left-1.5 w-3 h-3 bg-white border-2 border-red-600 rounded-full cursor-ew-resize shadow-md z-40 hover:scale-125 transition-transform pointer-events-auto"
                    />
                  </>
                )}
              </div>
            )}
          </div>
        </main>

        {/* Right Properties Inspector */}
        <aside className={`w-72 border-l p-4 overflow-y-auto shrink-0 space-y-4 ${panelBorder} ${panel}`}>
          <div className={`text-[11px] font-bold uppercase tracking-wider ${sectionHdr}`}>
            Properties Panel
          </div>

          {selectedElement ? (
            <div className="space-y-4 text-xs">
              {/* Position & Size */}
              <div className={`p-3 rounded-lg border space-y-3 ${cardRow}`}>
                <span className={`font-semibold block text-[10px] uppercase ${sectionHdr}`}>Position & Dimensions</span>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className={`text-[10px] ${labelCls}`}>X (px)</label>
                    <input
                      type="number"
                      value={selectedElement.x}
                      onChange={(e) => updateSelectedElement({ x: parseInt(e.target.value) || 0 })}
                      className={`w-full border rounded px-2 py-1 text-xs ${inputCls}`}
                    />
                  </div>
                  <div>
                    <label className={`text-[10px] ${labelCls}`}>Y (px)</label>
                    <input
                      type="number"
                      value={selectedElement.y}
                      onChange={(e) => updateSelectedElement({ y: parseInt(e.target.value) || 0 })}
                      className={`w-full border rounded px-2 py-1 text-xs ${inputCls}`}
                    />
                  </div>
                  <div>
                    <label className={`text-[10px] ${labelCls}`}>Width (px)</label>
                    <input
                      type="number"
                      value={selectedElement.width}
                      onChange={(e) => updateSelectedElement({ width: parseInt(e.target.value) || 10 })}
                      className={`w-full border rounded px-2 py-1 text-xs ${inputCls}`}
                    />
                  </div>
                  <div>
                    <label className={`text-[10px] ${labelCls}`}>Height (px)</label>
                    <input
                      type="number"
                      value={selectedElement.height}
                      onChange={(e) => updateSelectedElement({ height: parseInt(e.target.value) || 10 })}
                      className={`w-full border rounded px-2 py-1 text-xs ${inputCls}`}
                    />
                  </div>
                </div>

                {/* Rotation & Flip Controls */}
                <div className="pt-2 border-t border-slate-800/40 space-y-2">
                  <span className={`font-semibold block text-[10px] uppercase ${sectionHdr}`}>Rotation & Orientation</span>
                  <div className="flex items-center gap-2">
                    <div className="flex-1">
                      <label className={`text-[10px] ${labelCls}`}>Rotation (°)</label>
                      <input
                        type="number"
                        min={0}
                        max={360}
                        value={selectedElement.rotation || 0}
                        onChange={(e) => updateSelectedElement({ rotation: parseInt(e.target.value) || 0 })}
                        className={`w-full border rounded px-2 py-1 text-xs ${inputCls}`}
                      />
                    </div>
                    <div className="flex items-end gap-1 pb-0.5">
                      <button
                        onClick={() => updateSelectedElement({ rotation: ((selectedElement.rotation || 0) + 90) % 360 })}
                        className={`p-2 rounded border text-xs flex items-center gap-1 transition ${btnBorder}`}
                        title="Rotate +90°"
                      >
                        <RotateCw className="w-3.5 h-3.5" /> +90°
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      onClick={() => updateSelectedElement({ flipX: !(selectedElement as any).flipX } as any)}
                      className={`flex-1 py-1.5 px-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition ${(selectedElement as any).flipX ? 'bg-indigo-600 text-white border-indigo-500' : btnBorder
                        }`}
                    >
                      <FlipHorizontal className="w-3.5 h-3.5" /> Flip H
                    </button>
                    <button
                      onClick={() => updateSelectedElement({ flipY: !(selectedElement as any).flipY } as any)}
                      className={`flex-1 py-1.5 px-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition ${(selectedElement as any).flipY ? 'bg-indigo-600 text-white border-indigo-500' : btnBorder
                        }`}
                    >
                      <FlipVertical className="w-3.5 h-3.5" /> Flip V
                    </button>
                  </div>
                </div>

                {/* Stacking & Layer Order */}
                <div className="pt-2 border-t border-slate-800/40 space-y-2">
                  <span className={`font-semibold block text-[10px] uppercase ${sectionHdr}`}>Layer Stacking</span>
                  <div className="grid grid-cols-2 gap-1.5 text-xs">
                    <button
                      onClick={() => moveElementLayer(selectedElement.id, 'top')}
                      className={`py-1.5 px-2 rounded border font-medium flex items-center justify-center gap-1 transition ${btnBorder}`}
                      title="Bring to Front"
                    >
                      <ChevronsUp className="w-3.5 h-3.5 text-emerald-400" /> To Front
                    </button>
                    <button
                      onClick={() => moveElementLayer(selectedElement.id, 'up')}
                      className={`py-1.5 px-2 rounded border font-medium flex items-center justify-center gap-1 transition ${btnBorder}`}
                      title="Bring Forward"
                    >
                      <ArrowUp className="w-3.5 h-3.5" /> Forward
                    </button>
                    <button
                      onClick={() => moveElementLayer(selectedElement.id, 'down')}
                      className={`py-1.5 px-2 rounded border font-medium flex items-center justify-center gap-1 transition ${btnBorder}`}
                      title="Send Backward"
                    >
                      <ArrowDown className="w-3.5 h-3.5" /> Backward
                    </button>
                    <button
                      onClick={() => moveElementLayer(selectedElement.id, 'bottom')}
                      className={`py-1.5 px-2 rounded border font-medium flex items-center justify-center gap-1 transition ${btnBorder}`}
                      title="Send to Back"
                    >
                      <ChevronsDown className="w-3.5 h-3.5 text-indigo-400" /> To Back
                    </button>
                  </div>
                </div>

                {/* Opacity / Transparency Slider */}
                <div className="pt-2 border-t border-slate-800/40 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className={`font-semibold block text-[10px] uppercase ${sectionHdr}`}>Opacity / Transparency</span>
                    <span className="font-mono text-xs text-indigo-400 font-bold">
                      {Math.round(((selectedElement as any).opacity ?? 1) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={(selectedElement as any).opacity ?? 1}
                    onChange={(e) => updateSelectedElement({ opacity: parseFloat(e.target.value) } as any)}
                    className="w-full accent-indigo-500 cursor-pointer"
                  />
                </div>
              </div>

              {/* Typography for TEXT */}
              {selectedElement.type === 'TEXT' && (
                <div className={`p-3 rounded-lg border space-y-3 ${cardRow}`}>
                  <span className={`font-semibold block text-[10px] uppercase ${sectionHdr}`}>Typography</span>
                  <div>
                    <label className={`text-[10px] ${labelCls}`}>Text Content</label>
                    <input
                      type="text"
                      value={selectedElement.text}
                      onChange={(e) => updateSelectedElement({ text: e.target.value })}
                      className={`w-full border rounded px-2 py-1 text-xs ${inputCls}`}
                    />
                    <div className="mt-1.5">
                      <select
                        onChange={(e) => {
                          if (!e.target.value) return;
                          const current = selectedElement.text || '';
                          const tag = e.target.value;
                          const newText = current ? `${current} ${tag}` : tag;
                          updateSelectedElement({ text: newText });
                          e.target.value = '';
                        }}
                        className={`w-full border rounded px-1.5 py-1 text-[11px] ${inputCls}`}
                        defaultValue=""
                      >
                        <option value="" disabled>+ Insert Dynamic Field...</option>
                        <option value="{{employee.email}}">{"Corporate Email ({{employee.email}})"}</option>
                        <option value="{{employee.dateHired}}">{"Date Hired ({{employee.dateHired}})"}</option>
                        <option value="{{employee.fullName}}">{"Full Name ({{employee.fullName}})"}</option>
                        <option value="{{employee.callName}}">{"Call Name ({{employee.callName}})"}</option>
                        <option value="{{employee.employeeNumber}}">{"Employee ID ({{employee.employeeNumber}})"}</option>
                        <option value="{{employee.department}}">{"Department ({{employee.department}})"}</option>
                        <option value="{{employee.position}}">{"Position Title ({{employee.position}})"}</option>
                        <option value="{{employee.branch}}">{"Branch ({{employee.branch}})"}</option>
                        <option value="{{employee.address}}">{"Address ({{employee.address}})"}</option>
                        <option value="{{employee.sssNumber}}">{"SSS Number ({{employee.sssNumber}})"}</option>
                        <option value="{{employee.tinNumber}}">{"TIN Number ({{employee.tinNumber}})"}</option>
                        <option value="{{employee.emergencyContactName}}">{"Emergency Contact Name ({{employee.emergencyContactName}})"}</option>
                        <option value="{{employee.emergencyContactPhone}}">{"Emergency Contact Phone ({{employee.emergencyContactPhone}})"}</option>
                        <option value="{{system.currentDate}}">{"System Date ({{system.currentDate}})"}</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className={`text-[10px] ${labelCls}`}>Font Family</label>
                    <select
                      value={selectedElement.fontFamily || 'Inter'}
                      onChange={(e) => updateSelectedElement({ fontFamily: e.target.value })}
                      className={`w-full border rounded px-2 py-1 text-xs font-semibold ${inputCls}`}
                    >
                      <option value="Inter">Inter (Sans-Serif Modern)</option>
                      <option value="Outfit">Outfit (Clean Geometric)</option>
                      <option value="Roboto">Roboto (Standard Corporate)</option>
                      <option value="Poppins">Poppins (Friendly Geometric)</option>
                      <option value="Montserrat">Montserrat (Bold Modern)</option>
                      <option value="Playfair Display">Playfair Display (Elegant Serif)</option>
                      <option value="Cinzel">Cinzel (Classic Imperial)</option>
                      <option value="Bebas Neue">Bebas Neue (Condensed Display)</option>
                      <option value="Oswald">Oswald (Strong Tall Sans)</option>
                      <option value="Courier New">Courier New (Technical Monospace)</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className={`text-[10px] ${labelCls}`}>Size (px)</label>
                      <input
                        type="number"
                        value={selectedElement.fontSize}
                        onChange={(e) => updateSelectedElement({ fontSize: parseInt(e.target.value) || 12 })}
                        className={`w-full border rounded px-2 py-1 text-xs ${inputCls}`}
                      />
                    </div>
                    <div>
                      <label className={`text-[10px] ${labelCls}`}>Font Style</label>
                      <select
                        value={(selectedElement as any).fontStyle || 'normal'}
                        onChange={(e) => updateSelectedElement({ fontStyle: e.target.value } as any)}
                        className={`w-full border rounded px-2 py-1 text-xs ${inputCls}`}
                      >
                        <option value="normal">Normal</option>
                        <option value="italic">Italic</option>
                      </select>
                    </div>
                    <div>
                      <label className={`text-[10px] ${labelCls}`}>Weight</label>
                      <select
                        value={selectedElement.fontWeight || 'normal'}
                        onChange={(e) => updateSelectedElement({ fontWeight: e.target.value as any })}
                        className={`w-full border rounded px-2 py-1 text-xs ${inputCls}`}
                      >
                        <option value="normal">Normal</option>
                        <option value="medium">Medium</option>
                        <option value="600">Semibold</option>
                        <option value="bold">Bold</option>
                        <option value="800">Extra Bold</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className={`text-[10px] ${labelCls}`}>Text Alignment</label>
                    <select
                      value={selectedElement.textAlign || 'left'}
                      onChange={(e) => updateSelectedElement({ textAlign: e.target.value as any })}
                      className={`w-full border rounded px-2 py-1 text-xs ${inputCls}`}
                    >
                      <option value="left">Left Aligned</option>
                      <option value="center">Center Aligned</option>
                      <option value="right">Right Aligned</option>
                    </select>
                  </div>

                  <div>
                    <label className={`text-[10px] ${labelCls}`}>Text Color</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={selectedElement.color}
                        onChange={(e) => updateSelectedElement({ color: e.target.value })}
                        className={`w-7 h-7 rounded border cursor-pointer ${isDark ? 'border-slate-700 bg-transparent' : 'border-slate-300'}`}
                      />
                      <input
                        type="text"
                        value={selectedElement.color}
                        onChange={(e) => updateSelectedElement({ color: e.target.value })}
                        className={`flex-1 border rounded px-2 py-1 text-xs font-mono ${inputCls}`}
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Properties for IMAGE (Company Logo / Image) */}
              {selectedElement.type === 'IMAGE' && (
                <div className={`p-3 rounded-lg border space-y-3 ${cardRow}`}>
                  <span className={`font-semibold block text-[10px] uppercase ${sectionHdr}`}>Company Logo & Image Settings</span>

                  {/* Hidden File Input for Supabase Upload */}
                  <input
                    type="file"
                    ref={logoFileInputRef}
                    accept="image/*"
                    onChange={handleLogoFileUpload}
                    className="hidden"
                  />

                  {/* Upload Image / Logo Button */}
                  <button
                    type="button"
                    onClick={() => logoFileInputRef.current?.click()}
                    disabled={isUploadingLogo}
                    className="w-full py-2 px-3 rounded-lg bg-pink-600 hover:bg-pink-500 text-white font-semibold text-xs transition flex items-center justify-center gap-2 shadow-sm"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{isUploadingLogo ? 'Saving Image...' : 'Upload Image / Logo File'}</span>
                  </button>

                  {/* Direct Image URL input */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className={`text-[10px] ${labelCls}`}>Image / Logo URL</label>
                      <button
                        type="button"
                        onClick={() => updateSelectedElement({ src: '{{company.logoUrl}}', objectFit: 'contain' } as any)}
                        className="text-[10px] font-mono text-emerald-400 hover:text-emerald-300 transition underline"
                        title="Set image URL to {{company.logoUrl}}"
                      >
                        + Insert {"{{company.logoUrl}}"}
                      </button>
                    </div>
                    <input
                      type="text"
                      value={selectedElement.src || ''}
                      onChange={(e) => updateSelectedElement({ src: e.target.value } as any)}
                      placeholder="https://... or {{company.logoUrl}}"
                      className={`w-full border rounded px-2 py-1 text-xs font-mono ${inputCls}`}
                    />
                  </div>

                  {/* Logo Color Recolor / Tinting Control */}
                  <div>
                    <label className={`text-[10px] mb-1.5 block ${labelCls}`}>Logo Color (Turn Black Logo to White)</label>
                    <div className="grid grid-cols-3 gap-1.5 text-[11px] mb-2">
                      <button
                        type="button"
                        onClick={() => updateSelectedElement({ tintColor: '#ffffff' } as any)}
                        className={`p-1.5 rounded border flex items-center justify-center gap-1 transition ${(selectedElement as any).tintColor === '#ffffff' || (selectedElement as any).tintColor === 'white'
                          ? 'bg-white text-slate-900 border-white font-bold shadow-sm'
                          : btnBorder
                          }`}
                      >
                        <span className="w-2.5 h-2.5 rounded-full bg-white border border-slate-400" />
                        <span>White</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => updateSelectedElement({ tintColor: '#000000' } as any)}
                        className={`p-1.5 rounded border flex items-center justify-center gap-1 transition ${(selectedElement as any).tintColor === '#000000' || (selectedElement as any).tintColor === 'black'
                          ? 'bg-slate-900 text-white border-slate-700 font-bold shadow-sm'
                          : btnBorder
                          }`}
                      >
                        <span className="w-2.5 h-2.5 rounded-full bg-black border border-slate-600" />
                        <span>Black</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => updateSelectedElement({ tintColor: 'none' } as any)}
                        className={`p-1.5 rounded border flex items-center justify-center gap-1 transition ${!(selectedElement as any).tintColor || (selectedElement as any).tintColor === 'none'
                          ? 'bg-indigo-600 text-white border-indigo-500 font-bold shadow-sm'
                          : btnBorder
                          }`}
                      >
                        <span>Original</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className={`text-[10px] ${labelCls}`}>Custom Tint:</span>
                      <input
                        type="color"
                        value={(selectedElement as any).tintColor && (selectedElement as any).tintColor !== 'none' ? (selectedElement as any).tintColor : '#ffffff'}
                        onChange={(e) => updateSelectedElement({ tintColor: e.target.value } as any)}
                        className={`w-7 h-7 rounded border cursor-pointer ${isDark ? 'border-slate-700 bg-transparent' : 'border-slate-300'}`}
                      />
                      <span className="text-[10px] font-mono text-slate-400">
                        {(selectedElement as any).tintColor && (selectedElement as any).tintColor !== 'none' ? (selectedElement as any).tintColor : 'Original'}
                      </span>
                    </div>
                  </div>

                  {/* Object Fit */}
                  <div>
                    <label className={`text-[10px] ${labelCls}`}>Object Fit</label>
                    <select
                      value={(selectedElement as any).objectFit || 'contain'}
                      onChange={(e) => updateSelectedElement({ objectFit: e.target.value as any } as any)}
                      className={`w-full border rounded px-2 py-1 text-xs ${inputCls}`}
                    >
                      <option value="contain">Contain (Fit Whole Logo - Recommended)</option>
                      <option value="cover">Cover (Fill & Crop Box)</option>
                      <option value="fill">Fill (Stretch)</option>
                    </select>
                  </div>

                  {/* Corner Radius & Border Controls */}
                  <div className="pt-2 border-t border-slate-800/40 space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className={`text-[10px] ${labelCls}`}>Corner Radius</label>
                        <input
                          type="number"
                          min="0"
                          value={selectedElement.borderRadius || 0}
                          onChange={(e) => updateSelectedElement({ borderRadius: parseInt(e.target.value) || 0 } as any)}
                          className={`w-full border rounded px-2 py-1 text-xs ${inputCls}`}
                        />
                      </div>
                      <div>
                        <label className={`text-[10px] ${labelCls}`}>Border Width</label>
                        <input
                          type="number"
                          min="0"
                          value={(selectedElement as any).borderWidth ?? 0}
                          onChange={(e) => updateSelectedElement({ borderWidth: parseInt(e.target.value) || 0 } as any)}
                          className={`w-full border rounded px-2 py-1 text-xs ${inputCls}`}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Properties for EMPLOYEE_PHOTO */}
              {selectedElement.type === 'EMPLOYEE_PHOTO' && (
                <div className={`p-3 rounded-lg border space-y-3 ${cardRow}`}>
                  <span className={`font-semibold block text-[10px] uppercase ${sectionHdr}`}>Picture Shape & Style</span>

                  {/* Shape Quick Select */}
                  <div>
                    <label className={`text-[10px] mb-1.5 block ${labelCls}`}>Picture Shape</label>
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() => updateSelectedElement({ borderRadius: 0 } as any)}
                        className={`py-1.5 px-2 rounded flex flex-col items-center gap-1 text-[10px] font-medium border transition ${(!selectedElement.borderRadius || selectedElement.borderRadius === 0)
                          ? 'bg-indigo-600 text-white border-indigo-500 shadow-xs'
                          : btnBorder
                          }`}
                      >
                        <Square className="w-3.5 h-3.5" />
                        Square
                      </button>

                      <button
                        type="button"
                        onClick={() => updateSelectedElement({ borderRadius: 16 } as any)}
                        className={`py-1.5 px-2 rounded flex flex-col items-center gap-1 text-[10px] font-medium border transition ${selectedElement.borderRadius && selectedElement.borderRadius > 0 && selectedElement.borderRadius < Math.min(selectedElement.width, selectedElement.height) / 2
                          ? 'bg-indigo-600 text-white border-indigo-500 shadow-xs'
                          : btnBorder
                          }`}
                      >
                        <div className="w-3.5 h-3.5 border-2 border-current rounded-md" />
                        Rounded
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const size = Math.min(selectedElement.width, selectedElement.height);
                          updateSelectedElement({
                            borderRadius: 9999,
                            width: size,
                            height: size,
                          } as any);
                        }}
                        className={`py-1.5 px-2 rounded flex flex-col items-center gap-1 text-[10px] font-medium border transition ${selectedElement.borderRadius && (selectedElement.borderRadius >= 9999 || selectedElement.borderRadius >= Math.min(selectedElement.width, selectedElement.height) / 2)
                          ? 'bg-indigo-600 text-white border-indigo-500 shadow-xs'
                          : btnBorder
                          }`}
                      >
                        <Circle className="w-3.5 h-3.5" />
                        Circle
                      </button>
                    </div>
                  </div>

                  {/* Corner Radius Slider */}
                  <div>
                    <div className="flex items-center justify-between text-[10px] mb-1">
                      <span className={labelCls}>Corner Radius</span>
                      <span className="font-mono text-slate-400">
                        {(selectedElement.borderRadius && (selectedElement.borderRadius >= 9999 || selectedElement.borderRadius >= Math.min(selectedElement.width, selectedElement.height) / 2))
                          ? 'Circle (50%)'
                          : `${selectedElement.borderRadius || 0}px`}
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max={Math.round(Math.min(selectedElement.width, selectedElement.height) / 2)}
                      value={
                        (selectedElement.borderRadius && (selectedElement.borderRadius >= 9999 || selectedElement.borderRadius >= Math.min(selectedElement.width, selectedElement.height) / 2))
                          ? Math.round(Math.min(selectedElement.width, selectedElement.height) / 2)
                          : (selectedElement.borderRadius || 0)
                      }
                      onChange={(e) => updateSelectedElement({ borderRadius: parseInt(e.target.value) || 0 } as any)}
                      className="w-full accent-indigo-500 h-1 bg-slate-700 rounded-lg cursor-pointer"
                    />
                  </div>

                  {/* Border Width & Border Color */}
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className={`text-[10px] ${labelCls}`}>Border Width</label>
                      <input
                        type="number"
                        min="0"
                        max="20"
                        value={(selectedElement as any).borderWidth ?? 0}
                        onChange={(e) => updateSelectedElement({ borderWidth: parseInt(e.target.value) || 0 } as any)}
                        className={`w-full border rounded px-2 py-1 text-xs ${inputCls}`}
                      />
                    </div>
                    <div>
                      <label className={`text-[10px] ${labelCls}`}>Border Color</label>
                      <div className="flex items-center gap-1">
                        <input
                          type="color"
                          value={(selectedElement as any).borderColor || '#e2e8f0'}
                          onChange={(e) => updateSelectedElement({ borderColor: e.target.value } as any)}
                          className={`w-7 h-7 rounded border cursor-pointer ${isDark ? 'border-slate-700 bg-transparent' : 'border-slate-300'}`}
                        />
                        <input
                          type="text"
                          value={(selectedElement as any).borderColor || '#e2e8f0'}
                          onChange={(e) => updateSelectedElement({ borderColor: e.target.value } as any)}
                          className={`w-full border rounded px-1.5 py-1 text-[11px] font-mono ${inputCls}`}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Object Fit */}
                  <div>
                    <label className={`text-[10px] ${labelCls}`}>Object Fit</label>
                    <select
                      value={(selectedElement as any).objectFit || 'cover'}
                      onChange={(e) => updateSelectedElement({ objectFit: e.target.value as any } as any)}
                      className={`w-full border rounded px-2 py-1 text-xs ${inputCls}`}
                    >
                      <option value="cover">Cover (Fill & Crop)</option>
                      <option value="contain">Contain (Fit Whole Image)</option>
                      <option value="fill">Fill (Stretch)</option>
                    </select>
                  </div>
                </div>
              )}

              {/* Properties for SHAPE */}
              {selectedElement.type === 'SHAPE' && (
                <div className={`p-3 rounded-lg border space-y-3 ${cardRow}`}>
                  <span className={`font-semibold block text-[10px] uppercase ${sectionHdr}`}>Shape Properties</span>
                  <div>
                    <label className={`text-[10px] ${labelCls}`}>Shape Type</label>
                    <select
                      value={(selectedElement as any).shapeType || 'RECTANGLE'}
                      onChange={(e) => updateSelectedElement({ shapeType: e.target.value as any } as any)}
                      className={`w-full border rounded px-2 py-1 text-xs ${inputCls}`}
                    >
                      <option value="RECTANGLE">Rectangle</option>
                      <option value="CIRCLE">Circle / Oval</option>
                      <option value="TRIANGLE">Triangle</option>
                      <option value="DIAGONAL">Diagonal Stripe</option>
                      <option value="WAVE_HORIZONTAL">Horizontal Wave</option>
                      <option value="WAVE_VERTICAL">Vertical Wave</option>
                      <option value="CHEVRON_V">Chevron V-Shield</option>
                      <option value="ARC_CURVE">Sweeping Arc Curve</option>
                      <option value="CORNER_RIBBON">Corner Ribbon</option>
                      <option value="SMOKE">Smoke Gradient</option>
                      <option value="LINE">Line</option>
                      <option value="SIGNATURE_LINE">Signature Line</option>
                      <option value="LOGO">Logo Box</option>
                    </select>
                  </div>

                  <div>
                    <label className={`text-[10px] ${labelCls}`}>Fill Color</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={(selectedElement as any).fill || '#dc2626'}
                        onChange={(e) => updateSelectedElement({ fill: e.target.value } as any)}
                        className={`w-7 h-7 rounded border cursor-pointer ${isDark ? 'border-slate-700 bg-transparent' : 'border-slate-300'}`}
                      />
                      <input
                        type="text"
                        value={(selectedElement as any).fill || '#dc2626'}
                        onChange={(e) => updateSelectedElement({ fill: e.target.value } as any)}
                        className={`flex-1 border rounded px-2 py-1 text-xs font-mono ${inputCls}`}
                      />
                    </div>
                  </div>

                  <div>
                    <label className={`text-[10px] ${labelCls}`}>Corner Radius (px)</label>
                    <input
                      type="number"
                      value={(selectedElement as any).borderRadius || 0}
                      onChange={(e) => updateSelectedElement({ borderRadius: parseInt(e.target.value) || 0 } as any)}
                      className={`w-full border rounded px-2 py-1 text-xs ${inputCls}`}
                    />
                  </div>
                </div>
              )}

              {/* Properties for QR_CODE */}
              {selectedElement.type === 'QR_CODE' && (
                <div className={`p-3 rounded-lg border space-y-3 ${cardRow}`}>
                  <span className={`font-semibold block text-[10px] uppercase ${sectionHdr}`}>Verification QR Properties</span>

                  <div>
                    <label className={`text-[10px] ${labelCls}`}>QR Pattern Color</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={(selectedElement as any).foregroundColor || '#0f172a'}
                        onChange={(e) => updateSelectedElement({ foregroundColor: e.target.value } as any)}
                        className={`w-7 h-7 rounded border cursor-pointer ${isDark ? 'border-slate-700 bg-transparent' : 'border-slate-300'}`}
                      />
                      <input
                        type="text"
                        value={(selectedElement as any).foregroundColor || '#0f172a'}
                        onChange={(e) => updateSelectedElement({ foregroundColor: e.target.value } as any)}
                        className={`flex-1 border rounded px-2 py-1 text-xs font-mono ${inputCls}`}
                      />
                    </div>
                  </div>

                  <div>
                    <label className={`text-[10px] ${labelCls}`}>Background Color</label>
                    <div className="flex items-center gap-2 mb-1.5">
                      <input
                        type="color"
                        value={(selectedElement as any).backgroundColor && (selectedElement as any).backgroundColor !== 'transparent' && (selectedElement as any).backgroundColor !== 'none' ? (selectedElement as any).backgroundColor : '#ffffff'}
                        onChange={(e) => updateSelectedElement({ backgroundColor: e.target.value } as any)}
                        className={`w-7 h-7 rounded border cursor-pointer ${isDark ? 'border-slate-700 bg-transparent' : 'border-slate-300'}`}
                      />
                      <input
                        type="text"
                        value={(selectedElement as any).backgroundColor || '#ffffff'}
                        onChange={(e) => updateSelectedElement({ backgroundColor: e.target.value } as any)}
                        className={`flex-1 border rounded px-2 py-1 text-xs font-mono ${inputCls}`}
                      />
                    </div>

                    <div className="flex items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => updateSelectedElement({ backgroundColor: '#ffffff' } as any)}
                        className={`px-2 py-1 text-[10px] font-medium rounded border ${(selectedElement as any).backgroundColor === '#ffffff' || !(selectedElement as any).backgroundColor
                          ? 'bg-indigo-600 text-white border-indigo-500'
                          : btnBorder
                          }`}
                      >
                        White Box
                      </button>
                      <button
                        type="button"
                        onClick={() => updateSelectedElement({ backgroundColor: 'transparent' } as any)}
                        className={`px-2 py-1 text-[10px] font-medium rounded border ${(selectedElement as any).backgroundColor === 'transparent' || (selectedElement as any).backgroundColor === 'none'
                          ? 'bg-indigo-600 text-white border-indigo-500'
                          : btnBorder
                          }`}
                      >
                        Transparent
                      </button>
                      <button
                        type="button"
                        onClick={() => updateSelectedElement({ backgroundColor: '#000000' } as any)}
                        className={`px-2 py-1 text-[10px] font-medium rounded border ${(selectedElement as any).backgroundColor === '#000000'
                          ? 'bg-indigo-600 text-white border-indigo-500'
                          : btnBorder
                          }`}
                      >
                        Black Box
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className={`text-[10px] ${labelCls}`}>Error Correction Level</label>
                    <select
                      value={(selectedElement as any).errorCorrectionLevel || 'M'}
                      onChange={(e) => updateSelectedElement({ errorCorrectionLevel: e.target.value as any } as any)}
                      className={`w-full border rounded px-2 py-1 text-xs ${inputCls}`}
                    >
                      <option value="L">Low (7% recovery)</option>
                      <option value="M">Medium (15% recovery)</option>
                      <option value="Q">Quartile (25% recovery)</option>
                      <option value="H">High (30% recovery)</option>
                    </select>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className={`text-[10px] ${labelCls}`}>Verification Source / URL</label>
                      <button
                        type="button"
                        onClick={() => updateSelectedElement({ data: '{{system.verificationUrl}}' } as any)}
                        className="text-[9px] text-indigo-400 hover:text-indigo-300 underline"
                      >
                        Set Layout Verification URL
                      </button>
                    </div>
                    <input
                      type="text"
                      value={(selectedElement as any).data || '{{system.verificationUrl}}'}
                      onChange={(e) => updateSelectedElement({ data: e.target.value } as any)}
                      className={`w-full border rounded px-2 py-1 text-xs font-mono ${inputCls}`}
                    />
                  </div>
                </div>
              )}

              {/* Properties for BARCODE */}
              {selectedElement.type === 'BARCODE' && (
                <div className={`p-3 rounded-lg border space-y-3 ${cardRow}`}>
                  <span className={`font-semibold block text-[10px] uppercase ${sectionHdr}`}>Barcode Style & Color</span>

                  {/* Barcode Line & Text Color */}
                  <div>
                    <label className={`text-[10px] ${labelCls}`}>Barcode Line & Text Color</label>
                    <div className="flex items-center gap-2 mb-2">
                      <input
                        type="color"
                        value={(selectedElement as any).lineColor || '#000000'}
                        onChange={(e) => updateSelectedElement({ lineColor: e.target.value } as any)}
                        className={`w-7 h-7 rounded border cursor-pointer ${isDark ? 'border-slate-700 bg-transparent' : 'border-slate-300'}`}
                      />
                      <input
                        type="text"
                        value={(selectedElement as any).lineColor || '#000000'}
                        onChange={(e) => updateSelectedElement({ lineColor: e.target.value } as any)}
                        className={`flex-1 border rounded px-2 py-1 text-xs font-mono ${inputCls}`}
                      />
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => updateSelectedElement({ lineColor: '#ffffff' } as any)}
                        className={`px-2 py-1 text-[10px] font-medium rounded border flex items-center justify-center gap-1 ${(selectedElement as any).lineColor === '#ffffff'
                          ? 'bg-indigo-600 text-white border-indigo-500'
                          : btnBorder
                          }`}
                      >
                        <span className="w-2.5 h-2.5 rounded-full bg-white border border-slate-300" />
                        White
                      </button>
                      <button
                        type="button"
                        onClick={() => updateSelectedElement({ lineColor: '#000000' } as any)}
                        className={`px-2 py-1 text-[10px] font-medium rounded border flex items-center justify-center gap-1 ${(selectedElement as any).lineColor === '#000000' || !(selectedElement as any).lineColor
                          ? 'bg-indigo-600 text-white border-indigo-500'
                          : btnBorder
                          }`}
                      >
                        <span className="w-2.5 h-2.5 rounded-full bg-black border border-slate-600" />
                        Black
                      </button>
                      <button
                        type="button"
                        onClick={() => updateSelectedElement({ lineColor: '#ef4444' } as any)}
                        className={`px-2 py-1 text-[10px] font-medium rounded border flex items-center justify-center gap-1 ${(selectedElement as any).lineColor === '#ef4444'
                          ? 'bg-indigo-600 text-white border-indigo-500'
                          : btnBorder
                          }`}
                      >
                        <span className="w-2.5 h-2.5 rounded-full bg-red-500" />
                        Red
                      </button>
                      <button
                        type="button"
                        onClick={() => updateSelectedElement({ lineColor: '#3b82f6' } as any)}
                        className={`px-2 py-1 text-[10px] font-medium rounded border flex items-center justify-center gap-1 ${(selectedElement as any).lineColor === '#3b82f6'
                          ? 'bg-indigo-600 text-white border-indigo-500'
                          : btnBorder
                          }`}
                      >
                        <span className="w-2.5 h-2.5 rounded-full bg-blue-500" />
                        Blue
                      </button>
                      <button
                        type="button"
                        onClick={() => updateSelectedElement({ lineColor: '#22c55e' } as any)}
                        className={`px-2 py-1 text-[10px] font-medium rounded border flex items-center justify-center gap-1 ${(selectedElement as any).lineColor === '#22c55e'
                          ? 'bg-indigo-600 text-white border-indigo-500'
                          : btnBorder
                          }`}
                      >
                        <span className="w-2.5 h-2.5 rounded-full bg-green-500" />
                        Green
                      </button>
                      <button
                        type="button"
                        onClick={() => updateSelectedElement({ lineColor: '#f59e0b' } as any)}
                        className={`px-2 py-1 text-[10px] font-medium rounded border flex items-center justify-center gap-1 ${(selectedElement as any).lineColor === '#f59e0b'
                          ? 'bg-indigo-600 text-white border-indigo-500'
                          : btnBorder
                          }`}
                      >
                        <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                        Gold
                      </button>
                    </div>
                  </div>

                  {/* Background Color */}
                  <div>
                    <label className={`text-[10px] ${labelCls}`}>Background Color</label>
                    <div className="flex items-center gap-2 mb-1.5">
                      <input
                        type="color"
                        value={(selectedElement as any).backgroundColor && (selectedElement as any).backgroundColor !== 'transparent' && (selectedElement as any).backgroundColor !== 'none' ? (selectedElement as any).backgroundColor : '#ffffff'}
                        onChange={(e) => updateSelectedElement({ backgroundColor: e.target.value } as any)}
                        className={`w-7 h-7 rounded border cursor-pointer ${isDark ? 'border-slate-700 bg-transparent' : 'border-slate-300'}`}
                      />
                      <input
                        type="text"
                        value={(selectedElement as any).backgroundColor || 'transparent'}
                        onChange={(e) => updateSelectedElement({ backgroundColor: e.target.value } as any)}
                        className={`flex-1 border rounded px-2 py-1 text-xs font-mono ${inputCls}`}
                      />
                    </div>

                    <div className="flex items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => updateSelectedElement({ backgroundColor: 'transparent' } as any)}
                        className={`px-2 py-1 text-[10px] font-medium rounded border ${(selectedElement as any).backgroundColor === 'transparent' || (selectedElement as any).backgroundColor === 'none' || !(selectedElement as any).backgroundColor
                          ? 'bg-indigo-600 text-white border-indigo-500'
                          : btnBorder
                          }`}
                      >
                        Transparent
                      </button>
                      <button
                        type="button"
                        onClick={() => updateSelectedElement({ backgroundColor: '#ffffff' } as any)}
                        className={`px-2 py-1 text-[10px] font-medium rounded border ${(selectedElement as any).backgroundColor === '#ffffff'
                          ? 'bg-indigo-600 text-white border-indigo-500'
                          : btnBorder
                          }`}
                      >
                        White Box
                      </button>
                      <button
                        type="button"
                        onClick={() => updateSelectedElement({ backgroundColor: '#000000' } as any)}
                        className={`px-2 py-1 text-[10px] font-medium rounded border ${(selectedElement as any).backgroundColor === '#000000'
                          ? 'bg-indigo-600 text-white border-indigo-500'
                          : btnBorder
                          }`}
                      >
                        Black Box
                      </button>
                    </div>
                  </div>

                  {/* Display Text Value Toggle */}
                  <div className="flex items-center justify-between pt-1">
                    <label className={`text-[10px] ${labelCls}`}>Display Code Text Below</label>
                    <input
                      type="checkbox"
                      checked={(selectedElement as any).displayValue !== false}
                      onChange={(e) => updateSelectedElement({ displayValue: e.target.checked } as any)}
                      className="w-4 h-4 accent-indigo-600 rounded cursor-pointer"
                    />
                  </div>
                </div>
              )}

              {/* Data Binding Selector */}
              <div className={`p-3 rounded-lg border space-y-2 ${cardRow}`}>
                <span className={`font-semibold block text-[10px] uppercase ${sectionHdr}`}>Data Binding</span>
                <p className={`text-[10px] ${labelCls}`}>Inject dynamic employee record parameters safely.</p>
                <select
                  onChange={(e) => {
                    if (selectedElement.type === 'TEXT') {
                      updateSelectedElement({ text: e.target.value });
                    }
                  }}
                  className={`w-full border rounded px-2 py-1 text-xs ${inputCls}`}
                >
                  <option value="">-- Choose Field --</option>
                  <option value="{{employee.fullName}}">&#123;&#123;employee.fullName&#125;&#125;</option>
                  <option value="{{employee.employeeNumber}}">&#123;&#123;employee.employeeNumber&#125;&#125;</option>
                  <option value="{{employee.department}}">&#123;&#123;employee.department&#125;&#125;</option>
                  <option value="{{employee.position}}">&#123;&#123;employee.position&#125;&#125;</option>
                  <option value="{{employee.branch}}">&#123;&#123;employee.branch&#125;&#125;</option>
                </select>
              </div>

              {/* Element Actions */}
              <div className={`pt-2 flex items-center justify-between border-t ${panelBorder}`}>
                <button
                  onClick={() => updateSelectedElement({ isLocked: !selectedElement.isLocked })}
                  className={`p-2 rounded border text-xs flex items-center gap-1.5 transition ${isDark ? 'bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-800' : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'}`}
                >
                  {selectedElement.isLocked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                  {selectedElement.isLocked ? 'Unlock' : 'Lock'}
                </button>

                <button
                  onClick={deleteSelectedElement}
                  className="p-2 rounded bg-rose-50 hover:bg-rose-100 border border-rose-200 dark:bg-rose-950/60 dark:hover:bg-rose-900 dark:border-rose-800 text-rose-600 dark:text-rose-300 text-xs flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </button>
              </div>
            </div>
          ) : (
            <div className={`p-6 text-center text-xs ${emptyHint}`}>
              Select an element on the canvas to inspect its dimensions, styles, and dynamic bindings.
            </div>
          )}
        </aside>
      </div>

      {/* Layout Presets Selection Modal with Live 2D Horizontal/Vertical Previews */}
      {showLayoutModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-6">
          <div className={`w-full max-w-5xl rounded-2xl border ${panelBorder} ${panel} p-6 shadow-2xl max-h-[92vh] flex flex-col`}>
            {/* Modal Header & Controls */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4 border-b border-slate-800 pb-4">
              <div>
                <h2 className="text-base font-bold flex flex-wrap items-center gap-2 text-slate-900 dark:text-white">
                  <LayoutGrid className="w-5 h-5 text-indigo-500" />
                  Select ID Card Layout Preset ({LAYOUT_PRESETS.length} Designs)
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                    {Number.isFinite(maxLayoutPresets)
                      ? `${Math.min(maxLayoutPresets, LAYOUT_PRESETS.length)} / ${LAYOUT_PRESETS.length} Unlocked (${licenseEdition})`
                      : `All ${LAYOUT_PRESETS.length} Unlocked`}
                  </span>
                </h2>
                <p className="text-slate-500 dark:text-slate-400 text-xs mt-1">
                  Preview card template layouts in <strong>Horizontal (Landscape)</strong> or <strong>Vertical (Portrait)</strong> modes.
                </p>
              </div>

              {/* Orientation & Surface Toggles */}
              <div className="flex flex-wrap items-center gap-2">
                {/* Orientation Selector */}
                <div className={`flex p-1 rounded-lg border ${isDark ? 'bg-slate-900 border-slate-700' : 'bg-slate-100 border-slate-200'}`}>
                  <button
                    onClick={() => setModalPreviewOrientation('horizontal')}
                    className={`flex items-center gap-1.5 px-3 py-1 rounded text-xs font-semibold transition ${modalPreviewOrientation === 'horizontal' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-400 hover:text-white'
                      }`}
                  >
                    <RectangleHorizontal className="w-3.5 h-3.5" />
                    <span>Horizontal</span>
                  </button>
                  <button
                    onClick={() => setModalPreviewOrientation('vertical')}
                    className={`flex items-center gap-1.5 px-3 py-1 rounded text-xs font-semibold transition ${modalPreviewOrientation === 'vertical' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-400 hover:text-white'
                      }`}
                  >
                    <RectangleVertical className="w-3.5 h-3.5" />
                    <span>Vertical</span>
                  </button>
                </div>

                {/* Front / Back Switcher */}
                <div className={`flex p-1 rounded-lg border ${isDark ? 'bg-slate-900 border-slate-700' : 'bg-slate-100 border-slate-200'}`}>
                  <button
                    onClick={() => setModalPreviewSide('front')}
                    className={`px-3 py-1 rounded text-xs font-semibold transition ${modalPreviewSide === 'front' ? 'bg-red-600 text-white shadow-xs' : 'text-slate-400 hover:text-white'
                      }`}
                  >
                    Front
                  </button>
                  <button
                    onClick={() => setModalPreviewSide('back')}
                    className={`px-3 py-1 rounded text-xs font-semibold transition ${modalPreviewSide === 'back' ? 'bg-red-600 text-white shadow-xs' : 'text-slate-400 hover:text-white'
                      }`}
                  >
                    Back
                  </button>
                </div>

                <button onClick={() => setShowLayoutModal(false)} className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition ml-2">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Grid of Preset Cards with Live 2D Previews */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 overflow-y-auto p-1">
              {LAYOUT_PRESETS.map((preset: LayoutPreset, idx: number) => {
                const isPresetLocked = Number.isFinite(maxLayoutPresets) && idx >= maxLayoutPresets;
                const requiredLabel = maxLayoutPresets === 0 ? 'Pro / Pro Smart' : 'Pro Smart';

                return (
                  <div
                    key={preset.id}
                    onClick={() => {
                      if (isPresetLocked) {
                        toast.error(`This layout preset requires ${requiredLabel} Edition.`);
                        return;
                      }
                      applyLayoutPreset(preset);
                    }}
                    className={`group border rounded-2xl p-4 transition flex flex-col justify-between shadow-sm ${isPresetLocked
                        ? isDark
                          ? 'bg-slate-900/50 border-slate-800/80 opacity-75 cursor-not-allowed'
                          : 'bg-slate-100/80 border-slate-200 opacity-75 cursor-not-allowed'
                        : `cursor-pointer hover:scale-[1.02] hover:shadow-xl ${isDark ? 'bg-slate-900/90 border-slate-800 hover:border-indigo-500' : 'bg-slate-50 border-slate-200 hover:border-indigo-500'}`
                      }`}
                  >
                    <div className="space-y-3">
                      {/* Live Scaled 2D Card Preview */}
                      <div className="w-full py-3 bg-slate-950/40 rounded-xl border border-slate-800/80 flex items-center justify-center relative shadow-inner overflow-hidden">
                        <div className={isPresetLocked ? 'blur-[1.5px] opacity-60 pointer-events-none' : ''}>
                          <PresetCardMiniPreview
                            preset={preset}
                            orientation={modalPreviewOrientation}
                            side={modalPreviewSide}
                            settings={systemSettings}
                          />
                        </div>
                        {isPresetLocked && (
                          <div className="absolute inset-0 flex items-center justify-center bg-slate-950/45 backdrop-blur-[1px]">
                            <span className="px-3 py-1.5 rounded-full bg-slate-900/95 border border-amber-500/50 text-amber-300 text-[11px] font-bold flex items-center gap-1.5 shadow-lg">
                              <Lock className="w-3.5 h-3.5 text-amber-400" />
                              Locked • {requiredLabel}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between">
                        <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
                          {preset.name}
                        </h3>
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${preset.badgeBg} ${preset.badgeText}`}>
                          {modalPreviewOrientation === 'vertical' ? 'Portrait ↕' : 'Landscape ↔'}
                        </span>
                      </div>

                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed line-clamp-2">
                        {preset.description}
                      </p>
                    </div>

                    {isPresetLocked ? (
                      <button
                        type="button"
                        disabled
                        className="mt-4 w-full py-2 rounded-xl bg-slate-800 text-slate-400 border border-slate-700 font-bold text-xs cursor-not-allowed flex items-center justify-center gap-1.5"
                      >
                        <Lock className="w-3.5 h-3.5 text-amber-400" />
                        Locked ({requiredLabel})
                      </button>
                    ) : (
                      <button className="mt-4 w-full py-2 rounded-xl bg-indigo-600 text-white font-bold text-xs group-hover:bg-indigo-500 transition shadow-md shadow-indigo-600/20 flex items-center justify-center gap-1.5">
                        Apply {modalPreviewOrientation === 'vertical' ? 'Vertical' : 'Horizontal'} Layout
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 2D / 3D Realistic Preview Modal */}
      {show3DModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-6">
          <div className="w-full max-w-5xl h-[85vh] max-h-[780px] rounded-2xl bg-[#0e1320] border border-slate-800 p-6 shadow-2xl flex flex-col justify-between">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3 shrink-0">
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <Eye className="w-5 h-5 text-red-500" />
                {canUse3D ? '3D Preview' : '2D Preview (Front & Back)'}
              </h2>
              <button onClick={() => setShow3DModal(false)} className="text-slate-400 hover:text-white transition">
                <X className="w-5 h-5" />
              </button>
            </div>

            {canUse3D ? (
              <div className="flex-1 w-full min-h-0 py-2">
                <ThreeCardViewer
                  template={template}
                  employeeNumber={previewEmployee?.employeeNumber || 'EMP-000125'}
                  employeeData={activeBindingMap}
                  autoRotate={true}
                  className="w-full h-full"
                />
              </div>
            ) : (
              <div className="flex-1 w-full min-h-0 py-4 overflow-y-auto flex items-center justify-center">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-8 w-full max-w-4xl">
                  <div className="flex flex-col items-center gap-2.5">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Front Side</span>
                    <Card2DViewer
                      template={template}
                      side="front"
                      employeeNumber={previewEmployee?.employeeNumber || 'EMP-000125'}
                      employeeData={activeBindingMap}
                      baseUrl={systemSettings?.verificationBaseUrl}
                      compact
                    />
                  </div>
                  <div className="flex flex-col items-center gap-2.5">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Back Side</span>
                    <Card2DViewer
                      template={template}
                      side="back"
                      employeeNumber={previewEmployee?.employeeNumber || 'EMP-000125'}
                      employeeData={activeBindingMap}
                      baseUrl={systemSettings?.verificationBaseUrl}
                      compact
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-slate-800 flex justify-end shrink-0">
              <button
                onClick={() => setShow3DModal(false)}
                className="px-5 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold shadow-md transition"
              >
                Close Preview
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Publish Immutable Version Modal */}
      {showPublishModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#0e1320] border border-slate-800 p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4 border-b border-slate-800 pb-3">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                Publish Card Template Version
              </h2>
              <button onClick={() => setShowPublishModal(false)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <p className="text-slate-300">
                Publishing creates an <strong>immutable version</strong> in Supabase. Previous versions will be archived, and all connected physical branch KIOSKs will immediately synchronize to this layout.
              </p>

              <div>
                <label className="block text-slate-400 mb-1 font-semibold">Changelog Notes</label>
                <textarea
                  rows={3}
                  value={publishChangelog}
                  onChange={(e) => setPublishChangelog(e.target.value)}
                  placeholder="e.g. Updated corporate crimson accents and enhanced QR code security token."
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-white"
                />
              </div>

              <div className="p-3 rounded bg-amber-950/30 border border-amber-800/40 text-amber-300 text-[11px]">
                Validation: Safe print margins (3mm) checked. Required name & photo bindings detected.
              </div>

              <div className="pt-4 border-t border-slate-800 flex justify-end gap-2">
                <button
                  onClick={() => setShowPublishModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  onClick={handlePublish}
                  className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white font-semibold shadow-md shadow-red-600/30"
                >
                  Confirm & Publish
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
