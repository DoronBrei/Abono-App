import React from 'react';
import { Star } from 'lucide-react';

interface DestaqueStarProps {
  small?: boolean;
  className?: string;
}

export function DestaqueStar({ small = false, className = '' }: DestaqueStarProps) {
  return (
    <span
      title="Destaque do Mês"
      aria-label="Destaque do Mês"
      className={`inline-flex shrink-0 align-middle ml-1 -mt-0.5 ${className}`}
    >
      <Star
        className={`${
          small ? 'w-3 h-3' : 'w-3.5 h-3.5'
        } text-amber-500 fill-amber-400`}
        aria-hidden="true"
      />
    </span>
  );
}

interface ServidorRoleTagsProps {
  isAdm?: boolean;
  isChefia?: boolean;
  cargoChefia?: string | null;
  isDestaque?: boolean;
  destaqueExtras?: number;
  className?: string;
}

/**
 * Selos padronizados exibidos logo abaixo do QRA do servidor nas tabelas:
 * ADM (indigo), Chefia (verde institucional), Destaque do Mês (âmbar).
 */
export function ServidorRoleTags({
  isAdm = false,
  isChefia = false,
  cargoChefia,
  isDestaque = false,
  destaqueExtras,
  className = '',
}: ServidorRoleTagsProps) {
  if (!isAdm && !isChefia && !isDestaque) return null;

  return (
    <div className={`mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] font-medium ${className}`}>
      {isAdm && <span className="text-indigo-700">ADM</span>}
      {isChefia && <span className="text-ceara-700">{cargoChefia || 'Chefia'}</span>}
      {isDestaque && (
        <span className="text-amber-700">
          Destaque do Mês
          {typeof destaqueExtras === 'number' && destaqueExtras > 0
            ? ` (+${destaqueExtras})`
            : ''}
        </span>
      )}
    </div>
  );
}
