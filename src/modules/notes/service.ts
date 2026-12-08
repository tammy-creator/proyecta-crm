import { supabase } from '../../lib/supabase';
import type {
    AdminNote,
    AdminNoteCategory,
    AdminNotePriority,
    AdminNoteStatus,
    AdminNoteUpdate,
    CreateAdminNoteInput,
    SaveNoteReportInput,
    UpdateAdminNoteInput,
} from './types';

const AUDIT_ACTION_SNAPSHOT = 'ADMIN_NOTE_SNAPSHOT';
const AUDIT_ACTION_DELETED = 'ADMIN_NOTE_DELETED';

// Cache para evitar re-intentos innecesarios si la tabla dedicada aún no existe en Supabase
let dedicatedTableAvailable: boolean | null = null;

const isMissingTableError = (error: unknown): boolean => {
    if (!error || typeof error !== 'object') return false;
    const err = error as { code?: unknown; message?: unknown };
    const code = String(err.code || '');
    const message = String(err.message || '').toLowerCase();
    return (
        code === '42P01' ||
        code === 'PGRST205' ||
        (message.includes('admin_notes') && (message.includes('does not exist') || message.includes('could not find the table') || message.includes('schema cache')))
    );
};

const generateId = (): string => {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return `note-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

const parseUpdates = (raw: unknown): AdminNoteUpdate[] => {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw as AdminNoteUpdate[];
    if (typeof raw === 'string') {
        try {
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? (parsed as AdminNoteUpdate[]) : [];
        } catch {
            return [];
        }
    }
    return [];
};

const mapRowToNote = (row: Record<string, unknown>): AdminNote => ({
    id: String(row.id || ''),
    title: String(row.title || ''),
    description: String(row.description || ''),
    status: (row.status || 'PENDING') as AdminNoteStatus,
    priority: (row.priority || 'NORMAL') as AdminNotePriority,
    category: (row.category || 'Administración') as AdminNoteCategory,
    createdBy: String(row.created_by || 'Dirección'),
    assignedTo: row.assigned_to ? String(row.assigned_to) : undefined,
    patientName: row.patient_name ? String(row.patient_name) : undefined,
    dueDate: row.due_date ? String(row.due_date) : undefined,
    isPinned: Boolean(row.is_pinned),
    resolutionReport: String(row.resolution_report || ''),
    resolvedBy: row.resolved_by ? String(row.resolved_by) : undefined,
    resolvedAt: row.resolved_at ? String(row.resolved_at) : undefined,
    updates: parseUpdates(row.updates),
    createdAt: String(row.created_at || new Date().toISOString()),
    updatedAt: String(row.updated_at || row.created_at || new Date().toISOString()),
});

const PRIORITY_WEIGHT: Record<AdminNotePriority, number> = {
    URGENT: 0,
    HIGH: 1,
    NORMAL: 2,
    LOW: 3,
};

const STATUS_WEIGHT: Record<AdminNoteStatus, number> = {
    BLOCKED: 0,
    PENDING: 1,
    IN_PROGRESS: 2,
    DONE: 3,
};

export const sortAdminNotes = (notes: AdminNote[]): AdminNote[] => {
    return [...notes].sort((a, b) => {
        // 1. Fijadas primero (salvo que una esté completada y la otra activa)
        const aDone = a.status === 'DONE';
        const bDone = b.status === 'DONE';
        if (aDone !== bDone) return aDone ? 1 : -1;

        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;

        // 2. En activas: prioridad primero, luego fecha límite más próxima, luego más recientes
        if (!aDone && !bDone) {
            const pDiff = PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority];
            if (pDiff !== 0) return pDiff;

            if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) {
                return a.dueDate.localeCompare(b.dueDate);
            }
            if (a.dueDate && !b.dueDate) return -1;
            if (!a.dueDate && b.dueDate) return 1;

            const sDiff = STATUS_WEIGHT[a.status] - STATUS_WEIGHT[b.status];
            if (sDiff !== 0) return sDiff;
        }

        // 3. Más recientes primero
        return new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime();
    });
};

export const notifyNotesUpdated = () => {
    window.dispatchEvent(new CustomEvent('admin-notes-updated'));
};

// ─── Fallback en audit_logs (garantiza persistencia compartida inmediata incluso antes de aplicar la migración) ───

const getNotesFromAuditFallback = async (): Promise<AdminNote[]> => {
    const { data, error } = await supabase
        .from('audit_logs')
        .select('*')
        .eq('category', 'system')
        .in('action', [AUDIT_ACTION_SNAPSHOT, AUDIT_ACTION_DELETED])
        .order('timestamp', { ascending: false })
        .limit(500);

    if (error) {
        console.error('Error fetching admin notes fallback:', error);
        return [];
    }

    const latestById = new Map<string, AdminNote | 'DELETED'>();

    for (const log of data || []) {
        try {
            const parsed = typeof log.details === 'string' ? JSON.parse(log.details) : log.details;
            const noteId = parsed?.id;
            if (!noteId || latestById.has(noteId)) continue;

            if (log.action === AUDIT_ACTION_DELETED) {
                latestById.set(noteId, 'DELETED');
            } else {
                latestById.set(noteId, {
                    ...parsed,
                    updates: Array.isArray(parsed.updates) ? parsed.updates : [],
                } as AdminNote);
            }
        } catch {
            // ignorar entrada corrupta
        }
    }

    const activeNotes: AdminNote[] = [];
    latestById.forEach(val => {
        if (val !== 'DELETED') activeNotes.push(val);
    });

    return sortAdminNotes(activeNotes);
};

const saveNoteToAuditFallback = async (note: AdminNote, actorName: string): Promise<AdminNote> => {
    const { error } = await supabase.from('audit_logs').insert({
        user_id: null,
        user_name: actorName || note.createdBy || 'Dirección',
        action: AUDIT_ACTION_SNAPSHOT,
        category: 'system',
        details: JSON.stringify(note),
        timestamp: note.updatedAt,
    });

    if (error) throw error;
    notifyNotesUpdated();
    return note;
};

const deleteNoteFromAuditFallback = async (id: string, actorName: string): Promise<void> => {
    const { error } = await supabase.from('audit_logs').insert({
        user_id: null,
        user_name: actorName || 'Dirección',
        action: AUDIT_ACTION_DELETED,
        category: 'system',
        details: JSON.stringify({ id }),
        timestamp: new Date().toISOString(),
    });

    if (error) throw error;
    notifyNotesUpdated();
};

// ─── API Pública ─────────────────────────────────────────────────────────────

export const getAdminNotes = async (): Promise<AdminNote[]> => {
    if (dedicatedTableAvailable === false) {
        return getNotesFromAuditFallback();
    }

    const { data, error } = await supabase
        .from('admin_notes')
        .select('*')
        .order('is_pinned', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(300);

    if (error) {
        if (isMissingTableError(error)) {
            dedicatedTableAvailable = false;
            return getNotesFromAuditFallback();
        }
        console.error('Error fetching admin_notes:', error);
        return [];
    }

    dedicatedTableAvailable = true;
    return sortAdminNotes((data || []).map(mapRowToNote));
};

export const createAdminNote = async (input: CreateAdminNoteInput): Promise<AdminNote> => {
    const now = new Date().toISOString();
    const newNote: AdminNote = {
        id: generateId(),
        title: input.title.trim(),
        description: (input.description || '').trim(),
        status: 'PENDING',
        priority: input.priority || 'NORMAL',
        category: input.category || 'Administración',
        createdBy: (input.createdBy || 'Dirección').trim(),
        assignedTo: input.assignedTo?.trim() || 'Administración',
        patientName: input.patientName?.trim() || undefined,
        dueDate: input.dueDate?.trim() || undefined,
        isPinned: Boolean(input.isPinned),
        resolutionReport: '',
        updates: [],
        createdAt: now,
        updatedAt: now,
    };

    if (dedicatedTableAvailable === false) {
        return saveNoteToAuditFallback(newNote, newNote.createdBy);
    }

    const { data, error } = await supabase
        .from('admin_notes')
        .insert({
            id: newNote.id,
            title: newNote.title,
            description: newNote.description,
            status: newNote.status,
            priority: newNote.priority,
            category: newNote.category,
            created_by: newNote.createdBy,
            assigned_to: newNote.assignedTo || null,
            patient_name: newNote.patientName || null,
            due_date: newNote.dueDate || null,
            is_pinned: newNote.isPinned,
            resolution_report: '',
            updates: [],
            created_at: now,
            updated_at: now,
        })
        .select()
        .single();

    if (error) {
        if (isMissingTableError(error)) {
            dedicatedTableAvailable = false;
            return saveNoteToAuditFallback(newNote, newNote.createdBy);
        }
        throw error;
    }

    dedicatedTableAvailable = true;
    notifyNotesUpdated();
    return mapRowToNote(data);
};

export const updateAdminNote = async (
    currentNote: AdminNote,
    patch: UpdateAdminNoteInput,
    actorName?: string
): Promise<AdminNote> => {
    const now = new Date().toISOString();
    const updatedNote: AdminNote = {
        ...currentNote,
        title: patch.title !== undefined ? patch.title.trim() : currentNote.title,
        description: patch.description !== undefined ? patch.description.trim() : currentNote.description,
        status: patch.status !== undefined ? patch.status : currentNote.status,
        priority: patch.priority !== undefined ? patch.priority : currentNote.priority,
        category: patch.category !== undefined ? patch.category : currentNote.category,
        createdBy: patch.createdBy !== undefined ? patch.createdBy.trim() : currentNote.createdBy,
        assignedTo: patch.assignedTo !== undefined ? (patch.assignedTo.trim() || undefined) : currentNote.assignedTo,
        patientName: patch.patientName !== undefined ? (patch.patientName.trim() || undefined) : currentNote.patientName,
        dueDate: patch.dueDate === null ? undefined : (patch.dueDate !== undefined ? (patch.dueDate.trim() || undefined) : currentNote.dueDate),
        isPinned: patch.isPinned !== undefined ? patch.isPinned : currentNote.isPinned,
        updatedAt: now,
    };

    if (dedicatedTableAvailable === false) {
        return saveNoteToAuditFallback(updatedNote, actorName || updatedNote.createdBy);
    }

    const { data, error } = await supabase
        .from('admin_notes')
        .update({
            title: updatedNote.title,
            description: updatedNote.description,
            status: updatedNote.status,
            priority: updatedNote.priority,
            category: updatedNote.category,
            created_by: updatedNote.createdBy,
            assigned_to: updatedNote.assignedTo || null,
            patient_name: updatedNote.patientName || null,
            due_date: updatedNote.dueDate || null,
            is_pinned: updatedNote.isPinned,
            updated_at: now,
        })
        .eq('id', currentNote.id)
        .select()
        .single();

    if (error) {
        if (isMissingTableError(error)) {
            dedicatedTableAvailable = false;
            return saveNoteToAuditFallback(updatedNote, actorName || updatedNote.createdBy);
        }
        throw error;
    }

    dedicatedTableAvailable = true;
    notifyNotesUpdated();
    return mapRowToNote(data);
};

export const saveAdminNoteReport = async (
    currentNote: AdminNote,
    input: SaveNoteReportInput
): Promise<AdminNote> => {
    const now = new Date().toISOString();
    const cleanAuthor = input.author.trim() || 'Administración';
    const cleanReport = (input.report || '').trim();
    const statusChanged = input.status !== currentNote.status;

    const nextUpdates: AdminNoteUpdate[] = [...(currentNote.updates || [])];
    if (cleanReport || statusChanged) {
        nextUpdates.unshift({
            id: generateId(),
            author: cleanAuthor,
            message: cleanReport || getAutoStatusMessage(input.status),
            status: input.status,
            createdAt: now,
        });
    }

    const isDone = input.status === 'DONE';
    const nextResolutionReport = cleanReport || currentNote.resolutionReport || '';
    const nextResolvedBy = isDone ? cleanAuthor : (cleanReport ? cleanAuthor : currentNote.resolvedBy);
    const nextResolvedAt = isDone ? now : (statusChanged ? undefined : currentNote.resolvedAt);

    const updatedNote: AdminNote = {
        ...currentNote,
        status: input.status,
        resolutionReport: nextResolutionReport,
        resolvedBy: nextResolvedBy,
        resolvedAt: nextResolvedAt,
        updates: nextUpdates,
        updatedAt: now,
    };

    if (dedicatedTableAvailable === false) {
        return saveNoteToAuditFallback(updatedNote, cleanAuthor);
    }

    const { data, error } = await supabase
        .from('admin_notes')
        .update({
            status: updatedNote.status,
            resolution_report: updatedNote.resolutionReport,
            resolved_by: updatedNote.resolvedBy || null,
            resolved_at: updatedNote.resolvedAt || null,
            updates: updatedNote.updates,
            updated_at: now,
        })
        .eq('id', currentNote.id)
        .select()
        .single();

    if (error) {
        if (isMissingTableError(error)) {
            dedicatedTableAvailable = false;
            return saveNoteToAuditFallback(updatedNote, cleanAuthor);
        }
        throw error;
    }

    dedicatedTableAvailable = true;
    notifyNotesUpdated();
    return mapRowToNote(data);
};

export const quickToggleNoteDone = async (
    currentNote: AdminNote,
    actorName: string
): Promise<AdminNote> => {
    const nextStatus: AdminNoteStatus = currentNote.status === 'DONE' ? 'PENDING' : 'DONE';
    return saveAdminNoteReport(currentNote, {
        status: nextStatus,
        author: actorName || 'Administración',
        report: '',
    });
};

export const deleteAdminNote = async (id: string, actorName?: string): Promise<void> => {
    if (dedicatedTableAvailable === false) {
        await deleteNoteFromAuditFallback(id, actorName || 'Dirección');
        return;
    }

    const { error } = await supabase
        .from('admin_notes')
        .delete()
        .eq('id', id);

    if (error) {
        if (isMissingTableError(error)) {
            dedicatedTableAvailable = false;
            await deleteNoteFromAuditFallback(id, actorName || 'Dirección');
            return;
        }
        throw error;
    }

    dedicatedTableAvailable = true;
    notifyNotesUpdated();
};

export const subscribeToAdminNotes = (onChange: () => void): (() => void) => {
    const channel = supabase
        .channel(`admin_notes_realtime_${Math.random().toString(36).slice(2, 8)}`)
        .on(
            'postgres_changes',
            {
                event: '*',
                schema: 'public',
                table: 'admin_notes',
            },
            () => {
                onChange();
            }
        )
        .subscribe();

    return () => {
        supabase.removeChannel(channel);
    };
};

// ─── Helpers de visualización ────────────────────────────────────────────────

export const getAutoStatusMessage = (status: AdminNoteStatus): string => {
    switch (status) {
        case 'DONE':
            return 'Marcada como completada.';
        case 'IN_PROGRESS':
            return 'Tarea iniciada (en curso).';
        case 'BLOCKED':
            return 'Marcada como pendiente de revisión por Dirección.';
        case 'PENDING':
        default:
            return 'Reabierta como pendiente.';
    }
};

export const STATUS_CONFIG: Record<AdminNoteStatus, {
    label: string;
    shortLabel: string;
    color: string;
    bg: string;
    border: string;
}> = {
    PENDING: {
        label: 'Pendiente',
        shortLabel: 'Pendiente',
        color: '#b45309',
        bg: '#fef3c7',
        border: '#fcd34d',
    },
    IN_PROGRESS: {
        label: 'En curso',
        shortLabel: 'En curso',
        color: '#0369a1',
        bg: '#e0f2fe',
        border: '#7dd3fc',
    },
    BLOCKED: {
        label: 'Requiere revisión',
        shortLabel: 'Revisión',
        color: '#9f1239',
        bg: '#ffe4e6',
        border: '#fda4af',
    },
    DONE: {
        label: 'Completada',
        shortLabel: 'Hecha',
        color: '#065f46',
        bg: '#d1fae5',
        border: '#6ee7b7',
    },
};

export const PRIORITY_CONFIG: Record<AdminNotePriority, {
    label: string;
    color: string;
    bg: string;
    border: string;
}> = {
    URGENT: {
        label: 'Urgente',
        color: '#b91c1c',
        bg: '#fee2e2',
        border: '#fca5a5',
    },
    HIGH: {
        label: 'Alta',
        color: '#c2410c',
        bg: '#ffedd5',
        border: '#fdba74',
    },
    NORMAL: {
        label: 'Normal',
        color: '#1d4ed8',
        bg: '#eff6ff',
        border: '#bfdbfe',
    },
    LOW: {
        label: 'Baja',
        color: '#475569',
        bg: '#f1f5f9',
        border: '#cbd5e1',
    },
};

export const getDueDateBadgeInfo = (dueDate?: string, isDone?: boolean): {
    label: string;
    tone: 'overdue' | 'today' | 'upcoming' | 'done';
} | null => {
    if (!dueDate) return null;
    const parts = dueDate.split('-').map(Number);
    if (parts.length !== 3) return null;
    const due = new Date(parts[0], parts[1] - 1, parts[2]);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diffDays = Math.round((due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

    const dd = String(parts[2]).padStart(2, '0');
    const mm = String(parts[1]).padStart(2, '0');

    if (isDone) {
        return { label: `Límite ${dd}/${mm}`, tone: 'done' };
    }
    if (diffDays < 0) {
        return { label: `Vencida (${dd}/${mm})`, tone: 'overdue' };
    }
    if (diffDays === 0) {
        return { label: 'Vence hoy', tone: 'today' };
    }
    if (diffDays === 1) {
        return { label: 'Vence mañana', tone: 'upcoming' };
    }
    return { label: `Límite ${dd}/${mm}`, tone: 'upcoming' };
};
