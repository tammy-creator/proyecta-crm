import React, { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
    ClipboardList,
    Plus,
    Check,
    Pin,
    Calendar,
    User,
    FileEdit,
    ExternalLink,
    Flame,
    CheckCircle2,
    Clock,
    AlertOctagon,
    PlayCircle,
} from 'lucide-react';
import { format } from 'date-fns';
import Card from '../../components/ui/Card';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../hooks/useToast';
import type { AdminNote } from './types';
import {
    getAdminNotes,
    quickToggleNoteDone,
    subscribeToAdminNotes,
    PRIORITY_CONFIG,
    STATUS_CONFIG,
    getDueDateBadgeInfo,
} from './service';
import { AdminNoteModal } from './AdminNoteModal';
import './AdminNotes.css';

type WidgetFilter = 'ACTIVE' | 'URGENT' | 'DONE' | 'ALL';

export const AdminNotesWidget: React.FC = () => {
    const { user } = useAuth();
    const { showToast } = useToast();

    const [notes, setNotes] = useState<AdminNote[]>([]);
    const [loading, setLoading] = useState(true);
    const [filter, setFilter] = useState<WidgetFilter>('ACTIVE');
    const [selectedNote, setSelectedNote] = useState<AdminNote | null>(null);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [togglingId, setTogglingId] = useState<string | null>(null);

    const loadNotes = async () => {
        try {
            const data = await getAdminNotes();
            setNotes(data);
        } catch (err) {
            console.error('Error cargando notas de dirección:', err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadNotes();

        const handleLocalUpdate = () => loadNotes();
        window.addEventListener('admin-notes-updated', handleLocalUpdate);

        const unsubscribeRealtime = subscribeToAdminNotes(() => {
            loadNotes();
        });

        return () => {
            window.removeEventListener('admin-notes-updated', handleLocalUpdate);
            unsubscribeRealtime();
        };
    }, []);

    const counts = useMemo(() => {
        const active = notes.filter((n) => n.status !== 'DONE');
        const urgent = active.filter((n) => n.priority === 'URGENT' || n.priority === 'HIGH');
        const inProgress = active.filter((n) => n.status === 'IN_PROGRESS').length;
        const blocked = active.filter((n) => n.status === 'BLOCKED').length;
        const done = notes.filter((n) => n.status === 'DONE');
        return {
            activeCount: active.length,
            urgentCount: urgent.length,
            inProgressCount: inProgress,
            blockedCount: blocked,
            doneCount: done.length,
            totalCount: notes.length,
        };
    }, [notes]);

    const displayedNotes = useMemo(() => {
        switch (filter) {
            case 'ACTIVE':
                return notes.filter((n) => n.status !== 'DONE');
            case 'URGENT':
                return notes.filter((n) => n.status !== 'DONE' && (n.priority === 'URGENT' || n.priority === 'HIGH'));
            case 'DONE':
                return notes.filter((n) => n.status === 'DONE');
            case 'ALL':
            default:
                return notes;
        }
    }, [notes, filter]);

    const subtitleText = useMemo(() => {
        if (loading) return 'Cargando tareas de Dirección...';
        if (counts.activeCount === 0) return 'Todo al día · Sin tareas pendientes';
        const parts: string[] = [`${counts.activeCount} ${counts.activeCount === 1 ? 'tarea activa' : 'tareas activas'}`];
        if (counts.urgentCount > 0) parts.push(`${counts.urgentCount} prioritaria${counts.urgentCount > 1 ? 's' : ''}`);
        if (counts.inProgressCount > 0) parts.push(`${counts.inProgressCount} en curso`);
        if (counts.blockedCount > 0) parts.push(`${counts.blockedCount} en revisión`);
        return parts.join(' · ');
    }, [loading, counts]);

    const handleQuickToggle = async (note: AdminNote) => {
        setTogglingId(note.id);
        try {
            const updated = await quickToggleNoteDone(note, user?.name || 'Administración');
            setNotes((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
            showToast(
                updated.status === 'DONE'
                    ? `"${note.title}" marcada como hecha`
                    : `"${note.title}" reabierta como pendiente`,
                'success'
            );
        } catch (err) {
            console.error('Error cambiando estado rápido:', err);
            showToast('No se pudo actualizar el estado', 'error');
        } finally {
            setTogglingId(null);
        }
    };

    const openCreateModal = () => {
        setSelectedNote(null);
        setIsModalOpen(true);
    };

    const openManageModal = (note: AdminNote) => {
        setSelectedNote(note);
        setIsModalOpen(true);
    };

    const getReportTone = (status: AdminNote['status']) => {
        if (status === 'DONE') return 'tone-done';
        if (status === 'IN_PROGRESS') return 'tone-progress';
        if (status === 'BLOCKED') return 'tone-blocked';
        return 'tone-pending';
    };

    const getStatusIcon = (status: AdminNote['status']) => {
        switch (status) {
            case 'DONE':
                return <CheckCircle2 size={11} />;
            case 'IN_PROGRESS':
                return <PlayCircle size={11} />;
            case 'BLOCKED':
                return <AlertOctagon size={11} />;
            case 'PENDING':
            default:
                return <Clock size={11} />;
        }
    };

    return (
        <div className="admin-notes-widget-section">
            <AdminNoteModal
                note={selectedNote}
                isOpen={isModalOpen}
                onClose={() => {
                    setIsModalOpen(false);
                    setSelectedNote(null);
                }}
                onSaved={loadNotes}
            />

            <Card
                title="Notas y Tareas de Dirección"
                subtitle={subtitleText}
                icon={<ClipboardList size={20} style={{ color: '#1A5F7A' }} />}
                className="admin-notes-card"
                action={
                    <div className="admin-notes-header-actions">
                        <div className="admin-notes-filter-group">
                            <button
                                type="button"
                                className={`admin-notes-pill ${filter === 'ACTIVE' ? 'active' : ''}`}
                                onClick={() => setFilter('ACTIVE')}
                            >
                                ⏳ Pendientes ({counts.activeCount})
                            </button>
                            {counts.urgentCount > 0 && (
                                <button
                                    type="button"
                                    className={`admin-notes-pill urgent-pill ${filter === 'URGENT' ? 'active' : ''}`}
                                    onClick={() => setFilter('URGENT')}
                                >
                                    <Flame size={12} />
                                    Prioritarias ({counts.urgentCount})
                                </button>
                            )}
                            <button
                                type="button"
                                className={`admin-notes-pill ${filter === 'DONE' ? 'active' : ''}`}
                                onClick={() => setFilter('DONE')}
                            >
                                ✅ Hechas ({counts.doneCount})
                            </button>
                            <button
                                type="button"
                                className={`admin-notes-pill ${filter === 'ALL' ? 'active' : ''}`}
                                onClick={() => setFilter('ALL')}
                            >
                                Todas ({counts.totalCount})
                            </button>
                        </div>

                        <button
                            type="button"
                            className="admin-notes-btn-primary"
                            onClick={openCreateModal}
                            title="Crear una nueva nota o tarea para Administración"
                        >
                            <Plus size={14} />
                            <span>Nueva Nota</span>
                        </button>

                        <Link
                            to="/admin-notes"
                            className="admin-notes-btn-link"
                            title="Abrir el tablón completo con buscador, filtros e historial"
                        >
                            <ExternalLink size={12} />
                            <span>Ver Tablón Completo</span>
                        </Link>
                    </div>
                }
            >
                <div className="admin-notes-table-wrapper">
                    {loading ? (
                        <div className="admin-notes-empty">Cargando notas y tareas...</div>
                    ) : displayedNotes.length === 0 ? (
                        <div className="admin-notes-empty">
                            {filter === 'ACTIVE'
                                ? '🎉 ¡Al día! No hay tareas pendientes de Dirección.'
                                : filter === 'URGENT'
                                ? 'No hay tareas urgentes ni de prioridad alta pendientes.'
                                : filter === 'DONE'
                                ? 'Aún no hay tareas marcadas como completadas.'
                                : 'Todavía no se han creado notas. Pulsa "+ Nueva Nota" para añadir la primera.'}
                        </div>
                    ) : (
                        <table className="admin-notes-table">
                            <thead>
                                <tr>
                                    <th style={{ width: '36px' }} title="Marcar hecha"></th>
                                    <th style={{ width: '135px' }}>Prioridad / Fecha</th>
                                    <th>Tarea, Indicaciones y Último Reporte</th>
                                    <th style={{ width: '145px' }}>Origen / Destino</th>
                                    <th style={{ width: '175px', textAlign: 'right' }}>Estado y Gestión</th>
                                </tr>
                            </thead>
                            <tbody>
                                {displayedNotes.map((note) => {
                                    const isDone = note.status === 'DONE';
                                    const priorityCfg = PRIORITY_CONFIG[note.priority];
                                    const statusCfg = STATUS_CONFIG[note.status];
                                    const dueInfo = getDueDateBadgeInfo(note.dueDate, isDone);
                                    const latestUpdate = note.updates && note.updates.length > 0 ? note.updates[0] : null;
                                    const displayReport = latestUpdate?.message || note.resolutionReport;
                                    const displayReportAuthor = latestUpdate?.author || note.resolvedBy || 'Administración';
                                    const displayReportTime = latestUpdate?.createdAt || note.resolvedAt;

                                    return (
                                        <tr
                                            key={note.id}
                                            className={`${note.isPinned && !isDone ? 'is-pinned-row' : ''} ${isDone ? 'is-done-row' : ''}`}
                                        >
                                            <td>
                                                <button
                                                    type="button"
                                                    className={`note-quick-check ${isDone ? 'checked' : ''}`}
                                                    onClick={() => handleQuickToggle(note)}
                                                    disabled={togglingId === note.id}
                                                    title={isDone ? 'Reabrir tarea como pendiente' : 'Marcar como hecha'}
                                                >
                                                    <Check size={13} strokeWidth={3} />
                                                </button>
                                            </td>

                                            <td>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                                                    {note.isPinned && (
                                                        <span title="Nota fijada" style={{ color: '#d97706', display: 'inline-flex' }}>
                                                            <Pin size={13} />
                                                        </span>
                                                    )}
                                                    <span
                                                        className="note-badge"
                                                        style={{
                                                            backgroundColor: priorityCfg.bg,
                                                            color: priorityCfg.color,
                                                            borderColor: priorityCfg.border,
                                                        }}
                                                    >
                                                        {priorityCfg.label}
                                                    </span>
                                                </div>
                                                <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '4px', whiteSpace: 'nowrap' }}>
                                                    {format(new Date(note.createdAt), 'dd/MM HH:mm')}
                                                </div>
                                                {dueInfo && (
                                                    <div className={`note-due-chip ${dueInfo.tone}`}>
                                                        <Calendar size={10} />
                                                        {dueInfo.label}
                                                    </div>
                                                )}
                                            </td>

                                            <td style={{ minWidth: '280px' }}>
                                                <div className="note-title-row">
                                                    <span className={`note-title-text ${isDone ? 'done' : ''}`}>
                                                        {note.title}
                                                    </span>
                                                    <span className="note-category-chip">{note.category}</span>
                                                    {note.patientName && (
                                                        <span className="note-patient-chip">
                                                            <User size={10} />
                                                            {note.patientName}
                                                        </span>
                                                    )}
                                                </div>

                                                {note.description && (
                                                    <div className="note-desc-text">{note.description}</div>
                                                )}

                                                {displayReport && (
                                                    <div className={`note-report-callout ${getReportTone(note.status)}`}>
                                                        <div>
                                                            <strong>
                                                                Reporte ({displayReportAuthor}
                                                                {displayReportTime ? ` · ${format(new Date(displayReportTime), 'dd/MM HH:mm')}` : ''}):
                                                            </strong>{' '}
                                                            {displayReport}
                                                        </div>
                                                        {note.updates && note.updates.length > 1 && (
                                                            <span className="note-report-count">
                                                                +{note.updates.length - 1} más
                                                            </span>
                                                        )}
                                                    </div>
                                                )}
                                            </td>

                                            <td style={{ fontSize: '12px' }}>
                                                <div style={{ color: '#0f172a', fontWeight: 700 }}>
                                                    {note.assignedTo || 'Administración'}
                                                </div>
                                                <div style={{ color: '#64748b', fontSize: '11px', marginTop: '2px' }}>
                                                    De: {note.createdBy}
                                                </div>
                                            </td>

                                            <td style={{ textAlign: 'right' }}>
                                                <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end', gap: '6px' }}>
                                                    <span
                                                        className="note-badge"
                                                        style={{
                                                            backgroundColor: statusCfg.bg,
                                                            color: statusCfg.color,
                                                            borderColor: statusCfg.border,
                                                        }}
                                                    >
                                                        {getStatusIcon(note.status)}
                                                        {statusCfg.label}
                                                    </span>
                                                    <button
                                                        type="button"
                                                        className={`note-manage-btn ${isDone ? 'secondary' : 'primary'}`}
                                                        onClick={() => openManageModal(note)}
                                                        title="Cambiar estado, añadir reporte o ver historial"
                                                    >
                                                        <FileEdit size={12} />
                                                        {isDone ? 'Ver reporte' : 'Gestionar / Reportar'}
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    )}
                </div>
            </Card>
        </div>
    );
};
