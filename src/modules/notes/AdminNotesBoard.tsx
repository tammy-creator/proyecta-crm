import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Navigate } from 'react-router-dom';
import {
    ClipboardList,
    Plus,
    Search,
    RefreshCw,
    Check,
    Pin,
    Calendar,
    User,
    FileEdit,
    Clock,
    PlayCircle,
    AlertOctagon,
    CheckCircle2,
    Flame,
} from 'lucide-react';
import { format } from 'date-fns';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../hooks/useToast';
import {
    ADMIN_NOTE_CATEGORIES,
    type AdminNote,
} from './types';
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

export const AdminNotesBoard: React.FC = () => {
    const { user, isRole } = useAuth();
    const { showToast } = useToast();

    const [notes, setNotes] = useState<AdminNote[]>([]);
    const [loading, setLoading] = useState(true);
    const [selectedNote, setSelectedNote] = useState<AdminNote | null>(null);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [togglingId, setTogglingId] = useState<string | null>(null);

    // Filtros
    const [searchQuery, setSearchQuery] = useState('');
    const [statusFilter, setStatusFilter] = useState<string>('ACTIVE');
    const [priorityFilter, setPriorityFilter] = useState<string>('ALL');
    const [categoryFilter, setCategoryFilter] = useState<string>('ALL');

    const isAdmin = isRole('ADMIN');

    const loadNotes = useCallback(async () => {
        setLoading(true);
        try {
            const data = await getAdminNotes();
            setNotes(data);
        } catch (err) {
            console.error('Error cargando tablón de notas:', err);
            showToast('Error al cargar las notas de Dirección', 'error');
        } finally {
            setLoading(false);
        }
    }, [showToast]);

    useEffect(() => {
        if (!isAdmin) return;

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
    }, [isAdmin, loadNotes]);

    // KPIs
    const stats = useMemo(() => {
        const pending = notes.filter((n) => n.status === 'PENDING').length;
        const inProgressOrBlocked = notes.filter(
            (n) => n.status === 'IN_PROGRESS' || n.status === 'BLOCKED'
        ).length;
        const urgentActive = notes.filter(
            (n) => n.status !== 'DONE' && (n.priority === 'URGENT' || n.priority === 'HIGH')
        ).length;
        const done = notes.filter((n) => n.status === 'DONE').length;
        return { pending, inProgressOrBlocked, urgentActive, done };
    }, [notes]);

    // Filtrado completo
    const filteredNotes = useMemo(() => {
        return notes.filter((note) => {
            if (statusFilter === 'ACTIVE') {
                if (note.status === 'DONE') return false;
            } else if (statusFilter === 'IN_PROGRESS_OR_BLOCKED') {
                if (note.status !== 'IN_PROGRESS' && note.status !== 'BLOCKED') return false;
            } else if (statusFilter !== 'ALL') {
                if (note.status !== statusFilter) return false;
            }

            if (priorityFilter === 'URGENT_OR_HIGH') {
                if (note.priority !== 'URGENT' && note.priority !== 'HIGH') return false;
            } else if (priorityFilter !== 'ALL') {
                if (note.priority !== priorityFilter) return false;
            }

            if (categoryFilter !== 'ALL' && note.category !== categoryFilter) {
                return false;
            }

            if (searchQuery.trim()) {
                const q = searchQuery.toLowerCase().trim();
                const inTitle = note.title.toLowerCase().includes(q);
                const inDesc = note.description.toLowerCase().includes(q);
                const inReport = (note.resolutionReport || '').toLowerCase().includes(q);
                const inPatient = (note.patientName || '').toLowerCase().includes(q);
                const inCreatedBy = (note.createdBy || '').toLowerCase().includes(q);
                const inAssignedTo = (note.assignedTo || '').toLowerCase().includes(q);
                const inUpdates = (note.updates || []).some(
                    (u) =>
                        u.message.toLowerCase().includes(q) ||
                        u.author.toLowerCase().includes(q)
                );

                if (
                    !inTitle &&
                    !inDesc &&
                    !inReport &&
                    !inPatient &&
                    !inCreatedBy &&
                    !inAssignedTo &&
                    !inUpdates
                ) {
                    return false;
                }
            }

            return true;
        });
    }, [notes, statusFilter, priorityFilter, categoryFilter, searchQuery]);

    if (!isRole('ADMIN')) {
        return <Navigate to="/calendar" replace />;
    }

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
        <div className="notes-board-container">
            <AdminNoteModal
                note={selectedNote}
                isOpen={isModalOpen}
                onClose={() => {
                    setIsModalOpen(false);
                    setSelectedNote(null);
                }}
                onSaved={loadNotes}
            />

            {/* Header */}
            <div className="notes-board-header">
                <div>
                    <h2 style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <ClipboardList size={26} color="#1A5F7A" />
                        Notas y Tareas · Dirección ↔ Administración
                    </h2>
                    <p>
                        Tablón centralizado para indicar tareas pendientes desde Dirección, gestionar su avance y registrar reportes.
                    </p>
                </div>

                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                    <button
                        type="button"
                        onClick={loadNotes}
                        style={{
                            padding: '9px 14px',
                            borderRadius: '9px',
                            border: '1px solid #cbd5e1',
                            backgroundColor: '#ffffff',
                            color: '#475569',
                            fontWeight: 600,
                            fontSize: '13px',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                        }}
                    >
                        <RefreshCw size={15} />
                        Actualizar
                    </button>
                    <button
                        type="button"
                        className="admin-notes-btn-primary"
                        style={{ padding: '9px 16px', fontSize: '13px' }}
                        onClick={() => {
                            setSelectedNote(null);
                            setIsModalOpen(true);
                        }}
                    >
                        <Plus size={16} />
                        Nueva Nota / Tarea
                    </button>
                </div>
            </div>

            {/* KPI Cards */}
            <div className="notes-kpi-grid">
                <div
                    className="notes-kpi-card"
                    onClick={() => {
                        setStatusFilter('PENDING');
                        setPriorityFilter('ALL');
                    }}
                >
                    <div className="notes-kpi-icon" style={{ backgroundColor: '#fef3c7', color: '#b45309' }}>
                        <Clock size={22} />
                    </div>
                    <div>
                        <div className="notes-kpi-title">Pendientes</div>
                        <div className="notes-kpi-value">{stats.pending}</div>
                    </div>
                </div>

                <div
                    className="notes-kpi-card"
                    onClick={() => {
                        setStatusFilter('IN_PROGRESS_OR_BLOCKED');
                        setPriorityFilter('ALL');
                    }}
                >
                    <div className="notes-kpi-icon" style={{ backgroundColor: '#e0f2fe', color: '#0369a1' }}>
                        <PlayCircle size={22} />
                    </div>
                    <div>
                        <div className="notes-kpi-title">En Curso / Revisión</div>
                        <div className="notes-kpi-value">{stats.inProgressOrBlocked}</div>
                    </div>
                </div>

                <div
                    className="notes-kpi-card"
                    onClick={() => {
                        setStatusFilter('ACTIVE');
                        setPriorityFilter('URGENT_OR_HIGH');
                    }}
                >
                    <div className="notes-kpi-icon" style={{ backgroundColor: '#fee2e2', color: '#b91c1c' }}>
                        <Flame size={22} />
                    </div>
                    <div>
                        <div className="notes-kpi-title">Prioritarias Activas</div>
                        <div className="notes-kpi-value">{stats.urgentActive}</div>
                    </div>
                </div>

                <div
                    className="notes-kpi-card"
                    onClick={() => {
                        setStatusFilter('DONE');
                        setPriorityFilter('ALL');
                    }}
                >
                    <div className="notes-kpi-icon" style={{ backgroundColor: '#d1fae5', color: '#065f46' }}>
                        <CheckCircle2 size={22} />
                    </div>
                    <div>
                        <div className="notes-kpi-title">Completadas</div>
                        <div className="notes-kpi-value">{stats.done}</div>
                    </div>
                </div>
            </div>

            {/* Filter Bar */}
            <div className="notes-filter-bar">
                <div className="notes-search-box">
                    <Search size={16} className="notes-search-icon" />
                    <input
                        type="text"
                        placeholder="Buscar por asunto, indicaciones, reporte, paciente o responsable..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                    />
                </div>

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <select
                        className="notes-select-filter"
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                    >
                        <option value="ACTIVE">Activas (Pendientes / Curso / Revisión)</option>
                        <option value="ALL">Todos los estados</option>
                        <option value="PENDING">Solo Pendientes</option>
                        <option value="IN_PROGRESS">En curso</option>
                        <option value="BLOCKED">Requiere revisión</option>
                        <option value="DONE">Completadas</option>
                    </select>

                    <select
                        className="notes-select-filter"
                        value={priorityFilter}
                        onChange={(e) => setPriorityFilter(e.target.value)}
                    >
                        <option value="ALL">Todas las prioridades</option>
                        <option value="URGENT_OR_HIGH">Urgentes y Altas</option>
                        <option value="URGENT">Solo Urgente</option>
                        <option value="HIGH">Alta</option>
                        <option value="NORMAL">Normal</option>
                        <option value="LOW">Baja</option>
                    </select>

                    <select
                        className="notes-select-filter"
                        value={categoryFilter}
                        onChange={(e) => setCategoryFilter(e.target.value)}
                    >
                        <option value="ALL">Todas las áreas</option>
                        {ADMIN_NOTE_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>
                                {cat}
                            </option>
                        ))}
                    </select>
                </div>
            </div>

            {/* Table */}
            <div className="notes-board-table-card">
                <div className="admin-notes-table-wrapper full-height">
                    {loading ? (
                        <div className="admin-notes-empty">Cargando tablón de notas...</div>
                    ) : filteredNotes.length === 0 ? (
                        <div className="admin-notes-empty">
                            No se encontraron notas o tareas con los filtros actuales.
                        </div>
                    ) : (
                        <table className="admin-notes-table">
                            <thead>
                                <tr>
                                    <th style={{ width: '38px' }}></th>
                                    <th style={{ width: '145px' }}>Prioridad / Fecha</th>
                                    <th>Tarea, Indicaciones y Reporte</th>
                                    <th style={{ width: '155px' }}>Origen / Destino</th>
                                    <th style={{ width: '185px', textAlign: 'right' }}>Estado y Gestión</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredNotes.map((note) => {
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
                                                    title={isDone ? 'Reabrir como pendiente' : 'Marcar como hecha'}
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
                                                <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '4px' }}>
                                                    {format(new Date(note.createdAt), 'dd/MM/yyyy HH:mm')}
                                                </div>
                                                {dueInfo && (
                                                    <div className={`note-due-chip ${dueInfo.tone}`}>
                                                        <Calendar size={10} />
                                                        {dueInfo.label}
                                                    </div>
                                                )}
                                            </td>

                                            <td style={{ minWidth: '300px' }}>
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
                                                    <div className="note-desc-text expanded">{note.description}</div>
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
                                                        onClick={() => {
                                                            setSelectedNote(note);
                                                            setIsModalOpen(true);
                                                        }}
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
            </div>
        </div>
    );
};

export default AdminNotesBoard;
