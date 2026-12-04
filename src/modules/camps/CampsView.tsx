import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Navigate } from 'react-router-dom';
import {
    CalendarDays,
    Users,
    CheckCircle2,
    Clock,
    Plus,
    Search,
    Edit2,
    Trash2,
    Download,
    CreditCard,
    Banknote,
    Landmark,
    Smartphone,
    ChevronDown,
    ChevronUp,
    UserPlus,
    AlertTriangle,
    X,
    Settings2,
    Sparkles,
    Phone,
    Receipt,
    Wallet,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { format, parseISO, isValid } from 'date-fns';
import { es } from 'date-fns/locale';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../hooks/useToast';
import { getPatients } from '../patients/service';
import { type Patient } from '../patients/types';
import {
    getCamps,
    createCamp,
    updateCamp,
    deleteCamp,
    getCampEnrollments,
    createCampEnrollment,
    updateCampEnrollment,
    deleteCampEnrollment,
    addCampPayment,
    deleteCampPayment,
    suggestEnrollmentAmount,
} from './service';
import {
    type Camp,
    type CampEnrollment,
    type CampPaymentMethod,
    type CampStatus,
} from './types';
import QuickCampPatientModal from './QuickCampPatientModal';
import './CampsView.css';

const CHRISTMAS_PRESET_DATES = [
    '2026-12-23',
    '2026-12-24',
    '2027-01-04',
    '2027-01-05',
    '2027-01-07',
    '2027-01-08',
];

const PAYMENT_METHODS: { value: CampPaymentMethod; label: string; icon: React.ReactNode }[] = [
    { value: 'Efectivo', label: 'Efectivo', icon: <Banknote size={16} /> },
    { value: 'Tarjeta', label: 'Tarjeta (Datáfono)', icon: <CreditCard size={16} /> },
    { value: 'Transferencia', label: 'Transferencia', icon: <Landmark size={16} /> },
    { value: 'TPV Virtual', label: 'TPV Virtual', icon: <Smartphone size={16} /> },
];

const formatShortDay = (isoDate: string): string => {
    try {
        const d = parseISO(isoDate);
        if (!isValid(d)) return isoDate;
        return format(d, 'EEE d MMM', { locale: es }).replace(/\./g, '');
    } catch {
        return isoDate;
    }
};

const formatCompactDay = (isoDate: string): string => {
    try {
        const d = parseISO(isoDate);
        if (!isValid(d)) return isoDate;
        return format(d, 'd MMM', { locale: es }).replace(/\./g, '');
    } catch {
        return isoDate;
    }
};

const formatDateTime = (iso: string): string => {
    try {
        const d = parseISO(iso);
        if (!isValid(d)) return iso;
        return format(d, 'dd/MM/yyyy', { locale: es });
    } catch {
        return iso;
    }
};

const formatCurrency = (val: number): string => {
    return `${(Number(val) || 0).toLocaleString('es-ES', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    })} €`;
};

const normalizeSearch = (str?: string | null): string =>
    (str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();

const CampsView: React.FC = () => {
    const { user } = useAuth();
    const { showToast } = useToast();
    const isAdmin = !user || user.role === 'ADMIN';

    const [camps, setCamps] = useState<Camp[]>([]);
    const [selectedCampId, setSelectedCampId] = useState<string>('');
    const [enrollments, setEnrollments] = useState<CampEnrollment[]>([]);
    const [patients, setPatients] = useState<Patient[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadingEnrollments, setLoadingEnrollments] = useState(false);
    const [tablesMissing, setTablesMissing] = useState(false);

    // Filters
    const [selectedDayFilter, setSelectedDayFilter] = useState<string>('ALL');
    const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'PAID'>('ALL');
    const [searchQuery, setSearchQuery] = useState('');
    const [expandedEnrollmentId, setExpandedEnrollmentId] = useState<string | null>(null);

    // Camp Create / Edit Modal
    const [isCampModalOpen, setIsCampModalOpen] = useState(false);
    const [editingCamp, setEditingCamp] = useState<Camp | null>(null);
    const [campName, setCampName] = useState('');
    const [campDescription, setCampDescription] = useState('');
    const [campDates, setCampDates] = useState<string[]>([]);
    const [newDateInput, setNewDateInput] = useState('');
    const [campDailyPrice, setCampDailyPrice] = useState('');
    const [campFullPrice, setCampFullPrice] = useState('');
    const [campMaxCapacity, setCampMaxCapacity] = useState('');
    const [campStatus, setCampStatus] = useState<CampStatus>('Activo');
    const [savingCamp, setSavingCamp] = useState(false);

    // Enrollment Create / Edit Modal
    const [isEnrollModalOpen, setIsEnrollModalOpen] = useState(false);
    const [editingEnrollment, setEditingEnrollment] = useState<CampEnrollment | null>(null);
    const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);
    const [patientSearch, setPatientSearch] = useState('');
    const [isPatientDropdownOpen, setIsPatientDropdownOpen] = useState(false);
    const patientDropdownRef = useRef<HTMLDivElement>(null);
    const [enrollDates, setEnrollDates] = useState<string[]>([]);
    const [enrollTotalAmount, setEnrollTotalAmount] = useState('');
    const [manualAmountTouched, setManualAmountTouched] = useState(false);
    const [enrollNotes, setEnrollNotes] = useState('');
    const [payNowEnabled, setPayNowEnabled] = useState(false);
    const [payNowAmount, setPayNowAmount] = useState('');
    const [payNowMethod, setPayNowMethod] = useState<CampPaymentMethod>('Efectivo');
    const [payNowDate, setPayNowDate] = useState(format(new Date(), 'yyyy-MM-dd'));
    const [payNowNotes, setPayNowNotes] = useState('');
    const [savingEnrollment, setSavingEnrollment] = useState(false);

    // Quick New Patient Modal (for non-patients)
    const [isQuickPatientOpen, setIsQuickPatientOpen] = useState(false);

    // Register Payment Modal
    const [paymentModalEnrollment, setPaymentModalEnrollment] = useState<CampEnrollment | null>(null);
    const [paymentAmount, setPaymentAmount] = useState('');
    const [paymentMethod, setPaymentMethod] = useState<CampPaymentMethod>('Efectivo');
    const [paymentDate, setPaymentDate] = useState(format(new Date(), 'yyyy-MM-dd'));
    const [paymentNotes, setPaymentNotes] = useState('');
    const [savingPayment, setSavingPayment] = useState(false);

    const selectedCamp = useMemo(
        () => camps.find(c => c.id === selectedCampId) || null,
        [camps, selectedCampId]
    );

    const patientsById = useMemo(() => {
        const map = new Map<string, Patient>();
        patients.forEach(p => map.set(p.id, p));
        return map;
    }, [patients]);

    const enrolledPatientIds = useMemo(
        () => new Set(enrollments.map(e => e.patientId)),
        [enrollments]
    );

    // Close patient dropdown on outside click
    useEffect(() => {
        if (!isPatientDropdownOpen) return;
        const onClickOutside = (e: MouseEvent) => {
            if (patientDropdownRef.current && !patientDropdownRef.current.contains(e.target as Node)) {
                setIsPatientDropdownOpen(false);
            }
        };
        document.addEventListener('mousedown', onClickOutside);
        return () => document.removeEventListener('mousedown', onClickOutside);
    }, [isPatientDropdownOpen]);

    // Initial load
    const loadInitialData = async () => {
        setLoading(true);
        setTablesMissing(false);
        try {
            const [campsData, patientsData] = await Promise.all([
                getCamps(),
                getPatients().catch(() => []),
            ]);
            setCamps(campsData);
            setPatients(patientsData);
            if (campsData.length > 0) {
                setSelectedCampId(prev => (prev && campsData.some(c => c.id === prev) ? prev : campsData[0].id));
            } else {
                setSelectedCampId('');
                setEnrollments([]);
            }
        } catch (err: any) {
            console.error('Error loading camps:', err);
            const msg = String(err?.message || err?.code || '');
            if (msg.includes('42P01') || msg.includes('PGRST205') || msg.includes('does not exist') || msg.includes('Could not find the table')) {
                setTablesMissing(true);
            } else {
                showToast('Error al cargar los campus', 'error');
            }
        } finally {
            setLoading(false);
        }
    };

    const loadEnrollments = async (campId: string) => {
        if (!campId) {
            setEnrollments([]);
            return;
        }
        setLoadingEnrollments(true);
        try {
            const data = await getCampEnrollments(campId);
            setEnrollments(data);
        } catch (err) {
            console.error('Error loading enrollments:', err);
            showToast('No se pudieron cargar las inscripciones', 'error');
        } finally {
            setLoadingEnrollments(false);
        }
    };

    useEffect(() => {
        if (user?.role === 'ADMIN') {
            loadInitialData();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user?.role]);

    useEffect(() => {
        if (user?.role === 'ADMIN' && selectedCampId) {
            setSelectedDayFilter('ALL');
            setExpandedEnrollmentId(null);
            loadEnrollments(selectedCampId);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedCampId, user?.role]);

    // KPIs & per-day counters
    const dayCounts = useMemo(() => {
        const map = new Map<string, number>();
        (selectedCamp?.dates || []).forEach(d => map.set(d, 0));
        enrollments.forEach(e => {
            e.selectedDates.forEach(d => {
                map.set(d, (map.get(d) || 0) + 1);
            });
        });
        return map;
    }, [selectedCamp, enrollments]);

    const summary = useMemo(() => {
        const totalEnrolled = enrollments.length;
        const totalExpected = enrollments.reduce((acc, e) => acc + e.totalAmount, 0);
        const totalPaid = enrollments.reduce((acc, e) => acc + e.paidAmount, 0);
        const totalPending = enrollments.reduce((acc, e) => acc + e.pendingAmount, 0);
        const pendingCount = enrollments.filter(e => e.paymentStatus !== 'Pagado').length;
        const paidCount = enrollments.filter(e => e.paymentStatus === 'Pagado').length;
        const maxDayAttendance = Array.from(dayCounts.values()).reduce((m, c) => Math.max(m, c), 0);

        return {
            totalEnrolled,
            totalExpected,
            totalPaid,
            totalPending,
            pendingCount,
            paidCount,
            maxDayAttendance,
        };
    }, [enrollments, dayCounts]);

    // Filtered enrollments
    const filteredEnrollments = useMemo(() => {
        const tokens = normalizeSearch(searchQuery).split(/\s+/).filter(Boolean);
        return enrollments.filter(e => {
            if (selectedDayFilter !== 'ALL' && !e.selectedDates.includes(selectedDayFilter)) {
                return false;
            }
            if (statusFilter === 'PENDING' && e.paymentStatus === 'Pagado') {
                return false;
            }
            if (statusFilter === 'PAID' && e.paymentStatus !== 'Pagado') {
                return false;
            }
            if (tokens.length > 0) {
                const p = patientsById.get(e.patientId);
                const tutorName = p?.tutor1 ? `${p.tutor1.firstName} ${p.tutor1.lastName}` : '';
                const haystack = normalizeSearch(
                    `${e.patientName} ${tutorName} ${p?.phone || ''} ${p?.allergies || ''} ${e.notes || ''}`
                );
                if (!tokens.every(t => haystack.includes(t))) return false;
            }
            return true;
        });
    }, [enrollments, selectedDayFilter, statusFilter, searchQuery, patientsById]);

    // Sorted patients for dropdown
    const filteredPatientsForPicker = useMemo(() => {
        const sorted = [...patients].sort((a, b) =>
            `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`, 'es', { sensitivity: 'base' })
        );
        const tokens = normalizeSearch(patientSearch).split(/\s+/).filter(Boolean);
        if (tokens.length === 0) return sorted.slice(0, 60);
        return sorted.filter(p => {
            const hay = normalizeSearch(
                `${p.firstName} ${p.lastName} ${p.tutor1?.firstName || ''} ${p.tutor1?.lastName || ''} ${p.phone || ''}`
            );
            return tokens.every(t => hay.includes(t));
        }).slice(0, 60);
    }, [patients, patientSearch]);

    // ─── Camp Create / Edit Handlers ─────────────────────────────────────────

    const openNewCampModal = () => {
        setEditingCamp(null);
        setCampName('');
        setCampDescription('');
        setCampDates([]);
        setNewDateInput('');
        setCampDailyPrice('');
        setCampFullPrice('');
        setCampMaxCapacity('');
        setCampStatus('Activo');
        setIsCampModalOpen(true);
    };

    const openEditCampModal = () => {
        if (!selectedCamp) return;
        setEditingCamp(selectedCamp);
        setCampName(selectedCamp.name);
        setCampDescription(selectedCamp.description || '');
        setCampDates([...selectedCamp.dates]);
        setNewDateInput('');
        setCampDailyPrice(selectedCamp.dailyPrice ? String(selectedCamp.dailyPrice) : '');
        setCampFullPrice(selectedCamp.fullPrice ? String(selectedCamp.fullPrice) : '');
        setCampMaxCapacity(selectedCamp.maxCapacity ? String(selectedCamp.maxCapacity) : '');
        setCampStatus(selectedCamp.status);
        setIsCampModalOpen(true);
    };

    const handleAddCampDate = () => {
        if (!newDateInput) return;
        if (!campDates.includes(newDateInput)) {
            setCampDates(prev => [...prev, newDateInput].sort());
        }
        setNewDateInput('');
    };

    const handleRemoveCampDate = (dateToRemove: string) => {
        setCampDates(prev => prev.filter(d => d !== dateToRemove));
    };

    const handleApplyChristmasPreset = () => {
        if (!campName.trim()) setCampName('Campus de Navidad 2026/27');
        setCampDates([...CHRISTMAS_PRESET_DATES]);
    };

    const handleSaveCamp = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!campName.trim()) {
            showToast('Introduce el nombre del campus', 'error');
            return;
        }
        if (campDates.length === 0) {
            showToast('Añade al menos un día al campus', 'error');
            return;
        }

        setSavingCamp(true);
        try {
            const payload = {
                name: campName.trim(),
                description: campDescription.trim(),
                dates: campDates,
                dailyPrice: Number(campDailyPrice) || 0,
                fullPrice: Number(campFullPrice) || 0,
                maxCapacity: campMaxCapacity ? Number(campMaxCapacity) : null,
                status: campStatus,
            };

            if (editingCamp) {
                const updated = await updateCamp(editingCamp.id, payload);
                setCamps(prev => prev.map(c => (c.id === updated.id ? updated : c)));
                showToast('Campus actualizado correctamente', 'success');
            } else {
                const created = await createCamp(payload);
                setCamps(prev => [created, ...prev]);
                setSelectedCampId(created.id);
                showToast('Campus creado correctamente', 'success');
            }
            setIsCampModalOpen(false);
        } catch (err: any) {
            console.error('Error saving camp:', err);
            showToast(`No se pudo guardar el campus: ${err?.message || ''}`, 'error');
        } finally {
            setSavingCamp(false);
        }
    };

    const handleDeleteCurrentCamp = async () => {
        if (!selectedCamp) return;
        const msg =
            enrollments.length > 0
                ? `¿Eliminar "${selectedCamp.name}"? Se borrarán también ${enrollments.length} inscripción(es) y los cobros vinculados en Facturación.`
                : `¿Eliminar "${selectedCamp.name}"?`;
        if (!window.confirm(msg)) return;

        try {
            await deleteCamp(selectedCamp.id);
            const remaining = camps.filter(c => c.id !== selectedCamp.id);
            setCamps(remaining);
            setSelectedCampId(remaining[0]?.id || '');
            setIsCampModalOpen(false);
            showToast('Campus eliminado', 'info');
        } catch (err: any) {
            console.error('Error deleting camp:', err);
            showToast('No se pudo eliminar el campus', 'error');
        }
    };

    // ─── Enrollment Create / Edit Handlers ───────────────────────────────────

    const openNewEnrollmentModal = () => {
        if (!selectedCamp) return;
        setEditingEnrollment(null);
        setSelectedPatient(null);
        setPatientSearch('');
        setIsPatientDropdownOpen(false);
        const defaultDates = [...selectedCamp.dates];
        setEnrollDates(defaultDates);
        const suggested = suggestEnrollmentAmount(selectedCamp, defaultDates);
        setEnrollTotalAmount(suggested > 0 ? String(suggested) : '');
        setManualAmountTouched(false);
        setEnrollNotes('');
        setPayNowEnabled(false);
        setPayNowAmount(suggested > 0 ? String(suggested) : '');
        setPayNowMethod('Efectivo');
        setPayNowDate(format(new Date(), 'yyyy-MM-dd'));
        setPayNowNotes('');
        setIsEnrollModalOpen(true);
    };

    const openEditEnrollmentModal = (enrollment: CampEnrollment) => {
        setEditingEnrollment(enrollment);
        setSelectedPatient(patientsById.get(enrollment.patientId) || null);
        setEnrollDates([...enrollment.selectedDates]);
        setEnrollTotalAmount(String(enrollment.totalAmount));
        setManualAmountTouched(true);
        setEnrollNotes(enrollment.notes || '');
        setPayNowEnabled(false);
        setIsEnrollModalOpen(true);
    };

    const handleToggleEnrollDate = (isoDate: string) => {
        if (!selectedCamp) return;
        const nextDates = enrollDates.includes(isoDate)
            ? enrollDates.filter(d => d !== isoDate)
            : [...enrollDates, isoDate].sort();
        setEnrollDates(nextDates);

        if (!manualAmountTouched) {
            const suggested = suggestEnrollmentAmount(selectedCamp, nextDates);
            setEnrollTotalAmount(suggested > 0 ? String(suggested) : '');
            if (payNowEnabled) {
                setPayNowAmount(suggested > 0 ? String(suggested) : '');
            }
        }
    };

    const handleSelectAllEnrollDates = () => {
        if (!selectedCamp) return;
        const all = [...selectedCamp.dates];
        setEnrollDates(all);
        if (!manualAmountTouched) {
            const suggested = suggestEnrollmentAmount(selectedCamp, all);
            setEnrollTotalAmount(suggested > 0 ? String(suggested) : '');
            if (payNowEnabled) {
                setPayNowAmount(suggested > 0 ? String(suggested) : '');
            }
        }
    };

    const handleSaveEnrollment = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedCamp) return;

        if (enrollDates.length === 0) {
            showToast('Selecciona al menos un día de asistencia', 'error');
            return;
        }

        const totalVal = Number(enrollTotalAmount);
        if (isNaN(totalVal) || totalVal < 0) {
            showToast('Introduce un importe total válido', 'error');
            return;
        }

        setSavingEnrollment(true);
        try {
            if (editingEnrollment) {
                await updateCampEnrollment(editingEnrollment.id, {
                    selectedDates: enrollDates,
                    totalAmount: totalVal,
                    notes: enrollNotes,
                });
                showToast('Inscripción actualizada', 'success');
            } else {
                if (!selectedPatient) {
                    showToast('Selecciona un niño o crea una ficha nueva', 'error');
                    setSavingEnrollment(false);
                    return;
                }
                const fullName = `${selectedPatient.firstName} ${selectedPatient.lastName}`.trim();
                const initialPayVal = payNowEnabled ? Number(payNowAmount) : 0;

                if (payNowEnabled && (isNaN(initialPayVal) || initialPayVal <= 0)) {
                    showToast('Introduce un importe válido para el cobro inicial', 'error');
                    setSavingEnrollment(false);
                    return;
                }

                await createCampEnrollment({
                    campId: selectedCamp.id,
                    campName: selectedCamp.name,
                    patientId: selectedPatient.id,
                    patientName: fullName,
                    selectedDates: enrollDates,
                    totalAmount: totalVal,
                    notes: enrollNotes,
                    initialPayment:
                        payNowEnabled && initialPayVal > 0
                            ? {
                                  amount: initialPayVal,
                                  method: payNowMethod,
                                  paymentDate: payNowDate,
                                  notes:
                                      payNowNotes.trim() ||
                                      (initialPayVal < totalVal ? 'Señal / reserva' : 'Pago completo'),
                              }
                            : undefined,
                });
                showToast(
                    payNowEnabled && initialPayVal > 0
                        ? 'Niño inscrito y cobro registrado en Facturación'
                        : 'Niño inscrito correctamente',
                    'success'
                );
            }

            setIsEnrollModalOpen(false);
            await loadEnrollments(selectedCamp.id);
        } catch (err: any) {
            console.error('Error saving enrollment:', err);
            if (String(err?.code) === '23505') {
                showToast('Este niño ya está inscrito en este campus', 'error');
            } else {
                showToast(`No se pudo guardar la inscripción: ${err?.message || ''}`, 'error');
            }
        } finally {
            setSavingEnrollment(false);
        }
    };

    const handleDeleteEnrollment = async (enrollment: CampEnrollment) => {
        const msg =
            enrollment.payments.length > 0
                ? `¿Eliminar la inscripción de ${enrollment.patientName}? También se eliminarán sus ${enrollment.payments.length} cobro(s) de Facturación.`
                : `¿Eliminar la inscripción de ${enrollment.patientName}?`;
        if (!window.confirm(msg)) return;

        try {
            await deleteCampEnrollment(enrollment.id);
            showToast('Inscripción eliminada', 'info');
            if (selectedCamp) await loadEnrollments(selectedCamp.id);
        } catch (err) {
            console.error('Error deleting enrollment:', err);
            showToast('No se pudo eliminar la inscripción', 'error');
        }
    };

    // ─── Payment Handlers ────────────────────────────────────────────────────

    const openPaymentModal = (enrollment: CampEnrollment) => {
        setPaymentModalEnrollment(enrollment);
        const defaultAmt = enrollment.pendingAmount > 0 ? enrollment.pendingAmount : enrollment.totalAmount;
        setPaymentAmount(defaultAmt > 0 ? String(defaultAmt) : '');
        setPaymentMethod('Efectivo');
        setPaymentDate(format(new Date(), 'yyyy-MM-dd'));
        setPaymentNotes(enrollment.paidAmount > 0 ? 'Pago restante' : '');
    };

    const handleSavePayment = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!paymentModalEnrollment || !selectedCamp) return;

        const amt = Number(paymentAmount);
        if (isNaN(amt) || amt <= 0) {
            showToast('Introduce un importe mayor que 0', 'error');
            return;
        }

        setSavingPayment(true);
        try {
            await addCampPayment({
                enrollmentId: paymentModalEnrollment.id,
                campName: selectedCamp.name,
                patientId: paymentModalEnrollment.patientId,
                patientName: paymentModalEnrollment.patientName,
                amount: amt,
                method: paymentMethod,
                paymentDate,
                notes:
                    paymentNotes.trim() ||
                    (amt >= paymentModalEnrollment.pendingAmount - 0.01 ? 'Pago completo' : 'Pago parcial / señal'),
            });
            showToast('Cobro registrado y añadido a Facturación y Cierre de Caja', 'success');
            setPaymentModalEnrollment(null);
            await loadEnrollments(selectedCamp.id);
        } catch (err: any) {
            console.error('Error adding camp payment:', err);
            showToast(`Error al registrar el cobro: ${err?.message || ''}`, 'error');
        } finally {
            setSavingPayment(false);
        }
    };

    const handleDeletePayment = async (paymentId: string, amount: number) => {
        if (
            !window.confirm(
                `¿Anular este cobro de ${formatCurrency(amount)}? Se eliminará también el movimiento correspondiente en Facturación.`
            )
        ) {
            return;
        }
        try {
            await deleteCampPayment(paymentId);
            showToast('Cobro anulado y retirado de Facturación', 'info');
            if (selectedCamp) await loadEnrollments(selectedCamp.id);
        } catch (err) {
            console.error('Error deleting camp payment:', err);
            showToast('No se pudo anular el cobro', 'error');
        }
    };

    // ─── Excel Export ────────────────────────────────────────────────────────

    const handleExportExcel = () => {
        if (!selectedCamp) return;
        const campDays = selectedCamp.dates;

        const rows = filteredEnrollments.map((e, idx) => {
            const p = patientsById.get(e.patientId);
            const tutor = p?.tutor1
                ? `${p.tutor1.firstName || ''} ${p.tutor1.lastName || ''}`.trim()
                : p?.tutorName || '';
            const isCampOrigin = normalizeSearch(p?.referralSource).includes('campus');

            const row: Record<string, any> = {
                'Nº': idx + 1,
                'Niño/a': e.patientName,
                'Origen': isCampOrigin ? 'Campus' : 'Paciente',
                'Tutor': tutor,
                'Teléfono': p?.phone || p?.tutor1?.phone || '',
                'Alergias': p?.allergies || 'Ninguna',
                'Días reservados': e.selectedDates.length,
            };

            campDays.forEach(d => {
                row[formatCompactDay(d)] = e.selectedDates.includes(d) ? 'SÍ' : '';
            });

            row['Total (€)'] = Number(e.totalAmount.toFixed(2));
            row['Cobrado (€)'] = Number(e.paidAmount.toFixed(2));
            row['Pendiente (€)'] = Number(e.pendingAmount.toFixed(2));
            row['Estado'] = e.paymentStatus;
            row['Notas'] = e.notes || '';
            return row;
        });

        const totalRow: Record<string, any> = {
            'Nº': '',
            'Niño/a': `TOTAL (${filteredEnrollments.length} niños)`,
            'Origen': '',
            'Tutor': '',
            'Teléfono': '',
            'Alergias': '',
            'Días reservados': '',
        };
        campDays.forEach(d => {
            totalRow[formatCompactDay(d)] = filteredEnrollments.filter(e => e.selectedDates.includes(d)).length;
        });
        totalRow['Total (€)'] = Number(filteredEnrollments.reduce((s, e) => s + e.totalAmount, 0).toFixed(2));
        totalRow['Cobrado (€)'] = Number(filteredEnrollments.reduce((s, e) => s + e.paidAmount, 0).toFixed(2));
        totalRow['Pendiente (€)'] = Number(filteredEnrollments.reduce((s, e) => s + e.pendingAmount, 0).toFixed(2));
        totalRow['Estado'] = '';
        totalRow['Notas'] = '';
        rows.push(totalRow);

        const ws = XLSX.utils.json_to_sheet(rows);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Inscripciones Campus');

        const safeName = selectedCamp.name.replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑ]+/g, '_');
        const daySuffix = selectedDayFilter !== 'ALL' ? `_${selectedDayFilter}` : '';
        XLSX.writeFile(wb, `${safeName}${daySuffix}.xlsx`);
        showToast(`Excel descargado (${filteredEnrollments.length} niños)`, 'success');
    };

    const suggestedPriceForCurrentSelection = selectedCamp
        ? suggestEnrollmentAmount(selectedCamp, enrollDates)
        : 0;

    if (!isAdmin) {
        return <Navigate to="/calendar" replace />;
    }

    return (
        <div className="camps-container">
            {/* Header */}
            <div className="camps-header">
                <div className="camps-title-block">
                    <h1>
                        <span className="camps-title-icon">
                            <Sparkles size={20} />
                        </span>
                        Campus y Actividades
                    </h1>
                    <p className="camps-subtitle">
                        Control de inscripciones por días y cobros integrados automáticamente en Facturación y Cierre de Caja
                    </p>
                </div>

                <div className="camps-header-actions">
                    {camps.length > 0 && (
                        <div className="camps-selector-wrap">
                            <CalendarDays size={16} color="#1A5F7A" />
                            <select
                                value={selectedCampId}
                                onChange={e => setSelectedCampId(e.target.value)}
                                aria-label="Seleccionar campus"
                            >
                                {camps.map(c => (
                                    <option key={c.id} value={c.id}>
                                        {c.name} {c.status !== 'Activo' ? `(${c.status})` : ''}
                                    </option>
                                ))}
                            </select>
                            <button
                                type="button"
                                className="camps-icon-btn"
                                onClick={openEditCampModal}
                                title="Configurar días y tarifas de este campus"
                            >
                                <Settings2 size={16} />
                            </button>
                        </div>
                    )}

                    <button type="button" className="camps-btn camps-btn--secondary" onClick={openNewCampModal}>
                        <Plus size={16} />
                        Nuevo Campus
                    </button>

                    {selectedCamp && (
                        <button type="button" className="camps-btn camps-btn--primary" onClick={openNewEnrollmentModal}>
                            <UserPlus size={16} />
                            Inscribir Niño
                        </button>
                    )}
                </div>
            </div>

            {tablesMissing && (
                <div className="camps-setup-banner">
                    <h3>
                        <AlertTriangle size={20} />
                        Falta aplicar la migración en Supabase
                    </h3>
                    <p style={{ margin: '0.25rem 0 0' }}>
                        Ejecuta el archivo SQL{' '}
                        <code>supabase/migrations/20261204100000_create_camps_tables.sql</code> en el SQL Editor de tu proyecto de Supabase para crear las tablas <code>camps</code>, <code>camp_enrollments</code> y <code>camp_payments</code> (con el Campus de Navidad ya preconfigurado).
                    </p>
                </div>
            )}

            {loading ? (
                <div className="camps-table-card">
                    <div className="camps-empty-state">
                        <p>Cargando campus...</p>
                    </div>
                </div>
            ) : !selectedCamp ? (
                <div className="camps-table-card">
                    <div className="camps-empty-state">
                        <CalendarDays size={40} color="#94a3b8" />
                        <h3>Todavía no hay ningún campus creado</h3>
                        <p>
                            Crea el Campus de Navidad (con los días 23, 24 de diciembre y 4, 5, 7, 8 de enero) para empezar a apuntar niños y registrar sus cobros.
                        </p>
                        <button type="button" className="camps-btn camps-btn--primary" onClick={openNewCampModal}>
                            <Plus size={16} />
                            Crear primer Campus
                        </button>
                    </div>
                </div>
            ) : (
                <>
                    {/* 4 KPI Summary Cards */}
                    <div className="camps-kpi-grid">
                        <div className="camps-kpi-card">
                            <div className="camps-kpi-icon camps-kpi-icon--blue">
                                <Users size={22} />
                            </div>
                            <div>
                                <div className="camps-kpi-label">Niños inscritos</div>
                                <div className="camps-kpi-value">{summary.totalEnrolled}</div>
                                <div className="camps-kpi-meta">
                                    {selectedCamp.maxCapacity
                                        ? `Pico diario: ${summary.maxDayAttendance} / ${selectedCamp.maxCapacity} plazas`
                                        : `Máx. por día: ${summary.maxDayAttendance} niño(s)`}
                                </div>
                            </div>
                        </div>

                        <div className="camps-kpi-card">
                            <div className="camps-kpi-icon camps-kpi-icon--slate">
                                <Wallet size={22} />
                            </div>
                            <div>
                                <div className="camps-kpi-label">Total previsto</div>
                                <div className="camps-kpi-value">{formatCurrency(summary.totalExpected)}</div>
                                <div className="camps-kpi-meta">
                                    {summary.paidCount} pagado(s) · {summary.pendingCount} pendiente(s)
                                </div>
                            </div>
                        </div>

                        <div
                            className="camps-kpi-card camps-kpi-card--clickable"
                            onClick={() => setStatusFilter(prev => (prev === 'PAID' ? 'ALL' : 'PAID'))}
                            title="Filtrar inscripciones pagadas"
                        >
                            <div className="camps-kpi-icon camps-kpi-icon--green">
                                <CheckCircle2 size={22} />
                            </div>
                            <div>
                                <div className="camps-kpi-label">Total cobrado</div>
                                <div className="camps-kpi-value" style={{ color: '#15803d' }}>
                                    {formatCurrency(summary.totalPaid)}
                                </div>
                                <div className="camps-kpi-meta">Sumado en Facturación y Caja</div>
                            </div>
                        </div>

                        <div
                            className="camps-kpi-card camps-kpi-card--clickable"
                            onClick={() => setStatusFilter(prev => (prev === 'PENDING' ? 'ALL' : 'PENDING'))}
                            title="Filtrar inscripciones con importe pendiente"
                        >
                            <div className="camps-kpi-icon camps-kpi-icon--amber">
                                <Clock size={22} />
                            </div>
                            <div>
                                <div className="camps-kpi-label">Pendiente de cobrar</div>
                                <div className="camps-kpi-value" style={{ color: summary.totalPending > 0 ? '#b45309' : '#64748b' }}>
                                    {formatCurrency(summary.totalPending)}
                                </div>
                                <div className="camps-kpi-meta">
                                    {summary.pendingCount > 0
                                        ? `${summary.pendingCount} niño(s) con saldo pendiente`
                                        : 'Todo cobrado al 100%'}
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Interactive Days Occupancy Strip */}
                    <div className="camps-days-panel">
                        <div className="camps-days-header">
                            <div className="camps-days-title">
                                <CalendarDays size={16} color="#1A5F7A" />
                                Asistencia por día (pulsa un día para filtrar el listado)
                            </div>
                            <div className="camps-price-badges">
                                {selectedCamp.dailyPrice > 0 && (
                                    <span className="camps-meta-pill">
                                        Día suelto: {formatCurrency(selectedCamp.dailyPrice)}
                                    </span>
                                )}
                                {selectedCamp.fullPrice > 0 && (
                                    <span className="camps-meta-pill">
                                        Campus completo: {formatCurrency(selectedCamp.fullPrice)}
                                    </span>
                                )}
                                {selectedCamp.maxCapacity && (
                                    <span className="camps-meta-pill">
                                        Aforo máx.: {selectedCamp.maxCapacity}/día
                                    </span>
                                )}
                            </div>
                        </div>

                        <div className="camps-days-grid">
                            <button
                                type="button"
                                className={`camps-day-chip ${selectedDayFilter === 'ALL' ? 'camps-day-chip--active' : ''}`}
                                onClick={() => setSelectedDayFilter('ALL')}
                            >
                                <span className="camps-day-chip-date">Todos los días</span>
                                <span className="camps-day-chip-count">{enrollments.length} inscritos</span>
                            </button>

                            {selectedCamp.dates.map(dateStr => {
                                const count = dayCounts.get(dateStr) || 0;
                                const isFull = Boolean(selectedCamp.maxCapacity && count >= selectedCamp.maxCapacity);
                                return (
                                    <button
                                        key={dateStr}
                                        type="button"
                                        className={`camps-day-chip ${
                                            selectedDayFilter === dateStr ? 'camps-day-chip--active' : ''
                                        } ${isFull ? 'camps-day-chip--full' : ''}`}
                                        onClick={() =>
                                            setSelectedDayFilter(prev => (prev === dateStr ? 'ALL' : dateStr))
                                        }
                                    >
                                        <span className="camps-day-chip-date">{formatShortDay(dateStr)}</span>
                                        <span className="camps-day-chip-count">
                                            {selectedCamp.maxCapacity
                                                ? `${count} / ${selectedCamp.maxCapacity} plazas`
                                                : `${count} ${count === 1 ? 'niño' : 'niños'}`}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Main Enrollments Table Card */}
                    <div className="camps-table-card">
                        <div className="camps-toolbar">
                            <div className="camps-search-box">
                                <Search size={16} />
                                <input
                                    type="text"
                                    value={searchQuery}
                                    onChange={e => setSearchQuery(e.target.value)}
                                    placeholder="Buscar niño, tutor, teléfono, alergias..."
                                />
                            </div>

                            <div className="camps-toolbar-right">
                                <div className="camps-filter-pills">
                                    <button
                                        type="button"
                                        className={`camps-filter-pill ${statusFilter === 'ALL' ? 'camps-filter-pill--active' : ''}`}
                                        onClick={() => setStatusFilter('ALL')}
                                    >
                                        Todos ({enrollments.length})
                                    </button>
                                    <button
                                        type="button"
                                        className={`camps-filter-pill ${statusFilter === 'PENDING' ? 'camps-filter-pill--active' : ''}`}
                                        onClick={() => setStatusFilter('PENDING')}
                                    >
                                        Pendientes ({summary.pendingCount})
                                    </button>
                                    <button
                                        type="button"
                                        className={`camps-filter-pill ${statusFilter === 'PAID' ? 'camps-filter-pill--active' : ''}`}
                                        onClick={() => setStatusFilter('PAID')}
                                    >
                                        Pagados ({summary.paidCount})
                                    </button>
                                </div>

                                <button
                                    type="button"
                                    className="camps-btn camps-btn--secondary camps-btn--sm"
                                    onClick={handleExportExcel}
                                    disabled={filteredEnrollments.length === 0}
                                >
                                    <Download size={15} />
                                    Exportar Excel
                                </button>
                            </div>
                        </div>

                        {loadingEnrollments ? (
                            <div className="camps-empty-state">
                                <p>Cargando inscripciones...</p>
                            </div>
                        ) : filteredEnrollments.length === 0 ? (
                            <div className="camps-empty-state">
                                <Users size={38} color="#94a3b8" />
                                <h3>
                                    {enrollments.length === 0
                                        ? 'Aún no hay niños inscritos en este campus'
                                        : 'No hay resultados con los filtros actuales'}
                                </h3>
                                <p>
                                    {enrollments.length === 0
                                        ? 'Pulsa "Inscribir Niño" para seleccionar un paciente existente o crear una ficha nueva en segundos.'
                                        : 'Prueba a limpiar la búsqueda o cambiar el filtro de días o estado de pago.'}
                                </p>
                                {enrollments.length === 0 && (
                                    <button
                                        type="button"
                                        className="camps-btn camps-btn--primary"
                                        onClick={openNewEnrollmentModal}
                                    >
                                        <UserPlus size={16} />
                                        Inscribir primer niño
                                    </button>
                                )}
                            </div>
                        ) : (
                            <div className="camps-table-wrap">
                                <table className="camps-table">
                                    <thead>
                                        <tr>
                                            <th>Niño / Tutor</th>
                                            <th>Días reservados</th>
                                            <th>Total</th>
                                            <th>Cobrado</th>
                                            <th>Pendiente</th>
                                            <th>Estado</th>
                                            <th style={{ textAlign: 'right' }}>Acciones</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filteredEnrollments.map(enrollment => {
                                            const patient = patientsById.get(enrollment.patientId);
                                            const tutorName = patient?.tutor1
                                                ? `${patient.tutor1.firstName || ''} ${patient.tutor1.lastName || ''}`.trim()
                                                : patient?.tutorName || '';
                                            const phone = patient?.phone || patient?.tutor1?.phone || '';
                                            const isCampOrigin = normalizeSearch(patient?.referralSource).includes('campus');
                                            const isAllDays =
                                                selectedCamp.dates.length > 0 &&
                                                enrollment.selectedDates.length === selectedCamp.dates.length;
                                            const isExpanded = expandedEnrollmentId === enrollment.id;

                                            return (
                                                <React.Fragment key={enrollment.id}>
                                                    <tr>
                                                        <td>
                                                            <div className="camps-child-cell">
                                                                <div className="camps-child-name-row">
                                                                    <span className="camps-child-name">
                                                                        {enrollment.patientName}
                                                                    </span>
                                                                    <span
                                                                        className={`camps-origin-tag ${
                                                                            isCampOrigin
                                                                                ? 'camps-origin-tag--camp'
                                                                                : 'camps-origin-tag--patient'
                                                                        }`}
                                                                    >
                                                                        {isCampOrigin ? 'Campus' : 'Paciente'}
                                                                    </span>
                                                                </div>
                                                                {(tutorName || phone) && (
                                                                    <div className="camps-child-meta">
                                                                        {tutorName && <span>Tutor: {tutorName}</span>}
                                                                        {phone && (
                                                                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                                                                                <Phone size={11} /> {phone}
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                )}
                                                                {patient?.allergies &&
                                                                    normalizeSearch(patient.allergies) !== 'ninguna' && (
                                                                        <span className="camps-allergy-badge">
                                                                            <AlertTriangle size={11} />
                                                                            Alergias: {patient.allergies}
                                                                        </span>
                                                                    )}
                                                                {enrollment.notes && (
                                                                    <div className="camps-note-text">{enrollment.notes}</div>
                                                                )}
                                                            </div>
                                                        </td>

                                                        <td>
                                                            <div className="camps-mini-dates">
                                                                {isAllDays ? (
                                                                    <span className="camps-mini-date-pill camps-mini-date-pill--all">
                                                                        Todos ({enrollment.selectedDates.length} días)
                                                                    </span>
                                                                ) : (
                                                                    enrollment.selectedDates.map(d => (
                                                                        <span key={d} className="camps-mini-date-pill">
                                                                            {formatCompactDay(d)}
                                                                        </span>
                                                                    ))
                                                                )}
                                                            </div>
                                                        </td>

                                                        <td>
                                                            <span className="camps-money">
                                                                {formatCurrency(enrollment.totalAmount)}
                                                            </span>
                                                        </td>

                                                        <td>
                                                            <span
                                                                className={`camps-money ${
                                                                    enrollment.paidAmount > 0
                                                                        ? 'camps-money--paid'
                                                                        : 'camps-money--zero'
                                                                }`}
                                                            >
                                                                {formatCurrency(enrollment.paidAmount)}
                                                            </span>
                                                        </td>

                                                        <td>
                                                            <span
                                                                className={`camps-money ${
                                                                    enrollment.pendingAmount > 0
                                                                        ? 'camps-money--pending'
                                                                        : 'camps-money--zero'
                                                                }`}
                                                            >
                                                                {formatCurrency(enrollment.pendingAmount)}
                                                            </span>
                                                        </td>

                                                        <td>
                                                            <span
                                                                className={`camps-status-badge camps-status-badge--${enrollment.paymentStatus}`}
                                                            >
                                                                {enrollment.paymentStatus}
                                                            </span>
                                                        </td>

                                                        <td>
                                                            <div className="camps-row-actions">
                                                                {enrollment.paymentStatus !== 'Pagado' && (
                                                                    <button
                                                                        type="button"
                                                                        className="camps-btn camps-btn--success camps-btn--sm"
                                                                        onClick={() => openPaymentModal(enrollment)}
                                                                        title="Registrar cobro total o parcial"
                                                                    >
                                                                        <Receipt size={14} />
                                                                        Cobrar
                                                                    </button>
                                                                )}

                                                                <button
                                                                    type="button"
                                                                    className="camps-btn camps-btn--secondary camps-btn--sm"
                                                                    onClick={() =>
                                                                        setExpandedEnrollmentId(prev =>
                                                                            prev === enrollment.id ? null : enrollment.id
                                                                        )
                                                                    }
                                                                    title="Ver historial de pagos"
                                                                >
                                                                    Pagos ({enrollment.payments.length})
                                                                    {isExpanded ? (
                                                                        <ChevronUp size={14} />
                                                                    ) : (
                                                                        <ChevronDown size={14} />
                                                                    )}
                                                                </button>

                                                                <button
                                                                    type="button"
                                                                    className="camps-icon-btn"
                                                                    onClick={() => openEditEnrollmentModal(enrollment)}
                                                                    title="Editar días, importe o notas"
                                                                >
                                                                    <Edit2 size={15} />
                                                                </button>

                                                                <button
                                                                    type="button"
                                                                    className="camps-icon-btn camps-icon-btn--danger"
                                                                    onClick={() => handleDeleteEnrollment(enrollment)}
                                                                    title="Eliminar inscripción"
                                                                >
                                                                    <Trash2 size={15} />
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </tr>

                                                    {isExpanded && (
                                                        <tr className="camps-payments-row">
                                                            <td colSpan={7}>
                                                                <div className="camps-payments-box">
                                                                    <div className="camps-payments-box-header">
                                                                        <span>
                                                                            Historial de cobros de {enrollment.patientName}
                                                                        </span>
                                                                        <button
                                                                            type="button"
                                                                            className="camps-btn camps-btn--primary camps-btn--sm"
                                                                            onClick={() => openPaymentModal(enrollment)}
                                                                        >
                                                                            <Plus size={14} />
                                                                            Añadir cobro
                                                                        </button>
                                                                    </div>

                                                                    {enrollment.payments.length === 0 ? (
                                                                        <div style={{ fontSize: '0.83rem', color: '#64748b' }}>
                                                                            Todavía no se ha registrado ningún cobro para esta inscripción.
                                                                        </div>
                                                                    ) : (
                                                                        <div className="camps-payments-list">
                                                                            {enrollment.payments.map(pay => (
                                                                                <div key={pay.id} className="camps-payment-item">
                                                                                    <div className="camps-payment-item-left">
                                                                                        <strong>{formatCurrency(pay.amount)}</strong>
                                                                                        <span className="camps-method-pill">
                                                                                            {pay.method}
                                                                                        </span>
                                                                                        <span style={{ color: '#64748b' }}>
                                                                                            Fecha: {formatDateTime(pay.paymentDate)}
                                                                                        </span>
                                                                                        {pay.notes && (
                                                                                            <span style={{ color: '#475569' }}>
                                                                                                · {pay.notes}
                                                                                            </span>
                                                                                        )}
                                                                                        {pay.transactionId && (
                                                                                            <span className="camps-synced-pill">
                                                                                                En Facturación / Caja
                                                                                            </span>
                                                                                        )}
                                                                                    </div>
                                                                                    <button
                                                                                        type="button"
                                                                                        className="camps-icon-btn camps-icon-btn--danger"
                                                                                        onClick={() =>
                                                                                            handleDeletePayment(pay.id, pay.amount)
                                                                                        }
                                                                                        title="Anular este cobro"
                                                                                    >
                                                                                        <Trash2 size={15} />
                                                                                    </button>
                                                                                </div>
                                                                            ))}
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    )}
                                                </React.Fragment>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                </>
            )}

            {/* ─── MODAL: CREAR / EDITAR CAMPUS ──────────────────────────────── */}
            {isCampModalOpen && (
                <div className="camps-modal-overlay" onClick={() => setIsCampModalOpen(false)}>
                    <div className="camps-modal" onClick={e => e.stopPropagation()}>
                        <div className="camps-modal-header">
                            <div className="camps-modal-title-group">
                                <div className="camps-modal-icon">
                                    <CalendarDays size={20} />
                                </div>
                                <div>
                                    <h3>{editingCamp ? 'Configurar Campus' : 'Crear Nuevo Campus'}</h3>
                                    <p>Define los días disponibles y tarifas orientativas (siempre editables por niño)</p>
                                </div>
                            </div>
                            <button
                                type="button"
                                className="camps-icon-btn"
                                onClick={() => setIsCampModalOpen(false)}
                            >
                                <X size={20} />
                            </button>
                        </div>

                        <form onSubmit={handleSaveCamp} className="camps-modal-body">
                            <div className="camps-form-grid-2">
                                <div className="camps-field">
                                    <label>Nombre del Campus *</label>
                                    <input
                                        required
                                        type="text"
                                        value={campName}
                                        onChange={e => setCampName(e.target.value)}
                                        placeholder="Ej: Campus de Navidad 2026/27"
                                    />
                                </div>
                                <div className="camps-field">
                                    <label>Estado</label>
                                    <select
                                        value={campStatus}
                                        onChange={e => setCampStatus(e.target.value as CampStatus)}
                                    >
                                        <option value="Activo">Activo</option>
                                        <option value="Cerrado">Cerrado</option>
                                        <option value="Archivado">Archivado</option>
                                    </select>
                                </div>
                            </div>

                            <div className="camps-field">
                                <label>Descripción / horario (opcional)</label>
                                <input
                                    type="text"
                                    value={campDescription}
                                    onChange={e => setCampDescription(e.target.value)}
                                    placeholder="Ej: Horario de 9:00 a 14:00 · Descuento 10% hermanos"
                                />
                            </div>

                            <div className="camps-field">
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                                    <label style={{ margin: 0 }}>Días del campus *</label>
                                    <button
                                        type="button"
                                        className="camps-btn camps-btn--secondary camps-btn--sm"
                                        onClick={handleApplyChristmasPreset}
                                    >
                                        <Sparkles size={13} />
                                        Cargar días Navidad (23-24 dic · 4-5-7-8 ene)
                                    </button>
                                </div>

                                <div style={{ display: 'flex', gap: '0.5rem' }}>
                                    <input
                                        type="date"
                                        value={newDateInput}
                                        onChange={e => setNewDateInput(e.target.value)}
                                        style={{ flex: 1 }}
                                    />
                                    <button
                                        type="button"
                                        className="camps-btn camps-btn--secondary"
                                        onClick={handleAddCampDate}
                                        disabled={!newDateInput}
                                    >
                                        <Plus size={15} />
                                        Añadir día
                                    </button>
                                </div>

                                {campDates.length > 0 && (
                                    <div className="camps-date-tags" style={{ marginTop: '0.35rem' }}>
                                        {campDates.map(d => (
                                            <span key={d} className="camps-date-tag">
                                                {formatShortDay(d)}
                                                <button
                                                    type="button"
                                                    onClick={() => handleRemoveCampDate(d)}
                                                    aria-label={`Quitar ${d}`}
                                                >
                                                    <X size={13} />
                                                </button>
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </div>

                            <div className="camps-form-grid-3">
                                <div className="camps-field">
                                    <label>Precio día suelto (€)</label>
                                    <input
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={campDailyPrice}
                                        onChange={e => setCampDailyPrice(e.target.value)}
                                        placeholder="0.00"
                                    />
                                </div>
                                <div className="camps-field">
                                    <label>Precio completo (€)</label>
                                    <input
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={campFullPrice}
                                        onChange={e => setCampFullPrice(e.target.value)}
                                        placeholder="0.00"
                                    />
                                </div>
                                <div className="camps-field">
                                    <label>Plazas máx. / día</label>
                                    <input
                                        type="number"
                                        min="1"
                                        step="1"
                                        value={campMaxCapacity}
                                        onChange={e => setCampMaxCapacity(e.target.value)}
                                        placeholder="Sin límite"
                                    />
                                </div>
                            </div>

                            <div className="camps-modal-footer" style={{ justifyContent: editingCamp ? 'space-between' : 'flex-end' }}>
                                {editingCamp && (
                                    <button
                                        type="button"
                                        className="camps-btn camps-btn--danger"
                                        onClick={handleDeleteCurrentCamp}
                                    >
                                        <Trash2 size={15} />
                                        Eliminar campus
                                    </button>
                                )}
                                <div style={{ display: 'flex', gap: '0.6rem' }}>
                                    <button
                                        type="button"
                                        className="camps-btn camps-btn--secondary"
                                        onClick={() => setIsCampModalOpen(false)}
                                    >
                                        Cancelar
                                    </button>
                                    <button
                                        type="submit"
                                        className="camps-btn camps-btn--primary"
                                        disabled={savingCamp}
                                    >
                                        {savingCamp ? 'Guardando...' : editingCamp ? 'Guardar cambios' : 'Crear Campus'}
                                    </button>
                                </div>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* ─── MODAL: INSCRIBIR NIÑO / EDITAR INSCRIPCIÓN ───────────────── */}
            {isEnrollModalOpen && selectedCamp && (
                <div className="camps-modal-overlay" onClick={() => setIsEnrollModalOpen(false)}>
                    <div className="camps-modal" onClick={e => e.stopPropagation()}>
                        <div className="camps-modal-header">
                            <div className="camps-modal-title-group">
                                <div className="camps-modal-icon">
                                    <UserPlus size={20} />
                                </div>
                                <div>
                                    <h3>
                                        {editingEnrollment
                                            ? `Editar inscripción · ${editingEnrollment.patientName}`
                                            : `Inscribir niño en ${selectedCamp.name}`}
                                    </h3>
                                    <p>
                                        {editingEnrollment
                                            ? 'Modifica los días reservados, importe total u observaciones'
                                            : 'Busca un paciente existente o crea una ficha nueva si es externo'}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                className="camps-icon-btn"
                                onClick={() => setIsEnrollModalOpen(false)}
                            >
                                <X size={20} />
                            </button>
                        </div>

                        <form onSubmit={handleSaveEnrollment} className="camps-modal-body">
                            {!editingEnrollment && (
                                <div className="camps-field">
                                    <label>Niño / Paciente *</label>
                                    {selectedPatient ? (
                                        <div className="camps-selected-patient-card">
                                            <div>
                                                <div style={{ fontWeight: 800, color: '#0f172a' }}>
                                                    {selectedPatient.firstName} {selectedPatient.lastName}
                                                </div>
                                                <div style={{ fontSize: '0.78rem', color: '#475569' }}>
                                                    {selectedPatient.tutor1?.firstName
                                                        ? `Tutor: ${selectedPatient.tutor1.firstName} ${selectedPatient.tutor1.lastName}`
                                                        : 'Sin tutor registrado'}
                                                    {selectedPatient.phone ? ` · ${selectedPatient.phone}` : ''}
                                                    {selectedPatient.allergies ? ` · Alergias: ${selectedPatient.allergies}` : ''}
                                                </div>
                                            </div>
                                            <button
                                                type="button"
                                                className="camps-btn camps-btn--secondary camps-btn--sm"
                                                onClick={() => {
                                                    setSelectedPatient(null);
                                                    setPatientSearch('');
                                                }}
                                            >
                                                Cambiar
                                            </button>
                                        </div>
                                    ) : (
                                        <div className="camps-patient-picker" ref={patientDropdownRef}>
                                            <div className="camps-patient-picker-row">
                                                <div className="camps-input-with-icon" style={{ flex: 1 }}>
                                                    <Search size={15} />
                                                    <input
                                                        type="text"
                                                        value={patientSearch}
                                                        onFocus={() => setIsPatientDropdownOpen(true)}
                                                        onChange={e => {
                                                            setPatientSearch(e.target.value);
                                                            setIsPatientDropdownOpen(true);
                                                        }}
                                                        placeholder="Buscar paciente por nombre, tutor o teléfono..."
                                                    />
                                                </div>
                                                <button
                                                    type="button"
                                                    className="camps-btn camps-btn--secondary"
                                                    onClick={() => setIsQuickPatientOpen(true)}
                                                >
                                                    <UserPlus size={15} />
                                                    Nueva ficha
                                                </button>
                                            </div>

                                            {isPatientDropdownOpen && (
                                                <div className="camps-patient-dropdown">
                                                    {filteredPatientsForPicker.length === 0 ? (
                                                        <div style={{ padding: '0.85rem', textAlign: 'center', fontSize: '0.84rem', color: '#64748b' }}>
                                                            No se encontró ningún paciente con "{patientSearch}".{' '}
                                                            <button
                                                                type="button"
                                                                style={{
                                                                    border: 'none',
                                                                    background: 'none',
                                                                    color: '#1A5F7A',
                                                                    fontWeight: 800,
                                                                    cursor: 'pointer',
                                                                    textDecoration: 'underline',
                                                                }}
                                                                onClick={() => {
                                                                    setIsPatientDropdownOpen(false);
                                                                    setIsQuickPatientOpen(true);
                                                                }}
                                                            >
                                                                Crear nueva ficha
                                                            </button>
                                                        </div>
                                                    ) : (
                                                        filteredPatientsForPicker.map(p => {
                                                            const already = enrolledPatientIds.has(p.id);
                                                            const tutor = p.tutor1?.firstName
                                                                ? `${p.tutor1.firstName} ${p.tutor1.lastName}`.trim()
                                                                : '';
                                                            return (
                                                                <button
                                                                    key={p.id}
                                                                    type="button"
                                                                    className="camps-patient-option"
                                                                    disabled={already}
                                                                    onClick={() => {
                                                                        setSelectedPatient(p);
                                                                        setIsPatientDropdownOpen(false);
                                                                    }}
                                                                >
                                                                    <div>
                                                                        <div style={{ fontWeight: 700, color: '#0f172a' }}>
                                                                            {p.firstName} {p.lastName}
                                                                        </div>
                                                                        <div style={{ fontSize: '0.75rem', color: '#64748b' }}>
                                                                            {tutor ? `Tutor: ${tutor}` : ''}
                                                                            {tutor && p.phone ? ' · ' : ''}
                                                                            {p.phone || ''}
                                                                        </div>
                                                                    </div>
                                                                    {already ? (
                                                                        <span className="camps-meta-pill">Ya inscrito</span>
                                                                    ) : (
                                                                        <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#1A5F7A' }}>
                                                                            Seleccionar
                                                                        </span>
                                                                    )}
                                                                </button>
                                                            );
                                                        })
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Day selector */}
                            <div className="camps-field">
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                                    <label style={{ margin: 0 }}>
                                        Días reservados ({enrollDates.length} de {selectedCamp.dates.length}) *
                                    </label>
                                    <div style={{ display: 'flex', gap: '0.35rem' }}>
                                        <button
                                            type="button"
                                            className="camps-btn camps-btn--secondary camps-btn--sm"
                                            onClick={handleSelectAllEnrollDates}
                                        >
                                            Todos los días
                                        </button>
                                        <button
                                            type="button"
                                            className="camps-btn camps-btn--secondary camps-btn--sm"
                                            onClick={() => setEnrollDates([])}
                                        >
                                            Ninguno
                                        </button>
                                    </div>
                                </div>

                                <div className="camps-select-days-grid">
                                    {selectedCamp.dates.map(dateStr => {
                                        const isSelected = enrollDates.includes(dateStr);
                                        return (
                                            <button
                                                key={dateStr}
                                                type="button"
                                                className={`camps-select-day-btn ${
                                                    isSelected ? 'camps-select-day-btn--selected' : ''
                                                }`}
                                                onClick={() => handleToggleEnrollDate(dateStr)}
                                            >
                                                {formatShortDay(dateStr)}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* Total amount & notes */}
                            <div className="camps-form-grid-2">
                                <div className="camps-field">
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <label style={{ margin: 0 }}>Importe total (€) *</label>
                                        {suggestedPriceForCurrentSelection > 0 &&
                                            Number(enrollTotalAmount) !== suggestedPriceForCurrentSelection && (
                                                <button
                                                    type="button"
                                                    style={{
                                                        border: 'none',
                                                        background: 'none',
                                                        color: '#1A5F7A',
                                                        fontSize: '0.73rem',
                                                        fontWeight: 700,
                                                        cursor: 'pointer',
                                                    }}
                                                    onClick={() => {
                                                        setEnrollTotalAmount(String(suggestedPriceForCurrentSelection));
                                                        setManualAmountTouched(false);
                                                    }}
                                                >
                                                    Usar tarifa ({formatCurrency(suggestedPriceForCurrentSelection)})
                                                </button>
                                            )}
                                    </div>
                                    <input
                                        required
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={enrollTotalAmount}
                                        onChange={e => {
                                            setEnrollTotalAmount(e.target.value);
                                            setManualAmountTouched(true);
                                            if (payNowEnabled && !payNowAmount) {
                                                setPayNowAmount(e.target.value);
                                            }
                                        }}
                                        placeholder="Ej: 120.00"
                                    />
                                </div>

                                <div className="camps-field">
                                    <label>Observaciones (recogida, descuento...)</label>
                                    <input
                                        type="text"
                                        value={enrollNotes}
                                        onChange={e => setEnrollNotes(e.target.value)}
                                        placeholder="Ej: Recoge abuela, dto. hermano"
                                    />
                                </div>
                            </div>

                            {/* Optional immediate payment on new enrollment */}
                            {!editingEnrollment && (
                                <div className="camps-initial-pay-box">
                                    <label
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '0.55rem',
                                            cursor: 'pointer',
                                            fontSize: '0.87rem',
                                            fontWeight: 700,
                                            color: '#0f172a',
                                        }}
                                    >
                                        <input
                                            type="checkbox"
                                            checked={payNowEnabled}
                                            onChange={e => {
                                                const checked = e.target.checked;
                                                setPayNowEnabled(checked);
                                                if (checked && !payNowAmount && enrollTotalAmount) {
                                                    setPayNowAmount(enrollTotalAmount);
                                                }
                                            }}
                                            style={{ width: 17, height: 17 }}
                                        />
                                        Registrar un cobro ahora mismo (pago total o señal)
                                    </label>

                                    {payNowEnabled && (
                                        <>
                                            <div className="camps-form-grid-3">
                                                <div className="camps-field">
                                                    <label>Importe cobrado (€) *</label>
                                                    <input
                                                        required
                                                        type="number"
                                                        min="0.01"
                                                        step="0.01"
                                                        value={payNowAmount}
                                                        onChange={e => setPayNowAmount(e.target.value)}
                                                        placeholder="Ej: 50.00"
                                                    />
                                                </div>
                                                <div className="camps-field">
                                                    <label>Forma de pago</label>
                                                    <select
                                                        value={payNowMethod}
                                                        onChange={e =>
                                                            setPayNowMethod(e.target.value as CampPaymentMethod)
                                                        }
                                                    >
                                                        {PAYMENT_METHODS.map(m => (
                                                            <option key={m.value} value={m.value}>
                                                                {m.label}
                                                            </option>
                                                        ))}
                                                    </select>
                                                </div>
                                                <div className="camps-field">
                                                    <label>Fecha de cobro</label>
                                                    <input
                                                        type="date"
                                                        value={payNowDate}
                                                        onChange={e => setPayNowDate(e.target.value)}
                                                    />
                                                </div>
                                            </div>
                                            <div className="camps-field">
                                                <label>Concepto del cobro (opcional)</label>
                                                <input
                                                    type="text"
                                                    value={payNowNotes}
                                                    onChange={e => setPayNowNotes(e.target.value)}
                                                    placeholder="Ej: Señal de reserva, Pago completo..."
                                                />
                                            </div>
                                            <div className="camps-info-box">
                                                <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                                                <span>
                                                    Este cobro se anotará automáticamente en <strong>Facturación</strong> y sumará en el <strong>Cierre de Caja</strong> del día seleccionado.
                                                </span>
                                            </div>
                                        </>
                                    )}
                                </div>
                            )}

                            <div className="camps-modal-footer">
                                <button
                                    type="button"
                                    className="camps-btn camps-btn--secondary"
                                    onClick={() => setIsEnrollModalOpen(false)}
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="submit"
                                    className="camps-btn camps-btn--primary"
                                    disabled={savingEnrollment || (!editingEnrollment && !selectedPatient)}
                                >
                                    {savingEnrollment
                                        ? 'Guardando...'
                                        : editingEnrollment
                                        ? 'Guardar cambios'
                                        : payNowEnabled
                                        ? 'Inscribir y cobrar'
                                        : 'Guardar inscripción'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* ─── MODAL: REGISTRAR COBRO (TOTAL O PARCIAL) ──────────────────── */}
            {paymentModalEnrollment && selectedCamp && (
                <div className="camps-modal-overlay" onClick={() => setPaymentModalEnrollment(null)}>
                    <div className="camps-modal camps-modal--sm" onClick={e => e.stopPropagation()}>
                        <div className="camps-modal-header">
                            <div className="camps-modal-title-group">
                                <div className="camps-modal-icon" style={{ background: '#dcfce7', color: '#15803d' }}>
                                    <Receipt size={20} />
                                </div>
                                <div>
                                    <h3>Registrar Cobro</h3>
                                    <p>
                                        {paymentModalEnrollment.patientName} · {selectedCamp.name}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                className="camps-icon-btn"
                                onClick={() => setPaymentModalEnrollment(null)}
                            >
                                <X size={20} />
                            </button>
                        </div>

                        <form onSubmit={handleSavePayment} className="camps-modal-body">
                            <div className="camps-pay-summary-bar">
                                <div>
                                    <span>Total</span>
                                    <strong>{formatCurrency(paymentModalEnrollment.totalAmount)}</strong>
                                </div>
                                <div>
                                    <span>Ya cobrado</span>
                                    <strong style={{ color: '#15803d' }}>
                                        {formatCurrency(paymentModalEnrollment.paidAmount)}
                                    </strong>
                                </div>
                                <div>
                                    <span>Pendiente</span>
                                    <strong style={{ color: '#b45309' }}>
                                        {formatCurrency(paymentModalEnrollment.pendingAmount)}
                                    </strong>
                                </div>
                            </div>

                            <div className="camps-form-grid-2">
                                <div className="camps-field">
                                    <label>Importe a cobrar (€) *</label>
                                    <input
                                        required
                                        type="number"
                                        min="0.01"
                                        step="0.01"
                                        value={paymentAmount}
                                        onChange={e => setPaymentAmount(e.target.value)}
                                        placeholder="0.00"
                                        autoFocus
                                    />
                                    {paymentModalEnrollment.pendingAmount > 0 &&
                                        Number(paymentAmount) !== paymentModalEnrollment.pendingAmount && (
                                            <button
                                                type="button"
                                                style={{
                                                    border: 'none',
                                                    background: 'none',
                                                    color: '#1A5F7A',
                                                    fontSize: '0.75rem',
                                                    fontWeight: 700,
                                                    cursor: 'pointer',
                                                    textAlign: 'left',
                                                    padding: 0,
                                                }}
                                                onClick={() =>
                                                    setPaymentAmount(String(paymentModalEnrollment.pendingAmount))
                                                }
                                            >
                                                Rellenar pendiente exacto ({formatCurrency(paymentModalEnrollment.pendingAmount)})
                                            </button>
                                        )}
                                </div>

                                <div className="camps-field">
                                    <label>Fecha real de cobro *</label>
                                    <input
                                        required
                                        type="date"
                                        value={paymentDate}
                                        onChange={e => setPaymentDate(e.target.value)}
                                    />
                                </div>
                            </div>

                            <div className="camps-field">
                                <label>Forma de pago *</label>
                                <div className="camps-method-grid">
                                    {PAYMENT_METHODS.map(m => (
                                        <button
                                            key={m.value}
                                            type="button"
                                            className={`camps-method-btn ${
                                                paymentMethod === m.value ? 'camps-method-btn--active' : ''
                                            }`}
                                            onClick={() => setPaymentMethod(m.value)}
                                        >
                                            {m.icon}
                                            {m.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="camps-field">
                                <label>Nota / concepto (opcional)</label>
                                <input
                                    type="text"
                                    value={paymentNotes}
                                    onChange={e => setPaymentNotes(e.target.value)}
                                    placeholder="Ej: Señal reserva, Resto pendiente, Pago completo..."
                                />
                            </div>

                            <div className="camps-info-box">
                                <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                                <span>
                                    El cobro se registrará automáticamente en <strong>Facturación</strong> con la fecha y forma de pago elegidas para cuadrar el <strong>Cierre de Caja Diario</strong> y la <strong>Conciliación</strong>.
                                </span>
                            </div>

                            <div className="camps-modal-footer">
                                <button
                                    type="button"
                                    className="camps-btn camps-btn--secondary"
                                    onClick={() => setPaymentModalEnrollment(null)}
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="submit"
                                    className="camps-btn camps-btn--success"
                                    disabled={savingPayment || !paymentAmount || Number(paymentAmount) <= 0}
                                >
                                    {savingPayment ? 'Registrando...' : 'Confirmar cobro'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* ─── MODAL: ALTA RÁPIDA DE NIÑO NO PACIENTE ────────────────────── */}
            <QuickCampPatientModal
                isOpen={isQuickPatientOpen}
                onClose={() => setIsQuickPatientOpen(false)}
                initialName={patientSearch}
                referralSource={
                    selectedCamp?.name && !normalizeSearch(selectedCamp.name).includes('navidad')
                        ? selectedCamp.name
                        : 'Campus de Navidad'
                }
                onSuccess={newPatient => {
                    setPatients(prev => [newPatient, ...prev]);
                    setSelectedPatient(newPatient);
                    setPatientSearch('');
                }}
            />
        </div>
    );
};

export default CampsView;
