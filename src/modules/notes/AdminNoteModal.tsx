import React, { useState, useEffect } from 'react';
import {
    X,
    ClipboardList,
    Clock,
    PlayCircle,
    AlertOctagon,
    CheckCircle2,
    Pin,
    Edit3,
    Trash2,
    User,
    Calendar,
    Tag,
    MessageSquare,
    History,
    Flame,
    ArrowUpCircle,
    MinusCircle,
    ArrowDownCircle,
    Save,
    Plus,
} from 'lucide-react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../hooks/useToast';
import {
    ADMIN_NOTE_CATEGORIES,
    type AdminNote,
    type AdminNoteCategory,
    type AdminNotePriority,
    type AdminNoteStatus,
} from './types';
import {
    createAdminNote,
    updateAdminNote,
    saveAdminNoteReport,
    deleteAdminNote,
    PRIORITY_CONFIG,
    STATUS_CONFIG,
    getDueDateBadgeInfo,
} from './service';
import './AdminNotes.css';

interface AdminNoteModalProps {
    note: AdminNote | null; // null => crear nueva nota
    isOpen: boolean;
    onClose: () => void;
    onSaved: () => void;
}

export const AdminNoteModal: React.FC<AdminNoteModalProps> = ({
    note,
    isOpen,
    onClose,
    onSaved,
}) => {
    const { user } = useAuth();
    const { showToast } = useToast();

    const [activeNote, setActiveNote] = useState<AdminNote | null>(note);
    const isCreateMode = !activeNote;

    // Campos de creación / edición de la nota
    const [isEditingTask, setIsEditingTask] = useState(false);
    const [title, setTitle] = useState('');
    const [description, setDescription] = useState('');
    const [priority, setPriority] = useState<AdminNotePriority>('NORMAL');
    const [category, setCategory] = useState<AdminNoteCategory>('Administración');
    const [createdBy, setCreatedBy] = useState('');
    const [assignedTo, setAssignedTo] = useState('Administración');
    const [patientName, setPatientName] = useState('');
    const [dueDate, setDueDate] = useState('');
    const [isPinned, setIsPinned] = useState(false);

    // Campos de gestión / reporte de administración
    const [status, setStatus] = useState<AdminNoteStatus>('PENDING');
    const [reportAuthor, setReportAuthor] = useState('');
    const [reportText, setReportText] = useState('');

    // UI states
    const [isSaving, setIsSaving] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);

    useEffect(() => {
        if (!isOpen) return;

        setActiveNote(note);
        const defaultName = user?.name || 'Dirección';
        setConfirmDelete(false);

        if (note) {
            setIsEditingTask(false);
            setTitle(note.title);
            setDescription(note.description);
            setPriority(note.priority);
            setCategory(note.category);
            setCreatedBy(note.createdBy);
            setAssignedTo(note.assignedTo || 'Administración');
            setPatientName(note.patientName || '');
            setDueDate(note.dueDate || '');
            setIsPinned(note.isPinned);

            setStatus(note.status);
            setReportAuthor(user?.name || 'Administración');
            setReportText('');
        } else {
            setIsEditingTask(true);
            setTitle('');
            setDescription('');
            setPriority('NORMAL');
            setCategory('Administración');
            setCreatedBy(defaultName);
            setAssignedTo('Administración');
            setPatientName('');
            setDueDate('');
            setIsPinned(false);

            setStatus('PENDING');
            setReportAuthor(defaultName);
            setReportText('');
        }
    }, [note, isOpen, user]);

    if (!isOpen) return null;

    const handleCreateOrUpdateTask = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!title.trim()) {
            showToast('Indica un asunto o título para la nota/tarea', 'error');
            return;
        }

        setIsSaving(true);
        try {
            if (isCreateMode) {
                await createAdminNote({
                    title: title.trim(),
                    description: description.trim(),
                    priority,
                    category,
                    createdBy: createdBy.trim() || user?.name || 'Dirección',
                    assignedTo: assignedTo.trim() || 'Administración',
                    patientName: patientName.trim() || undefined,
                    dueDate: dueDate || undefined,
                    isPinned,
                });
                showToast('Nota/tarea creada y publicada en el tablón', 'success');
                onSaved();
                onClose();
            } else if (activeNote) {
                const updated = await updateAdminNote(
                    activeNote,
                    {
                        title: title.trim(),
                        description: description.trim(),
                        priority,
                        category,
                        createdBy: createdBy.trim() || activeNote.createdBy,
                        assignedTo: assignedTo.trim() || 'Administración',
                        patientName: patientName.trim(),
                        dueDate: dueDate || null,
                        isPinned,
                    },
                    user?.name || 'Dirección'
                );
                setActiveNote(updated);
                showToast('Indicaciones de la tarea actualizadas', 'success');
                setIsEditingTask(false);
                onSaved();
            }
        } catch (err) {
            console.error('Error guardando nota/tarea:', err);
            showToast('Error al guardar la nota/tarea', 'error');
        } finally {
            setIsSaving(false);
        }
    };

    const handleSaveReport = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!activeNote) return;

        if (!reportText.trim() && status === activeNote.status) {
            showToast('Cambia el estado o escribe un reporte antes de guardar', 'info');
            return;
        }

        setIsSaving(true);
        try {
            await saveAdminNoteReport(activeNote, {
                status,
                author: reportAuthor.trim() || user?.name || 'Administración',
                report: reportText.trim(),
            });
            showToast(
                status === 'DONE'
                    ? 'Tarea marcada como completada y reporte guardado'
                    : 'Seguimiento y reporte guardados correctamente',
                'success'
            );
            onSaved();
            onClose();
        } catch (err) {
            console.error('Error guardando reporte:', err);
            showToast('Error al guardar el reporte', 'error');
        } finally {
            setIsSaving(false);
        }
    };

    const handleTogglePin = async () => {
        if (!activeNote) return;
        setIsSaving(true);
        try {
            const updated = await updateAdminNote(activeNote, { isPinned: !isPinned }, user?.name || 'Dirección');
            setActiveNote(updated);
            setIsPinned(updated.isPinned);
            showToast(updated.isPinned ? 'Nota fijada en la parte superior' : 'Nota desfijada', 'success');
            onSaved();
        } catch (err) {
            console.error('Error cambiando pin:', err);
            showToast('No se pudo actualizar el fijado', 'error');
        } finally {
            setIsSaving(false);
        }
    };

    const handleDelete = async () => {
        if (!activeNote) return;
        setIsSaving(true);
        try {
            await deleteAdminNote(activeNote.id, user?.name || 'Dirección');
            showToast('Nota eliminada del tablón', 'success');
            onSaved();
            onClose();
        } catch (err) {
            console.error('Error eliminando nota:', err);
            showToast('Error al eliminar la nota', 'error');
        } finally {
            setIsSaving(false);
        }
    };

    const priorityOptions: { value: AdminNotePriority; label: string; icon: React.ReactNode }[] = [
        { value: 'URGENT', label: 'Urgente', icon: <Flame size={14} /> },
        { value: 'HIGH', label: 'Alta', icon: <ArrowUpCircle size={14} /> },
        { value: 'NORMAL', label: 'Normal', icon: <MinusCircle size={14} /> },
        { value: 'LOW', label: 'Baja', icon: <ArrowDownCircle size={14} /> },
    ];

    const statusOptions: { value: AdminNoteStatus; label: string; icon: React.ReactNode }[] = [
        { value: 'PENDING', label: 'Pendiente', icon: <Clock size={16} /> },
        { value: 'IN_PROGRESS', label: 'En curso / Tramitando', icon: <PlayCircle size={16} /> },
        { value: 'BLOCKED', label: 'Requiere revisión Dirección', icon: <AlertOctagon size={16} /> },
        { value: 'DONE', label: 'Completada / Hecha', icon: <CheckCircle2 size={16} /> },
    ];

    const dueInfo = activeNote ? getDueDateBadgeInfo(activeNote.dueDate, activeNote.status === 'DONE') : null;

    return (
        <div className="note-modal-overlay" onClick={onClose}>
            <div className="note-modal-box" onClick={(e) => e.stopPropagation()}>
                {/* Header */}
                <div className="note-modal-header">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <div
                            style={{
                                width: '40px',
                                height: '40px',
                                borderRadius: '11px',
                                backgroundColor: '#e0f2fe',
                                color: '#1A5F7A',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                            }}
                        >
                            <ClipboardList size={22} />
                        </div>
                        <div>
                            <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: '#0f172a' }}>
                                {isCreateMode ? 'Nueva Nota / Tarea de Dirección' : 'Seguimiento de Tarea · Dirección ↔ Admin'}
                            </h3>
                            <span style={{ fontSize: '12px', color: '#64748b' }}>
                                {isCreateMode
                                    ? 'Deja indicaciones claras para el equipo de administración'
                                    : `Creada el ${format(new Date(activeNote.createdAt), "d 'de' MMMM 'a las' HH:mm", { locale: es })} por ${activeNote.createdBy}`}
                            </span>
                        </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        {!isCreateMode && (
                            <>
                                <button
                                    type="button"
                                    onClick={handleTogglePin}
                                    disabled={isSaving}
                                    title={isPinned ? 'Desfijar nota' : 'Fijar nota arriba'}
                                    style={{
                                        background: isPinned ? '#fef3c7' : '#ffffff',
                                        border: '1px solid',
                                        borderColor: isPinned ? '#fcd34d' : '#e2e8f0',
                                        color: isPinned ? '#b45309' : '#64748b',
                                        borderRadius: '8px',
                                        padding: '6px 8px',
                                        cursor: 'pointer',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                    }}
                                >
                                    <Pin size={15} />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setIsEditingTask(!isEditingTask)}
                                    title={isEditingTask ? 'Cancelar edición' : 'Editar indicaciones originales'}
                                    style={{
                                        background: isEditingTask ? '#eff6ff' : '#ffffff',
                                        border: '1px solid',
                                        borderColor: isEditingTask ? '#93c5fd' : '#e2e8f0',
                                        color: isEditingTask ? '#1d4ed8' : '#64748b',
                                        borderRadius: '8px',
                                        padding: '6px 8px',
                                        cursor: 'pointer',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                    }}
                                >
                                    <Edit3 size={15} />
                                </button>
                            </>
                        )}
                        <button
                            type="button"
                            onClick={onClose}
                            style={{
                                background: 'transparent',
                                border: 'none',
                                cursor: 'pointer',
                                color: '#64748b',
                                padding: '6px',
                                borderRadius: '8px',
                            }}
                        >
                            <X size={20} />
                        </button>
                    </div>
                </div>

                {/* Body */}
                <div className="note-modal-body">
                    {/* Bloque 1: Crear / Editar Nota o Ver Nota Original */}
                    {isCreateMode || isEditingTask ? (
                        <form onSubmit={handleCreateOrUpdateTask} style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
                            <div>
                                <label className="note-field-label">Asunto / Tarea pendiente *</label>
                                <input
                                    type="text"
                                    className="note-input"
                                    value={title}
                                    onChange={(e) => setTitle(e.target.value)}
                                    placeholder="Ej: Revisar factura pendiente de Octubre / Llamar a familia de Mateo..."
                                    autoFocus
                                    required
                                />
                            </div>

                            <div>
                                <label className="note-field-label">Indicaciones / Detalles</label>
                                <textarea
                                    className="note-textarea"
                                    rows={3}
                                    value={description}
                                    onChange={(e) => setDescription(e.target.value)}
                                    placeholder="Explica con detalle qué necesita Dirección, pasos a seguir, importes, documentación o plazos..."
                                />
                            </div>

                            <div>
                                <label className="note-field-label">Prioridad</label>
                                <div className="note-priority-grid">
                                    {priorityOptions.map((opt) => {
                                        const cfg = PRIORITY_CONFIG[opt.value];
                                        const selected = priority === opt.value;
                                        return (
                                            <button
                                                key={opt.value}
                                                type="button"
                                                className="note-option-btn"
                                                onClick={() => setPriority(opt.value)}
                                                style={
                                                    selected
                                                        ? {
                                                              borderColor: cfg.border,
                                                              backgroundColor: cfg.bg,
                                                              color: cfg.color,
                                                              fontWeight: 700,
                                                          }
                                                        : undefined
                                                }
                                            >
                                                {opt.icon}
                                                {opt.label}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '12px' }}>
                                <div>
                                    <label className="note-field-label">Área / Categoría</label>
                                    <select
                                        className="note-select"
                                        value={category}
                                        onChange={(e) => setCategory(e.target.value as AdminNoteCategory)}
                                    >
                                        {ADMIN_NOTE_CATEGORIES.map((cat) => (
                                            <option key={cat} value={cat}>
                                                {cat}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div>
                                    <label className="note-field-label">Fecha límite (opcional)</label>
                                    <input
                                        type="date"
                                        className="note-input"
                                        value={dueDate}
                                        onChange={(e) => setDueDate(e.target.value)}
                                    />
                                </div>
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '12px' }}>
                                <div>
                                    <label className="note-field-label">Indicado por (Dirección)</label>
                                    <input
                                        type="text"
                                        className="note-input"
                                        value={createdBy}
                                        onChange={(e) => setCreatedBy(e.target.value)}
                                        placeholder="Ej: Dirección / Ruth / Seyla..."
                                    />
                                </div>

                                <div>
                                    <label className="note-field-label">Dirigido a</label>
                                    <input
                                        type="text"
                                        className="note-input"
                                        value={assignedTo}
                                        onChange={(e) => setAssignedTo(e.target.value)}
                                        placeholder="Ej: Administración / Recepción..."
                                    />
                                </div>
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', alignItems: 'end' }}>
                                <div>
                                    <label className="note-field-label">Paciente / Referencia (opcional)</label>
                                    <input
                                        type="text"
                                        className="note-input"
                                        value={patientName}
                                        onChange={(e) => setPatientName(e.target.value)}
                                        placeholder="Nombre de paciente, proveedor o referencia..."
                                    />
                                </div>

                                <label
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '8px',
                                        padding: '10px 12px',
                                        borderRadius: '9px',
                                        border: '1px solid',
                                        borderColor: isPinned ? '#fcd34d' : '#e2e8f0',
                                        backgroundColor: isPinned ? '#fffbeb' : '#f8fafc',
                                        cursor: 'pointer',
                                        fontSize: '12.5px',
                                        fontWeight: 600,
                                        color: isPinned ? '#92400e' : '#475569',
                                    }}
                                >
                                    <input
                                        type="checkbox"
                                        checked={isPinned}
                                        onChange={(e) => setIsPinned(e.target.checked)}
                                    />
                                    <Pin size={14} />
                                    Fijar en la parte superior
                                </label>
                            </div>

                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
                                <button
                                    type="button"
                                    onClick={() => (isCreateMode ? onClose() : setIsEditingTask(false))}
                                    disabled={isSaving}
                                    style={{
                                        padding: '10px 16px',
                                        borderRadius: '9px',
                                        border: '1px solid #cbd5e1',
                                        backgroundColor: '#ffffff',
                                        color: '#475569',
                                        fontWeight: 600,
                                        fontSize: '13px',
                                        cursor: 'pointer',
                                    }}
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSaving}
                                    className="admin-notes-btn-primary"
                                    style={{ padding: '10px 20px', fontSize: '13px' }}
                                >
                                    {isCreateMode ? <Plus size={16} /> : <Save size={15} />}
                                    {isSaving
                                        ? 'Guardando...'
                                        : isCreateMode
                                        ? 'Publicar Nota / Tarea'
                                        : 'Guardar Cambios'}
                                </button>
                            </div>
                        </form>
                    ) : (
                        <>
                            {/* Resumen de la tarea original de Dirección */}
                            <div
                                style={{
                                    backgroundColor: '#f8fafc',
                                    border: '1px solid #e2e8f0',
                                    borderRadius: '12px',
                                    padding: '16px',
                                }}
                            >
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginBottom: '10px' }}>
                                    <span
                                        className="note-badge"
                                        style={{
                                            backgroundColor: PRIORITY_CONFIG[activeNote.priority].bg,
                                            color: PRIORITY_CONFIG[activeNote.priority].color,
                                            borderColor: PRIORITY_CONFIG[activeNote.priority].border,
                                        }}
                                    >
                                        {PRIORITY_CONFIG[activeNote.priority].label}
                                    </span>
                                    <span className="note-category-chip">
                                        <Tag size={11} style={{ marginRight: '4px' }} />
                                        {activeNote.category}
                                    </span>
                                    {activeNote.patientName && (
                                        <span className="note-patient-chip">
                                            <User size={11} />
                                            {activeNote.patientName}
                                        </span>
                                    )}
                                    {dueInfo && (
                                        <span className={`note-due-chip ${dueInfo.tone}`} style={{ marginTop: 0 }}>
                                            <Calendar size={11} />
                                            {dueInfo.label}
                                        </span>
                                    )}
                                </div>

                                <h4 style={{ margin: '0 0 8px 0', fontSize: '16px', fontWeight: 800, color: '#0f172a' }}>
                                    {activeNote.title}
                                </h4>

                                {activeNote.description ? (
                                    <p
                                        style={{
                                            margin: '0 0 12px 0',
                                            fontSize: '13.5px',
                                            lineHeight: 1.55,
                                            color: '#334155',
                                            whiteSpace: 'pre-line',
                                            backgroundColor: '#ffffff',
                                            padding: '11px 13px',
                                            borderRadius: '9px',
                                            border: '1px solid #e2e8f0',
                                        }}
                                    >
                                        {activeNote.description}
                                    </p>
                                ) : (
                                    <p style={{ margin: '0 0 10px 0', fontSize: '12.5px', color: '#94a3b8', fontStyle: 'italic' }}>
                                        Sin descripción adicional.
                                    </p>
                                )}

                                <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', fontSize: '12px', color: '#64748b' }}>
                                    <span>
                                        <strong>De:</strong> {activeNote.createdBy}
                                    </span>
                                    <span>
                                        <strong>Para:</strong> {activeNote.assignedTo || 'Administración'}
                                    </span>
                                    {activeNote.resolvedAt && activeNote.status === 'DONE' && (
                                        <span style={{ color: '#059669', fontWeight: 600 }}>
                                            Completada el {format(new Date(activeNote.resolvedAt), 'dd/MM HH:mm')} por {activeNote.resolvedBy || 'Administración'}
                                        </span>
                                    )}
                                </div>
                            </div>

                            {/* Formulario de Estado y Reporte de Administración */}
                            <form onSubmit={handleSaveReport} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                                <div>
                                    <label className="note-field-label">Estado de la tarea</label>
                                    <div className="note-status-grid">
                                        {statusOptions.map((opt) => {
                                            const cfg = STATUS_CONFIG[opt.value];
                                            const selected = status === opt.value;
                                            return (
                                                <button
                                                    key={opt.value}
                                                    type="button"
                                                    className="note-option-btn"
                                                    onClick={() => setStatus(opt.value)}
                                                    style={{
                                                        justifyContent: 'flex-start',
                                                        padding: '10px 12px',
                                                        ...(selected
                                                            ? {
                                                                  borderColor: cfg.border,
                                                                  backgroundColor: cfg.bg,
                                                                  color: cfg.color,
                                                                  fontWeight: 700,
                                                              }
                                                            : {}),
                                                    }}
                                                >
                                                    {opt.icon}
                                                    {opt.label}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>

                                <div>
                                    <label className="note-field-label">Persona que gestiona / reporta</label>
                                    <input
                                        type="text"
                                        className="note-input"
                                        value={reportAuthor}
                                        onChange={(e) => setReportAuthor(e.target.value)}
                                        placeholder="Ej: Seyla / Ruth / Tamara / Administración..."
                                    />
                                </div>

                                <div>
                                    <label className="note-field-label" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                        <MessageSquare size={14} color="#1A5F7A" />
                                        Añadir reporte o actualización
                                    </label>
                                    <textarea
                                        className="note-textarea"
                                        rows={3}
                                        value={reportText}
                                        onChange={(e) => setReportText(e.target.value)}
                                        placeholder="Detalla aquí qué se ha hecho, si queda pendiente de alguna respuesta, justificantes enviados o dudas para Dirección..."
                                    />
                                </div>

                                {/* Footer del formulario de reporte */}
                                <div
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        flexWrap: 'wrap',
                                        gap: '10px',
                                        paddingTop: '4px',
                                    }}
                                >
                                    {!confirmDelete ? (
                                        <button
                                            type="button"
                                            onClick={() => setConfirmDelete(true)}
                                            disabled={isSaving}
                                            style={{
                                                padding: '8px 12px',
                                                borderRadius: '8px',
                                                border: '1px solid #fecaca',
                                                backgroundColor: '#fef2f2',
                                                color: '#b91c1c',
                                                fontWeight: 600,
                                                fontSize: '12px',
                                                cursor: 'pointer',
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: '5px',
                                            }}
                                        >
                                            <Trash2 size={14} /> Eliminar
                                        </button>
                                    ) : (
                                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                            <span style={{ fontSize: '12px', color: '#b91c1c', fontWeight: 700 }}>
                                                ¿Seguro?
                                            </span>
                                            <button
                                                type="button"
                                                onClick={handleDelete}
                                                disabled={isSaving}
                                                style={{
                                                    padding: '6px 10px',
                                                    borderRadius: '7px',
                                                    border: 'none',
                                                    backgroundColor: '#dc2626',
                                                    color: '#ffffff',
                                                    fontWeight: 700,
                                                    fontSize: '12px',
                                                    cursor: 'pointer',
                                                }}
                                            >
                                                Sí, eliminar
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setConfirmDelete(false)}
                                                style={{
                                                    padding: '6px 10px',
                                                    borderRadius: '7px',
                                                    border: '1px solid #cbd5e1',
                                                    backgroundColor: '#ffffff',
                                                    color: '#475569',
                                                    fontWeight: 600,
                                                    fontSize: '12px',
                                                    cursor: 'pointer',
                                                }}
                                            >
                                                No
                                            </button>
                                        </div>
                                    )}

                                    <div style={{ display: 'flex', gap: '10px' }}>
                                        <button
                                            type="button"
                                            onClick={onClose}
                                            disabled={isSaving}
                                            style={{
                                                padding: '10px 16px',
                                                borderRadius: '9px',
                                                border: '1px solid #cbd5e1',
                                                backgroundColor: '#ffffff',
                                                color: '#475569',
                                                fontWeight: 600,
                                                fontSize: '13px',
                                                cursor: 'pointer',
                                            }}
                                        >
                                            Cerrar
                                        </button>
                                        <button
                                            type="submit"
                                            disabled={isSaving}
                                            className="admin-notes-btn-primary"
                                            style={{ padding: '10px 20px', fontSize: '13px' }}
                                        >
                                            <Save size={15} />
                                            {isSaving ? 'Guardando...' : 'Guardar Reporte'}
                                        </button>
                                    </div>
                                </div>
                            </form>

                            {/* Historial cronológico de reportes y cambios */}
                            {activeNote.updates && activeNote.updates.length > 0 && (
                                <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '16px' }}>
                                    <div
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '6px',
                                            fontSize: '12px',
                                            fontWeight: 800,
                                            color: '#334155',
                                            textTransform: 'uppercase',
                                            letterSpacing: '0.4px',
                                            marginBottom: '10px',
                                        }}
                                    >
                                        <History size={14} color="#1A5F7A" />
                                        Historial de reportes ({activeNote.updates.length})
                                    </div>
                                    <div className="note-timeline">
                                        {activeNote.updates.map((upd) => {
                                            const updStatus = upd.status ? STATUS_CONFIG[upd.status] : null;
                                            return (
                                                <div key={upd.id} className="note-timeline-item">
                                                    <div className="note-timeline-meta">
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                            <strong style={{ color: '#0f172a' }}>{upd.author}</strong>
                                                            {updStatus && (
                                                                <span
                                                                    className="note-badge"
                                                                    style={{
                                                                        backgroundColor: updStatus.bg,
                                                                        color: updStatus.color,
                                                                        borderColor: updStatus.border,
                                                                        fontSize: '10px',
                                                                        padding: '1px 6px',
                                                                    }}
                                                                >
                                                                    {updStatus.shortLabel}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <span style={{ color: '#64748b' }}>
                                                            {format(new Date(upd.createdAt), 'dd/MM/yyyy HH:mm')}
                                                        </span>
                                                    </div>
                                                    <div style={{ fontSize: '12.5px', color: '#334155', lineHeight: 1.45, whiteSpace: 'pre-line' }}>
                                                        {upd.message}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                        </>
                    )}
                </div>
            </div>
        </div>
    );
};
