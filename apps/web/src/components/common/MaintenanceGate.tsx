import React, { useEffect, useState } from 'react';
import { useLocation, Link } from 'react-router-dom';
import { Wrench, Shield } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/i18n';
import {
  loadPlatformConfig,
  syncPlatformConfigFromBackend,
  type PlatformConfig,
} from '@/services/platformConfig';

/**
 * Displays a full-screen Maintenance Mode notice for Customers and Shop Owners
 * when enabled by Admin, while always allowing Admin access to /admin.
 */
export const MaintenanceGate: React.FC = () => {
  const location = useLocation();
  const { userRole } = useAuth();
  const { t, locale } = useI18n();
  const [config, setConfig] = useState<PlatformConfig>(() => loadPlatformConfig());

  useEffect(() => {
    let active = true;
    syncPlatformConfigFromBackend(false).then((synced) => {
      if (active && synced?.config) {
        setConfig(synced.config);
      }
    });
    const onConfigChange = () => setConfig(loadPlatformConfig());
    window.addEventListener('fv3d:platform-config-updated', onConfigChange);
    return () => {
      active = false;
      window.removeEventListener('fv3d:platform-config-updated', onConfigChange);
    };
  }, []);

  if (!config.maintenanceMode) return null;
  if (location.pathname.startsWith('/admin') || userRole === 'admin') return null;

  const message =
    locale === 'en'
      ? config.maintenanceMessageEn || t('adminSettings.defaultMaintenanceMsg')
      : config.maintenanceMessageVi || t('adminSettings.defaultMaintenanceMsg');

  return (
    <div className="fixed inset-0 z-[9990] bg-[#0B0F17]/95 backdrop-blur-md flex items-center justify-center p-6">
      <div className="max-w-lg w-full rounded-3xl bg-white border border-slate-200 p-8 text-center shadow-2xl space-y-5">
        <div className="w-16 h-16 mx-auto rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
          <Wrench size={30} />
        </div>
        <div className="space-y-2">
          <span className="inline-block text-[11px] font-mono uppercase tracking-widest font-bold px-3 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
            {t('adminSettings.maintenanceOverlayBadge')}
          </span>
          <h1 className="text-2xl font-extrabold text-[#14161A]">
            {t('adminSettings.maintenanceOverlayTitle')}
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">{message}</p>
        </div>
        <div className="pt-2 border-t border-slate-100 flex items-center justify-center">
          <Link
            to="/admin"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-blue-600 transition"
          >
            <Shield size={13} />
            <span>{t('adminSettings.maintenanceAdminLink')}</span>
          </Link>
        </div>
      </div>
    </div>
  );
};
