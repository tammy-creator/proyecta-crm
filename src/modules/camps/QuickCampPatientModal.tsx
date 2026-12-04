import React, { useState, useEffect } from 'react';
import { X, UserPlus, Phone, Mail, Calendar as CalendarIcon, AlertCircle, User } from 'lucide-react';
import { type Patient } from '../patients/types';
import { createPatient } from '../patients/service';
import { useToast } from '../../hooks/useToast';

interface QuickCampPatientModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSuccess: (patient: Patient) => void;
    initialName?: string;
    referralSource?: string;
}

const QuickCampPatientModal: React.FC<QuickCampPatientModalProps> = ({
    isOpen,
    onClose,
    onSuccess,
    initialName = '',
    referralSource = 'Campus de Navidad',
}) => {
    const { showToast } = useToast();
    const [firstName, setFirstName] = useState('');
    const [lastName, setLastName] = useState('');
    const [birthDate, setBirthDate] = useState('');
    const [tutorFirstName, setTutorFirstName] = useState('');
    const [tutorLastName, setTutorLastName] = useState('');
    const [tutorDni, setTutorDni] = useState('');
    const [phone, setPhone] = useState('');
    const [email, setEmail] = useState('');
    const [allergies, setAllergies] = useState('');
    const [notes, setNotes] = useState('');
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        if (isOpen) {
            if (initialName.trim()) {
                const parts = initialName.trim().split(/\s+/);
                setFirstName(parts[0] || '');
                setLastName(parts.slice(1).join(' ') || '');
            } else {
                setFirstName('');
                setLastName('');
            }
            setBirthDate('');
            setTutorFirstName('');
            setTutorLastName('');
            setTutorDni('');
            setPhone('');
            setEmail('');
            setAllergies('');
            setNotes('');
        }
    }, [isOpen, initialName]);

    if (!isOpen) return null;

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!firstName.trim()) {
            showToast('El nombre del niño es obligatorio', 'error');
            return;
        }
        setLoading(true);
        try {
            const newPatient = await createPatient({
                firstName: firstName.trim(),
                lastName: lastName.trim(),
                birthDate,
                phone: phone.trim(),
                email: email.trim(),
                status: 'Activo',
                schooling: '',
                address: '',
                dni: '',
                allergies: allergies.trim(),
                referralSource: referralSource || 'Campus de Navidad',
                notes: notes.trim() || `Alta desde ${referralSource || 'Campus de Navidad'}`,
                consentLopd: false,
                consentMarketing: false,
                resenaClic: false,
                recibirRecordatoriosWhatsapp: false,
                whatsappRgpdEnviado: false,
                tutor1: {
                    firstName: tutorFirstName.trim(),
                    lastName: tutorLastName.trim(),
                    dni: tutorDni.trim(),
                    job: '',
                    phone: phone.trim(),
                    email: email.trim(),
                },
            });
            showToast('Ficha creada correctamente (estado Activo · Origen Campus)', 'success');
            onSuccess(newPatient);
            onClose();
        } catch (error: any) {
            console.error('Error creating camp patient:', error);
            showToast(`Error al crear la ficha: ${error?.message || 'Error de servidor'}`, 'error');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="camps-modal-overlay camps-modal-overlay--top" onClick={onClose}>
            <div className="camps-modal camps-modal--md" onClick={e => e.stopPropagation()}>
                <div className="camps-modal-header">
                    <div className="camps-modal-title-group">
                        <div className="camps-modal-icon">
                            <UserPlus size={20} />
                        </div>
                        <div>
                            <h3>Nueva ficha de niño (No paciente)</h3>
                            <p>Se guardará en Pacientes con estado Activo y origen "{referralSource}"</p>
                        </div>
                    </div>
                    <button type="button" className="camps-icon-btn" onClick={onClose} aria-label="Cerrar">
                        <X size={20} />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="camps-modal-body">
                    <div className="camps-form-section-title">Datos del niño/a</div>
                    <div className="camps-form-grid-2">
                        <div className="camps-field">
                            <label>Nombre *</label>
                            <input
                                required
                                type="text"
                                value={firstName}
                                onChange={e => setFirstName(e.target.value)}
                                placeholder="Ej: Lucía"
                                autoFocus
                            />
                        </div>
                        <div className="camps-field">
                            <label>Apellidos *</label>
                            <input
                                required
                                type="text"
                                value={lastName}
                                onChange={e => setLastName(e.target.value)}
                                placeholder="Ej: García López"
                            />
                        </div>
                    </div>

                    <div className="camps-form-grid-2">
                        <div className="camps-field">
                            <label>Fecha de nacimiento</label>
                            <div className="camps-input-with-icon">
                                <CalendarIcon size={15} />
                                <input
                                    type="date"
                                    value={birthDate}
                                    onChange={e => setBirthDate(e.target.value)}
                                />
                            </div>
                        </div>
                        <div className="camps-field">
                            <label>Alergias / intolerancias</label>
                            <div className="camps-input-with-icon">
                                <AlertCircle size={15} />
                                <input
                                    type="text"
                                    value={allergies}
                                    onChange={e => setAllergies(e.target.value)}
                                    placeholder="Ninguna, frutos secos, lactosa..."
                                />
                            </div>
                        </div>
                    </div>

                    <div className="camps-form-section-title" style={{ marginTop: '0.5rem' }}>
                        Datos del tutor / contacto
                    </div>
                    <div className="camps-form-grid-2">
                        <div className="camps-field">
                            <label>Nombre del tutor</label>
                            <div className="camps-input-with-icon">
                                <User size={15} />
                                <input
                                    type="text"
                                    value={tutorFirstName}
                                    onChange={e => setTutorFirstName(e.target.value)}
                                    placeholder="Ej: María"
                                />
                            </div>
                        </div>
                        <div className="camps-field">
                            <label>Apellidos del tutor</label>
                            <input
                                type="text"
                                value={tutorLastName}
                                onChange={e => setTutorLastName(e.target.value)}
                                placeholder="Ej: López Ruiz"
                            />
                        </div>
                    </div>

                    <div className="camps-form-grid-3">
                        <div className="camps-field">
                            <label>Teléfono *</label>
                            <div className="camps-input-with-icon">
                                <Phone size={15} />
                                <input
                                    required
                                    type="tel"
                                    value={phone}
                                    onChange={e => setPhone(e.target.value)}
                                    placeholder="600 000 000"
                                />
                            </div>
                        </div>
                        <div className="camps-field">
                            <label>Email</label>
                            <div className="camps-input-with-icon">
                                <Mail size={15} />
                                <input
                                    type="email"
                                    value={email}
                                    onChange={e => setEmail(e.target.value)}
                                    placeholder="correo@ejemplo.com"
                                />
                            </div>
                        </div>
                        <div className="camps-field">
                            <label>DNI tutor (facturas)</label>
                            <input
                                type="text"
                                value={tutorDni}
                                onChange={e => setTutorDni(e.target.value)}
                                placeholder="Opcional"
                            />
                        </div>
                    </div>

                    <div className="camps-field">
                        <label>Observaciones</label>
                        <textarea
                            rows={2}
                            value={notes}
                            onChange={e => setNotes(e.target.value)}
                            placeholder="Notas médicas, personas autorizadas para recoger..."
                        />
                    </div>

                    <div className="camps-modal-footer">
                        <button type="button" className="camps-btn camps-btn--secondary" onClick={onClose}>
                            Cancelar
                        </button>
                        <button
                            type="submit"
                            className="camps-btn camps-btn--primary"
                            disabled={loading || !firstName.trim() || !phone.trim()}
                        >
                            {loading ? 'Creando ficha...' : 'Crear ficha y seleccionar'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};

export default QuickCampPatientModal;
