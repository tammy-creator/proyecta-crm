import { supabase } from '../../lib/supabase';
import { type Patient, type PatientFile, type WaitingListEntry } from './types';
import { calculateDiscountedPrice } from './discountUtils';

const parseConsentSignature = (raw: string | null | undefined): {
    tutor1?: string;
    tutor2?: string;
    therapist?: string;
    clinicalHistory?: Patient['clinicalHistory'];
} => {
    if (!raw || typeof raw !== 'string') return {};
    const trimmed = raw.trim();
    if (trimmed.startsWith('{')) {
        try {
            const parsed = JSON.parse(trimmed);
            return {
                tutor1: parsed.tutor1 || undefined,
                tutor2: parsed.tutor2 || undefined,
                therapist: parsed.therapist || undefined,
                clinicalHistory: parsed.clinicalHistory || undefined,
            };
        } catch {
            return {};
        }
    }
    return { tutor1: raw };
};

// ─── Helpers de mapeo BD → App ────────────────────────────────────────────────
const mapPatient = (row: any): Patient => {
    const tutors = row.patient_tutors || [];
    const t1Row = tutors.find((t: any) => t.order_num === 1);
    const t2Row = tutors.find((t: any) => t.order_num === 2);
    const sigData = parseConsentSignature(row.consent_signature);

    return {
        id: row.id,
        firstName: (row.first_name || '').replace(/\s+/g, ' ').trim(),
        lastName: (row.last_name || '').replace(/\s+/g, ' ').trim(),
        birthDate: row.birth_date === '1900-01-01' ? '' : row.birth_date,
        schooling: row.schooling,
        address: row.address,
        dni: row.dni,
        allergies: row.allergies,
        referralSource: row.referral_source,
        // Prioridad: Tutor 1 > Root Patient > Vacío
        email: t1Row?.email || row.email || '',
        phone: t1Row?.phone || row.phone || '',
        status: row.status,
        lastVisit: row.last_visit,
        notes: row.notes,
        consentSignature: sigData.tutor1,
        tutor2Signature: sigData.tutor2,
        therapistSignature: sigData.therapist,
        clinicalHistory: row.clinical_history ?? sigData.clinicalHistory ?? null,
        consentLopd: row.consent_lopd,
        consentMarketing: row.consent_marketing,
        consentDate: row.consent_date,
        therapistId: row.therapist_id,
        resenaClic: row.resena_clic,
        recibirRecordatoriosWhatsapp: row.recibir_recordatorios_whatsapp ?? true,
        whatsappRgpdEnviado: row.whatsapp_rgpd_enviado ?? false,
        discountType: row.discount_type ?? null,
        discountValue: row.discount_value !== null && row.discount_value !== undefined ? Number(row.discount_value) : null,
        discountReason: row.discount_reason ?? null,
        discountExcludedServiceIds: Array.isArray(row.discount_excluded_service_ids) ? row.discount_excluded_service_ids : [],
        createdAt: row.created_at?.split('T')[0] ?? '',
        tutor1: t1Row
            ? {
                firstName: t1Row.first_name || '',
                lastName: t1Row.last_name || '',
                dni: t1Row.dni || '',
                job: t1Row.job || '',
                phone: t1Row.phone || '',
                email: t1Row.email || '',
            }
            : { firstName: '', lastName: '', dni: '', job: '', phone: '', email: '' },
        tutor2: t2Row
            ? {
                firstName: t2Row.first_name || '',
                lastName: t2Row.last_name || '',
                dni: t2Row.dni || '',
                job: t2Row.job || '',
                phone: t2Row.phone || '',
            }
            : undefined,
        tutorName: t1Row ? `${t1Row.first_name} ${t1Row.last_name}` : '',
        files: (row.patient_files ?? []).map((f: any) => ({
            id: f.id,
            name: f.name,
            type: f.type,
            size: f.size,
            uploadDate: f.upload_date,
        })),
    };
};

// ─── Pacientes ────────────────────────────────────────────────────────────────
export const getPatients = async (): Promise<Patient[]> => {
    const { data, error } = await supabase
        .from('patients')
        .select('*, patient_tutors(*)')
        .order('created_at', { ascending: false });

    if (error) {
        console.error("[Persistence] Error fetching patients list:", error);
        throw error;
    }
    return (data ?? []).map(mapPatient);
};

export type RegistryPatientSummary = Pick<
    Patient,
    'id' | 'firstName' | 'lastName' | 'discountType' | 'discountValue' | 'discountReason' | 'discountExcludedServiceIds'
>;

export const getPatientsForRegistry = async (): Promise<RegistryPatientSummary[]> => {
    const { data, error } = await supabase
        .from('patients')
        .select('id, first_name, last_name, discount_type, discount_value, discount_reason, discount_excluded_service_ids')
        .order('first_name', { ascending: true });

    if (error) {
        console.error("[Persistence] Error fetching lightweight patients list:", error);
        throw error;
    }

    return (data ?? []).map((row: any) => ({
        id: row.id,
        firstName: (row.first_name || '').replace(/\s+/g, ' ').trim(),
        lastName: (row.last_name || '').replace(/\s+/g, ' ').trim(),
        discountType: row.discount_type ?? null,
        discountValue: row.discount_value !== null && row.discount_value !== undefined ? Number(row.discount_value) : null,
        discountReason: row.discount_reason ?? null,
        discountExcludedServiceIds: Array.isArray(row.discount_excluded_service_ids) ? row.discount_excluded_service_ids : [],
    }));
};

export const getPatientById = async (id: string): Promise<Patient | undefined> => {
    const { data, error } = await supabase
        .from('patients')
        .select('*, patient_tutors(*), patient_files(*)')
        .eq('id', id)
        .single();

    if (error) {
        console.error(`[Persistence] Error fetching patient ${id}:`, error);
        return undefined;
    }
    return mapPatient(data);
};

export const createPatient = async (patient: Omit<Patient, 'id' | 'createdAt'>): Promise<Patient> => {
    console.log("[Persistence] Creating new patient...");
    const baseInsert: Record<string, any> = {
        first_name: patient.firstName,
        last_name: patient.lastName,
        birth_date: patient.birthDate || '1900-01-01',
        schooling: patient.schooling,
        address: patient.address,
        dni: patient.dni,
        allergies: patient.allergies,
        referral_source: patient.referralSource,
        email: patient.email || patient.tutor1?.email || '',
        phone: patient.phone || patient.tutor1?.phone || '',
        status: patient.status,
        notes: patient.notes,
        consent_signature: patient.consentSignature,
        consent_lopd: patient.consentLopd || false,
        consent_marketing: patient.consentMarketing || false,
        consent_date: patient.consentDate || null,
        therapist_id: patient.therapistId || null,
        resena_clic: patient.resenaClic || false,
        recibir_recordatorios_whatsapp: patient.recibirRecordatoriosWhatsapp ?? true,
        whatsapp_rgpd_enviado: patient.whatsappRgpdEnviado ?? false,
    };

    const discountFields = {
        discount_type: patient.discountType || null,
        discount_value: patient.discountType ? (patient.discountValue ?? null) : null,
        discount_reason: patient.discountType ? (patient.discountReason?.trim() || null) : null,
        discount_excluded_service_ids: patient.discountType ? (patient.discountExcludedServiceIds ?? []) : [],
    };

    let { data: patientRow, error } = await supabase
        .from('patients')
        .insert({ ...baseInsert, ...discountFields })
        .select()
        .single();

    if (error && (error.code === '42703' || error.message?.includes('discount_'))) {
        if (patient.discountType) {
            throw new Error('Falta ejecutar la migración de columnas de descuento en Supabase.');
        }
        const fallback = await supabase.from('patients').insert(baseInsert).select().single();
        patientRow = fallback.data;
        error = fallback.error;
    }

    if (error) throw error;

    // Insertar Tutor 1 si existe
    if (patient.tutor1 && (patient.tutor1.firstName || patient.tutor1.email)) {
        const { error: t1Error } = await supabase.from('patient_tutors').insert({
            patient_id: patientRow.id,
            order_num: 1,
            first_name: patient.tutor1.firstName || '',
            last_name: patient.tutor1.lastName || '',
            dni: patient.tutor1.dni || '',
            job: patient.tutor1.job || '',
            phone: patient.tutor1.phone || '',
            email: patient.tutor1.email || '',
        });
        if (t1Error) throw t1Error;
    }

    // Insertar Tutor 2 si existe
    if (patient.tutor2 && patient.tutor2.firstName) {
        const { error: t2Error } = await supabase.from('patient_tutors').insert({
            patient_id: patientRow.id,
            order_num: 2,
            first_name: patient.tutor2.firstName || '',
            last_name: patient.tutor2.lastName || '',
            dni: patient.tutor2.dni || '',
            job: patient.tutor2.job || '',
            phone: patient.tutor2.phone || '',
        });
        if (t2Error) throw t2Error;
    }

    return (await getPatientById(patientRow.id))!;
};

const markReviewClicked = async (patientId: string): Promise<void> => {
    const { error } = await supabase
        .from('patients')
        .update({ resena_clic: true })
        .eq('id', patientId);
    if (error) {
        console.error(`[Persistence] Error marking review clicked for ${patientId}:`, error);
        throw error;
    }
};

export { markReviewClicked };

export const updatePatient = async (patient: Patient): Promise<Patient> => {
    console.log(`[Persistence] Updating patient ${patient.id}...`);

    // Procesar y subir firmas nuevas que estén en Base64
    let tutor1Url = patient.consentSignature || '';
    let tutor2Url = patient.tutor2Signature || '';
    let therapistUrl = patient.therapistSignature || '';

    if (tutor1Url && tutor1Url.startsWith('data:image/')) {
        try {
            tutor1Url = await uploadSignatureFile(patient.id, 'signature_tutor1.png', tutor1Url);
        } catch (e) {
            console.error("Error uploading tutor1 signature:", e);
        }
    }
    if (tutor2Url && tutor2Url.startsWith('data:image/')) {
        try {
            tutor2Url = await uploadSignatureFile(patient.id, 'signature_tutor2.png', tutor2Url);
        } catch (e) {
            console.error("Error uploading tutor2 signature:", e);
        }
    }
    if (therapistUrl && therapistUrl.startsWith('data:image/')) {
        try {
            therapistUrl = await uploadSignatureFile(patient.id, 'signature_therapist.png', therapistUrl);
        } catch (e) {
            console.error("Error uploading therapist signature:", e);
        }
    }

    const consentSignatureObj: Record<string, any> = {
        tutor1: tutor1Url || null,
        tutor2: tutor2Url || null,
        therapist: therapistUrl || null
    };

    const consentSignatureStr = (tutor1Url || tutor2Url || therapistUrl) 
        ? JSON.stringify(consentSignatureObj) 
        : null;

    // 1. Actualizar tabla base de Paciente
    const baseUpdate: Record<string, any> = {
        first_name: patient.firstName,
        last_name: patient.lastName,
        birth_date: patient.birthDate || '1900-01-01',
        schooling: patient.schooling,
        address: patient.address,
        dni: patient.dni,
        allergies: patient.allergies,
        referral_source: patient.referralSource,
        email: patient.email || patient.tutor1?.email || '',
        phone: patient.phone || patient.tutor1?.phone || '',
        status: patient.status,
        last_visit: patient.lastVisit,
        notes: patient.notes,
        consent_signature: consentSignatureStr,
        consent_lopd: patient.consentLopd,
        consent_marketing: patient.consentMarketing,
        consent_date: patient.consentDate,
        therapist_id: patient.therapistId || null,
        resena_clic: patient.resenaClic,
        recibir_recordatorios_whatsapp: patient.recibirRecordatoriosWhatsapp ?? true,
        whatsapp_rgpd_enviado: patient.whatsappRgpdEnviado ?? false,
    };

    const clinicalHistoryUpdate: Record<string, any> =
        patient.clinicalHistory !== undefined
            ? { clinical_history: patient.clinicalHistory }
            : {};

    const discountUpdate = {
        discount_type: patient.discountType || null,
        discount_value: patient.discountType ? (patient.discountValue ?? null) : null,
        discount_reason: patient.discountType ? (patient.discountReason?.trim() || null) : null,
        discount_excluded_service_ids: patient.discountType ? (patient.discountExcludedServiceIds ?? []) : [],
    };

    let { error: rootError } = await supabase
        .from('patients')
        .update({ ...baseUpdate, ...discountUpdate, ...clinicalHistoryUpdate })
        .eq('id', patient.id);

    // Fallback si la columna clinical_history aún no existe en Supabase:
    // guardamos los datos de historia clínica dentro del JSON de consent_signature para no perder ningún dato.
    if (
        rootError &&
        patient.clinicalHistory !== undefined &&
        (rootError.code === '42703' || rootError.code === 'PGRST204' || rootError.message?.includes('clinical_history'))
    ) {
        const fallbackSignatureObj = {
            ...consentSignatureObj,
            clinicalHistory: patient.clinicalHistory ?? null,
        };
        const hasFallbackData = !!(tutor1Url || tutor2Url || therapistUrl || patient.clinicalHistory);
        const fallbackBase = {
            ...baseUpdate,
            consent_signature: hasFallbackData ? JSON.stringify(fallbackSignatureObj) : null,
        };
        const retryWithFallback = await supabase
            .from('patients')
            .update({ ...fallbackBase, ...discountUpdate })
            .eq('id', patient.id);
        rootError = retryWithFallback.error;

        if (rootError && (rootError.code === '42703' || rootError.message?.includes('discount_'))) {
            if (patient.discountType) {
                throw new Error('Falta ejecutar la migración de columnas de descuento en Supabase.');
            }
            const fallbackNoDiscount = await supabase.from('patients').update(fallbackBase).eq('id', patient.id);
            rootError = fallbackNoDiscount.error;
        }
    } else if (rootError && (rootError.code === '42703' || rootError.message?.includes('discount_'))) {
        if (patient.discountType) {
            throw new Error('Falta ejecutar la migración de columnas de descuento en Supabase.');
        }
        const fallback = await supabase.from('patients').update({ ...baseUpdate, ...clinicalHistoryUpdate }).eq('id', patient.id);
        rootError = fallback.error;
    }

    if (rootError) {
        console.error("[Persistence] Root update failed:", rootError);
        throw rootError;
    }

    // 2. Gestionar Tutores
    const { data: existingTutors, error: tutorsFetchError } = await supabase
        .from('patient_tutors')
        .select('*')
        .eq('patient_id', patient.id);

    if (tutorsFetchError) throw tutorsFetchError;

    // Proceso para Tutor 1
    if (patient.tutor1) {
        const t1 = patient.tutor1;
        const existingT1 = existingTutors?.find((row: any) => row.order_num === 1);
        const hasData = t1.firstName || t1.lastName || t1.email || t1.phone;

        if (existingT1) {
            const { error: updateError } = await supabase.from('patient_tutors').update({
                first_name: t1.firstName || '',
                last_name: t1.lastName || '',
                dni: t1.dni || '',
                job: t1.job || '',
                phone: t1.phone || '',
                email: t1.email || '',
            }).eq('id', existingT1.id);
            if (updateError) throw updateError;
        } else if (hasData) {
            const { error: insertError } = await supabase.from('patient_tutors').insert({
                patient_id: patient.id,
                order_num: 1,
                first_name: t1.firstName || '',
                last_name: t1.lastName || '',
                dni: t1.dni || '',
                job: t1.job || '',
                phone: t1.phone || '',
                email: t1.email || '',
            });
            if (insertError) throw insertError;
        }
    }

    // Proceso para Tutor 2
    if (patient.tutor2) {
        const t2 = patient.tutor2;
        const existingT2 = existingTutors?.find((row: any) => row.order_num === 2);
        const hasData = t2.firstName || t2.lastName || t2.phone;

        if (existingT2) {
            const { error: updateError } = await supabase.from('patient_tutors').update({
                first_name: t2.firstName || '',
                last_name: t2.lastName || '',
                dni: t2.dni || '',
                job: t2.job || '',
                phone: t2.phone || '',
            }).eq('id', existingT2.id);
            if (updateError) throw updateError;
        } else if (hasData) {
            const { error: insertError } = await supabase.from('patient_tutors').insert({
                patient_id: patient.id,
                order_num: 2,
                first_name: t2.firstName || '',
                last_name: t2.lastName || '',
                dni: t2.dni || '',
                job: t2.job || '',
                phone: t2.phone || '',
            });
            if (insertError) throw insertError;
        }
    }

    const final = await getPatientById(patient.id);
    if (!final) throw new Error("Could not retrieve patient after update");

    console.log(`[Persistence] Update successful. Final email: ${final.email}`);
    return final;
};

export const deletePatient = async (id: string): Promise<void> => {
    console.log(`[Persistence] Deleting patient ${id}...`);
    const { error } = await supabase.from('patients').delete().eq('id', id);
    if (error) {
        console.error("[Persistence] Delete failed:", error);
        throw error;
    }
};

const dataURLtoBlob = (dataurl: string): Blob => {
    const arr = dataurl.split(',');
    const mime = arr[0].match(/:(.*?);/)?.[1] || 'image/png';
    const bstr = atob(arr[1]);
    let n = bstr.length;
    const u8arr = new Uint8Array(n);
    while (n--) {
        u8arr[n] = bstr.charCodeAt(n);
    }
    return new Blob([u8arr], { type: mime });
};

export const uploadSignatureFile = async (patientId: string, fileName: string, base64Data: string): Promise<string> => {
    const webhookUrl = import.meta.env.VITE_N8N_UPLOAD_WEBHOOK_URL;
    if (!webhookUrl) {
        throw new Error("La URL del webhook de n8n no está configurada.");
    }

    const blob = dataURLtoBlob(base64Data);
    const formData = new FormData();
    formData.append('file', blob, fileName);
    formData.append('patientId', patientId);
    formData.append('fileName', fileName);

    const response = await fetch(webhookUrl, {
        method: 'POST',
        body: formData
    });

    if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Error al subir la firma al servidor propio (${response.status}): ${errText}`);
    }

    return await getPatientFileUrl(patientId, fileName);
};

export const uploadPatientFileContent = async (patientId: string, fileName: string, fileContent: Blob | ArrayBuffer, type: string): Promise<PatientFile> => {
    // 1. Saneamos el nombre para el almacenamiento
    const sanitizePath = (str: string) => str.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, '_').replace(/[^a-zA-Z0-9._-]/g, '');
    const cleanFileName = sanitizePath(fileName);

    const webhookUrl = import.meta.env.VITE_N8N_UPLOAD_WEBHOOK_URL;
    if (!webhookUrl) {
        throw new Error("La URL del webhook de n8n no está configurada en las variables de entorno.");
    }

    // 2. Preparamos el FormData para el envío
    const formData = new FormData();
    const blob = fileContent instanceof Blob ? fileContent : new Blob([fileContent], { type });
    formData.append('file', blob, cleanFileName);
    formData.append('patientId', patientId);
    formData.append('fileName', cleanFileName);

    // 3. Enviamos al webhook de n8n
    const response = await fetch(webhookUrl, {
        method: 'POST',
        body: formData
    });

    if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Error al subir el archivo al servidor propio (${response.status}): ${errText}`);
    }

    // 4. Registramos en la base de datos
    const sizeInBytes = (fileContent as any).size ?? (fileContent as any).byteLength ?? 0;
    const { data, error: dbError } = await supabase
        .from('patient_files')
        .insert({
            patient_id: patientId,
            name: cleanFileName,
            type: type,
            size: `${(sizeInBytes / (1024 * 1024)).toFixed(2)} MB`
        })
        .select()
        .single();

    if (dbError) throw dbError;
    return { id: data.id, name: data.name, type: data.type, size: data.size, uploadDate: data.upload_date };
};

export const uploadPatientFile = async (patientId: string, file: Omit<PatientFile, 'id' | 'uploadDate'>): Promise<PatientFile> => {
    const { data, error } = await supabase
        .from('patient_files')
        .insert({
            patient_id: patientId,
            name: file.name,
            type: file.type,
            size: file.size,
        })
        .select()
        .single();
    if (error) throw error;
    return { id: data.id, name: data.name, type: data.type, size: data.size, uploadDate: data.upload_date };
};

export const getPatientFileUrl = async (patientId: string, fileName: string): Promise<string> => {
    const sanitizePath = (str: string) => str.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, '_').replace(/[^a-zA-Z0-9._-]/g, '');
    const cleanFileName = sanitizePath(fileName);
    
    // Nueva URL apuntando al servidor propio
    const baseUrl = import.meta.env.VITE_DOCS_SERVER_URL || '';
    return `${baseUrl}${patientId}/${cleanFileName}`;
};

export const deletePatientFile = async (fileId: string, _patientId?: string, _fileName?: string): Promise<void> => {
    // 1. Borrar de la base de datos
    const { error: dbError } = await supabase
        .from('patient_files')
        .delete()
        .eq('id', fileId);
    if (dbError) throw dbError;

    // 2. El borrado en Storage (Supabase) ya no es necesario
    console.log(`[Storage Migration] File record ${fileId} deleted from DB. Storage removal skipped as it is now on a custom server.`);
};

export const getPatientsWithPoorAttendance = async (): Promise<Patient[]> => {
    // En el futuro: query con conteo de ausencias. Por ahora devuelve vacío.
    return [];
};

// ─── Lista de espera ──────────────────────────────────────────────────────────
const mapWaiting = (row: any): WaitingListEntry => ({
    id: row.id,
    patientId: row.patient_id ?? '',
    patientName: row.patient_name,
    specialty: row.specialty,
    urgency: row.urgency,
    registrationDate: row.registration_date,
    notes: row.notes,
    preferredDays: row.preferred_days || [],
    preferredHours: row.preferred_hours || [],
});

export const getWaitingList = async (): Promise<WaitingListEntry[]> => {
    const { data, error } = await supabase
        .from('waiting_list')
        .select('*')
        .order('registration_date', { ascending: false });
    if (error) throw error;
    return (data ?? []).map(mapWaiting);
};

export const addToWaitingList = async (entry: Omit<WaitingListEntry, 'id' | 'registrationDate'>): Promise<WaitingListEntry> => {
    const { data, error } = await supabase
        .from('waiting_list')
        .insert({
            patient_id: entry.patientId && entry.patientId !== 'nuevo' ? entry.patientId : null,
            patient_name: entry.patientName,
            specialty: entry.specialty,
            urgency: entry.urgency,
            notes: entry.notes,
            preferred_days: entry.preferredDays || [],
            preferred_hours: entry.preferredHours || [],
        })
        .select()
        .single();
    if (error) throw error;
    return mapWaiting(data);
};

export const removeFromWaitingList = async (id: string): Promise<boolean> => {
    const { error } = await supabase.from('waiting_list').delete().eq('id', id);
    if (error) throw error;
    return true;
};

export const updateWaitingList = async (id: string, entry: Omit<WaitingListEntry, 'id' | 'registrationDate'>): Promise<WaitingListEntry> => {
    const { data, error } = await supabase
        .from('waiting_list')
        .update({
            patient_id: (entry.patientId && entry.patientId !== 'nuevo') ? entry.patientId : null,
            patient_name: entry.patientName,
            specialty: entry.specialty,
            urgency: entry.urgency,
            notes: entry.notes,
            preferred_days: entry.preferredDays || [],
            preferred_hours: entry.preferredHours || [],
        })
        .eq('id', id)
        .select()
        .single();
    if (error) throw error;
    return mapWaiting(data);
};

/**
 * Recalcula el precio de todas las citas pendientes/futuras sin cobrar de un paciente
 * según su configuración actual de descuento (respetando servicios excluidos).
 * También actualiza el importe de cualquier transacción en estado 'Pendiente' vinculada.
 */
export const applyPatientDiscountToPendingAppointments = async (
    patient: Patient,
    services: { id: string; name: string; price: number }[]
): Promise<{ updatedCount: number; skippedCount: number }> => {
    const { data: appts, error } = await supabase
        .from('appointments')
        .select('id, service_id, type, price, status, is_paid')
        .eq('patient_id', patient.id)
        .eq('is_paid', false)
        .not('status', 'in', '("Cancelada","Bloqueada","Cobrada")');

    if (error) throw error;
    if (!appts || appts.length === 0) return { updatedCount: 0, skippedCount: 0 };

    const norm = (s?: string | null) => (s || '').trim().toLowerCase();
    let updatedCount = 0;
    let skippedCount = 0;

    for (const appt of appts) {
        const matchedService =
            services.find(s => s.id === appt.service_id) ||
            services.find(s => norm(s.name) === norm(appt.type));

        if (!matchedService) {
            skippedCount++;
            continue;
        }

        const calc = calculateDiscountedPrice(
            matchedService.price,
            patient,
            matchedService.id,
            matchedService.name
        );

        const currentPrice = appt.price !== null && appt.price !== undefined ? Number(appt.price) : null;
        if (currentPrice === calc.finalPrice) {
            skippedCount++;
            continue;
        }

        const { error: updApptErr } = await supabase
            .from('appointments')
            .update({ price: calc.finalPrice })
            .eq('id', appt.id);

        if (!updApptErr) {
            updatedCount++;
            // Sincronizar también si existe una transacción en estado Pendiente vinculada a esta cita
            await supabase
                .from('transactions')
                .update({ amount: calc.finalPrice })
                .eq('appointment_id', appt.id)
                .eq('status', 'Pendiente');
        }
    }

    return { updatedCount, skippedCount };
};
