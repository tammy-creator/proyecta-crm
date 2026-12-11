import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    format,
    parseISO,
    isValid
} from 'date-fns';
import { es } from 'date-fns/locale';
import { supabase } from '../../lib/supabase';
import {
    Search,
    Calendar as CalendarIcon,
    User,
    Clock,
    AlertTriangle,
    X,
    Eye,
    ExternalLink,
    Lock,
    Stethoscope,
    FileText,
    CreditCard,
    Wallet,
    Send,
    CalendarClock,
    AlertCircle,
    Filter,
    Link as LinkIcon,
    Tag,
    RefreshCw,
    Ban,
    Trash2,
    CheckSquare
} from 'lucide-react';
import { getAppointments, updateAppointment, deleteAppointmentsBatch, subscribeToCalendarSync } from './service';
import {
    getTransactionsByAppointmentIds,
    getCreditAndSaldoTransactions,
    createTransaction,
    updateTransaction,
    isNonClinicalSession,
    computePatientBalances
} from '../billing/service';
import { type Transaction } from '../billing/types';
import { type Appointment, type AppointmentStatus } from './types';
import { classifyAppointment, type PatientLookupItem } from './appointmentClassifier';
import { getPatientsForRegistry, type RegistryPatientSummary } from '../patients/service';
import { hasActiveDiscount, formatDiscountBadge, formatDiscountDescription, calculateDiscountedPrice } from '../patients/discountUtils';
import { getServices } from '../admin/service';
import { type ClinicalService } from '../admin/types';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../hooks/useToast';
import Card from '../../components/ui/Card';
import './AppointmentRegistry.css';

const AppointmentRegistry: React.FC = () => {
    const { isRole, user } = useAuth();
    const navigate = useNavigate();
    const { showToast } = useToast();

    const [initialLoading, setInitialLoading] = useState(true);
    const [isFetching, setIsFetching] = useState(false);
    const [hasRemoteUpdates, setHasRemoteUpdates] = useState(false);
    const [appointments, setAppointments] = useState<Appointment[]>([]);
    const [transactions, setTransactions] = useState<Transaction[]>([]);
    const [saldoTransactions, setSaldoTransactions] = useState<Transaction[]>([]);
    const [patientsList, setPatientsList] = useState<PatientLookupItem[]>([]);
    const [fullPatients, setFullPatients] = useState<RegistryPatientSummary[]>([]);
    const [clinicalServices, setClinicalServices] = useState<ClinicalService[]>([]);

    // Filters
    const [viewCategory, setViewCategory] = useState<'CLINICAL' | 'POSSIBLE_PATIENT' | 'ABSENCE_NOTICE' | 'OPERATIONAL_BLOCK' | 'ALL'>('CLINICAL');
    const [startDate, setStartDate] = useState(format(new Date(), 'yyyy-MM-dd'));
    const [endDate, setEndDate] = useState(format(new Date(), 'yyyy-MM-dd'));
    const [searchTerm, setSearchTerm] = useState('');
    const [statusFilter, setStatusFilter] = useState<string>('ALL');
    const [therapistFilter, setTherapistFilter] = useState<string>('ALL');
    const [paymentFilter, setPaymentFilter] = useState<string>('ALL');

    // Modal
    const [selectedAppt, setSelectedAppt] = useState<Appointment | null>(null);
    const [isModalOpen, setIsModalOpen] = useState(false);

    // Multi-select & bulk actions (solo Admin)
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [bulkStatusValue, setBulkStatusValue] = useState<string>('');
    const [bulkPaymentValue, setBulkPaymentValue] = useState<string>('');
    const [isBulkProcessing, setIsBulkProcessing] = useState(false);
    const [isBulkCancelModalOpen, setIsBulkCancelModalOpen] = useState(false);
    const [bulkCancelMode, setBulkCancelMode] = useState<'cancel' | 'delete'>('cancel');
    const [bulkCancelReason, setBulkCancelReason] = useState('');
    const lastSelectedIndexRef = useRef<number | null>(null);
    const selectAllCheckboxRef = useRef<HTMLInputElement | null>(null);

    // Refs for race-condition protection & suppressing self-triggered realtime echoes
    const fetchRequestIdRef = useRef(0);
    const hasLoadedOnceRef = useRef(false);
    const lastLocalMutationAtRef = useRef(0);

    const markLocalMutation = useCallback(() => {
        lastLocalMutationAtRef.current = Date.now();
    }, []);

    const isTherapist = isRole('THERAPIST');
    const effectiveTherapistId = isTherapist ? user?.therapistId : undefined;

    // 1. Cargar datos de referencia (pacientes ligeros, servicios y saldos) UNA sola vez al montar o al refrescar manualmente
    const fetchReferenceData = useCallback(async () => {
        try {
            const [fetchedPatients, fetchedServices, fetchedSaldoTxs] = await Promise.all([
                getPatientsForRegistry().catch(() => [] as RegistryPatientSummary[]),
                getServices().catch(() => [] as ClinicalService[]),
                getCreditAndSaldoTransactions().catch(() => [] as Transaction[])
            ]);

            const pList: PatientLookupItem[] = fetchedPatients.map(p => ({
                id: p.id,
                firstName: p.firstName,
                lastName: p.lastName,
                name: `${p.firstName || ''} ${p.lastName || ''}`.trim()
            }));

            setFullPatients(fetchedPatients);
            setClinicalServices(fetchedServices);
            setPatientsList(pList);
            setSaldoTransactions(fetchedSaldoTxs);
        } catch (error) {
            console.error("Error fetching reference data:", error);
        }
    }, []);

    // 2. Cargar citas del rango de fechas y SOLO las transacciones vinculadas a esas citas
    const fetchRangeData = useCallback(async (fromDate: string, toDate: string) => {
        if (!fromDate || !toDate) return;

        const start = new Date(`${fromDate}T00:00:00`);
        const end = new Date(`${toDate}T23:59:59.999`);

        if (!isValid(start) || !isValid(end) || start > end) {
            return;
        }

        const requestId = ++fetchRequestIdRef.current;
        if (!hasLoadedOnceRef.current) {
            setInitialLoading(true);
        }
        setIsFetching(true);

        try {
            const apptData = await getAppointments(start, end, effectiveTherapistId);
            if (requestId !== fetchRequestIdRef.current) return;

            const apptIds = apptData.map(a => a.id);
            const txData = await getTransactionsByAppointmentIds(apptIds);
            if (requestId !== fetchRequestIdRef.current) return;

            setAppointments(apptData);
            setTransactions(txData);
            setHasRemoteUpdates(false);
            hasLoadedOnceRef.current = true;
        } catch (error) {
            if (requestId !== fetchRequestIdRef.current) return;
            console.error("Error fetching appointments:", error);
            showToast("Error al cargar el registro de citas", "error");
        } finally {
            if (requestId === fetchRequestIdRef.current) {
                setInitialLoading(false);
                setIsFetching(false);
            }
        }
    }, [effectiveTherapistId, showToast]);

    // Refrescar solo las transacciones de una cita editada (en lugar de descargar toda la tabla)
    const refreshSingleAppointmentTx = useCallback(async (appointmentId: string, refreshSaldo: boolean = false) => {
        try {
            const [updatedTxs, refreshedSaldo] = await Promise.all([
                getTransactionsByAppointmentIds([appointmentId]),
                refreshSaldo ? getCreditAndSaldoTransactions().catch(() => null) : Promise.resolve(null)
            ]);

            setTransactions(prev => {
                const withoutThisAppt = prev.filter(t => t.appointmentId !== appointmentId);
                return [...updatedTxs, ...withoutThisAppt];
            });

            if (refreshedSaldo) {
                setSaldoTransactions(refreshedSaldo);
            }
        } catch (err) {
            console.error("Error refreshing single appointment transaction:", err);
        }
    }, []);

    // Carga inicial de datos de referencia + suscripción pasiva a cambios remotos (sin recargar automáticamente)
    useEffect(() => {
        fetchReferenceData();

        const unsubscribe = subscribeToCalendarSync((event) => {
            // Ignorar eventos de fichaje (sin appointmentId) y ecos de nuestras propias ediciones recientes
            if (!event?.appointmentId) return;
            if (Date.now() - lastLocalMutationAtRef.current < 4000) return;
            setHasRemoteUpdates(true);
        });

        return () => {
            unsubscribe();
        };
    }, [fetchReferenceData]);

    // Carga del rango de fechas con debounce para que filtrar por fecha sea fluido y sin parpadeos
    useEffect(() => {
        if (!hasLoadedOnceRef.current) {
            fetchRangeData(startDate, endDate);
            return;
        }

        const timer = window.setTimeout(() => {
            fetchRangeData(startDate, endDate);
        }, 250);

        return () => {
            window.clearTimeout(timer);
        };
    }, [startDate, endDate, fetchRangeData]);

    const handleManualRefresh = async () => {
        await Promise.all([
            fetchReferenceData(),
            fetchRangeData(startDate, endDate)
        ]);
    };

    const handleStartDateChange = (newStart: string) => {
        setStartDate(newStart);
        if (newStart && endDate && newStart > endDate) {
            setEndDate(newStart);
        }
    };

    const handleEndDateChange = (newEnd: string) => {
        setEndDate(newEnd);
        if (newEnd && startDate && newEnd < startDate) {
            setStartDate(newEnd);
        }
    };

    // Índices O(1) para evitar búsquedas lineales repetidas por fila
    const transactionsByApptId = useMemo(() => {
        const map = new Map<string, Transaction>();
        for (const tx of transactions) {
            if (tx.appointmentId && !map.has(tx.appointmentId)) {
                map.set(tx.appointmentId, tx);
            }
        }
        return map;
    }, [transactions]);

    const patientsById = useMemo(() => {
        const map = new Map<string, RegistryPatientSummary>();
        for (const p of fullPatients) {
            map.set(p.id, p);
        }
        return map;
    }, [fullPatients]);

    const patientsByName = useMemo(() => {
        const map = new Map<string, RegistryPatientSummary>();
        for (const p of fullPatients) {
            const key = `${p.firstName} ${p.lastName}`.trim().toLowerCase();
            if (key && !map.has(key)) {
                map.set(key, p);
            }
        }
        return map;
    }, [fullPatients]);

    const servicesById = useMemo(() => {
        const map = new Map<string, ClinicalService>();
        for (const s of clinicalServices) {
            map.set(s.id, s);
        }
        return map;
    }, [clinicalServices]);

    const servicesByName = useMemo(() => {
        const map = new Map<string, ClinicalService>();
        for (const s of clinicalServices) {
            const key = s.name.trim().toLowerCase();
            if (key && !map.has(key)) {
                map.set(key, s);
            }
        }
        return map;
    }, [clinicalServices]);

    const getPaymentInfo = (appt: Appointment) => {
        // Bloqueos y sesiones no asistenciales nunca tienen pago pendiente
        if (isNonClinicalSession(appt.patientName, appt.type, appt.status)) {
            return null;
        }

        const tx = transactionsByApptId.get(appt.id);
        if (tx) {
            let label = tx.method || (tx.status === 'Pagado' ? 'Pagado' : 'Pendiente');
            if (tx.method === 'Fin de mes') {
                label = tx.status === 'Pagado' ? 'Fin de mes (Cobrado)' : 'Fin de mes (Pendiente)';
            }
            return {
                method: tx.method,
                label,
                isPaid: tx.status === 'Pagado',
                status: tx.status,
                isReconciled: !!tx.isReconciled,
                paymentDate: tx.paymentDate || appt.paymentDate || (tx.status === 'Pagado' ? (appt.paymentDate || appt.start) : undefined)
            };
        }

        // Si la cita tiene isPaid marcado directamente
        if (appt.isPaid) {
            return {
                method: 'PAGADO',
                label: 'Cobrado',
                isPaid: true,
                status: 'Pagado',
                isReconciled: false,
                paymentDate: appt.paymentDate || appt.start
            };
        }

        // Solo mostrar como pendiente si la cita ya pasó y no es cancelación/bloqueo
        const now = new Date();
        const apptStart = parseISO(appt.start);
        if (apptStart < now && appt.status !== 'Cancelada' && appt.status !== 'Bloqueada') {
            return {
                label: 'Pendiente de pago',
                isPaid: false,
                method: 'PENDIENTE',
                isReconciled: false
            };
        }

        return null;
    };

    const getStatusBadgeClass = (status: AppointmentStatus) => {
        switch (status) {
            case 'Programada': return 'badge-info';
            case 'En Sesión': return 'badge-primary';
            case 'Finalizada': return 'badge-success';
            case 'Cobrada': return 'badge-premium';
            case 'Cancelada': return 'badge-danger';
            case 'Ausente': return 'badge-warning';
            case 'Bloqueada': return 'badge-neutral';
            default: return '';
        }
    };

    const getEffectiveStatus = (appt: Appointment): AppointmentStatus => {
        if (['Cancelada', 'Cobrada', 'Ausente', 'Bloqueada'].includes(appt.status)) {
            return appt.status;
        }

        const now = new Date();
        const start = parseISO(appt.start);
        const end = parseISO(appt.end);
        const payInfo = getPaymentInfo(appt);
        // Si el método es Fin de mes y no está cobrado, nunca se considera pagado
        const isPaid = (payInfo?.method === 'Fin de mes')
            ? !!payInfo.isPaid
            : (!!appt.isPaid || !!payInfo?.isPaid);

        // Si la cita está pagada y ya concluyó, su estado efectivo es Cobrada
        if (isPaid && now >= end) {
            return 'Cobrada';
        }

        if ((now >= start) && (now < end)) {
            if (appt.status === 'Programada') return 'En Sesión';
        } else if (now >= end) {
            if (appt.status === 'Programada' || appt.status === 'En Sesión') return 'Finalizada';
        }

        return appt.status;
    };

    const normalizeSearchText = (str: string | null | undefined): string => {
        if (!str) return '';
        return str
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase()
            .replace(/\s+/g, ' ')
            .trim();
    };

    const patientBalances = React.useMemo(() => {
        return computePatientBalances(saldoTransactions, patientsList);
    }, [saldoTransactions, patientsList]);

    const classifiedAppointments = React.useMemo(() => {
        return appointments.map(appt => ({
            appt,
            classification: classifyAppointment(appt, patientsList)
        }));
    }, [appointments, patientsList]);

    const stats = React.useMemo(() => {
        let clinicalCount = 0;
        let totalPaidAmount = 0;
        let totalPaidCount = 0;
        let totalPendingAmount = 0;
        let totalPendingCount = 0;
        let possiblePatientsCount = 0;
        let absenceCount = 0;
        let operationalCount = 0;

        classifiedAppointments.forEach(({ appt, classification }) => {
            if (classification.category === 'POSSIBLE_PATIENT') {
                possiblePatientsCount++;
            } else if (classification.category === 'ABSENCE_NOTICE') {
                absenceCount++;
            } else if (classification.category === 'OPERATIONAL_BLOCK') {
                operationalCount++;
            } else if (classification.category === 'CLINICAL') {
                clinicalCount++;
                const payInfo = getPaymentInfo(appt);
                const tx = transactionsByApptId.get(appt.id);
                const effectiveAmount = (appt.price != null && appt.price > 0) ? appt.price : (tx?.amount && tx.amount > 0 ? tx.amount : 0);

                if (payInfo?.isPaid) {
                    totalPaidCount++;
                    totalPaidAmount += effectiveAmount;
                } else if (appt.status !== 'Cancelada') {
                    totalPendingCount++;
                    totalPendingAmount += effectiveAmount;
                }
            }
        });

        return {
            clinicalCount,
            totalPaidAmount,
            totalPaidCount,
            totalPendingAmount,
            totalPendingCount,
            possiblePatientsCount,
            absenceCount,
            operationalCount
        };
    }, [classifiedAppointments, transactions]);

    const handleConvertToAppointment = async (appt: Appointment, detectedPatientName?: string, detectedPatientId?: string) => {
        try {
            let patientId = detectedPatientId;
            let patientName = detectedPatientName || appt.patientName;

            if (!patientId && patientName) {
                const normTarget = normalizeSearchText(patientName);
                const matched = patientsList.find(p => normalizeSearchText(p.name) === normTarget);
                if (matched) {
                    patientId = matched.id;
                    patientName = matched.name;
                }
            }

            if (!patientId) {
                handleViewInCalendar(appt);
                showToast("Abriendo en la agenda para asignar paciente formal", "info");
                return;
            }

            const now = new Date();
            const end = parseISO(appt.end);
            const status: AppointmentStatus = now >= end ? 'Finalizada' : 'Programada';

            const matchedPat = patientsById.get(patientId);
            const psychSrv = clinicalServices.find(s => s.name.trim().toLowerCase().includes('psicolog'));
            const baseFormalPrice = appt.price && appt.price > 0 ? appt.price : (psychSrv?.price ?? 40);
            const formalPrice = calculateDiscountedPrice(baseFormalPrice, matchedPat, psychSrv?.id, psychSrv?.name || 'Sesión Psicología').finalPrice;

            markLocalMutation();
            await updateAppointment({
                ...appt,
                patientId,
                patientName,
                status,
                type: 'Sesión Psicología',
                price: formalPrice
            });
            markLocalMutation();

            setAppointments(prev => prev.map(a => a.id === appt.id ? {
                ...a,
                patientId,
                patientName,
                status,
                type: 'Sesión Psicología',
                price: formalPrice
            } : a));

            showToast(`Bloqueo formalizado como cita para ${patientName}`, 'success');
        } catch (error) {
            console.error("Error converting block to appointment:", error);
            showToast("Error al formalizar la cita", "error");
        }
    };

    const filteredAppointments = React.useMemo(() => {
        return classifiedAppointments.filter(({ appt, classification }) => {
            // Category view filter
            if (viewCategory === 'CLINICAL' && classification.category !== 'CLINICAL') return false;
            if (viewCategory === 'POSSIBLE_PATIENT' && classification.category !== 'POSSIBLE_PATIENT') return false;
            if (viewCategory === 'ABSENCE_NOTICE' && classification.category !== 'ABSENCE_NOTICE' && classification.category !== 'CANCELLED') return false;
            if (viewCategory === 'OPERATIONAL_BLOCK' && classification.category !== 'OPERATIONAL_BLOCK') return false;

            // Search term (Patient, Therapist, Type, Notes or detectedPatientName)
            const normalizedSearch = normalizeSearchText(searchTerm);
            if (normalizedSearch) {
                const searchTokens = normalizedSearch.split(' ').filter(Boolean);
                const patientNorm = normalizeSearchText(appt.patientName);
                const detectedNorm = normalizeSearchText(classification.detectedPatientName);
                const therapistNorm = normalizeSearchText(appt.therapistName);
                const typeNorm = normalizeSearchText(appt.type);
                const notesNorm = normalizeSearchText(appt.notes);
                const combined = `${patientNorm} ${detectedNorm} ${therapistNorm} ${typeNorm} ${notesNorm}`;

                const matchesSearch = combined.includes(normalizedSearch) || searchTokens.every(token => combined.includes(token));
                if (!matchesSearch) return false;
            }

            // Status filter
            const effectiveStatus = getEffectiveStatus(appt);
            if (statusFilter !== 'ALL' && effectiveStatus !== statusFilter) return false;

            // Therapist filter
            if (therapistFilter !== 'ALL' && appt.therapistId !== therapistFilter) return false;

            // Payment filter
            const payInfo = getPaymentInfo(appt);
            if (paymentFilter === 'PAGADO' && !payInfo?.isPaid) return false;
            if (paymentFilter === 'PENDIENTE' && (!payInfo || payInfo.isPaid)) return false;
            if (paymentFilter === 'PENDIENTE_COTEJO' && (payInfo?.method !== 'Tarjeta' || payInfo?.isReconciled)) return false;
            if (paymentFilter === 'COTEJADO' && !payInfo?.isReconciled) return false;
            if (paymentFilter !== 'ALL' && !['PAGADO', 'PENDIENTE', 'PENDIENTE_COTEJO', 'COTEJADO'].includes(paymentFilter)) {
                if (payInfo?.method !== paymentFilter) return false;
            }

            return true;
        }).sort((a, b) => a.appt.start.localeCompare(b.appt.start));
    }, [classifiedAppointments, viewCategory, searchTerm, statusFilter, therapistFilter, paymentFilter, transactions]);



    const handleAmountChange = async (appt: Appointment, newAmount: number) => {
        const currentDisplayed = appt.price != null ? appt.price : (appt.type === 'Sesión Grupal' ? 25 : 40);
        if (isNaN(newAmount) || newAmount === currentDisplayed) {
            return;
        }

        if (isNonClinicalSession(appt.patientName, appt.type, appt.status)) {
            showToast("Esta cita o bloqueo es de tipo no asistencial y no admite importe.", "info");
            return;
        }

        const payInfo = getPaymentInfo(appt);
        if (payInfo?.isReconciled) {
            showToast("🔒 No se puede modificar el importe: cita ya cotejada con ticket o banco.", "info");
            return;
        }

        try {
            markLocalMutation();
            await updateAppointment({ ...appt, price: newAmount });
            markLocalMutation();
            setAppointments(prev => prev.map(a => a.id === appt.id ? { ...a, price: newAmount } : a));
            const existingTx = transactionsByApptId.get(appt.id);
            await refreshSingleAppointmentTx(appt.id, existingTx?.method === 'Saldo a favor');
            showToast(`Importe actualizado a ${newAmount}€`, 'success');
        } catch (error) {
            console.error("Error updating amount:", error);
            showToast("Error al actualizar el importe", 'error');
        }
    };

    const handlePaymentChange = async (appt: Appointment, method: string) => {
        const payInfo = getPaymentInfo(appt);
        if (payInfo?.isReconciled) {
            showToast("🔒 No se puede modificar la forma de pago: cita ya cotejada. Modifícala desde Cotejo y Conciliación.", "info");
            return;
        }

        const previousMethod = payInfo?.method;
        const involvesSaldo = method === 'Saldo a favor' || previousMethod === 'Saldo a favor';

        try {
            markLocalMutation();
            if (method === 'PENDIENTE') {
                // 1. Delete transactions for this appt
                const txToDelete = transactions.filter(t => t.appointmentId === appt.id);
                for (const tx of txToDelete) {
                    const { error } = await supabase.from('transactions').delete().eq('id', tx.id);
                    if (error) throw error;
                }

                // 2. Mark appt as unpaid and revert status if it was Cobrada
                const now = new Date();
                const end = parseISO(appt.end);
                let newStatus = appt.status;
                if (appt.status === 'Cobrada') {
                    newStatus = now < end ? 'Programada' : 'Finalizada';
                }

                await updateAppointment({ ...appt, isPaid: false, status: newStatus });
                markLocalMutation();

                setAppointments(prev => prev.map(a => a.id === appt.id ? { ...a, isPaid: false, status: newStatus } : a));
                showToast("Cobro eliminado", 'info');
            } else {
                // 1. Validate we have a patient (auto-resolve from cached list first, then DB fallback)
                let effectivePatientId = appt.patientId;
                if (!effectivePatientId && appt.patientName) {
                    const targetNorm = normalizeSearchText(appt.patientName);
                    const cachedMatch = patientsList.find(p => normalizeSearchText(p.name) === targetNorm);
                    if (cachedMatch) {
                        effectivePatientId = cachedMatch.id;
                        await updateAppointment({ ...appt, patientId: cachedMatch.id });
                        appt.patientId = cachedMatch.id;
                        setAppointments(prev => prev.map(a => a.id === appt.id ? { ...a, patientId: cachedMatch.id } : a));
                    } else {
                        try {
                            const { data: matchedPatients } = await supabase
                                .from('patients')
                                .select('id, first_name, last_name');
                            if (matchedPatients) {
                                const match = matchedPatients.find(p =>
                                    normalizeSearchText(`${p.first_name} ${p.last_name}`) === targetNorm
                                );
                                if (match) {
                                    effectivePatientId = match.id;
                                    await updateAppointment({ ...appt, patientId: match.id });
                                    appt.patientId = match.id;
                                    setAppointments(prev => prev.map(a => a.id === appt.id ? { ...a, patientId: match.id } : a));
                                }
                            }
                        } catch (e) {
                            console.warn("Could not auto-resolve patientId:", e);
                        }
                    }
                }

                if (isNonClinicalSession(appt.patientName, appt.type, appt.status)) {
                    showToast("Esta cita o bloqueo es de tipo no asistencial y no requiere cobro", 'info');
                    return;
                }

                if (!effectivePatientId) {
                    showToast("No se puede cobrar una cita sin paciente asignado", 'error');
                    return;
                }

                // 2. Determine status and isPaid
                const txStatus = method === 'Fin de mes' ? 'Pendiente' : 'Pagado';
                const isPaid = method !== 'Fin de mes';
                const nowIso = new Date().toISOString();

                // 3. Check if transaction already exists to update it, or create new one
                const existingTx = transactionsByApptId.get(appt.id);
                const effectiveAmount = (appt.price != null && appt.price > 0)
                    ? appt.price
                    : (existingTx?.amount && existingTx.amount > 0 ? existingTx.amount : 60);

                if (method === 'Saldo a favor') {
                    const pBal = (effectivePatientId && patientBalances.get(effectivePatientId)?.balance) ||
                        (appt.patientName && patientBalances.get(appt.patientName.toLowerCase().trim())?.balance) || 0;
                    const wasAlreadySaldo = existingTx?.method === 'Saldo a favor';
                    if (!wasAlreadySaldo && pBal < effectiveAmount) {
                        showToast(`⚠️ Saldo insuficiente: el paciente dispone de ${pBal.toFixed(2)}€ y la sesión es de ${effectiveAmount.toFixed(2)}€. Ingresa primero la beca o anticipo en su ficha.`, 'error');
                        return;
                    }
                }

                const effectivePaymentDate = isPaid
                    ? (existingTx?.status === 'Pagado'
                        ? (existingTx.paymentDate || appt.paymentDate || nowIso)
                        : nowIso)
                    : undefined;

                if (existingTx) {
                    await updateTransaction({
                        ...existingTx,
                        patientId: effectivePatientId,
                        status: txStatus,
                        method: method as any,
                        amount: effectiveAmount,
                        paymentDate: effectivePaymentDate
                    });
                } else {
                    await createTransaction({
                        appointmentId: appt.id,
                        patientId: effectivePatientId,
                        patientName: appt.patientName || '',
                        therapistName: appt.therapistName || '',
                        amount: effectiveAmount,
                        method: method as any,
                        date: appt.start,
                        paymentDate: effectivePaymentDate,
                        status: txStatus,
                        category: appt.type || 'Sesión',
                        notes: `Gestionado desde Registro de Citas`
                    });
                }

                // 4. Mark appointment status
                const now = new Date();
                const end = parseISO(appt.end);
                let newStatus = appt.status;

                if (isPaid) {
                    // Si ya pagó y la sesión ya concluyó o ya estaba finalizada/cobrada, pasa a Cobrada
                    if (now >= end || appt.status === 'Finalizada' || getEffectiveStatus(appt) === 'Finalizada' || getEffectiveStatus(appt) === 'Cobrada') {
                        newStatus = 'Cobrada';
                    }
                } else {
                    // Si se marca Fin de mes (pendiente) y estaba en Cobrada, regresa a Finalizada
                    if (appt.status === 'Cobrada') {
                        newStatus = now < end ? 'Programada' : 'Finalizada';
                    }
                }

                await updateAppointment({ ...appt, isPaid, status: newStatus, paymentDate: effectivePaymentDate });
                markLocalMutation();

                setAppointments(prev => prev.map(a => a.id === appt.id ? { ...a, isPaid, status: newStatus, paymentDate: effectivePaymentDate } : a));
                showToast(isPaid ? `Cobro registrado: ${method}` : `Asignado a: ${method} (Pendiente)`, 'success');
            }

            // Refresh only this appointment's transaction (and saldo if affected)
            await refreshSingleAppointmentTx(appt.id, involvesSaldo);
        } catch (error: any) {
            console.error("Error updating payment full detail:", error);
            const msg = error.message || error.details || "Error desconocido";
            showToast(`Error al procesar el cobro: ${msg}`, 'error');
        }
    };

    const handlePaymentDateChange = async (appt: Appointment, newDateStr: string) => {
        if (!newDateStr) return;
        const newPaymentDateIso = new Date(`${newDateStr}T12:00:00Z`).toISOString();
        const existingTx = transactionsByApptId.get(appt.id);

        try {
            markLocalMutation();
            if (existingTx) {
                await updateTransaction({
                    ...existingTx,
                    paymentDate: newPaymentDateIso
                });
            }
            await updateAppointment({
                ...appt,
                paymentDate: newPaymentDateIso
            });
            markLocalMutation();

            setAppointments(prev => prev.map(a => a.id === appt.id ? { ...a, paymentDate: newPaymentDateIso } : a));
            await refreshSingleAppointmentTx(appt.id, false);
            showToast(`Fecha de cobro actualizada al ${format(parseISO(newPaymentDateIso), 'dd/MM/yyyy')}`, 'success');
        } catch (error: any) {
            console.error("Error updating payment date:", error);
            showToast("Error al actualizar la fecha de cobro", 'error');
        }
    };

    const handleStatusChange = async (appt: Appointment, newStatus: AppointmentStatus) => {
        try {
            markLocalMutation();
            const isPaid = newStatus === 'Cobrada' ? true : (newStatus === 'Finalizada' || newStatus === 'Cancelada' ? false : appt.isPaid);
            await updateAppointment({ ...appt, status: newStatus, isPaid });
            markLocalMutation();
            setAppointments(prev => prev.map(a => a.id === appt.id ? { ...a, status: newStatus, isPaid } : a));
            const existingTx = transactionsByApptId.get(appt.id);
            await refreshSingleAppointmentTx(appt.id, existingTx?.method === 'Saldo a favor');
            showToast(`Estado actualizado a ${newStatus}`, 'success');
        } catch (error) {
            console.error("Error updating status:", error);
            showToast("Error al actualizar el estado", 'error');
        }
    };



    const handleViewInCalendar = (appt: Appointment) => {
        const date = appt.start.split('T')[0];
        navigate('/calendar', { state: { openAppointmentId: appt.id, date } });
    };

    const handleOpenDetail = (appt: Appointment) => {
        setSelectedAppt(appt);
        setIsModalOpen(true);
    };

    const uniqueTherapists = useMemo(() => {
        const map = new Map<string, string>();
        for (const a of appointments) {
            if (a.therapistId && !map.has(a.therapistId)) {
                map.set(a.therapistId, a.therapistName || '');
            }
        }
        return Array.from(map.entries())
            .map(([id, name]) => ({ id, name }))
            .sort((a, b) => a.name.localeCompare(b.name));
    }, [appointments]);

    // Limpiar IDs seleccionados que ya no existen en las citas cargadas (ej. al cambiar rango de fechas)
    useEffect(() => {
        const validIds = new Set(appointments.map(a => a.id));
        setSelectedIds(prev => {
            if (prev.size === 0) return prev;
            const next = new Set<string>();
            prev.forEach(id => {
                if (validIds.has(id)) next.add(id);
            });
            return next.size === prev.size ? prev : next;
        });
        lastSelectedIndexRef.current = null;
    }, [appointments]);

    const selectedVisibleEntries = useMemo(() => {
        if (selectedIds.size === 0) return [];
        return filteredAppointments.filter(({ appt }) => selectedIds.has(appt.id));
    }, [filteredAppointments, selectedIds]);

    const allVisibleSelected = filteredAppointments.length > 0 && selectedVisibleEntries.length === filteredAppointments.length;
    const someVisibleSelected = selectedVisibleEntries.length > 0 && !allVisibleSelected;

    useEffect(() => {
        if (selectAllCheckboxRef.current) {
            selectAllCheckboxRef.current.indeterminate = someVisibleSelected;
        }
    }, [someVisibleSelected]);

    const handleToggleSelectAll = () => {
        if (allVisibleSelected) {
            setSelectedIds(prev => {
                const next = new Set(prev);
                filteredAppointments.forEach(({ appt }) => next.delete(appt.id));
                return next;
            });
        } else {
            setSelectedIds(prev => {
                const next = new Set(prev);
                filteredAppointments.forEach(({ appt }) => next.add(appt.id));
                return next;
            });
        }
        lastSelectedIndexRef.current = null;
    };

    const handleToggleSelectRow = (apptId: string, rowIndex: number, shiftKey: boolean) => {
        setSelectedIds(prev => {
            const next = new Set(prev);
            const willSelect = !next.has(apptId);

            if (shiftKey && lastSelectedIndexRef.current !== null) {
                const startIdx = Math.min(lastSelectedIndexRef.current, rowIndex);
                const endIdx = Math.max(lastSelectedIndexRef.current, rowIndex);
                for (let i = startIdx; i <= endIdx; i++) {
                    const entry = filteredAppointments[i];
                    if (entry) {
                        if (willSelect) next.add(entry.appt.id);
                        else next.delete(entry.appt.id);
                    }
                }
            } else {
                if (willSelect) next.add(apptId);
                else next.delete(apptId);
            }

            return next;
        });
        lastSelectedIndexRef.current = rowIndex;
    };

    const clearSelection = () => {
        setSelectedIds(new Set());
        lastSelectedIndexRef.current = null;
    };

    const openBulkCancelModal = () => {
        if (selectedVisibleEntries.length === 0) return;
        setBulkCancelMode('cancel');
        setBulkCancelReason('');
        setIsBulkCancelModalOpen(true);
    };

    const handleBulkCancelConfirm = async () => {
        if (selectedVisibleEntries.length === 0 || isBulkProcessing) return;
        setIsBulkProcessing(true);

        let processedCount = 0;
        let skippedReconciled = 0;
        let skippedAlreadyCancelled = 0;
        const affectedApptIds: string[] = [];
        let touchedSaldo = false;

        try {
            markLocalMutation();

            if (bulkCancelMode === 'delete') {
                const deletableIds: string[] = [];
                for (const { appt } of selectedVisibleEntries) {
                    const payInfo = getPaymentInfo(appt);
                    if (payInfo?.isReconciled) {
                        skippedReconciled++;
                        continue;
                    }
                    if (payInfo?.method === 'Saldo a favor') touchedSaldo = true;
                    deletableIds.push(appt.id);
                }

                if (deletableIds.length > 0) {
                    await deleteAppointmentsBatch(deletableIds);
                    markLocalMutation();
                    const deletedSet = new Set(deletableIds);
                    setAppointments(prev => prev.filter(a => !deletedSet.has(a.id)));
                    setTransactions(prev => prev.filter(t => !deletedSet.has(t.appointmentId)));
                    if (touchedSaldo) {
                        const refreshedSaldo = await getCreditAndSaldoTransactions().catch(() => null);
                        if (refreshedSaldo) setSaldoTransactions(refreshedSaldo);
                    }
                    processedCount = deletableIds.length;
                }
            } else {
                const reasonText = bulkCancelReason.trim();
                const updatedMap = new Map<string, Appointment>();

                for (const { appt } of selectedVisibleEntries) {
                    const payInfo = getPaymentInfo(appt);
                    if (payInfo?.isReconciled) {
                        skippedReconciled++;
                        continue;
                    }
                    if (appt.status === 'Cancelada' && !reasonText) {
                        skippedAlreadyCancelled++;
                        continue;
                    }

                    const existingTx = transactionsByApptId.get(appt.id);
                    if (existingTx) {
                        if (existingTx.method === 'Saldo a favor') touchedSaldo = true;
                        const { error: delTxErr } = await supabase
                            .from('transactions')
                            .delete()
                            .eq('appointment_id', appt.id);
                        if (delTxErr) throw delTxErr;
                    }

                    const updatedAppt: Appointment = {
                        ...appt,
                        status: 'Cancelada',
                        isPaid: false,
                        paymentDate: undefined,
                        cancellationReason: reasonText || appt.cancellationReason || 'Anulada en lote desde Registro de Citas'
                    };

                    await updateAppointment(updatedAppt);
                    updatedMap.set(appt.id, updatedAppt);
                    affectedApptIds.push(appt.id);
                    processedCount++;
                }

                markLocalMutation();

                if (updatedMap.size > 0) {
                    setAppointments(prev => prev.map(a => updatedMap.get(a.id) ?? a));
                    const affectedSet = new Set(affectedApptIds);
                    setTransactions(prev => prev.filter(t => !affectedSet.has(t.appointmentId)));
                    if (touchedSaldo) {
                        const refreshedSaldo = await getCreditAndSaldoTransactions().catch(() => null);
                        if (refreshedSaldo) setSaldoTransactions(refreshedSaldo);
                    }
                }
            }

            setIsBulkCancelModalOpen(false);
            clearSelection();

            const notes: string[] = [];
            if (skippedReconciled > 0) notes.push(`${skippedReconciled} cotejada(s) omitida(s)`);
            if (skippedAlreadyCancelled > 0) notes.push(`${skippedAlreadyCancelled} ya cancelada(s)`);
            const suffix = notes.length > 0 ? ` (${notes.join(', ')})` : '';

            if (processedCount > 0) {
                const verb = bulkCancelMode === 'delete'
                    ? (processedCount === 1 ? 'cita eliminada' : 'citas eliminadas')
                    : (processedCount === 1 ? 'cita anulada' : 'citas anuladas');
                showToast(`${processedCount} ${verb} correctamente${suffix}`, 'success');
            } else {
                showToast(`No se modificó ninguna cita${suffix}`, 'info');
            }
        } catch (error: any) {
            console.error("Error in bulk cancel/delete:", error);
            showToast(`Error al procesar la anulación masiva: ${error?.message || 'Error desconocido'}`, 'error');
        } finally {
            setIsBulkProcessing(false);
        }
    };

    const handleBulkStatusApply = async () => {
        if (!bulkStatusValue || selectedVisibleEntries.length === 0 || isBulkProcessing) return;

        if (bulkStatusValue === 'Cancelada') {
            setBulkStatusValue('');
            openBulkCancelModal();
            return;
        }

        const newStatus = bulkStatusValue as AppointmentStatus;
        setIsBulkProcessing(true);

        let updatedCount = 0;
        let skippedCount = 0;
        const updatedMap = new Map<string, Appointment>();
        const affectedIds: string[] = [];
        let touchedSaldo = false;

        try {
            markLocalMutation();

            for (const { appt, classification } of selectedVisibleEntries) {
                if (classification.category === 'OPERATIONAL_BLOCK') {
                    skippedCount++;
                    continue;
                }
                const payInfo = getPaymentInfo(appt);
                const nextIsPaid = newStatus === 'Cobrada'
                    ? true
                    : (newStatus === 'Finalizada' ? false : appt.isPaid);

                if (payInfo?.isReconciled && nextIsPaid === false) {
                    skippedCount++;
                    continue;
                }
                if (payInfo?.method === 'Saldo a favor') touchedSaldo = true;

                const updatedAppt: Appointment = { ...appt, status: newStatus, isPaid: nextIsPaid };
                await updateAppointment(updatedAppt);
                updatedMap.set(appt.id, updatedAppt);
                affectedIds.push(appt.id);
                updatedCount++;
            }

            markLocalMutation();

            if (updatedMap.size > 0) {
                setAppointments(prev => prev.map(a => updatedMap.get(a.id) ?? a));
                const refreshedTxs = await getTransactionsByAppointmentIds(affectedIds);
                const affectedSet = new Set(affectedIds);
                setTransactions(prev => [...refreshedTxs, ...prev.filter(t => !affectedSet.has(t.appointmentId))]);
                if (touchedSaldo) {
                    const refreshedSaldo = await getCreditAndSaldoTransactions().catch(() => null);
                    if (refreshedSaldo) setSaldoTransactions(refreshedSaldo);
                }
            }

            setBulkStatusValue('');
            clearSelection();

            if (updatedCount > 0) {
                const suffix = skippedCount > 0 ? ` (${skippedCount} omitida(s))` : '';
                showToast(`${updatedCount} ${updatedCount === 1 ? 'cita actualizada' : 'citas actualizadas'} a "${newStatus}"${suffix}`, 'success');
            } else {
                showToast("No se pudo actualizar ninguna de las citas seleccionadas", 'info');
            }
        } catch (error: any) {
            console.error("Error in bulk status update:", error);
            showToast(`Error al actualizar estados: ${error?.message || 'Error desconocido'}`, 'error');
        } finally {
            setIsBulkProcessing(false);
        }
    };

    const handleBulkPaymentApply = async () => {
        if (!bulkPaymentValue || selectedVisibleEntries.length === 0 || isBulkProcessing) return;

        const method = bulkPaymentValue;
        setIsBulkProcessing(true);

        let updatedCount = 0;
        let skippedReconciled = 0;
        let skippedInvalid = 0;
        const updatedMap = new Map<string, Appointment>();
        const affectedIds: string[] = [];
        let touchedSaldo = false;

        try {
            markLocalMutation();
            const now = new Date();
            const nowIso = now.toISOString();

            for (const { appt } of selectedVisibleEntries) {
                const payInfo = getPaymentInfo(appt);
                if (payInfo?.isReconciled) {
                    skippedReconciled++;
                    continue;
                }
                if (payInfo?.method === 'Saldo a favor') touchedSaldo = true;

                if (method === 'PENDIENTE') {
                    if (isNonClinicalSession(appt.patientName, appt.type, appt.status)) {
                        skippedInvalid++;
                        continue;
                    }
                    const { error: delErr } = await supabase
                        .from('transactions')
                        .delete()
                        .eq('appointment_id', appt.id);
                    if (delErr) throw delErr;

                    const end = parseISO(appt.end);
                    let newStatus = appt.status;
                    if (appt.status === 'Cobrada') {
                        newStatus = now < end ? 'Programada' : 'Finalizada';
                    }

                    const updatedAppt: Appointment = { ...appt, isPaid: false, status: newStatus, paymentDate: undefined };
                    await updateAppointment(updatedAppt);
                    updatedMap.set(appt.id, updatedAppt);
                    affectedIds.push(appt.id);
                    updatedCount++;
                    continue;
                }

                if (isNonClinicalSession(appt.patientName, appt.type, appt.status)) {
                    skippedInvalid++;
                    continue;
                }

                // Auto-resolve patientId from cached list if missing
                let effectivePatientId = appt.patientId;
                if (!effectivePatientId && appt.patientName) {
                    const targetNorm = normalizeSearchText(appt.patientName);
                    const cachedMatch = patientsList.find(p => normalizeSearchText(p.name) === targetNorm);
                    if (cachedMatch) {
                        effectivePatientId = cachedMatch.id;
                    }
                }

                if (!effectivePatientId) {
                    skippedInvalid++;
                    continue;
                }

                const txStatus = method === 'Fin de mes' ? 'Pendiente' : 'Pagado';
                const isPaid = method !== 'Fin de mes';
                const existingTx = transactionsByApptId.get(appt.id);
                const effectiveAmount = (appt.price != null && appt.price > 0)
                    ? appt.price
                    : (existingTx?.amount && existingTx.amount > 0 ? existingTx.amount : 60);

                const effectivePaymentDate = isPaid
                    ? (existingTx?.status === 'Pagado'
                        ? (existingTx.paymentDate || appt.paymentDate || nowIso)
                        : nowIso)
                    : undefined;

                if (existingTx) {
                    await updateTransaction({
                        ...existingTx,
                        patientId: effectivePatientId,
                        status: txStatus,
                        method: method as any,
                        amount: effectiveAmount,
                        paymentDate: effectivePaymentDate
                    });
                } else {
                    await createTransaction({
                        appointmentId: appt.id,
                        patientId: effectivePatientId,
                        patientName: appt.patientName || '',
                        therapistName: appt.therapistName || '',
                        amount: effectiveAmount,
                        method: method as any,
                        date: appt.start,
                        paymentDate: effectivePaymentDate,
                        status: txStatus,
                        category: appt.type || 'Sesión',
                        notes: 'Gestionado en lote desde Registro de Citas'
                    });
                }

                const end = parseISO(appt.end);
                let newStatus = appt.status;
                if (isPaid) {
                    if (now >= end || appt.status === 'Finalizada' || getEffectiveStatus(appt) === 'Finalizada' || getEffectiveStatus(appt) === 'Cobrada') {
                        newStatus = 'Cobrada';
                    }
                } else if (appt.status === 'Cobrada') {
                    newStatus = now < end ? 'Programada' : 'Finalizada';
                }

                const updatedAppt: Appointment = {
                    ...appt,
                    patientId: effectivePatientId,
                    isPaid,
                    status: newStatus,
                    paymentDate: effectivePaymentDate
                };
                await updateAppointment(updatedAppt);
                updatedMap.set(appt.id, updatedAppt);
                affectedIds.push(appt.id);
                updatedCount++;
            }

            markLocalMutation();

            if (updatedMap.size > 0) {
                setAppointments(prev => prev.map(a => updatedMap.get(a.id) ?? a));
                const refreshedTxs = await getTransactionsByAppointmentIds(affectedIds);
                const affectedSet = new Set(affectedIds);
                setTransactions(prev => [...refreshedTxs, ...prev.filter(t => !affectedSet.has(t.appointmentId))]);
                if (touchedSaldo) {
                    const refreshedSaldo = await getCreditAndSaldoTransactions().catch(() => null);
                    if (refreshedSaldo) setSaldoTransactions(refreshedSaldo);
                }
            }

            setBulkPaymentValue('');
            clearSelection();

            const notes: string[] = [];
            if (skippedReconciled > 0) notes.push(`${skippedReconciled} cotejada(s) omitida(s)`);
            if (skippedInvalid > 0) notes.push(`${skippedInvalid} no asistencial(es)/sin paciente`);
            const suffix = notes.length > 0 ? ` (${notes.join(', ')})` : '';

            if (updatedCount > 0) {
                const label = method === 'PENDIENTE' ? 'Pendiente (cobro eliminado)' : method;
                showToast(`${updatedCount} ${updatedCount === 1 ? 'cita actualizada' : 'citas actualizadas'} → ${label}${suffix}`, 'success');
            } else {
                showToast(`No se pudo aplicar la forma de pago${suffix}`, 'info');
            }
        } catch (error: any) {
            console.error("Error in bulk payment update:", error);
            showToast(`Error al actualizar formas de pago: ${error?.message || 'Error desconocido'}`, 'error');
        } finally {
            setIsBulkProcessing(false);
        }
    };

    return (
        <div className="appt-registry-container">
            <div className="registry-header">
                <div>
                    <h1 className="registry-title">
                        <FileText size={28} className="text-primary" />
                        Registro de Citas
                    </h1>
                    <p className="registry-subtitle">Histórico completo y búsqueda avanzada de sesiones</p>
                </div>

                <div className="registry-stats">
                    <div className="stat-pill" title="Sesiones clínicas de pacientes">
                        <span className="stat-label">Citas Asistenciales:</span>
                        <span className="stat-value">{stats.clinicalCount}</span>
                    </div>
                    <div className="stat-pill stat-success" title="Total recaudado en el rango">
                        <span className="stat-label">Cobradas:</span>
                        <span className="stat-value text-emerald-600 font-extrabold">{stats.totalPaidAmount}€ <small className="text-xs font-normal text-slate-500">({stats.totalPaidCount})</small></span>
                    </div>
                    <div className="stat-pill stat-warning" title="Total pendiente de cobro en sesiones asistenciales">
                        <span className="stat-label">Pendientes:</span>
                        <span className="stat-value text-amber-600 font-extrabold">{stats.totalPendingAmount}€ <small className="text-xs font-normal text-slate-500">({stats.totalPendingCount})</small></span>
                    </div>
                    {stats.possiblePatientsCount > 0 && (
                        <div
                            className={`stat-pill stat-alert cursor-pointer ${viewCategory === 'POSSIBLE_PATIENT' ? 'active-pill' : ''}`}
                            onClick={() => setViewCategory(prev => prev === 'POSSIBLE_PATIENT' ? 'CLINICAL' : 'POSSIBLE_PATIENT')}
                            title="Haz clic para ver los bloqueos con pacientes detectados pendientes de formalizar"
                        >
                            <AlertCircle size={16} className="text-amber-500 flex-shrink-0" />
                            <span className="stat-label text-amber-900 font-bold">Citas en Bloqueo:</span>
                            <span className="stat-value text-amber-700">{stats.possiblePatientsCount}</span>
                        </div>
                    )}
                </div>
            </div>

            {/* Selector de Pestañas de Categoría */}
            <div className="registry-category-tabs">
                <button
                    className={`category-tab ${viewCategory === 'CLINICAL' ? 'active' : ''}`}
                    onClick={() => setViewCategory('CLINICAL')}
                >
                    <Stethoscope size={16} />
                    <span>Citas Asistenciales ({stats.clinicalCount})</span>
                </button>
                <button
                    className={`category-tab tab-alert ${viewCategory === 'POSSIBLE_PATIENT' ? 'active' : ''}`}
                    onClick={() => setViewCategory('POSSIBLE_PATIENT')}
                >
                    <AlertCircle size={16} />
                    <span>Posibles Citas en Bloqueos ({stats.possiblePatientsCount})</span>
                </button>
                <button
                    className={`category-tab ${viewCategory === 'ABSENCE_NOTICE' ? 'active' : ''}`}
                    onClick={() => setViewCategory('ABSENCE_NOTICE')}
                >
                    <AlertTriangle size={16} />
                    <span>Avisos de Falta / Canceladas ({stats.absenceCount})</span>
                </button>
                <button
                    className={`category-tab ${viewCategory === 'OPERATIONAL_BLOCK' ? 'active' : ''}`}
                    onClick={() => setViewCategory('OPERATIONAL_BLOCK')}
                >
                    <Lock size={16} />
                    <span>Bloqueos Operativos / Vacaciones ({stats.operationalCount})</span>
                </button>
                <button
                    className={`category-tab ${viewCategory === 'ALL' ? 'active' : ''}`}
                    onClick={() => setViewCategory('ALL')}
                >
                    <Filter size={16} />
                    <span>Todas ({appointments.length})</span>
                </button>
            </div>

            <Card className="registry-filters-card">
                <div className="filters-toolbar">
                    <div className="filter-group-inline search-main">
                        <Search size={16} className="text-slate-400" />
                        <input
                            type="text"
                            placeholder="Buscar paciente, descripción o texto de bloqueo..."
                            value={searchTerm}
                            onChange={e => setSearchTerm(e.target.value)}
                        />
                    </div>

                    <div className="filter-group-inline">
                        <label>Desde</label>
                        <input
                            type="date"
                            value={startDate}
                            onChange={e => handleStartDateChange(e.target.value)}
                        />
                    </div>

                    <div className="filter-group-inline">
                        <label>Hasta</label>
                        <input
                            type="date"
                            value={endDate}
                            onChange={e => handleEndDateChange(e.target.value)}
                        />
                    </div>

                    {!isRole('THERAPIST') && (
                        <div className="filter-group-inline">
                            <label>Terapeuta</label>
                            <select value={therapistFilter} onChange={e => setTherapistFilter(e.target.value)}>
                                <option value="ALL">Todos</option>
                                {uniqueTherapists.map(t => (
                                    <option key={t.id} value={t.id}>{t.name}</option>
                                ))}
                            </select>
                        </div>
                    )}

                    <div className="filter-group-inline">
                        <label>Estado</label>
                        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
                            <option value="ALL">Todos los estados</option>
                            <option value="Programada">Programada</option>
                            <option value="En Sesión">En Sesión</option>
                            <option value="Finalizada">Finalizada</option>
                            <option value="Cobrada">Cobrada</option>
                            <option value="Cancelada">Cancelada</option>
                            <option value="Ausente">Ausente</option>
                            <option value="Bloqueada">Bloqueada</option>
                        </select>
                    </div>

                    <div className="filter-group-inline">
                        <label>Forma de Pago</label>
                        <select value={paymentFilter} onChange={e => setPaymentFilter(e.target.value)}>
                            <option value="ALL">Todos los pagos</option>
                            <option value="PAGADO">Cobrado (Cualquiera)</option>
                            <option value="PENDIENTE">Pendiente de cobro</option>
                            <option value="PENDIENTE_COTEJO">⏳ Pendientes de cotejo (Tarjeta)</option>
                            <option value="COTEJADO">🔒 Cotejadas con datáfono</option>
                            <option value="Efectivo">💵 Solo Efectivo</option>
                            <option value="Tarjeta">💳 Solo Tarjeta</option>
                            <option value="Transferencia">🏦 Solo Transferencia</option>
                            <option value="TPV Virtual">🔗 Solo TPV Virtual / Link</option>
                            <option value="Fin de mes">📅 Fin de mes</option>
                        </select>
                    </div>

                    <button
                        type="button"
                        className={`registry-refresh-btn ${hasRemoteUpdates ? 'has-updates' : ''}`}
                        onClick={handleManualRefresh}
                        disabled={isFetching}
                        title={hasRemoteUpdates ? "Hay cambios recientes en la agenda. Haz clic para actualizar." : "Actualizar datos"}
                    >
                        <RefreshCw size={15} className={isFetching ? 'spin' : ''} />
                        <span>{isFetching ? 'Actualizando...' : (hasRemoteUpdates ? 'Hay cambios' : 'Actualizar')}</span>
                    </button>
                </div>
            </Card>

            {isRole('ADMIN') && selectedVisibleEntries.length > 0 && (
                <div className="registry-bulk-bar">
                    <div className="bulk-bar-left">
                        <div className="bulk-count-pill">
                            <CheckSquare size={15} />
                            <span>
                                {selectedVisibleEntries.length}{' '}
                                {selectedVisibleEntries.length === 1 ? 'cita seleccionada' : 'citas seleccionadas'}
                            </span>
                        </div>
                        <button
                            type="button"
                            className="bulk-clear-btn"
                            onClick={clearSelection}
                            disabled={isBulkProcessing}
                            title="Quitar selección"
                        >
                            <X size={14} />
                            <span>Limpiar</span>
                        </button>
                    </div>

                    <div className="bulk-bar-actions">
                        <div className="bulk-action-group">
                            <select
                                className="bulk-select"
                                value={bulkStatusValue}
                                onChange={(e) => setBulkStatusValue(e.target.value)}
                                disabled={isBulkProcessing}
                                aria-label="Cambiar estado en lote"
                            >
                                <option value="">Cambiar estado...</option>
                                <option value="Programada">Programada</option>
                                <option value="Finalizada">Finalizada</option>
                                <option value="Cobrada">Cobrada</option>
                                <option value="Ausente">Ausente</option>
                                <option value="Cancelada">Cancelada</option>
                            </select>
                            <button
                                type="button"
                                className="bulk-apply-btn"
                                onClick={handleBulkStatusApply}
                                disabled={!bulkStatusValue || isBulkProcessing}
                            >
                                Aplicar
                            </button>
                        </div>

                        <div className="bulk-action-group">
                            <select
                                className="bulk-select"
                                value={bulkPaymentValue}
                                onChange={(e) => setBulkPaymentValue(e.target.value)}
                                disabled={isBulkProcessing}
                                aria-label="Cambiar forma de pago en lote"
                            >
                                <option value="">Forma de pago...</option>
                                <option value="Tarjeta">💳 Tarjeta</option>
                                <option value="Efectivo">💵 Efectivo</option>
                                <option value="Transferencia">🏦 Transferencia</option>
                                <option value="TPV Virtual">🔗 TPV Virtual / Link</option>
                                <option value="Fin de mes">📅 Fin de mes (Pendiente)</option>
                                <option value="PENDIENTE">⚠️ Pendiente (Quitar cobro)</option>
                            </select>
                            <button
                                type="button"
                                className="bulk-apply-btn"
                                onClick={handleBulkPaymentApply}
                                disabled={!bulkPaymentValue || isBulkProcessing}
                            >
                                Aplicar
                            </button>
                        </div>

                        <button
                            type="button"
                            className="bulk-cancel-btn"
                            onClick={openBulkCancelModal}
                            disabled={isBulkProcessing}
                            title="Anular o eliminar las citas seleccionadas"
                        >
                            <Ban size={15} />
                            <span>{isBulkProcessing ? 'Procesando...' : 'Cancelar / Anular'}</span>
                        </button>
                    </div>
                </div>
            )}

            <div className="registry-table-wrapper">
                <table className="registry-table">
                    <thead>
                        <tr>
                            {isRole('ADMIN') && (
                                <th className="col-checkbox" style={{ width: '40px', minWidth: '40px', textAlign: 'center' }}>
                                    <input
                                        ref={selectAllCheckboxRef}
                                        type="checkbox"
                                        className="registry-checkbox"
                                        checked={allVisibleSelected}
                                        onChange={handleToggleSelectAll}
                                        disabled={filteredAppointments.length === 0 || isBulkProcessing}
                                        title={allVisibleSelected ? 'Deseleccionar todas las citas visibles' : 'Seleccionar todas las citas visibles'}
                                        aria-label="Seleccionar todas las citas visibles"
                                    />
                                </th>
                            )}
                            <th style={{ width: '120px', minWidth: '115px' }}>Fecha y Hora</th>
                            <th style={{ minWidth: '160px' }}>Paciente / Descripción</th>
                            <th style={{ minWidth: '125px' }}>Terapeuta</th>
                            <th style={{ minWidth: '110px' }}>Servicio</th>
                            <th style={{ width: '85px', minWidth: '80px' }}>Importe</th>
                            <th style={{ width: '115px', minWidth: '110px' }}>Estado</th>
                            <th style={{ width: '150px', minWidth: '140px' }}>Forma de Pago</th>
                            <th style={{ width: '130px', minWidth: '120px' }}>Fecha Cobro</th>
                            <th style={{ width: '90px', minWidth: '90px', textAlign: 'center' }}>Acciones</th>
                        </tr>
                    </thead>
                    <tbody className={isFetching && !initialLoading ? 'registry-tbody-fetching' : ''}>
                        {initialLoading ? (
                            <tr>
                                <td colSpan={isRole('ADMIN') ? 10 : 9} className="text-center p-8">
                                    <div className="loading-spinner-small"></div>
                                    <p className="mt-2 text-secondary">Cargando citas...</p>
                                </td>
                            </tr>
                        ) : filteredAppointments.length === 0 ? (
                            <tr>
                                <td colSpan={isRole('ADMIN') ? 10 : 9} className="text-center p-12">
                                    <div className="empty-state-icon">
                                        <Search size={48} />
                                    </div>
                                    <h3>No se encontraron registros</h3>
                                    <p className="text-secondary">Prueba a cambiar de pestaña o ajustar el rango de fechas.</p>
                                </td>
                            </tr>
                        ) : (
                            filteredAppointments.map(({ appt, classification }, rowIndex) => {
                                const payInfo = getPaymentInfo(appt);
                                const isReconciled = !!payInfo?.isReconciled;
                                const isCancelled = appt.status === 'Cancelada' || classification.category === 'CANCELLED';
                                const isOperational = classification.category === 'OPERATIONAL_BLOCK';
                                const isAbsence = classification.category === 'ABSENCE_NOTICE';
                                const isPossiblePatient = classification.category === 'POSSIBLE_PATIENT';
                                const isRowSelected = selectedIds.has(appt.id);
                                const matchedPatient = (appt.patientId ? patientsById.get(appt.patientId) : undefined)
                                    || patientsByName.get((appt.patientName || '').trim().toLowerCase());
                                const patientHasDiscount = hasActiveDiscount(matchedPatient);
                                const matchedService = (appt.serviceId ? servicesById.get(appt.serviceId) : undefined)
                                    || servicesByName.get((appt.type || '').trim().toLowerCase());
                                const discountCalc = (patientHasDiscount && matchedService)
                                    ? calculateDiscountedPrice(matchedService.price, matchedPatient, matchedService.id, matchedService.name)
                                    : null;
                                const displayedPrice = appt.price != null ? appt.price : (appt.type === 'Sesión Grupal' ? 25 : 40);
                                const isPaidRow = !!(payInfo?.isPaid || appt.isPaid || appt.status === 'Cobrada');
                                const needsDiscountFix = !!(
                                    discountCalc &&
                                    !discountCalc.excluded &&
                                    discountCalc.discountApplied &&
                                    !isPaidRow &&
                                    !isReconciled &&
                                    !isOperational &&
                                    !isCancelled &&
                                    !isAbsence &&
                                    !isPossiblePatient &&
                                    Number(displayedPrice) !== discountCalc.finalPrice
                                );

                                return (
                                <tr key={appt.id} className={`${isCancelled ? 'row-cancelled' : (isPossiblePatient ? 'row-possible-patient' : '')} ${isRowSelected ? 'row-selected' : ''}`}>
                                    {isRole('ADMIN') && (
                                        <td className="col-checkbox" style={{ width: '40px', minWidth: '40px', textAlign: 'center' }}>
                                            <input
                                                type="checkbox"
                                                className="registry-checkbox"
                                                checked={isRowSelected}
                                                onChange={() => {}}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    handleToggleSelectRow(appt.id, rowIndex, e.shiftKey);
                                                }}
                                                disabled={isBulkProcessing}
                                                aria-label={`Seleccionar cita de ${appt.patientName}`}
                                            />
                                        </td>
                                    )}
                                    <td className="cell-datetime">
                                        <div className="date-main">{format(parseISO(appt.start), 'dd/MM/yyyy')}</div>
                                        <div className="time-sub">{format(parseISO(appt.start), 'HH:mm')} - {format(parseISO(appt.end), 'HH:mm')}</div>
                                    </td>
                                    <td className="cell-patient">
                                        {isPossiblePatient ? (
                                            <div className="flex flex-col gap-1">
                                                <div className="flex items-center gap-1.5 text-amber-900 font-semibold text-sm">
                                                    <AlertCircle size={15} className="text-amber-500 flex-shrink-0" />
                                                    <span>"{appt.patientName}"</span>
                                                </div>
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    {classification.detectedPatientName && (
                                                        <span className="text-[11px] bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 rounded-full font-semibold">
                                                            👤 Paciente: {classification.detectedPatientName}
                                                        </span>
                                                    )}
                                                    {isRole('ADMIN') && (
                                                        <button
                                                            className="text-[11px] bg-primary text-white hover:bg-primary-dark px-2.5 py-0.5 rounded-full font-medium transition-all shadow-sm"
                                                            onClick={() => handleConvertToAppointment(appt, classification.detectedPatientName, classification.detectedPatientId)}
                                                            title="Formalizar este bloqueo como cita asistencial"
                                                        >
                                                            + Formalizar Cita
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                        ) : isAbsence ? (
                                            <div className="flex flex-col gap-0.5">
                                                <div className="flex items-center gap-1.5 text-slate-600 font-medium text-sm">
                                                    <span className="badge badge-warning text-[10px]">Falta / No viene</span>
                                                    <span className="line-through">{appt.patientName}</span>
                                                </div>
                                                {classification.detectedPatientName && (
                                                    <span className="text-xs text-slate-400">Alumno: {classification.detectedPatientName}</span>
                                                )}
                                            </div>
                                        ) : isOperational ? (
                                            <div className="flex items-center gap-2 text-slate-400 font-medium">
                                                <Lock size={14} className="text-slate-400 flex-shrink-0" />
                                                <span className="italic">{appt.patientName || 'Bloqueo operativo'}</span>
                                            </div>
                                        ) : isCancelled ? (
                                            <div className="flex items-center gap-2 text-slate-400">
                                                <div className="patient-avatar-small opacity-50">
                                                    {appt.patientName?.charAt(0)}
                                                </div>
                                                <span className="line-through">{appt.patientName}</span>
                                            </div>
                                        ) : (
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <div className="patient-avatar-small">
                                                    {appt.patientName?.charAt(0)}
                                                </div>
                                                <span className="font-bold">{appt.patientName}</span>
                                                {patientHasDiscount && (
                                                    <span
                                                        title={formatDiscountDescription(matchedPatient)}
                                                        style={{
                                                            display: 'inline-flex',
                                                            alignItems: 'center',
                                                            gap: '3px',
                                                            padding: '1px 6px',
                                                            borderRadius: '9999px',
                                                            fontSize: '0.68rem',
                                                            fontWeight: 700,
                                                            backgroundColor: '#f5f3ff',
                                                            color: '#6d28d9',
                                                            border: '1px solid #ddd6fe'
                                                        }}
                                                    >
                                                        <Tag size={10} />
                                                        {formatDiscountBadge(matchedPatient)}
                                                    </span>
                                                )}
                                            </div>
                                        )}
                                    </td>
                                    <td>
                                        <div className="text-sm font-medium">{appt.therapistName}</div>
                                    </td>
                                    <td>
                                        <div className="service-tag">{isPossiblePatient ? 'Bloqueo (Posible Cita)' : appt.type}</div>
                                    </td>
                                    <td>
                                        {isOperational ? (
                                            <span className="text-slate-400 text-xs italic">-</span>
                                        ) : isCancelled || isAbsence ? (
                                            <span className="text-slate-400 text-xs font-semibold">0 €</span>
                                        ) : isPossiblePatient ? (
                                            <span className="text-amber-700 text-xs font-semibold">
                                                {appt.price != null && appt.price > 0 ? `${appt.price}€` : 'Por fijar'}
                                            </span>
                                        ) : (
                                            isRole('ADMIN') && !isReconciled ? (
                                                <div className="flex flex-col gap-1">
                                                    <div className="flex items-center gap-1">
                                                        <input
                                                            key={`amt-${appt.id}-${appt.price ?? 'def'}`}
                                                            type="number"
                                                            className="registry-amount-input"
                                                            defaultValue={displayedPrice}
                                                            onBlur={(e) => handleAmountChange(appt, Number(e.target.value))}
                                                        />
                                                        <span className="text-secondary text-xs">€</span>
                                                    </div>
                                                    {needsDiscountFix && discountCalc && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleAmountChange(appt, discountCalc.finalPrice)}
                                                            title={`Aplicar ${formatDiscountDescription(matchedPatient)} (Base ${discountCalc.basePrice}€ → ${discountCalc.finalPrice}€)`}
                                                            style={{
                                                                display: 'inline-flex',
                                                                alignItems: 'center',
                                                                gap: '3px',
                                                                padding: '2px 6px',
                                                                borderRadius: '5px',
                                                                border: '1px solid #f59e0b',
                                                                backgroundColor: '#fffbeb',
                                                                color: '#b45309',
                                                                fontSize: '0.67rem',
                                                                fontWeight: 700,
                                                                cursor: 'pointer',
                                                                width: 'fit-content',
                                                                whiteSpace: 'nowrap'
                                                            }}
                                                        >
                                                            ⚠️ Aplicar {discountCalc.finalPrice}€
                                                        </button>
                                                    )}
                                                </div>
                                            ) : (
                                                <div
                                                    className="flex items-center gap-1.5"
                                                    title={isReconciled ? "🔒 Cita cotejada: importe bloqueado para edición. Modifícalo desde Facturación -> Cotejo." : undefined}
                                                >
                                                    <span className="font-bold">
                                                        {appt.price != null ? appt.price : (appt.type === 'Sesión Grupal' ? 25 : 40)}€
                                                    </span>
                                                    {isReconciled && (
                                                        <span className="text-emerald-600 flex items-center" title="🔒 Importe bloqueado: cita ya cotejada">
                                                            <Lock size={12} />
                                                        </span>
                                                    )}
                                                </div>
                                            )
                                        )}
                                    </td>
                                    <td>
                                        {isRole('ADMIN') && !isOperational ? (
                                            <select
                                                className={`registry-status-select ${getStatusBadgeClass(getEffectiveStatus(appt))}`}
                                                value={getEffectiveStatus(appt)}
                                                onChange={(e) => handleStatusChange(appt, e.target.value as AppointmentStatus)}
                                            >
                                                <option value="Programada">Programada</option>
                                                <option value="En Sesión">En Sesión</option>
                                                <option value="Finalizada">Finalizada</option>
                                                <option value="Cobrada">Cobrada</option>
                                                <option value="Cancelada">Cancelada</option>
                                                <option value="Ausente">Ausente</option>
                                                <option value="Bloqueada">Bloqueada</option>
                                            </select>
                                        ) : (
                                            <span className={`badge ${getStatusBadgeClass(getEffectiveStatus(appt))}`}>
                                                {getEffectiveStatus(appt)}
                                            </span>
                                        )}
                                    </td>
                                    <td>
                                        {(() => {
                                            if (isOperational) {
                                                return <span className="text-slate-400 text-xs italic">No asistencial</span>;
                                            }

                                            if (isAbsence) {
                                                return <span className="text-slate-400 text-xs italic">Sin cobro (No asistió)</span>;
                                            }

                                            if (isCancelled) {
                                                return <span className="text-red-500 text-xs font-medium">Cancelada</span>;
                                            }

                                            if (isPossiblePatient) {
                                                return <span className="text-amber-700 text-xs font-semibold bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">Reserva por confirmar</span>;
                                            }

                                            if (isReconciled) {
                                                return (
                                                    <div
                                                        className="flex items-center gap-1.5 text-emerald-700 font-bold text-xs uppercase bg-emerald-50 px-2.5 py-1.5 rounded-lg border border-emerald-200"
                                                        title="🔒 Cita cotejada: forma de pago bloqueada para edición. Solo se puede modificar desde Facturación -> Cotejo."
                                                        style={{ width: 'fit-content', cursor: 'not-allowed' }}
                                                    >
                                                        <Lock size={12} className="text-emerald-600 flex-shrink-0" />
                                                        {payInfo?.method === 'Tarjeta' && <CreditCard size={13} />}
                                                        {payInfo?.method === 'Efectivo' && <Wallet size={13} />}
                                                        {payInfo?.method === 'Transferencia' && <Send size={13} />}
                                                        {payInfo?.method === 'TPV Virtual' && <LinkIcon size={13} />}
                                                        {payInfo?.method === 'Fin de mes' && <CalendarClock size={13} />}
                                                        <span>{payInfo?.method || 'Cotejado'}</span>
                                                        <span className="text-[10px] text-emerald-700 bg-emerald-100 px-1 py-0.5 rounded font-semibold ml-0.5">
                                                            Cotejado
                                                        </span>
                                                    </div>
                                                );
                                            }

                                            if (isRole('ADMIN')) {
                                                const currentMethod = payInfo?.method || 'PENDIENTE';
                                                const isPaid = payInfo?.isPaid || false;
                                                const patBal = (appt.patientId && patientBalances.get(appt.patientId)?.balance) ||
                                                    (appt.patientName && patientBalances.get(appt.patientName.toLowerCase().trim())?.balance) || 0;
                                                const isCurrentSaldo = currentMethod === 'Saldo a favor';

                                                return (
                                                    <select
                                                        className={`registry-payment-select ${isPaid ? 'paid' : 'unpaid'} ${currentMethod === 'Fin de mes' ? 'delayed' : ''} ${isCurrentSaldo ? 'saldo' : ''} ${currentMethod === 'TPV Virtual' ? 'tpv' : ''}`}
                                                        value={currentMethod}
                                                        onChange={(e) => handlePaymentChange(appt, e.target.value)}
                                                    >
                                                        <option value="PENDIENTE">⚠️ Pendiente</option>
                                                        <option value="Tarjeta">💳 Tarjeta</option>
                                                        <option value="Efectivo">💵 Efectivo</option>
                                                        <option value="Transferencia">🏦 Transferencia</option>
                                                        <option value="TPV Virtual">🔗 TPV Virtual / Link</option>
                                                        <option value="Fin de mes">{isPaid ? '📅 Fin de mes (Cobrado)' : '📅 Fin de mes (Pendiente)'}</option>
                                                        {(isCurrentSaldo || patBal > 0) && (
                                                            <option value="Saldo a favor">
                                                                🟢 Saldo a favor / Beca {patBal > 0 ? `(Disp: ${patBal.toFixed(0)}€)` : ''}
                                                            </option>
                                                        )}
                                                    </select>
                                                );
                                            }

                                            if (payInfo?.isPaid) {
                                                return (
                                                    <div className="flex items-center gap-2 text-emerald-600 font-bold text-xs uppercase bg-emerald-50 px-2 py-1 rounded-lg border border-emerald-100" style={{ width: 'fit-content' }}>
                                                        {payInfo.method === 'Tarjeta' && <CreditCard size={14} />}
                                                        {payInfo.method === 'Efectivo' && <Wallet size={14} />}
                                                        {payInfo.method === 'Transferencia' && <Send size={14} />}
                                                        {payInfo.method === 'TPV Virtual' && <LinkIcon size={14} />}
                                                        {payInfo.method === 'Fin de mes' && <CalendarClock size={14} />}
                                                        {payInfo.method === 'Saldo a favor' && <Wallet size={14} className="text-emerald-700" />}
                                                        {payInfo.label}
                                                    </div>
                                                );
                                            } else {
                                                return (
                                                    <div className="flex items-center gap-1.5 text-amber-600 font-bold text-xs uppercase px-2 py-1 bg-amber-50 rounded-lg border border-amber-100" style={{ width: 'fit-content' }}>
                                                        <AlertTriangle size={14} />
                                                        {payInfo?.label || 'Pendiente'}
                                                    </div>
                                                );
                                            }
                                        })()}
                                    </td>
                                    <td>
                                        {(() => {
                                            if (isOperational || isAbsence || isCancelled || isPossiblePatient) {
                                                return <span className="text-slate-300 text-xs italic">—</span>;
                                            }
                                            const isPaid = payInfo?.isPaid || appt.isPaid || appt.status === 'Cobrada';
                                            const effectivePaymentDate = payInfo?.paymentDate || appt.paymentDate || appt.start;

                                            if (!isPaid) {
                                                return <span className="text-slate-400 text-xs italic">Pendiente</span>;
                                            }

                                            if (isRole('ADMIN') && !isReconciled) {
                                                return (
                                                    <div className="flex items-center gap-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded px-2 py-1 transition-colors" title="Haz clic para modificar la fecha en que se cobró esta cita">
                                                        <CalendarIcon size={13} className="text-emerald-600 flex-shrink-0" />
                                                        <input
                                                            type="date"
                                                            className="text-xs bg-transparent text-slate-700 font-semibold focus:outline-none cursor-pointer w-full"
                                                            value={effectivePaymentDate ? effectivePaymentDate.slice(0, 10) : ''}
                                                            onChange={(e) => handlePaymentDateChange(appt, e.target.value)}
                                                        />
                                                    </div>
                                                );
                                            }

                                            return (
                                                <div className="flex items-center gap-1 text-xs font-semibold text-slate-700" title="Fecha en que se cobró esta cita">
                                                    <CalendarIcon size={13} className="text-emerald-600 flex-shrink-0" />
                                                    <span>{effectivePaymentDate ? format(parseISO(effectivePaymentDate), 'dd/MM/yyyy') : '—'}</span>
                                                </div>
                                            );
                                        })()}
                                    </td>
                                    <td style={{ width: '90px', minWidth: '90px', textAlign: 'center' }}>
                                        <div className="flex items-center justify-center gap-1.5" style={{ flexWrap: 'nowrap' }}>
                                            <button
                                                className="btn-icon-registry"
                                                onClick={() => handleOpenDetail(appt)}
                                                title="Ver detalles"
                                            >
                                                <Eye size={16} />
                                            </button>
                                            <button
                                                className="btn-icon-registry highlight"
                                                onClick={() => handleViewInCalendar(appt)}
                                                title="Ver en Agenda"
                                            >
                                                <CalendarIcon size={16} />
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

            {/* Modal de Detalles */}
            {isModalOpen && selectedAppt && (
                <div className="modal-overlay" onClick={() => setIsModalOpen(false)}>
                    <div className="modal-content registry-detail-modal" onClick={e => e.stopPropagation()}>
                        <div className="modal-header">
                            <div className="flex items-center gap-3">
                                <div className={`header-icon ${getStatusBadgeClass(selectedAppt.status)}`}>
                                    {selectedAppt.status === 'Bloqueada' ? <Lock size={20} /> : <Stethoscope size={20} />}
                                </div>
                                <div>
                                    <h3 className="m-0">{selectedAppt.status === 'Bloqueada' ? 'Detalle de Bloqueo' : 'Detalle de la Cita'}</h3>
                                    <span className="text-xs text-secondary">{selectedAppt.id}</span>
                                </div>
                            </div>
                            <button className="btn-icon-round" onClick={() => setIsModalOpen(false)}><X size={20} /></button>
                        </div>

                        <div className="detail-body">
                            <div className="detail-section grid grid-cols-2 gap-4">
                                <div className="info-block">
                                    <label>Fecha y Hora</label>
                                    <div className="value">
                                        <CalendarIcon size={14} />
                                        {format(parseISO(selectedAppt.start), "EEEE d 'de' MMMM, yyyy", { locale: es })}
                                    </div>
                                    <div className="value-sub">
                                        <Clock size={14} />
                                        {format(parseISO(selectedAppt.start), 'HH:mm')} - {format(parseISO(selectedAppt.end), 'HH:mm')}
                                    </div>
                                </div>
                                <div className="info-block">
                                    <label>Estado</label>
                                    <span className={`badge ${getStatusBadgeClass(selectedAppt.status)}`}>
                                        {selectedAppt.status}
                                    </span>
                                </div>
                            </div>

                            <div className="detail-section">
                                <div className="info-block">
                                    <label>{selectedAppt.status === 'Bloqueada' ? 'Descripción' : 'Paciente'}</label>
                                    <div className="value-large">{selectedAppt.patientName}</div>
                                </div>
                            </div>

                            <div className="detail-section grid grid-cols-2 gap-4">
                                <div className="info-block">
                                    <label>Terapeuta</label>
                                    <div className="value">
                                        <User size={14} />
                                        {selectedAppt.therapistName}
                                    </div>
                                </div>
                                <div className="info-block">
                                    <label>Servicio</label>
                                    <div className="value">{selectedAppt.type}</div>
                                </div>
                            </div>

                            {/* Información de Pago y Cobro */}
                            {(() => {
                                const payInfo = getPaymentInfo(selectedAppt);
                                const isPaid = payInfo?.isPaid || selectedAppt.isPaid || selectedAppt.status === 'Cobrada';
                                const effPayDate = payInfo?.paymentDate || selectedAppt.paymentDate || selectedAppt.start;
                                return (
                                    <div className="detail-section grid grid-cols-2 gap-4 bg-slate-50 p-3 rounded-lg border border-slate-200">
                                        <div className="info-block">
                                            <label className="text-slate-500 font-semibold text-xs flex items-center gap-1.5">
                                                <CreditCard size={14} className="text-slate-600" /> Forma de Pago
                                            </label>
                                            <div className="value font-bold text-slate-800 mt-1">
                                                {payInfo?.method || (isPaid ? 'Cobrada' : 'Pendiente')}
                                            </div>
                                        </div>
                                        <div className="info-block">
                                            <label className="text-slate-500 font-semibold text-xs flex items-center gap-1.5">
                                                <CalendarIcon size={14} className="text-emerald-600" /> Fecha de Cobro Real
                                            </label>
                                            <div className="value font-bold text-slate-800 mt-1">
                                                {isPaid && effPayDate ? format(parseISO(effPayDate), "dd/MM/yyyy") : '— (Pendiente)'}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })()}

                            {selectedAppt.notes && (
                                <div className="detail-section">
                                    <div className="info-block">
                                        <label>Notas de la Cita</label>
                                        <div className="text-content">{selectedAppt.notes}</div>
                                    </div>
                                </div>
                            )}

                            {selectedAppt.sessionDiary && (
                                <div className="detail-section">
                                    <div className="info-block highlight-diary">
                                        <label className="flex items-center gap-2">
                                            <FileText size={14} /> Diario de Sesión
                                        </label>
                                        <div className="text-content diary-text">{selectedAppt.sessionDiary}</div>
                                    </div>
                                </div>
                            )}

                            {selectedAppt.cancellationReason && (
                                <div className="detail-section">
                                    <div className="info-block warning-block">
                                        <label className="flex items-center gap-2 text-red-600">
                                            <AlertTriangle size={14} /> Motivo de Cancelación
                                        </label>
                                        <div className="text-content">{selectedAppt.cancellationReason}</div>
                                    </div>
                                </div>
                            )}
                        </div>

                        <div className="modal-footer">
                            <button className="btn-secondary" onClick={() => setIsModalOpen(false)}>Cerrar</button>
                            <button className="btn-primary flex items-center gap-2" onClick={() => handleViewInCalendar(selectedAppt)}>
                                <ExternalLink size={16} />
                                Ir a la Agenda
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal de Confirmación de Anulación / Eliminación Masiva */}
            {isBulkCancelModalOpen && selectedVisibleEntries.length > 0 && (() => {
                const reconciledSelected = selectedVisibleEntries.filter(({ appt }) => getPaymentInfo(appt)?.isReconciled);
                const actionableSelected = selectedVisibleEntries.filter(({ appt }) => !getPaymentInfo(appt)?.isReconciled);
                const previewItems = actionableSelected.slice(0, 6);
                const remainingCount = Math.max(0, actionableSelected.length - previewItems.length);

                return (
                    <div className="modal-overlay" onClick={() => !isBulkProcessing && setIsBulkCancelModalOpen(false)}>
                        <div className="modal-content registry-bulk-modal" onClick={e => e.stopPropagation()}>
                            <div className="modal-header">
                                <div className="flex items-center gap-3">
                                    <div className="header-icon badge-danger">
                                        {bulkCancelMode === 'delete' ? <Trash2 size={20} /> : <Ban size={20} />}
                                    </div>
                                    <div>
                                        <h3 className="m-0">Cancelar / Anular citas ({actionableSelected.length})</h3>
                                        <span className="text-xs text-secondary">Acción masiva sobre citas seleccionadas</span>
                                    </div>
                                </div>
                                <button
                                    className="btn-icon-round"
                                    onClick={() => !isBulkProcessing && setIsBulkCancelModalOpen(false)}
                                    disabled={isBulkProcessing}
                                >
                                    <X size={20} />
                                </button>
                            </div>

                            <div className="bulk-modal-body">
                                {reconciledSelected.length > 0 && (
                                    <div className="bulk-warning-box">
                                        <Lock size={15} className="flex-shrink-0" />
                                        <span>
                                            <strong>{reconciledSelected.length}</strong>{' '}
                                            {reconciledSelected.length === 1 ? 'cita ya está cotejada' : 'citas ya están cotejadas'} y se omitirán automáticamente para proteger la conciliación.
                                        </span>
                                    </div>
                                )}

                                <div className="bulk-mode-selector">
                                    <label className={`bulk-mode-option ${bulkCancelMode === 'cancel' ? 'active' : ''}`}>
                                        <input
                                            type="radio"
                                            name="bulkCancelMode"
                                            checked={bulkCancelMode === 'cancel'}
                                            onChange={() => setBulkCancelMode('cancel')}
                                            disabled={isBulkProcessing}
                                        />
                                        <div>
                                            <div className="font-bold text-sm text-slate-800">Anular citas (Recomendado)</div>
                                            <div className="text-xs text-slate-500">
                                                Marca las citas como <strong>Cancelada</strong>, elimina sus cobros no cotejados y mantiene el registro histórico.
                                            </div>
                                        </div>
                                    </label>

                                    <label className={`bulk-mode-option danger ${bulkCancelMode === 'delete' ? 'active' : ''}`}>
                                        <input
                                            type="radio"
                                            name="bulkCancelMode"
                                            checked={bulkCancelMode === 'delete'}
                                            onChange={() => setBulkCancelMode('delete')}
                                            disabled={isBulkProcessing}
                                        />
                                        <div>
                                            <div className="font-bold text-sm text-red-700">Eliminar definitivamente (Error de gestión)</div>
                                            <div className="text-xs text-slate-500">
                                                Borra por completo las citas y sus cobros no cotejados de la base de datos. No se puede deshacer.
                                            </div>
                                        </div>
                                    </label>
                                </div>

                                {bulkCancelMode === 'cancel' && (
                                    <div className="bulk-reason-field">
                                        <label htmlFor="bulk-cancel-reason">Motivo de anulación (opcional)</label>
                                        <input
                                            id="bulk-cancel-reason"
                                            type="text"
                                            value={bulkCancelReason}
                                            onChange={e => setBulkCancelReason(e.target.value)}
                                            placeholder="Ej. Festivo, aviso del paciente (>24h), cambio de horario..."
                                            disabled={isBulkProcessing}
                                        />
                                    </div>
                                )}

                                {actionableSelected.length > 0 && (
                                    <div className="bulk-preview-list">
                                        <div className="bulk-preview-title">Citas afectadas ({actionableSelected.length}):</div>
                                        <ul>
                                            {previewItems.map(({ appt }) => (
                                                <li key={appt.id}>
                                                    <span className="font-semibold text-slate-800">{appt.patientName}</span>
                                                    <span className="text-slate-500 text-xs">
                                                        {format(parseISO(appt.start), 'dd/MM/yyyy HH:mm')} · {appt.therapistName}
                                                    </span>
                                                </li>
                                            ))}
                                            {remainingCount > 0 && (
                                                <li className="text-xs text-slate-500 italic">
                                                    ... y {remainingCount} {remainingCount === 1 ? 'cita más' : 'citas más'}
                                                </li>
                                            )}
                                        </ul>
                                    </div>
                                )}
                            </div>

                            <div className="modal-footer">
                                <button
                                    type="button"
                                    className="btn-secondary"
                                    onClick={() => setIsBulkCancelModalOpen(false)}
                                    disabled={isBulkProcessing}
                                >
                                    Volver
                                </button>
                                <button
                                    type="button"
                                    className="bulk-confirm-danger-btn"
                                    onClick={handleBulkCancelConfirm}
                                    disabled={isBulkProcessing || actionableSelected.length === 0}
                                >
                                    {bulkCancelMode === 'delete' ? <Trash2 size={15} /> : <Ban size={15} />}
                                    <span>
                                        {isBulkProcessing
                                            ? 'Procesando...'
                                            : bulkCancelMode === 'delete'
                                                ? `Eliminar ${actionableSelected.length} ${actionableSelected.length === 1 ? 'cita' : 'citas'}`
                                                : `Anular ${actionableSelected.length} ${actionableSelected.length === 1 ? 'cita' : 'citas'}`}
                                    </span>
                                </button>
                            </div>
                        </div>
                    </div>
                );
            })()}
        </div>
    );
};

export default AppointmentRegistry;
