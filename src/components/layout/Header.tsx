import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { getIllustrativeAvatar } from '../../modules/therapists/utils';
import { Bell, LogOut, ChevronDown, Clock, LayoutDashboard, Calendar, Users, FileText, ShieldCheck, UserRound, PhoneCall, ClipboardList } from 'lucide-react';
import './Header.css';
import { useLocation, useNavigate } from 'react-router-dom';
import WorkforceWidget from '../../modules/workforce/WorkforceWidget';
import NotificationPanel from '../notifications/NotificationPanel';
import { getNotifications, getDismissedIds, dismissNotification } from '../../modules/notifications/service';
import type { Notification } from '../../modules/notifications/types';
import { useRealtimeNotifications } from '../../hooks/useRealtimeNotifications';

const Header: React.FC = () => {
    const { user, logout, isRole } = useAuth();
    const location = useLocation();
    const navigate = useNavigate();

    // Activate Real-time WhatsApp/System Notifications
    useRealtimeNotifications();

    const [isProfileOpen, setIsProfileOpen] = useState(false);
    const [isWorkforceOpen, setIsWorkforceOpen] = useState(false);

    // Notification State
    const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
    const [notifications, setNotifications] = useState<Notification[]>([]);
    const [unreadCount, setUnreadCount] = useState(0);

    const [showClockInReminder, setShowClockInReminder] = useState(false);
    const [showClockOutReminder, setShowClockOutReminder] = useState(false);

    // Fetch notifications
    useEffect(() => {
        if (user) {
            loadNotifications().catch(e => console.error("Error in loadNotifications effect:", e));
            if (user.role === 'THERAPIST') {
                checkClockInStatus().catch(e => console.error("Error in checkClockInStatus effect:", e));
            }
        }

        const handleWorkforceUpdate = () => {
            if (user?.role === 'THERAPIST') {
                checkClockInStatus();
            }
        };

        const handleNotificationRefresh = () => {
            loadNotifications();
        };

        // Periodic check for reminders (every 5 minutes)
        const reminderInterval = setInterval(() => {
            if (user?.role === 'THERAPIST') {
                checkClockInStatus();
            }
        }, 5 * 60 * 1000);

        window.addEventListener('workforce-update', handleWorkforceUpdate);
        window.addEventListener('notification-refresh', handleNotificationRefresh);
        return () => {
            clearInterval(reminderInterval);
            window.removeEventListener('workforce-update', handleWorkforceUpdate);
            window.removeEventListener('notification-refresh', handleNotificationRefresh);
        };
    }, [user, location.pathname]);

    const checkClockInStatus = async () => {
        if (!user || !user.therapistId) return;
        const { getLiveWorkStats, checkScheduleAdherence } = await import('../../modules/workforce/service');
        const [stats, adherence] = await Promise.all([
            getLiveWorkStats(user.therapistId),
            checkScheduleAdherence(user.therapistId)
        ]);

        // Entrada: offline pero en horario (o margen 10 min)
        if (stats.status === 'offline' && adherence.isAdherent) {
            setShowClockInReminder(true);
        } else {
            setShowClockInReminder(false);
        }

        // Salida: working pero fuera de horario (estricto)
        if (stats.status === 'working' && !adherence.isAdherent) {
            setShowClockOutReminder(true);
        } else {
            setShowClockOutReminder(false);
        }
    };

    const loadNotifications = async () => {
        try {
            if (!user) return;
            const role = user.role as 'ADMIN' | 'THERAPIST';

            const allNotifs = await getNotifications(role, user.therapistId || user.id);

            // Filtrar las que han sido descartadas hoy
            const dismissedIds = getDismissedIds();
            const filtered = allNotifs.filter(n => !dismissedIds.includes(n.id));

            setNotifications(filtered);
            setUnreadCount(filtered.filter(n => !n.read).length);
        } catch (error: any) {
            console.error("Error executing loadNotifications:", error.message || error);
        }
    };

    const handleDismiss = (id: string) => {
        // Detect if it's a persistent DB notification (they don't use these prefixes)
        const isDynamic = id.startsWith('cancel-') ||
            id.startsWith('unsigned-') ||
            id.startsWith('my-unsigned-') ||
            id.startsWith('missing-diary-');

        dismissNotification(id, !isDynamic);
        const updated = notifications.filter(n => n.id !== id);
        setNotifications(updated);
        setUnreadCount(updated.filter(n => !n.read).length);
    };

    const handleMarkAsRead = (id: string) => {
        const updated = notifications.map(n =>
            n.id === id ? { ...n, read: true } : n
        );
        setNotifications(updated);
        setUnreadCount(updated.filter(n => !n.read).length);
    };

    const getPageInfo = () => {
        const path = location.pathname;
        if (path === '/' || path.startsWith('/dashboard')) return { title: 'Dashboard', icon: <span className="header-icon text-secondary"><LayoutDashboard size={24} /></span> };
        if (path.startsWith('/admin-notes')) return { title: 'Notas y Tareas', icon: <span className="header-icon text-sky-700"><ClipboardList size={24} /></span> };
        if (path.startsWith('/calendar')) return { title: 'Agenda', icon: <span className="header-icon text-primary"><Calendar size={24} /></span> };
        if (path.startsWith('/patients')) return { title: 'Pacientes', icon: <span className="header-icon text-emerald-500"><Users size={24} /></span> };
        if (path.startsWith('/waiting-list')) return { title: 'Lista de Espera', icon: <span className="header-icon text-amber-500"><Clock size={24} /></span> };
        if (path.startsWith('/calls')) return { title: 'Llamadas Clara (IA)', icon: <span className="header-icon text-sky-600"><PhoneCall size={24} /></span> };
        if (path.startsWith('/therapists')) return { title: 'Terapeutas', icon: <span className="header-icon text-indigo-500"><UserRound size={24} /></span> };
        if (path.startsWith('/billing')) return { title: 'Facturación', icon: <span className="header-icon text-blue-500"><FileText size={24} /></span> };
        if (path.startsWith('/admin')) return { title: 'Configuración', icon: <span className="header-icon text-slate-500"><ShieldCheck size={24} /></span> };

        return { title: 'Proyecta CRM', icon: null };
    };

    const { title, icon } = getPageInfo();

    const handleLogout = async () => {
        try {
            await logout();
        } catch (error) {
            console.error("Logout failed in Header:", error);
        } finally {
            // Always navigate to login, even if logout threw an error
            navigate('/login', { replace: true });
        }
    };

    return (
        <header className="app-header-container">
            {showClockInReminder && (
                <div className="clock-in-reminder-banner">
                    <div className="flex items-center gap-2">
                        <Clock size={16} />
                        <span>No has fichado la entrada todavía. Recuerda registrar tu inicio de jornada.</span>
                    </div>
                    <div className="flex items-center gap-4">
                        <button
                            style={{
                                backgroundColor: '#854d0e',
                                color: '#fef3c7',
                                padding: '0.4rem 1.25rem',
                                borderRadius: '999px',
                                border: 'none',
                                fontWeight: '700',
                                fontSize: '0.875rem',
                                cursor: 'pointer',
                                boxShadow: '0 2px 5px rgba(133, 77, 14, 0.2)',
                                transition: 'all 0.2s ease',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.5rem'
                            }}
                            onMouseEnter={(e) => {
                                e.currentTarget.style.backgroundColor = '#713f12';
                                e.currentTarget.style.transform = 'translateY(-1px)';
                            }}
                            onMouseLeave={(e) => {
                                e.currentTarget.style.backgroundColor = '#854d0e';
                                e.currentTarget.style.transform = 'none';
                            }}
                            onClick={() => {
                                setIsWorkforceOpen(true);
                            }}>
                            Fichar Entrada
                        </button>
                    </div>
                </div>
            )}

            {showClockOutReminder && (
                <div className="clock-in-reminder-banner" style={{ background: 'linear-gradient(to right, #fef2f2, #fee2e2)', color: '#991b1b', borderBottomColor: '#fecaca' }}>
                    <div className="flex items-center gap-2">
                        <Clock size={16} />
                        <span>Tu jornada laboral ha terminado. No olvides fichar la salida.</span>
                    </div>
                    <div className="flex items-center gap-4">
                        <button
                            style={{
                                backgroundColor: '#991b1b',
                                color: '#ffffff',
                                padding: '0.4rem 1.25rem',
                                borderRadius: '999px',
                                border: 'none',
                                fontWeight: '700',
                                fontSize: '0.875rem',
                                cursor: 'pointer',
                                boxShadow: '0 2px 5px rgba(153, 27, 27, 0.2)',
                                transition: 'all 0.2s ease',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.5rem'
                            }}
                            onMouseEnter={(e) => {
                                e.currentTarget.style.backgroundColor = '#7f1d1d';
                                e.currentTarget.style.transform = 'translateY(-1px)';
                            }}
                            onMouseLeave={(e) => {
                                e.currentTarget.style.backgroundColor = '#991b1b';
                                e.currentTarget.style.transform = 'none';
                            }}
                            onClick={() => {
                                setIsWorkforceOpen(true);
                            }}>
                            Fichar Salida
                        </button>
                    </div>
                </div>
            )}
            <div className="app-header">
                <div className="header-left">
                    <div className="header-page-info">
                        {icon}
                        <h1 className="page-title">{title}</h1>
                    </div>
                </div>

                <div className="header-right">
                    {/* Workforce Compact Widget - Click to expand */}
                    <div className="header-action-item">
                        <button
                            className="btn-icon-text workforce-trigger"
                            onClick={() => setIsWorkforceOpen(!isWorkforceOpen)}
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.5rem',
                                padding: '0.5rem 1.25rem',
                                borderRadius: '999px',
                                border: '1px solid rgba(0, 0, 0, 0.1)',
                                backgroundColor: '#f8fafc',
                                color: '#2C3E50',
                                fontWeight: 600,
                                fontSize: '0.875rem',
                                cursor: 'pointer',
                                transition: 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
                                boxShadow: '0 2px 4px rgba(0, 0, 0, 0.04)',
                            }}
                            onMouseEnter={(e) => {
                                e.currentTarget.style.backgroundColor = '#1A5F7A';
                                e.currentTarget.style.color = '#ffffff';
                                e.currentTarget.style.borderColor = '#1A5F7A';
                                e.currentTarget.style.boxShadow = '0 4px 8px rgba(26, 95, 122, 0.15)';
                                e.currentTarget.style.transform = 'scale(1.02)';
                            }}
                            onMouseLeave={(e) => {
                                e.currentTarget.style.backgroundColor = '#f8fafc';
                                e.currentTarget.style.color = '#2C3E50';
                                e.currentTarget.style.borderColor = 'rgba(0, 0, 0, 0.1)';
                                e.currentTarget.style.boxShadow = '0 2px 4px rgba(0, 0, 0, 0.04)';
                                e.currentTarget.style.transform = 'none';
                            }}
                        >
                            <Clock size={18} />
                            <span>Fichar</span>
                        </button>
                        {isWorkforceOpen && (
                            <div className="workforce-popover">
                                <WorkforceWidget />
                            </div>
                        )}
                    </div>

                    {/* Notifications */}
                    <div className="header-action-item">
                        <button
                            className="btn-icon-round relative"
                            onClick={() => setIsNotificationsOpen(!isNotificationsOpen)}
                        >
                            <Bell size={20} />
                            {unreadCount > 0 && <span className="notification-badge">{unreadCount}</span>}
                        </button>
                        {isNotificationsOpen && (
                            <div style={{ position: 'absolute', top: '100%', right: 0, zIndex: 9999 }}>
                                <NotificationPanel
                                    notifications={notifications}
                                    onClose={() => setIsNotificationsOpen(false)}
                                    onMarkAsRead={handleMarkAsRead}
                                    onDismiss={handleDismiss}
                                />
                            </div>
                        )}
                    </div>

                    {/* Profile */}
                    <div className="header-profile-container">
                        <button
                            className="header-profile-btn"
                            onClick={() => setIsProfileOpen(!isProfileOpen)}
                        >
                            <div className="avatar small">
                                <img
                                    src={getIllustrativeAvatar({ fullName: user?.name, avatarUrl: user?.avatarUrl })}
                                    alt={user?.name}
                                    style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover' }}
                                />
                            </div>
                            <span className="profile-name">{user?.name}</span>
                            <ChevronDown size={14} className={`transition-transform ${isProfileOpen ? 'rotate-180' : ''}`} />
                        </button>

                        {isProfileOpen && (
                            <div className="profile-dropdown">
                                <div className="dropdown-header">
                                    <p className="font-bold">{user?.name}</p>
                                    <p className="text-xs text-gray-500">{user?.email}</p>
                                    <span className="text-xs" style={{ color: '#1A5F7A', fontWeight: 600 }}>
                                        {isRole('ADMIN') ? '🔑 Admin' : '🩺 Terapeuta'}
                                    </span>
                                </div>
                                <div className="dropdown-divider"></div>
                                {user?.identities && user.identities.length > 0 && (
                                    <button
                                        className="dropdown-item"
                                        onClick={() => {
                                            sessionStorage.removeItem('active_identity');
                                            window.location.reload(); // Simplest way to trigger the selector again
                                        }}
                                        style={{ color: '#1A5F7A' }}
                                    >
                                        <Users size={16} />
                                        <span>Cambiar Perfil</span>
                                    </button>
                                )}
                                <button className="dropdown-item text-red-600" onClick={handleLogout}>
                                    <LogOut size={16} />
                                    <span>Cerrar Sesión</span>
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </header>
    );
};

export default Header;
