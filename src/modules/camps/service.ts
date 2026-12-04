import { supabase } from '../../lib/supabase';
import { createTransaction } from '../billing/service';
import { broadcastCalendarChange } from '../calendar/calendarSync';
import {
    type Camp,
    type CampEnrollment,
    type CampPayment,
    type CampPaymentMethod,
    type CampPaymentStatus,
    type CreateCampParams,
    type CreateCampEnrollmentParams,
    type AddCampPaymentParams,
} from './types';

// ─── Helpers ──────────────────────────────────────────────────────────────────

const normalizeDates = (dates: string[]): string[] => {
    return Array.from(new Set((dates || []).map(d => d.trim()).filter(Boolean))).sort();
};

const roundMoney = (value: number): number => Math.round((Number(value) || 0) * 100) / 100;

const computePaymentStatus = (totalAmount: number, paidAmount: number): CampPaymentStatus => {
    const total = roundMoney(totalAmount);
    const paid = roundMoney(paidAmount);
    if (total <= 0) return paid > 0 ? 'Pagado' : 'Pendiente';
    if (paid >= total - 0.009) return 'Pagado';
    if (paid > 0) return 'Parcial';
    return 'Pendiente';
};

const mapCamp = (row: any): Camp => ({
    id: row.id,
    name: row.name,
    description: row.description ?? '',
    dates: normalizeDates(row.dates || []),
    dailyPrice: Number(row.daily_price ?? 0),
    fullPrice: Number(row.full_price ?? 0),
    maxCapacity: row.max_capacity ?? null,
    status: row.status ?? 'Activo',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
});

const mapPayment = (row: any): CampPayment => ({
    id: row.id,
    enrollmentId: row.enrollment_id,
    transactionId: row.transaction_id ?? null,
    amount: Number(row.amount ?? 0),
    method: (row.method || 'Efectivo') as CampPaymentMethod,
    paymentDate: row.payment_date || row.created_at,
    notes: row.notes ?? '',
    createdAt: row.created_at,
});

const mapEnrollment = (row: any): CampEnrollment => {
    const payments: CampPayment[] = (row.camp_payments || [])
        .map(mapPayment)
        .sort((a: CampPayment, b: CampPayment) => (b.paymentDate || '').localeCompare(a.paymentDate || ''));

    const totalAmount = roundMoney(Number(row.total_amount ?? 0));
    const paidAmount = roundMoney(payments.reduce((acc, p) => acc + Number(p.amount || 0), 0));
    const pendingAmount = roundMoney(Math.max(0, totalAmount - paidAmount));

    return {
        id: row.id,
        campId: row.camp_id,
        patientId: row.patient_id,
        patientName: (row.patient_name || '').replace(/\s+/g, ' ').trim(),
        selectedDates: normalizeDates(row.selected_dates || []),
        totalAmount,
        paidAmount,
        pendingAmount,
        paymentStatus: computePaymentStatus(totalAmount, paidAmount),
        notes: row.notes ?? '',
        payments,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    };
};

// Construye una categoría segura para transactions que nunca dispare isAdvanceDeposit (beca/anticipo/bono)
const buildBillingCategory = (campName: string): string => {
    const cleanName = (campName || 'Campus')
        .replace(/anticipo/gi, 'pago')
        .replace(/bono/gi, 'pack')
        .replace(/beca/gi, 'ayuda')
        .trim();
    return cleanName.toLowerCase().startsWith('campus') ? cleanName : `Campus · ${cleanName}`;
};

const toNoonIso = (dateInput?: string): string => {
    if (!dateInput) return new Date().toISOString();
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
        return new Date(`${dateInput}T12:00:00`).toISOString();
    }
    const parsed = new Date(dateInput);
    return isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
};

// ─── CRUD Campus ──────────────────────────────────────────────────────────────

export const getCamps = async (): Promise<Camp[]> => {
    const { data, error } = await supabase
        .from('camps')
        .select('*')
        .order('created_at', { ascending: false });

    if (error) throw error;
    return (data ?? []).map(mapCamp);
};

export const createCamp = async (params: CreateCampParams): Promise<Camp> => {
    const { data, error } = await supabase
        .from('camps')
        .insert({
            name: params.name.trim(),
            description: params.description?.trim() || null,
            dates: normalizeDates(params.dates),
            daily_price: roundMoney(params.dailyPrice),
            full_price: roundMoney(params.fullPrice),
            max_capacity: params.maxCapacity && params.maxCapacity > 0 ? Math.floor(params.maxCapacity) : null,
            status: params.status || 'Activo',
        })
        .select()
        .single();

    if (error) throw error;
    return mapCamp(data);
};

export const updateCamp = async (id: string, params: Partial<CreateCampParams>): Promise<Camp> => {
    const payload: Record<string, any> = {
        updated_at: new Date().toISOString(),
    };
    if (params.name !== undefined) payload.name = params.name.trim();
    if (params.description !== undefined) payload.description = params.description.trim() || null;
    if (params.dates !== undefined) payload.dates = normalizeDates(params.dates);
    if (params.dailyPrice !== undefined) payload.daily_price = roundMoney(params.dailyPrice);
    if (params.fullPrice !== undefined) payload.full_price = roundMoney(params.fullPrice);
    if (params.maxCapacity !== undefined) {
        payload.max_capacity = params.maxCapacity && params.maxCapacity > 0 ? Math.floor(params.maxCapacity) : null;
    }
    if (params.status !== undefined) payload.status = params.status;

    const { data, error } = await supabase
        .from('camps')
        .update(payload)
        .eq('id', id)
        .select()
        .single();

    if (error) throw error;
    return mapCamp(data);
};

export const deleteCamp = async (campId: string): Promise<boolean> => {
    // Limpiar transacciones vinculadas a cobros de este campus antes de eliminar en cascada
    const { data: enrollments } = await supabase
        .from('camp_enrollments')
        .select('id, camp_payments(transaction_id)')
        .eq('camp_id', campId);

    const txIds = (enrollments ?? [])
        .flatMap((e: any) => (e.camp_payments || []).map((p: any) => p.transaction_id))
        .filter(Boolean);

    if (txIds.length > 0) {
        await supabase.from('transactions').delete().in('id', txIds);
    }

    const { error } = await supabase.from('camps').delete().eq('id', campId);
    if (error) throw error;

    broadcastCalendarChange({ action: 'delete' }).catch(() => {});
    return true;
};

// ─── Inscripciones ────────────────────────────────────────────────────────────

export const getCampEnrollments = async (campId: string): Promise<CampEnrollment[]> => {
    const { data, error } = await supabase
        .from('camp_enrollments')
        .select('*, camp_payments(*)')
        .eq('camp_id', campId)
        .order('created_at', { ascending: false });

    if (error) throw error;
    return (data ?? []).map(mapEnrollment);
};

export const createCampEnrollment = async (params: CreateCampEnrollmentParams): Promise<CampEnrollment> => {
    const { data: enrollmentRow, error } = await supabase
        .from('camp_enrollments')
        .insert({
            camp_id: params.campId,
            patient_id: params.patientId,
            patient_name: params.patientName.trim(),
            selected_dates: normalizeDates(params.selectedDates),
            total_amount: roundMoney(params.totalAmount),
            notes: params.notes?.trim() || null,
        })
        .select('*, camp_payments(*)')
        .single();

    if (error) throw error;

    if (params.initialPayment && params.initialPayment.amount > 0) {
        await addCampPayment({
            enrollmentId: enrollmentRow.id,
            campName: params.campName,
            patientId: params.patientId,
            patientName: params.patientName,
            amount: params.initialPayment.amount,
            method: params.initialPayment.method,
            paymentDate: params.initialPayment.paymentDate,
            notes: params.initialPayment.notes,
        });

        const { data: refreshed, error: refreshErr } = await supabase
            .from('camp_enrollments')
            .select('*, camp_payments(*)')
            .eq('id', enrollmentRow.id)
            .single();

        if (!refreshErr && refreshed) {
            return mapEnrollment(refreshed);
        }
    }

    return mapEnrollment(enrollmentRow);
};

export const updateCampEnrollment = async (
    id: string,
    updates: {
        selectedDates?: string[];
        totalAmount?: number;
        notes?: string;
    }
): Promise<CampEnrollment> => {
    const payload: Record<string, any> = {
        updated_at: new Date().toISOString(),
    };
    if (updates.selectedDates !== undefined) payload.selected_dates = normalizeDates(updates.selectedDates);
    if (updates.totalAmount !== undefined) payload.total_amount = roundMoney(updates.totalAmount);
    if (updates.notes !== undefined) payload.notes = updates.notes.trim() || null;

    const { data, error } = await supabase
        .from('camp_enrollments')
        .update(payload)
        .eq('id', id)
        .select('*, camp_payments(*)')
        .single();

    if (error) throw error;
    return mapEnrollment(data);
};

export const deleteCampEnrollment = async (enrollmentId: string): Promise<boolean> => {
    // Eliminar también las transacciones asociadas en Facturación para mantener el cierre de caja coherente
    const { data: payments } = await supabase
        .from('camp_payments')
        .select('transaction_id')
        .eq('enrollment_id', enrollmentId);

    const txIds = (payments ?? []).map((p: any) => p.transaction_id).filter(Boolean);
    if (txIds.length > 0) {
        await supabase.from('transactions').delete().in('id', txIds);
    }

    const { error } = await supabase
        .from('camp_enrollments')
        .delete()
        .eq('id', enrollmentId);

    if (error) throw error;
    broadcastCalendarChange({ action: 'delete' }).catch(() => {});
    return true;
};

// ─── Cobros vinculados automáticamente a Facturación (transactions) ───────────

export const addCampPayment = async (params: AddCampPaymentParams): Promise<CampPayment> => {
    const amount = roundMoney(params.amount);
    if (amount <= 0) {
        throw new Error('El importe del cobro debe ser mayor que 0.');
    }

    const paymentIso = toNoonIso(params.paymentDate);

    // 1. Registrar el movimiento real en `transactions` para que sume en Facturación, Cierre de Caja y Conciliación
    const tx = await createTransaction({
        appointmentId: '',
        patientId: params.patientId,
        patientName: params.patientName.trim(),
        therapistName: 'Campus',
        amount,
        date: paymentIso,
        paymentDate: paymentIso,
        status: 'Pagado',
        method: params.method,
        category: buildBillingCategory(params.campName),
        isReconciled: false,
    });

    // 2. Registrar el pago vinculado a la inscripción del campus
    const { data, error } = await supabase
        .from('camp_payments')
        .insert({
            enrollment_id: params.enrollmentId,
            transaction_id: tx.id,
            amount,
            method: params.method,
            payment_date: paymentIso,
            notes: params.notes?.trim() || null,
        })
        .select()
        .single();

    if (error) {
        // Rollback de la transacción si falla la inserción del pago de campus
        await supabase.from('transactions').delete().eq('id', tx.id);
        throw error;
    }

    broadcastCalendarChange({
        action: 'status_change',
        patientName: params.patientName,
    }).catch(() => {});

    return mapPayment(data);
};

export const deleteCampPayment = async (paymentId: string): Promise<boolean> => {
    const { data: existing } = await supabase
        .from('camp_payments')
        .select('transaction_id')
        .eq('id', paymentId)
        .maybeSingle();

    const { error } = await supabase
        .from('camp_payments')
        .delete()
        .eq('id', paymentId);

    if (error) throw error;

    if (existing?.transaction_id) {
        await supabase.from('transactions').delete().eq('id', existing.transaction_id);
    }

    broadcastCalendarChange({ action: 'delete' }).catch(() => {});
    return true;
};

export const suggestEnrollmentAmount = (camp: Camp, selectedDates: string[]): number => {
    const count = selectedDates.length;
    if (count === 0) return 0;
    const allSelected = camp.dates.length > 0 && count === camp.dates.length;
    if (allSelected && camp.fullPrice > 0) {
        return roundMoney(camp.fullPrice);
    }
    if (camp.dailyPrice > 0) {
        return roundMoney(count * camp.dailyPrice);
    }
    if (allSelected && camp.fullPrice > 0) {
        return roundMoney(camp.fullPrice);
    }
    return 0;
};
