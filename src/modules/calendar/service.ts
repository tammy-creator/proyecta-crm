import { supabase } from '../../lib/supabase';
import { type Appointment } from './types';

const mapAppointment = (row: any): Appointment => ({
    id: row.id,
    patientId: row.patient_id,
    therapistId: row.therapist_id,
    serviceId: row.service_id,
    patientName: (row.patient_name ?? '').replace(/\s+/g, ' ').trim(),
    therapistName: (row.therapist_name ?? '').replace(/\s+/g, ' ').trim(),
    start: row.start_time,
    end: row.end_time,
    status: row.status,
    type: row.type ?? '',
    price: row.price ?? row.clinical_services?.price ?? undefined,
    notes: row.notes,
    sessionDiary: row.session_diary,
    isPaid: row.is_paid ?? false,
    paymentDate: row.payment_date || (row.is_paid && row.start_time ? row.start_time : undefined),
    cancellationReason: row.cancellation_reason,
    voiceNoteUrl: row.voice_note_url,
    notificacionRecordatorioEnviada: row.notificacion_recordatorio_enviada,
    recurrence: row.recurrence,
    groupId: row.recurrence?.groupId,
    isGroup: row.recurrence?.isGroup ?? (row.type === 'Sesión Grupal'),
});

const buildRecurrencePayload = (appointment: Partial<Appointment>) => {
    if (appointment.recurrence) {
        return {
            ...appointment.recurrence,
            groupId: appointment.groupId || appointment.recurrence.groupId,
            isGroup: appointment.isGroup ?? appointment.recurrence.isGroup ?? (appointment.type === 'Sesión Grupal')
        };
    }
    if (appointment.isGroup || appointment.groupId || appointment.type === 'Sesión Grupal') {
        return {
            groupId: appointment.groupId || null,
            isGroup: true
        };
    }
    return null;
};


export const getAppointments = async (start: Date, end: Date, therapistId?: string): Promise<Appointment[]> => {
    const PAGE_SIZE = 1000;
    const allRows: any[] = [];
    let page = 0;
    let hasMore = true;

    while (hasMore) {
        let query = supabase
            .from('appointments')
            .select('*, clinical_services(price)')
            .gte('start_time', start.toISOString())
            .lte('start_time', end.toISOString());
        
        if (therapistId && therapistId !== 'all') {
            query = query.eq('therapist_id', therapistId);
        }

        const { data, error } = await query
            .order('start_time')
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

    return allRows.map(mapAppointment);
};


export const getAppointmentsByPatient = async (patientId: string): Promise<Appointment[]> => {
    const { data, error } = await supabase
        .from('appointments')
        .select('*, clinical_services(price)')
        .eq('patient_id', patientId)
        .order('start_time', { ascending: false });
    if (error) throw error;
    return (data ?? []).map(mapAppointment);
};

export const getUnpaidAppointments = async (therapistId?: string): Promise<Appointment[]> => {
    let query = supabase
        .from('appointments')
        .select('*, clinical_services(price)')
        .eq('is_paid', false);
    
    if (therapistId && therapistId !== 'all') {
        query = query.eq('therapist_id', therapistId);
    }

    const { data, error } = await query.order('start_time', { ascending: false });
    if (error) throw error;
    return (data ?? []).map(mapAppointment);
};

import { broadcastCalendarChange } from './calendarSync';
export { checkAppointmentConflict, checkBatchAppointmentConflicts, subscribeToCalendarSync, broadcastCalendarChange } from './calendarSync';

export const createAppointment = async (appointment: Omit<Appointment, 'id'>): Promise<Appointment> => {
    const isPaid = appointment.status === 'Cancelada' ? false : (appointment.isPaid ?? false);
    const paymentDate = isPaid ? (appointment.paymentDate || new Date().toISOString()) : null;
    const basePayload: any = {
        patient_id: appointment.patientId || null,
        therapist_id: appointment.therapistId,
        service_id: appointment.serviceId || null,
        patient_name: (appointment.patientName ?? '').replace(/\s+/g, ' ').trim(),
        therapist_name: (appointment.therapistName ?? '').replace(/\s+/g, ' ').trim(),
        start_time: appointment.start,
        end_time: appointment.end,
        status: appointment.status,
        type: appointment.type,
        notes: appointment.notes,
        session_diary: appointment.sessionDiary,
        is_paid: isPaid,
        cancellation_reason: appointment.cancellationReason,
        voice_note_url: appointment.voiceNoteUrl,
        recurrence: buildRecurrencePayload(appointment),
        notificacion_recordatorio_enviada: appointment.notificacionRecordatorioEnviada ?? false,
        price: appointment.price ?? null,
    };

    let data: any, error: any;
    try {
        const res = await supabase
            .from('appointments')
            .insert({ ...basePayload, payment_date: paymentDate })
            .select()
            .single();
        data = res.data;
        error = res.error;
    } catch (_) {}

    if (error || !data) {
        const fallbackRes = await supabase
            .from('appointments')
            .insert(basePayload)
            .select()
            .single();
        if (fallbackRes.error) throw fallbackRes.error;
        data = fallbackRes.data;
    }

    const created = mapAppointment(data);

    broadcastCalendarChange({
        action: 'create',
        appointmentId: created.id,
        therapistId: created.therapistId,
        therapistName: created.therapistName,
        patientName: created.patientName,
        start: created.start,
        end: created.end
    }).catch(err => console.warn('Broadcast sync error on create:', err));

    return created;
};

export const createAppointmentsBatch = async (appointments: Omit<Appointment, 'id'>[]): Promise<Appointment[]> => {
    if (!appointments || appointments.length === 0) return [];

    const rows = appointments.map(appointment => ({
        patient_id: appointment.patientId || null,
        therapist_id: appointment.therapistId,
        service_id: appointment.serviceId || null,
        patient_name: (appointment.patientName ?? '').replace(/\s+/g, ' ').trim(),
        therapist_name: (appointment.therapistName ?? '').replace(/\s+/g, ' ').trim(),
        start_time: appointment.start,
        end_time: appointment.end,
        status: appointment.status,
        type: appointment.type,
        notes: appointment.notes,
        session_diary: appointment.sessionDiary,
        is_paid: appointment.isPaid ?? false,
        cancellation_reason: appointment.cancellationReason,
        voice_note_url: appointment.voiceNoteUrl,
        recurrence: buildRecurrencePayload(appointment),
        notificacion_recordatorio_enviada: appointment.notificacionRecordatorioEnviada ?? false,
        price: appointment.price ?? null,
    }));

    const { data, error } = await supabase
        .from('appointments')
        .insert(rows)
        .select();

    if (error) throw error;

    const createdList = (data ?? []).map(mapAppointment);

    if (createdList.length > 0) {
        const first = createdList[0];
        broadcastCalendarChange({
            action: 'create',
            appointmentId: first.id,
            therapistId: first.therapistId,
            therapistName: first.therapistName,
            patientName: first.patientName ? `${first.patientName} (${createdList.length} citas)` : undefined,
            start: first.start,
            end: first.end
        }).catch(err => console.warn('Broadcast sync error on batch create:', err));
    }

    return createdList;
};

export const updateAppointment = async (appointment: Appointment): Promise<Appointment> => {
    const isPaid = appointment.status === 'Cancelada' ? false : (appointment.isPaid ?? false);
    const paymentDate = isPaid ? (appointment.paymentDate || new Date().toISOString()) : null;

    // Detectar si cambia fecha/hora, terapeuta o se reactiva a Programada -> resetear recordatorio
    let reminderSent = appointment.notificacionRecordatorioEnviada ?? false;
    try {
        const { data: prev } = await supabase
            .from('appointments')
            .select('start_time, therapist_id, status')
            .eq('id', appointment.id)
            .maybeSingle();

        if (prev) {
            const prevTime = prev.start_time ? new Date(prev.start_time).getTime() : null;
            const nextTime = appointment.start ? new Date(appointment.start).getTime() : null;
            const timeChanged = prevTime !== nextTime;
            const therapistChanged = prev.therapist_id !== appointment.therapistId;
            const reactivated = prev.status !== 'Programada' && appointment.status === 'Programada';

            if (timeChanged || therapistChanged || reactivated) {
                reminderSent = false;
            }
        }
    } catch (err) {
        console.warn('Could not check previous appointment schedule for reminder reset:', err);
    }

    const basePayload: any = {
        patient_id: appointment.patientId || null,
        therapist_id: appointment.therapistId,
        service_id: appointment.serviceId || null,
        patient_name: (appointment.patientName ?? '').replace(/\s+/g, ' ').trim(),
        therapist_name: (appointment.therapistName ?? '').replace(/\s+/g, ' ').trim(),
        start_time: appointment.start,
        end_time: appointment.end,
        status: appointment.status,
        type: appointment.type,
        notes: appointment.notes,
        session_diary: appointment.sessionDiary,
        is_paid: isPaid,
        cancellation_reason: appointment.cancellationReason,
        voice_note_url: appointment.voiceNoteUrl,
        recurrence: buildRecurrencePayload(appointment),
        notificacion_recordatorio_enviada: reminderSent,
        price: appointment.price ?? null,
    };

    let data: any, error: any;
    try {
        const res = await supabase
            .from('appointments')
            .update({ ...basePayload, payment_date: paymentDate })
            .eq('id', appointment.id)
            .select()
            .single();
        data = res.data;
        error = res.error;
    } catch (_) {}

    if (error || !data) {
        const fallbackRes = await supabase
            .from('appointments')
            .update(basePayload)
            .eq('id', appointment.id)
            .select()
            .single();
        if (fallbackRes.error) throw fallbackRes.error;
        data = fallbackRes.data;
    }

    const updated = mapAppointment(data);

    // Synchronize linked transaction if one exists
    try {
        const { data: existingTx } = await supabase
            .from('transactions')
            .select('id, amount, category, status, method')
            .eq('appointment_id', updated.id)
            .maybeSingle();

        if (existingTx) {
            const txUpdatePayload: any = {};

            // 1. Sync amount
            if (updated.price != null && Number(updated.price) !== Number(existingTx.amount)) {
                txUpdatePayload.amount = Number(updated.price);
            }

            // 2. Sync category (type of session), preserving Saldo a favor and TPV Virtual fallback tags
            if (updated.type) {
                const rawCat = existingTx.category || '';
                const isSaldo = rawCat.includes('[Saldo a favor]') ||
                    existingTx.method === 'Saldo a favor' ||
                    (!existingTx.method && existingTx.status === 'Pagado');
                const hasTpvTag = rawCat.includes('[TPV Virtual]') ||
                    rawCat.includes('[Enlace WhatsApp / Paygold]');
                const cleanExistingCat = rawCat
                    .replace(/^\[Saldo a favor\]\s*/, '')
                    .replace(/^\[TPV Virtual\]\s*/, '')
                    .replace(/^\[Enlace WhatsApp \/ Paygold\]\s*/, '')
                    .trim();
                if (updated.type !== cleanExistingCat) {
                    if (isSaldo) {
                        txUpdatePayload.category = `[Saldo a favor] ${updated.type}`;
                    } else if (hasTpvTag) {
                        txUpdatePayload.category = `[TPV Virtual] ${updated.type}`;
                    } else {
                        txUpdatePayload.category = updated.type;
                    }
                }
            }

            // 3. Sync names and date
            if (updated.patientName) txUpdatePayload.patient_name = updated.patientName;
            if (updated.therapistName) txUpdatePayload.therapist_name = updated.therapistName;
            if (updated.start) txUpdatePayload.date = updated.start;

            // 4. Sync status with appointment status / isPaid:
            if (updated.status === 'Cancelada') {
                txUpdatePayload.status = 'Cancelada';
                txUpdatePayload.payment_date = null;
            } else if (updated.status === 'Finalizada' || updated.status === 'Programada' || updated.isPaid === false) {
                if (existingTx.method === 'Fin de mes' || updated.isPaid === false) {
                    txUpdatePayload.status = 'Pendiente';
                    txUpdatePayload.payment_date = null;
                }
            } else if (updated.status === 'Cobrada' || updated.isPaid === true) {
                txUpdatePayload.status = 'Pagado';
                txUpdatePayload.payment_date = updated.paymentDate || new Date().toISOString();
            }

            if (Object.keys(txUpdatePayload).length > 0) {
                try {
                    const { error: txUpdErr } = await supabase
                        .from('transactions')
                        .update(txUpdatePayload)
                        .eq('id', existingTx.id);
                    if (txUpdErr) {
                        delete txUpdatePayload.payment_date;
                        await supabase
                            .from('transactions')
                            .update(txUpdatePayload)
                            .eq('id', existingTx.id);
                    }
                } catch (_) {
                    delete txUpdatePayload.payment_date;
                    await supabase
                        .from('transactions')
                        .update(txUpdatePayload)
                        .eq('id', existingTx.id);
                }
            }
        }
    } catch (syncErr) {
        console.warn('Error synchronizing transaction on updateAppointment:', syncErr);
    }

    broadcastCalendarChange({
        action: 'update',
        appointmentId: updated.id,
        therapistId: updated.therapistId,
        therapistName: updated.therapistName,
        patientName: updated.patientName,
        start: updated.start,
        end: updated.end
    }).catch(err => console.warn('Broadcast sync error on update:', err));

    return updated;
};

export const deleteAppointment = async (appointmentId: string): Promise<void> => {
    // Delete associated transaction first to avoid dangling records (if any)
    await supabase.from('transactions').delete().eq('appointment_id', appointmentId);

    const { error } = await supabase
        .from('appointments')
        .delete()
        .eq('id', appointmentId);
    if (error) throw error;

    broadcastCalendarChange({
        action: 'delete',
        appointmentId
    }).catch(err => console.warn('Broadcast sync error on delete:', err));
};

export const deleteAppointmentsBatch = async (appointmentIds: string[]): Promise<void> => {
    if (!appointmentIds || appointmentIds.length === 0) return;

    // Delete associated transactions first
    await supabase.from('transactions').delete().in('appointment_id', appointmentIds);

    const { error } = await supabase
        .from('appointments')
        .delete()
        .in('id', appointmentIds);
    if (error) throw error;

    broadcastCalendarChange({
        action: 'delete',
        appointmentId: appointmentIds[0]
    }).catch(err => console.warn('Broadcast sync error on batch delete:', err));
};

export const markAppointmentPaid = async (appointmentId: string, paymentDate?: string): Promise<void> => {
    const { data: currentAppt } = await supabase
        .from('appointments')
        .select('status, start_time, end_time')
        .eq('id', appointmentId)
        .maybeSingle();

    const effectiveDate = paymentDate || new Date().toISOString();
    const updatePayload: any = { is_paid: true, payment_date: effectiveDate };
    if (currentAppt && !['Cancelada', 'Ausente', 'Bloqueada'].includes(currentAppt.status)) {
        updatePayload.status = 'Cobrada';
    }

    try {
        const { error } = await supabase
            .from('appointments')
            .update(updatePayload)
            .eq('id', appointmentId);
        if (error) {
            delete updatePayload.payment_date;
            await supabase.from('appointments').update(updatePayload).eq('id', appointmentId);
        }
    } catch (_) {
        delete updatePayload.payment_date;
        await supabase.from('appointments').update(updatePayload).eq('id', appointmentId);
    }

    // Sync linked transaction to Pagado con fecha de cobro actual
    try {
        const { error: txErr } = await supabase
            .from('transactions')
            .update({ status: 'Pagado', payment_date: effectiveDate })
            .eq('appointment_id', appointmentId);
        if (txErr) {
            // Fallback si la columna no existe
            await supabase
                .from('transactions')
                .update({ status: 'Pagado' })
                .eq('appointment_id', appointmentId);
        }
    } catch (err) {
        console.warn('Error syncing tx on markAppointmentPaid:', err);
    }

    broadcastCalendarChange({
        action: 'status_change',
        appointmentId
    }).catch(err => console.warn('Broadcast sync error on markAppointmentPaid:', err));
};

export const setAppointmentPaidStatus = async (appointmentId: string, isPaid: boolean, paymentDate?: string): Promise<void> => {
    const { data: currentAppt } = await supabase
        .from('appointments')
        .select('status, start_time, end_time')
        .eq('id', appointmentId)
        .maybeSingle();

    const effectiveDate = isPaid ? (paymentDate || new Date().toISOString()) : null;
    const updatePayload: any = { is_paid: isPaid, payment_date: effectiveDate };

    if (currentAppt && !['Cancelada', 'Ausente', 'Bloqueada'].includes(currentAppt.status)) {
        if (isPaid) {
            updatePayload.status = 'Cobrada';
        } else if (currentAppt.status === 'Cobrada') {
            const now = new Date();
            const end = currentAppt.end_time ? new Date(currentAppt.end_time) : null;
            updatePayload.status = (end && now < end) ? 'Programada' : 'Finalizada';
        }
    }

    try {
        const { error } = await supabase
            .from('appointments')
            .update(updatePayload)
            .eq('id', appointmentId);
        if (error) {
            delete updatePayload.payment_date;
            await supabase.from('appointments').update(updatePayload).eq('id', appointmentId);
        }
    } catch (_) {
        delete updatePayload.payment_date;
        await supabase.from('appointments').update(updatePayload).eq('id', appointmentId);
    }

    // Sync linked transaction status
    try {
        const { error: txErr } = await supabase
            .from('transactions')
            .update({ status: isPaid ? 'Pagado' : 'Pendiente', payment_date: effectiveDate })
            .eq('appointment_id', appointmentId);
        if (txErr) {
            await supabase
                .from('transactions')
                .update({ status: isPaid ? 'Pagado' : 'Pendiente' })
                .eq('appointment_id', appointmentId);
        }
    } catch (err) {
        console.warn('Error syncing tx on setAppointmentPaidStatus:', err);
    }

    broadcastCalendarChange({
        action: 'status_change',
        appointmentId
    }).catch(err => console.warn('Broadcast sync error on setAppointmentPaidStatus:', err));
};

export const getPendingRegistrationAppointments = async (daysBack: number = 1): Promise<Appointment[]> => {
    let query = supabase
        .from('appointments')
        .select('*')
        .in('status', ['Finalizada', 'Cobrada'])
        .is('session_diary', null)
        .order('start_time', { ascending: false });

    if (daysBack !== undefined && daysBack !== null && daysBack >= 0) {
        const sinceDate = new Date();
        sinceDate.setDate(sinceDate.getDate() - daysBack);
        sinceDate.setHours(0, 0, 0, 0);
        query = query.gte('start_time', sinceDate.toISOString());
    }

    const { data, error } = await query;
    
    if (error) throw error;
    
    // Also filter out empty strings in JS just in case, or use a more complex query
    return (data ?? [])
        .map(mapAppointment)
        .filter(a => !a.sessionDiary || a.sessionDiary.trim() === '');
};

export interface SendReminderResult {
    ok: boolean;
    phone?: string;
    contact?: string;
    message_id?: string | null;
    error?: string;
}

export const sendAppointmentWhatsAppReminder = async (appointmentId: string): Promise<SendReminderResult> => {
    const webhookUrl =
        import.meta.env.VITE_N8N_SEND_REMINDER_WEBHOOK_URL ||
        'https://n8n-test.centroproyecta.es/webhook/whatsapp-send-single-reminder';

    try {
        const res = await fetch(webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ cita_id: appointmentId })
        });

        const rawText = await res.text();
        let data: any = null;
        try {
            data = rawText ? JSON.parse(rawText) : null;
        } catch {
            data = null;
        }

        if (!res.ok) {
            if (res.status === 404) {
                return {
                    ok: false,
                    error: 'El flujo de envío individual no está activo todavía en n8n. Importa y publica "Enviar Recordatorio Individual WhatsApp".'
                };
            }
            return {
                ok: false,
                error: data?.error || data?.message || `Error del servidor de envíos (HTTP ${res.status}).`
            };
        }

        if (data && typeof data.ok === 'boolean') {
            if (data.ok) {
                broadcastCalendarChange({
                    action: 'update',
                    appointmentId
                }).catch(err => console.warn('Broadcast sync error on reminder sent:', err));
            }
            return data as SendReminderResult;
        }

        return {
            ok: false,
            error: 'Respuesta inesperada del servidor de WhatsApp.'
        };
    } catch (err: any) {
        return {
            ok: false,
            error: err?.message ? `Error de conexión con n8n: ${err.message}` : 'No se pudo conectar con el servidor de recordatorios.'
        };
    }
};
