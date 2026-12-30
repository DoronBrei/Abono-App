import React, { useState } from 'react';

interface InstitutionalHeaderProps {
  subtitle?: string;
  details?: string;
  compact?: boolean;
  className?: string;
  rightSlot?: React.ReactNode;
}

export function InstitutionalHeader({
  subtitle,
  details,
  compact = false,
  className = '',
  rightSlot,
}: InstitutionalHeaderProps) {
  const [brasaoErro, setBrasaoErro] = useState(false);
  const [logoErro, setLogoErro] = useState(false);

  return (
    <header
      className={`bg-white border border-slate-200 border-b-2 border-b-ceara-700 rounded-xl ${
        compact ? 'px-4 py-3 sm:px-5 sm:py-3.5' : 'px-4 py-4 sm:px-6 sm:py-5'
      } ${className}`}
    >
      <div className="flex items-center justify-between gap-3 sm:gap-5">
        <div
          className={`shrink-0 flex items-center justify-center ${
            compact ? 'w-11 h-14 sm:w-12 sm:h-16' : 'w-14 h-16 sm:w-16 sm:h-20'
          }`}
        >
          {!brasaoErro ? (
            <img
              src="/assets/aistudio/brasao_estado_ceara_f9623969.png"
              alt="Brasão do Estado do Ceará"
              referrerPolicy="no-referrer"
              onError={() => setBrasaoErro(true)}
              className="w-full h-full object-contain"
            />
          ) : (
            <div className="w-full h-full rounded border border-ceara-200 bg-ceara-50 flex items-center justify-center text-[10px] font-semibold text-ceara-800 text-center px-1">
              CE
            </div>
          )}
        </div>

        <div className="flex-1 min-w-0 text-center space-y-0.5">
          <div className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-ceara-800">
            Governo do Estado do Ceará
          </div>
          <div className="text-xs sm:text-sm font-medium text-slate-800 leading-snug">
            Secretaria da Administração Penitenciária e Ressocialização
          </div>
          <div className="text-xs sm:text-sm font-semibold text-slate-900 leading-snug">
            Unidade Prisional Professor José Sobreira de Amorim
          </div>
          <div className="pt-1 flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5">
            <span
              className={`font-display font-bold tracking-tight text-ceara-700 ${
                compact ? 'text-sm sm:text-base' : 'text-base sm:text-lg'
              }`}
            >
              Gestor de Abonos - UP Sobreira
            </span>
            {subtitle && (
              <>
                <span className="text-slate-300" aria-hidden="true">
                  ·
                </span>
                <span className="text-xs sm:text-sm font-medium text-slate-600">{subtitle}</span>
              </>
            )}
          </div>
          {details && (
            <p className="text-xs text-slate-500 font-mono tabular-nums pt-0.5">{details}</p>
          )}
        </div>

        <div
          className={`shrink-0 flex items-center justify-center ${
            compact ? 'w-11 h-14 sm:w-12 sm:h-16' : 'w-14 h-16 sm:w-16 sm:h-20'
          }`}
        >
          {!logoErro ? (
            <img
              src="/assets/aistudio/logoPP_19978bd6.png"
              alt="Logo da Polícia Penal do Ceará"
              referrerPolicy="no-referrer"
              onError={() => setLogoErro(true)}
              className="w-full h-full object-contain"
            />
          ) : (
            <div className="w-full h-full rounded border border-ceara-200 bg-ceara-50 flex items-center justify-center text-[10px] font-semibold text-ceara-800 text-center px-1">
              PP-CE
            </div>
          )}
        </div>
      </div>

      {rightSlot && (
        <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-end gap-3">
          {rightSlot}
        </div>
      )}
    </header>
  );
}
