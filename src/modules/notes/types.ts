export type AdminNoteStatus = 'PENDING' | 'IN_PROGRESS' | 'BLOCKED' | 'DONE';

export type AdminNotePriority = 'URGENT' | 'HIGH' | 'NORMAL' | 'LOW';

export type AdminNoteCategory =
    | 'Administración'
    | 'Facturación'
    | 'Pacientes'
    | 'Agenda'
    | 'Proveedores'
    | 'Dirección';

export const ADMIN_NOTE_CATEGORIES: AdminNoteCategory[] = [
    'Administración',
    'Facturación',
    'Pacientes',
    'Agenda',
    'Proveedores',
    'Dirección',
];

export interface AdminNoteUpdate {
    id: string;
    author: string;
    message: string;
    status?: AdminNoteStatus;
    createdAt: string; // ISO string
}

export interface AdminNote {
    id: string;
    title: string;
    description: string;
    status: AdminNoteStatus;
    priority: AdminNotePriority;
    category: AdminNoteCategory;
    createdBy: string;
    assignedTo?: string;
    patientName?: string;
    dueDate?: string; // YYYY-MM-DD
    isPinned: boolean;
    resolutionReport: string;
    resolvedBy?: string;
    resolvedAt?: string;
    updates: AdminNoteUpdate[];
    createdAt: string;
    updatedAt: string;
}

export interface CreateAdminNoteInput {
    title: string;
    description?: string;
    priority?: AdminNotePriority;
    category?: AdminNoteCategory;
    createdBy: string;
    assignedTo?: string;
    patientName?: string;
    dueDate?: string;
    isPinned?: boolean;
}

export interface UpdateAdminNoteInput {
    title?: string;
    description?: string;
    status?: AdminNoteStatus;
    priority?: AdminNotePriority;
    category?: AdminNoteCategory;
    createdBy?: string;
    assignedTo?: string;
    patientName?: string;
    dueDate?: string | null;
    isPinned?: boolean;
}

export interface SaveNoteReportInput {
    status: AdminNoteStatus;
    author: string;
    report?: string;
}
