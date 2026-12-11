import { supabase } from '../../lib/supabase';
import { type Transaction, type PaymentMethod, type PatientBalanceInfo, type AddPatientCreditParams } from './types';
import { markAppointmentPaid, setAppointmentPaidStatus, broadcastCalendarChange } from '../calendar/service';

export const isNonClinicalSession = (patientName?: string, type?: string, status?: string): boolean => {
    if (status === 'Bloqueada' || status === 'Cancelada') return true;
    const p = (patientName || '').toLowerCase().trim();
    const t = (type || '').toLowerCase().trim();
    if (t === 'bloqueo' || t === 'bloqueada') return true;
    return (
        p.includes('no asistencial') ||
        p.includes('trabajo no') ||
        p.includes('coordinación') ||
        p.includes('coordinacion') ||
        p.includes('vacaci') ||
        p.includes('libre') ||
        p.includes('bloque') ||
        p.includes('supervis') ||
        p.includes('reuni') ||
        p.includes('formaci') ||
        p.includes('médico') ||
        p.includes('medico') ||
        p.includes('baja') ||
        p.includes('no viene') ||
        p.includes('no puede') ||
        p.includes('descansa') ||
        t.includes('no asistencial') ||
        t.includes('trabajo no') ||
        t.includes('coordinación') ||
        t.includes('coordinacion') ||
        t.includes('bloqueo')
    );
};

const mapTransaction = (row: any): Transaction => {
    const rawCategory = row.category ?? '';
    const rawNotes = row.notes ?? '';
    const isSaldoAFavor =
        rawCategory.startsWith('[Saldo a favor]') ||
        rawCategory.includes('[Saldo a favor]') ||
        rawCategory === 'Saldo a favor' ||
        row.method === 'Saldo a favor' ||
        (!row.method && row.status === 'Pagado' && row.appointment_id);

    const isTpvVirtual =
        row.method === 'TPV Virtual' ||
        rawCategory.includes('[TPV Virtual]') ||
        rawCategory.includes('[Enlace WhatsApp / Paygold]') ||
        rawNotes.includes('[Enlace WhatsApp / Paygold]');

    const cleanCategory = rawCategory
        .replace(/^\[Saldo a favor\]\s*/, '')
        .replace(/^\[TPV Virtual\]\s*/, '')
        .replace(/^\[Enlace WhatsApp \/ Paygold\]\s*/, '')
        .trim();

    let effectiveMethod: PaymentMethod | undefined = row.method;
    if (isSaldoAFavor) {
        effectiveMethod = 'Saldo a favor';
    } else if (isTpvVirtual) {
        effectiveMethod = 'TPV Virtual';
    }

    return {
        id: row.id,
        appointmentId: row.appointment_id ?? '',
        patientId: row.patient_id,
        patientName: (row.patient_name ?? '').replace(/\s+/g, ' ').trim(),
        therapistName: (row.therapist_name ?? '').replace(/\s+/g, ' ').trim(),
        amount: row.amount,
        date: row.date,
        paymentDate: row.payment_date || (row.status === 'Pagado' ? row.date : undefined),
        status: row.status,
        method: effectiveMethod,
        category: cleanCategory || (isSaldoAFavor ? 'Terapia' : ''),
        invoiceId: row.invoice_id,
        isReconciled: row.is_reconciled ?? false,
        notes: row.notes,
    };
};

export const getTransactions = async (therapistName?: string): Promise<Transaction[]> => {
    const PAGE_SIZE = 1000;
    const allRows: any[] = [];
    let page = 0;
    let hasMore = true;

    while (hasMore) {
        let query = supabase
            .from('transactions')
            .select('*');
        
        if (therapistName) {
            query = query.eq('therapist_name', therapistName);
        }

        const { data, error } = await query
            .order('date', { ascending: false })
            .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);

        if (error) throw error;
        if (data && data.length > 0) {
            allRows.push(...data);
            if (data.length < PAGE_SIZE) {
                hasMore = false;
            } else {
                page++;
            }
        } else {
            hasMore = false;
        }
    }

    return allRows.map(mapTransaction);
};

export const getTransactionsByAppointmentIds = async (appointmentIds: string[]): Promise<Transaction[]> => {
    const uniqueIds = Array.from(new Set(appointmentIds.filter(Boolean)));
    if (uniqueIds.length === 0) return [];

    const CHUNK_SIZE = 150;
    const chunks: string[][] = [];
    for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
        chunks.push(uniqueIds.slice(i, i + CHUNK_SIZE));
    }

    const results = await Promise.all(
        chunks.map(async (chunk) => {
            const { data, error } = await supabase
                .from('transactions')
                .select('*')
                .in('appointment_id', chunk)
                .order('date', { ascending: false });
            if (error) throw error;
            return data ?? [];
        })
    );

    return results.flat().map(mapTransaction);
};

export const getCreditAndSaldoTransactions = async (): Promise<Transaction[]> => {
    const { data, error } = await supabase
        .from('transactions')
        .select('*')
        .eq('status', 'Pagado')
        .or('method.is.null,category.ilike.%Saldo a favor%,category.ilike.%ingreso beca%,category.ilike.%anticipo%,category.ilike.%bono%,category.ilike.beca')
        .order('date', { ascending: false });

    if (error) throw error;
    return (data ?? []).map(mapTransaction);
};

const stripMethodCategoryTags = (rawCategory?: string | null): string => {
    return (rawCategory || '')
        .replace(/^\[Saldo a favor\]\s*/, '')
        .replace(/^\[TPV Virtual\]\s*/, '')
        .replace(/^\[Enlace WhatsApp \/ Paygold\]\s*/, '')
        .trim();
};

export const recordPayment = async (
    transactionId: string,
    method: PaymentMethod,
    paymentDate?: string
): Promise<boolean> => {
    const isFinDeMes = method === 'Fin de mes';
    const isSaldo = method === 'Saldo a favor';
    const isTpvVirtual = method === 'TPV Virtual';
    const effectivePaymentDate = isFinDeMes ? null : (paymentDate || new Date().toISOString());

    let cleanBaseCategory: string | undefined = undefined;
    try {
        const { data: existing } = await supabase
            .from('transactions')
            .select('category')
            .eq('id', transactionId)
            .maybeSingle();
        if (existing) {
            cleanBaseCategory = stripMethodCategoryTags(existing.category) || 'Terapia';
        }
    } catch (_) {}

    const payload: any = {
        status: isFinDeMes ? 'Pendiente' : 'Pagado',
        method: isSaldo ? null : method,
        payment_date: effectivePaymentDate
    };
    if (cleanBaseCategory !== undefined) {
        payload.category = isSaldo ? `[Saldo a favor] ${cleanBaseCategory}` : cleanBaseCategory;
    }

    // Try primary update with payment_date
    let primaryError: any = null;
    try {
        const { error } = await supabase
            .from('transactions')
            .update(payload)
            .eq('id', transactionId);
        if (!error) return true;
        primaryError = error;
    } catch (err) {
        primaryError = err;
    }

    // Fallback if payment_date column doesn't exist yet (skip if enum error on TPV Virtual)
    if (!(isTpvVirtual && primaryError?.code === '22P02')) {
        try {
            const fallbackPayload = { ...payload };
            delete fallbackPayload.payment_date;
            const { error: fallbackError } = await supabase
                .from('transactions')
                .update(fallbackPayload)
                .eq('id', transactionId);
            if (!fallbackError) return true;
        } catch (_) {}
    }

    // Fallback if DB enum does not yet contain 'TPV Virtual': store as 'Tarjeta' with [TPV Virtual] category prefix
    if (isTpvVirtual) {
        const tpvFallback: any = {
            status: 'Pagado',
            method: 'Tarjeta',
            category: `[TPV Virtual] ${cleanBaseCategory || 'Terapia'}`.trim(),
            payment_date: effectivePaymentDate
        };
        try {
            const { error } = await supabase
                .from('transactions')
                .update(tpvFallback)
                .eq('id', transactionId);
            if (!error) return true;
        } catch (_) {}

        delete tpvFallback.payment_date;
        const { error: finalErr } = await supabase
            .from('transactions')
            .update(tpvFallback)
            .eq('id', transactionId);
        if (finalErr) throw finalErr;
        return true;
    }

    delete payload.payment_date;
    const { error: fallbackError } = await supabase
        .from('transactions')
        .update(payload)
        .eq('id', transactionId);
    if (fallbackError) throw fallbackError;
    return true;
};

export const updateTransaction = async (transaction: Transaction): Promise<boolean> => {
    const isPaid = transaction.status === 'Pagado';
    const isSaldo = transaction.method === 'Saldo a favor';
    const isTpvVirtual = transaction.method === 'TPV Virtual';
    const paymentDateToSave = isPaid
        ? (transaction.paymentDate || transaction.date || new Date().toISOString())
        : null;

    const cleanCategory = stripMethodCategoryTags(transaction.category) || 'Terapia';
    const effectiveCategory = isSaldo ? `[Saldo a favor] ${cleanCategory}` : cleanCategory;

    const basePayload: any = {
        appointment_id: transaction.appointmentId || null,
        patient_id: transaction.patientId,
        patient_name: transaction.patientName,
        therapist_name: transaction.therapistName,
        amount: transaction.amount,
        date: transaction.date,
        status: transaction.status,
        method: isSaldo ? null : (transaction.method ?? null),
        category: effectiveCategory,
        invoice_id: transaction.invoiceId ?? null,
        is_reconciled: transaction.isReconciled ?? false,
    };

    let primaryError: any = null;
    try {
        const { error } = await supabase
            .from('transactions')
            .update({ ...basePayload, payment_date: paymentDateToSave })
            .eq('id', transaction.id);
        if (!error) {
            if (transaction.appointmentId) {
                await supabase
                    .from('appointments')
                    .update({ price: transaction.amount })
                    .eq('id', transaction.appointmentId);
            }
            return true;
        }
        primaryError = error;
    } catch (err) {
        primaryError = err;
    }

    // Fallback without payment_date (skip if enum error on TPV Virtual)
    if (!(isTpvVirtual && primaryError?.code === '22P02')) {
        try {
            const { error } = await supabase
                .from('transactions')
                .update(basePayload)
                .eq('id', transaction.id);
            if (!error) {
                if (transaction.appointmentId) {
                    await supabase
                        .from('appointments')
                        .update({ price: transaction.amount })
                        .eq('id', transaction.appointmentId);
                }
                return true;
            }
        } catch (_) {}
    }

    // Fallback if DB enum does not yet contain 'TPV Virtual': store as 'Tarjeta' with [TPV Virtual] category prefix
    if (isTpvVirtual) {
        const fallbackCat = `[TPV Virtual] ${cleanCategory}`.trim();
        const tpvPayload = {
            ...basePayload,
            method: 'Tarjeta',
            category: fallbackCat,
            payment_date: paymentDateToSave
        };
        try {
            const { error } = await supabase
                .from('transactions')
                .update(tpvPayload)
                .eq('id', transaction.id);
            if (!error) {
                if (transaction.appointmentId) {
                    await supabase
                        .from('appointments')
                        .update({ price: transaction.amount })
                        .eq('id', transaction.appointmentId);
                }
                return true;
            }
        } catch (_) {}

        delete tpvPayload.payment_date;
        const { error: finalErr } = await supabase
            .from('transactions')
            .update(tpvPayload)
            .eq('id', transaction.id);
        if (finalErr) throw finalErr;
        if (transaction.appointmentId) {
            await supabase
                .from('appointments')
                .update({ price: transaction.amount })
                .eq('id', transaction.appointmentId);
        }
        return true;
    }

    const { error } = await supabase
        .from('transactions')
        .update(basePayload)
        .eq('id', transaction.id);
    if (error) throw error;

    if (transaction.appointmentId) {
        await supabase
            .from('appointments')
            .update({ price: transaction.amount })
            .eq('id', transaction.appointmentId);
    }
    return true;
};

// In-flight map to prevent concurrent double-clicks or parallel requests creating duplicate transactions
const inFlightAppointmentTx = new Map<string, Promise<Transaction>>();

export const createTransaction = async (
    transaction: Omit<Transaction, 'id'>
): Promise<Transaction> => {
    // If there is already a creation in flight for this appointment, reuse that promise
    if (transaction.appointmentId && inFlightAppointmentTx.has(transaction.appointmentId)) {
        return inFlightAppointmentTx.get(transaction.appointmentId)!;
    }

    const executeCreate = async (): Promise<Transaction> => {
        const isPaid = transaction.status === 'Pagado';
        const isSaldo = transaction.method === 'Saldo a favor';
        const isTpvVirtual = transaction.method === 'TPV Virtual';
        const effectivePaymentDate = isPaid
            ? (transaction.paymentDate || new Date().toISOString())
            : null;

        const cleanCategory = stripMethodCategoryTags(transaction.category) || 'Terapia';
        const effectiveCategory = isSaldo ? `[Saldo a favor] ${cleanCategory}` : cleanCategory;

        // 1. If appointmentId is provided, check if a transaction already exists for it in DB
        if (transaction.appointmentId) {
            const { data: existing } = await supabase
                .from('transactions')
                .select('*')
                .eq('appointment_id', transaction.appointmentId)
                .maybeSingle();

            if (existing) {
                console.warn(`[createTransaction] Transaction already exists for appointment ${transaction.appointmentId}. Updating instead of creating duplicate.`);
                
                let existingUpdateErr: any = null;
                try {
                    const { data: updated, error: updateError } = await supabase
                        .from('transactions')
                        .update({
                            patient_id: transaction.patientId,
                            patient_name: transaction.patientName,
                            therapist_name: transaction.therapistName,
                            amount: transaction.amount,
                            date: transaction.date,
                            payment_date: effectivePaymentDate,
                            status: transaction.status,
                            method: isSaldo ? null : (transaction.method ?? null),
                            category: effectiveCategory,
                        })
                        .eq('id', existing.id)
                        .select()
                        .single();
                    if (!updateError && updated) return mapTransaction(updated);
                    existingUpdateErr = updateError;
                } catch (err) {
                    existingUpdateErr = err;
                }

                if (!(isTpvVirtual && existingUpdateErr?.code === '22P02')) {
                    try {
                        const { data: updatedFallback, error: fallbackError } = await supabase
                            .from('transactions')
                            .update({
                                patient_id: transaction.patientId,
                                patient_name: transaction.patientName,
                                therapist_name: transaction.therapistName,
                                amount: transaction.amount,
                                date: transaction.date,
                                status: transaction.status,
                                method: isSaldo ? null : (transaction.method ?? null),
                                category: effectiveCategory,
                            })
                            .eq('id', existing.id)
                            .select()
                            .single();
                        if (!fallbackError && updatedFallback) return mapTransaction(updatedFallback);
                    } catch (_) {}
                }

                if (isTpvVirtual) {
                    const tpvUpdatePayload: any = {
                        patient_id: transaction.patientId,
                        patient_name: transaction.patientName,
                        therapist_name: transaction.therapistName,
                        amount: transaction.amount,
                        date: transaction.date,
                        payment_date: effectivePaymentDate,
                        status: transaction.status,
                        method: 'Tarjeta',
                        category: `[TPV Virtual] ${cleanCategory}`.trim(),
                    };
                    try {
                        const { data: updatedTpv, error: tpvErr } = await supabase
                            .from('transactions')
                            .update(tpvUpdatePayload)
                            .eq('id', existing.id)
                            .select()
                            .single();
                        if (!tpvErr && updatedTpv) return mapTransaction(updatedTpv);
                    } catch (_) {}

                    delete tpvUpdatePayload.payment_date;
                    const { data: updatedTpvNoDate, error: tpvNoDateErr } = await supabase
                        .from('transactions')
                        .update(tpvUpdatePayload)
                        .eq('id', existing.id)
                        .select()
                        .single();
                    if (tpvNoDateErr) throw tpvNoDateErr;
                    if (updatedTpvNoDate) return mapTransaction(updatedTpvNoDate);
                }

                if (existingUpdateErr) throw existingUpdateErr;
            }
        }

        // 2. Insert new transaction
        try {
            const { data, error } = await supabase
                .from('transactions')
                .insert({
                    appointment_id: transaction.appointmentId || null,
                    patient_id: transaction.patientId,
                    patient_name: transaction.patientName,
                    therapist_name: transaction.therapistName,
                    amount: transaction.amount,
                    date: transaction.date,
                    payment_date: effectivePaymentDate,
                    status: transaction.status,
                    method: isSaldo ? null : (transaction.method ?? null),
                    category: effectiveCategory,
                    invoice_id: transaction.invoiceId ?? null,
                    is_reconciled: transaction.isReconciled ?? false,
                })
                .select()
                .single();
            if (!error && data) return mapTransaction(data);
        } catch (_) {}

        // Fallback without payment_date
        try {
            const { data, error } = await supabase
                .from('transactions')
                .insert({
                    appointment_id: transaction.appointmentId || null,
                    patient_id: transaction.patientId,
                    patient_name: transaction.patientName,
                    therapist_name: transaction.therapistName,
                    amount: transaction.amount,
                    date: transaction.date,
                    status: transaction.status,
                    method: isSaldo ? null : (transaction.method ?? null),
                    category: effectiveCategory,
                    invoice_id: transaction.invoiceId ?? null,
                    is_reconciled: transaction.isReconciled ?? false,
                })
                .select()
                .single();
            if (!error && data) return mapTransaction(data);
        } catch (_) {}

        // Fallback if DB enum does not yet contain 'TPV Virtual'
        if (isTpvVirtual) {
            const base = (transaction.category || 'Terapia')
                .replace(/^\[Saldo a favor\]\s*/, '')
                .replace(/^\[TPV Virtual\]\s*/, '')
                .replace(/^\[Enlace WhatsApp \/ Paygold\]\s*/, '')
                .trim();
            const tpvInsertPayload: any = {
                appointment_id: transaction.appointmentId || null,
                patient_id: transaction.patientId,
                patient_name: transaction.patientName,
                therapist_name: transaction.therapistName,
                amount: transaction.amount,
                date: transaction.date,
                payment_date: effectivePaymentDate,
                status: transaction.status,
                method: 'Tarjeta',
                category: `[TPV Virtual] ${base || 'Terapia'}`.trim(),
                invoice_id: transaction.invoiceId ?? null,
                is_reconciled: transaction.isReconciled ?? false,
            };

            try {
                const { data, error } = await supabase
                    .from('transactions')
                    .insert(tpvInsertPayload)
                    .select()
                    .single();
                if (!error && data) return mapTransaction(data);
            } catch (_) {}

            delete tpvInsertPayload.payment_date;
            const { data, error } = await supabase
                .from('transactions')
                .insert(tpvInsertPayload)
                .select()
                .single();
            if (error) throw error;
            return mapTransaction(data);
        }

        const { data, error } = await supabase
            .from('transactions')
            .insert({
                appointment_id: transaction.appointmentId || null,
                patient_id: transaction.patientId,
                patient_name: transaction.patientName,
                therapist_name: transaction.therapistName,
                amount: transaction.amount,
                date: transaction.date,
                status: transaction.status,
                method: isSaldo ? null : (transaction.method ?? null),
                category: effectiveCategory,
                invoice_id: transaction.invoiceId ?? null,
                is_reconciled: transaction.isReconciled ?? false,
            })
            .select()
            .single();
        if (error) throw error;
        return mapTransaction(data);
    };

    if (transaction.appointmentId) {
        const promise = executeCreate().finally(() => {
            inFlightAppointmentTx.delete(transaction.appointmentId!);
        });
        inFlightAppointmentTx.set(transaction.appointmentId, promise);
        return promise;
    }

    return executeCreate();
};

export interface BatchPaymentItem {
    appointmentId?: string;
    transactionId?: string;
    amount: number;
    patientId: string;
    patientName: string;
    therapistName?: string;
    date: string; // appointment start or tx date
    category?: string;
}

export const batchPayAppointments = async (
    items: BatchPaymentItem[],
    method: PaymentMethod,
    paymentDate: string = new Date().toISOString()
): Promise<{ success: number; failed: number }> => {
    let success = 0;
    let failed = 0;
    const isFinDeMes = method === 'Fin de mes';
    const effectivePaymentDate = isFinDeMes ? undefined : paymentDate;

    for (const item of items) {
        try {
            if (item.transactionId) {
                await recordPayment(item.transactionId, method, effectivePaymentDate);
                if (item.appointmentId) {
                    if (isFinDeMes) {
                        await setAppointmentPaidStatus(item.appointmentId, false);
                    } else {
                        await markAppointmentPaid(item.appointmentId);
                    }
                }
            } else if (item.appointmentId) {
                await createTransaction({
                    appointmentId: item.appointmentId,
                    patientId: item.patientId,
                    patientName: item.patientName,
                    therapistName: item.therapistName,
                    amount: item.amount,
                    date: item.date,
                    paymentDate: effectivePaymentDate,
                    status: isFinDeMes ? 'Pendiente' : 'Pagado',
                    method,
                    category: item.category || 'Terapia',
                });
                if (isFinDeMes) {
                    await setAppointmentPaidStatus(item.appointmentId, false);
                } else {
                    await markAppointmentPaid(item.appointmentId);
                }
            }
            success++;
        } catch (err) {
            console.error(`[batchPayAppointments] Error processing item:`, item, err);
            failed++;
        }
    }
    return { success, failed };
};

export const toggleReconciliation = async (transactionId: string, isReconciled: boolean): Promise<boolean> => {
    const { error } = await supabase
        .from('transactions')
        .update({ is_reconciled: isReconciled })
        .eq('id', transactionId);
    if (error) throw error;
    return true;
};

export const isAdvanceDeposit = (category?: string, status?: string): boolean => {
    if (status && status !== 'Pagado') return false;
    const cat = (category || '').toLowerCase().trim();
    if (cat.includes('[saldo a favor]')) return false;
    return (
        cat.includes('ingreso beca') ||
        cat.includes('anticipo') ||
        cat.includes('bono') ||
        cat === 'beca'
    );
};

export const isSaldoConsumption = (method?: string, category?: string, status?: string): boolean => {
    if (status && status !== 'Pagado') return false;
    return method === 'Saldo a favor' || (category || '').includes('[Saldo a favor]');
};

export const computePatientBalances = (
    allTransactions: Transaction[],
    patients?: Array<{ id: string; firstName?: string; lastName?: string }>
): Map<string, PatientBalanceInfo> => {
    const map = new Map<string, PatientBalanceInfo>();

    // If patients are provided, link each patient's id and normalized full name to a single shared entry
    if (patients && patients.length > 0) {
        patients.forEach(p => {
            if (!p.id) return;
            const sharedEntry: PatientBalanceInfo = { balance: 0, totalDeposited: 0, totalConsumed: 0 };
            map.set(p.id, sharedEntry);
            const fullName = `${p.firstName || ''} ${p.lastName || ''}`.toLowerCase().trim();
            if (fullName) {
                map.set(fullName, sharedEntry);
            }
        });
    }

    allTransactions.forEach(t => {
        if (t.status !== 'Pagado') return;
        const amount = Number(t.amount || 0);
        if (isNaN(amount) || amount <= 0) return;

        const isDeposit = isAdvanceDeposit(t.category, t.status);
        const isConsumption = isSaldoConsumption(t.method, t.category, t.status);
        if (!isDeposit && !isConsumption) return;

        // Find existing shared entry if available
        let entry: PatientBalanceInfo | undefined = undefined;
        if (t.patientId && map.has(t.patientId)) {
            entry = map.get(t.patientId);
        } else if (t.patientName) {
            const cleanName = t.patientName.toLowerCase().trim();
            if (map.has(cleanName)) {
                entry = map.get(cleanName);
            }
        }

        // If not pre-created or found, create and register for both keys
        if (!entry) {
            entry = { balance: 0, totalDeposited: 0, totalConsumed: 0 };
            if (t.patientId) map.set(t.patientId, entry);
            if (t.patientName) map.set(t.patientName.toLowerCase().trim(), entry);
        } else {
            // Ensure both keys point to this entry if missing
            if (t.patientId && !map.has(t.patientId)) map.set(t.patientId, entry);
            if (t.patientName && !map.has(t.patientName.toLowerCase().trim())) {
                map.set(t.patientName.toLowerCase().trim(), entry);
            }
        }

        if (isDeposit) {
            entry.totalDeposited += amount;
            entry.balance += amount;
        } else if (isConsumption) {
            entry.totalConsumed += amount;
            entry.balance -= amount;
        }
    });

    return map;
};

export const addPatientCredit = async (params: AddPatientCreditParams): Promise<Transaction> => {
    const nowIso = params.paymentDate || new Date().toISOString();
    const category = params.notes
        ? `${params.category || 'Ingreso Beca'} (${params.notes})`
        : (params.category || 'Ingreso Beca');

    const payload: any = {
        appointment_id: null,
        patient_id: params.patientId,
        patient_name: params.patientName,
        therapist_name: params.therapistName || 'Administración',
        amount: Number(params.amount),
        date: nowIso,
        payment_date: nowIso,
        status: 'Pagado',
        method: params.method,
        category: category.trim(),
    };

    try {
        const { data, error } = await supabase
            .from('transactions')
            .insert(payload)
            .select()
            .single();
        if (!error && data) return mapTransaction(data);
    } catch (_) {}

    try {
        const payloadNoDate = { ...payload };
        delete payloadNoDate.payment_date;
        const { data, error } = await supabase
            .from('transactions')
            .insert(payloadNoDate)
            .select()
            .single();
        if (!error && data) return mapTransaction(data);
    } catch (_) {}

    // Fallback if DB enum does not yet contain 'TPV Virtual'
    if (params.method === 'TPV Virtual') {
        const tpvPayload: any = {
            ...payload,
            method: 'Tarjeta',
            category: `[TPV Virtual] ${category.trim()}`,
        };
        try {
            const { data, error } = await supabase
                .from('transactions')
                .insert(tpvPayload)
                .select()
                .single();
            if (!error && data) return mapTransaction(data);
        } catch (_) {}

        delete tpvPayload.payment_date;
        const { data, error } = await supabase
            .from('transactions')
            .insert(tpvPayload)
            .select()
            .single();
        if (error) throw error;
        return mapTransaction(data);
    }

    delete payload.payment_date;
    const { data, error } = await supabase
        .from('transactions')
        .insert(payload)
        .select()
        .single();
    if (error) throw error;
    return mapTransaction(data);
};

export const deletePatientCredit = async (transactionId: string): Promise<boolean> => {
    // If the transaction is linked to an appointment, revert appointment paid status
    const { data: tx } = await supabase
        .from('transactions')
        .select('appointment_id')
        .eq('id', transactionId)
        .maybeSingle();

    if (tx?.appointment_id) {
        await supabase
            .from('appointments')
            .update({ is_paid: false, status: 'Finalizada' })
            .eq('id', tx.appointment_id);

        broadcastCalendarChange({
            action: 'status_change',
            appointmentId: tx.appointment_id
        }).catch(err => console.warn('Broadcast sync error on deletePatientCredit:', err));
    }

    const { error } = await supabase
        .from('transactions')
        .delete()
        .eq('id', transactionId);
    if (error) throw error;
    return true;
};
