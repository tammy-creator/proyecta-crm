export type CampStatus = 'Activo' | 'Cerrado' | 'Archivado';
export type CampPaymentStatus = 'Pendiente' | 'Parcial' | 'Pagado';
export type CampPaymentMethod = 'Efectivo' | 'Tarjeta' | 'Transferencia' | 'TPV Virtual';

export interface Camp {
    id: string;
    name: string;
    description?: string;
    dates: string[]; // Array ordenado de fechas ISO 'YYYY-MM-DD'
    dailyPrice: number;
    fullPrice: number;
    maxCapacity?: number | null;
    status: CampStatus;
    createdAt: string;
    updatedAt: string;
}

export interface CampPayment {
    id: string;
    enrollmentId: string;
    transactionId?: string | null;
    amount: number;
    method: CampPaymentMethod;
    paymentDate: string; // ISO string
    notes?: string;
    createdAt: string;
}

export interface CampEnrollment {
    id: string;
    campId: string;
    patientId: string;
    patientName: string;
    selectedDates: string[]; // Fechas 'YYYY-MM-DD' reservadas
    totalAmount: number;
    paidAmount: number;
    pendingAmount: number;
    paymentStatus: CampPaymentStatus;
    notes?: string;
    payments: CampPayment[];
    createdAt: string;
    updatedAt: string;
}

export interface CreateCampParams {
    name: string;
    description?: string;
    dates: string[];
    dailyPrice: number;
    fullPrice: number;
    maxCapacity?: number | null;
    status?: CampStatus;
}

export interface CreateCampEnrollmentParams {
    campId: string;
    campName: string;
    patientId: string;
    patientName: string;
    selectedDates: string[];
    totalAmount: number;
    notes?: string;
    initialPayment?: {
        amount: number;
        method: CampPaymentMethod;
        paymentDate?: string;
        notes?: string;
    };
}

export interface AddCampPaymentParams {
    enrollmentId: string;
    campName: string;
    patientId: string;
    patientName: string;
    amount: number;
    method: CampPaymentMethod;
    paymentDate?: string;
    notes?: string;
}
