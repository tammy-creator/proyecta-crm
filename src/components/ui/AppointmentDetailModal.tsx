import React, { useState, useEffect } from 'react';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { X, User, Clock, AlertTriangle, FileText, DollarSign, Calendar, Info, Send } from 'lucide-react';
import { type Appointment } from '../../modules/calendar/types';
import { sendAppointmentWhatsAppReminder } from '../../modules/calendar/service';

interface AppointmentDetailModalProps {
    appointment: Appointment | null;
    isOpen: boolean;
    onClose: () => void;
}

const AppointmentDetailModal: React.FC<AppointmentDetailModalProps> = ({ appointment, isOpen, onClose }) => {
    const [isSendingReminder, setIsSendingReminder] = useState(false);
    const [reminderSent, setReminderSent] = useState(false);
    const [reminderFeedback, setReminderFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    useEffect(() => {
        setReminderSent(Boolean(appointment?.notificacionRecordatorioEnviada));
        setReminderFeedback(null);
        setIsSendingReminder(false);
    }, [appointment?.id, appointment?.notificacionRecordatorioEnviada, isOpen]);

    if (!isOpen || !appointment) return null;

    const apptDate = parseISO(appointment.start);
    const dateStr = format(apptDate, "EEEE, d 'de' MMMM 'de' yyyy", { locale: es });
    const startTime = format(apptDate, 'HH:mm');
    const endTime = format(parseISO(appointment.end), 'HH:mm');

    const canSendReminder = Boolean(
        appointment.id &&
        appointment.patientId &&
        appointment.status !== 'Bloqueada' &&
        appointment.status !== 'Cancelada'
    );

    const handleSendReminder = async () => {
        if (!appointment.id || isSendingReminder) return;
        setIsSendingReminder(true);
        setReminderFeedback(null);
        try {
            const res = await sendAppointmentWhatsAppReminder(appointment.id);
            if (res.ok) {
                setReminderSent(true);
                const phoneDisplay = res.phone ? res.phone.replace(/^34/, '') : '';
                setReminderFeedback({
                    type: 'success',
                    text: phoneDisplay
                        ? `Recordatorio enviado por WhatsApp al ${phoneDisplay}.`
                        : 'Recordatorio enviado por WhatsApp correctamente.'
                });
            } else {
                setReminderFeedback({
                    type: 'error',
                    text: res.error || 'No se pudo enviar el recordatorio por WhatsApp.'
                });
            }
        } catch (err: any) {
            setReminderFeedback({
                type: 'error',
                text: err?.message || 'Error al enviar el recordatorio.'
            });
        } finally {
            setIsSendingReminder(false);
        }
    };

    return (
        <div className="modal-overlay">
            <div className="modal-content" style={{ maxWidth: '500px' }}>
                <div className="modal-header">
                    <h3>Detalles de la Cita</h3>
                    <button className="btn-icon-round" onClick={onClose}><X size={20} /></button>
                </div>

                <div className="modal-form">
                    <div className="form-group">
                        <label className="flex items-center gap-2">
                            <User size={14} className="text-secondary" /> Paciente
                        </label>
                        <div className="p-3 bg-gray-50 rounded-lg border border-gray-100 font-medium">
                            {appointment.patientName}
                        </div>
                    </div>

                    <div className="form-group">
                        <label className="flex items-center gap-2">
                            <User size={14} className="text-secondary" /> Terapeuta
                        </label>
                        <div className="p-3 bg-gray-50 rounded-lg border border-gray-100">
                            {appointment.therapistName}
                        </div>
                    </div>

                    <div className="flex gap-4">
                        <div className="form-group flex-1">
                            <label className="flex items-center gap-2"><Calendar size={14} className="text-secondary" /> Fecha</label>
                            <div className="p-3 bg-gray-50 rounded-lg border border-gray-100">
                                {dateStr}
                            </div>
                        </div>
                    </div>

                    <div className="flex gap-4">
                        <div className="form-group flex-1">
                            <label className="flex items-center gap-2"><Clock size={14} className="text-secondary" /> Hora Inicio</label>
                            <div className="p-3 bg-gray-50 rounded-lg border border-gray-100 text-center">
                                {startTime}
                            </div>
                        </div>
                        <div className="form-group flex-1">
                            <label className="flex items-center gap-2"><Clock size={14} className="text-secondary" /> Hora Fin</label>
                            <div className="p-3 bg-gray-50 rounded-lg border border-gray-100 text-center">
                                {endTime}
                            </div>
                        </div>
                    </div>

                    <div className="form-group">
                        <label className="flex items-center gap-2">Servicio Clínico</label>
                        <div className="p-3 bg-gray-50 rounded-lg border border-gray-100">
                            {appointment.type}
                        </div>
                    </div>

                    <div className="form-group">
                        <label className="flex items-center gap-2">Estado</label>
                        <div className={`p-3 rounded-lg border font-bold text-center ${appointment.status === 'Cobrada' ? 'bg-green-50 border-green-200 text-green-700' :
                                appointment.status === 'En Sesión' ? 'bg-orange-50 border-orange-200 text-orange-700' :
                                    appointment.status === 'Cancelada' ? 'bg-red-50 border-red-200 text-red-700' :
                                        'bg-blue-50 border-blue-200 text-blue-700'
                            }`}>
                            {appointment.status}
                        </div>
                    </div>

                    {appointment.status === 'Cancelada' && appointment.cancellationReason && (
                        <div className="form-group">
                            <label className="flex items-center gap-2"><AlertTriangle size={14} className="text-danger" /> Motivo de Cancelación</label>
                            <div className="p-3 bg-red-50 rounded-lg border border-red-100 text-red-700 italic">
                                {appointment.cancellationReason}
                            </div>
                        </div>
                    )}

                    {appointment.sessionDiary && (
                        <div className="form-group">
                            <label className="flex items-center gap-2">
                                <FileText size={14} className="text-secondary" /> Diario de Sesión
                            </label>
                            <div className="p-3 bg-blue-50/30 rounded-lg border border-blue-100 whitespace-pre-wrap italic text-sm">
                                {appointment.sessionDiary}
                            </div>
                        </div>
                    )}

                    {appointment.notes && (
                        <div className="form-group">
                            <label className="flex items-center gap-2">
                                <FileText size={14} className="text-amber-600" /> Notas de la Cita / Estado de Terapia
                            </label>
                            <div className="p-3 bg-amber-50/60 rounded-lg border border-amber-200 whitespace-pre-wrap italic text-sm text-amber-950">
                                {appointment.notes}
                            </div>
                        </div>
                    )}

                    <div className="form-group">
                        <label className="flex items-center gap-2">
                            <DollarSign size={14} className="text-secondary" /> Pago
                        </label>
                        <div className={`p-3 rounded-lg border flex items-center gap-2 ${appointment.isPaid ? 'bg-green-50 border-green-200 text-green-700' : 'bg-red-50 border-red-200 text-red-700'}`}>
                            {appointment.isPaid ? (
                                <>✅ Confirmado</>
                            ) : (
                                <>❌ Pendiente de cobro</>
                            )}
                        </div>
                    </div>

                    {canSendReminder && (
                        <div className="form-group">
                            <div className={`wa-reminder-bar ${reminderSent ? 'is-sent' : ''}`} style={{ marginBottom: 0 }}>
                                <div className="wa-reminder-left">
                                    <div className="wa-reminder-icon" aria-hidden="true">
                                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                                            <path d="M3 21l1.65-3.8a9 9 0 1 1 3.4 2.9L3 21" />
                                            <path d="M9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1a5 5 0 0 0 5 5h1a.5.5 0 0 0 0-1h-1a.5.5 0 0 0 0 1" />
                                        </svg>
                                    </div>
                                    <div className="wa-reminder-meta">
                                        <span className="wa-reminder-title">Recordatorio WhatsApp</span>
                                        <span className={`wa-status-pill ${reminderSent ? 'sent' : 'pending'}`}>
                                            <span className="wa-status-dot" />
                                            {reminderSent ? 'Enviado' : 'Pendiente'}
                                        </span>
                                        <span
                                            className="wa-tooltip-trigger"
                                            tabIndex={0}
                                            aria-label={reminderSent ? 'Recordatorio ya enviado para esta cita.' : 'Saldrá en el próximo repaso automático (10:00, 14:30 o 19:30) o puedes enviarlo ahora.'}
                                        >
                                            <Info size={14} />
                                            <span className="wa-tooltip-bubble">
                                                {reminderSent
                                                    ? 'Ya se envió el recordatorio por WhatsApp para esta cita.'
                                                    : 'Saldrá automáticamente en el próximo repaso (10:00, 14:30 o 19:30), o puedes enviarlo ahora mismo con un clic.'}
                                            </span>
                                        </span>
                                    </div>
                                </div>

                                <button
                                    type="button"
                                    className={`wa-send-btn ${reminderSent ? 'is-resend' : ''}`}
                                    onClick={handleSendReminder}
                                    disabled={isSendingReminder}
                                >
                                    {isSendingReminder ? (
                                        <>
                                            <span className="wa-spinner" />
                                            <span>Enviando...</span>
                                        </>
                                    ) : (
                                        <>
                                            <Send size={13} />
                                            <span>{reminderSent ? 'Reenviar' : 'Enviar ahora'}</span>
                                        </>
                                    )}
                                </button>
                            </div>
                            {reminderFeedback && (
                                <p
                                    style={{
                                        fontSize: '0.75rem',
                                        marginTop: '6px',
                                        marginBottom: 0,
                                        fontWeight: 600,
                                        color: reminderFeedback.type === 'success' ? '#15803d' : '#b91c1c'
                                    }}
                                >
                                    {reminderFeedback.text}
                                </p>
                            )}
                        </div>
                    )}
                </div>

                <div className="modal-footer">
                    <button className="btn-secondary w-full" onClick={onClose}>Cerrar</button>
                </div>
            </div>
        </div>
    );
};

export default AppointmentDetailModal;
