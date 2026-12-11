export type PatientStatus = 'Activo' | 'En Pausa' | 'Alta' | 'Lista de espera';

export type PatientDiscountType = 'percentage' | 'fixed' | 'fixed_price';

export interface PatientFile {
    id: string;
    name: string;
    type: string;
    size: string;
    uploadDate: string;
}

export interface ClinicalHistoryData {
    interviewer?: string;
    first_consult_date?: string;
    age?: string;
    birth_info?: string;
    contact_phone?: string;
    education_stage?: string;
    informant?: string;
    consult_reason?: string;
    family_history?: string;
    development_assessment?: string;
    diagnostic_impression?: string;
    evolution_followup?: string;
    discharge_notes?: string;
    updatedAt?: string;
}

export interface Patient {
    id: string;
    firstName: string;
    lastName: string;
    birthDate: string;
    age?: number;
    schooling?: string; // Etapa de escolarización
    address?: string;
    dni?: string; // DNI del paciente (opcional, suele ser del tutor)
    tutor1: {
        firstName: string;
        lastName: string;
        dni: string;
        job: string;
        phone: string;
        email: string;
    };
    tutor2?: {
        firstName: string;
        lastName: string;
        dni: string;
        job: string;
        phone: string;
    };
    allergies?: string;
    referralSource?: string; // Cómo nos conoció
    tutorName?: string; // Mantener por compatibilidad o simplificación en listas
    email: string;
    phone: string;
    status: PatientStatus;
    lastVisit?: string;
    notes?: string;
    files?: PatientFile[];
    consentSignature?: string; // Firma capturada en Base64
    tutor2Signature?: string; // Firma del segundo tutor en Base64 o URL
    consentLopd?: boolean;
    consentMarketing?: boolean;
    consentDate?: string;
    therapistSignature?: string;
    clinicalHistory?: ClinicalHistoryData | null;
    therapistId?: string; // ID del terapeuta asignado
    resenaClic?: boolean;
    recibirRecordatoriosWhatsapp?: boolean; // Control de recordatorios de citas por WhatsApp
    whatsappRgpdEnviado?: boolean; // Si ya se envió la cláusula inicial RGPD
    discountType?: PatientDiscountType | null; // 'percentage' (%), 'fixed' (-€), 'fixed_price' (€/sesión)
    discountValue?: number | null; // Valor del descuento
    discountReason?: string | null; // Motivo (ej. Hermanos, Familia numerosa)
    discountExcludedServiceIds?: string[]; // IDs de clinical_services donde NO aplica el descuento
    createdAt: string;
}

export type UrgencyLevel = 'Baja' | 'Media' | 'Alta';

export interface WaitingListEntry {
    id: string;
    patientId: string;
    patientName: string;
    specialty: string;
    urgency: UrgencyLevel;
    registrationDate: string;
    notes?: string;
    preferredDays?: number[]; // [1, 2, 3...]
    preferredHours?: string[]; // ["17:00", "18:00"...]
}

export interface PatientFilters {
    search: string;
    status?: PatientStatus;
}
