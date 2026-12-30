import React, { useState } from 'react';
import { Download, MonitorDown, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  className = '',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const ok = await install();
      if (!ok) {
        setShowGuideModal(true);
      }
      return;
    }
    setShowGuideModal(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        className={`inline-flex items-center justify-center gap-2 rounded-lg border border-ceara-200 bg-ceara-50 text-ceara-800 hover:bg-ceara-100 transition-colors font-medium whitespace-nowrap ${
          compact ? 'px-3 py-1.5 text-xs' : 'w-full min-h-[40px] px-3 py-2 text-xs'
        } ${className}`}
      >
        {isInstallable ? (
          <Download className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <MonitorDown className="w-3.5 h-3.5 shrink-0" />
        )}
        <span>{isInstallable ? 'Instalar Aplicativo (Desktop)' : 'Instalar no Desktop / Tela Inicial'}</span>
      </button>

      {showGuideModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white border border-slate-200 p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-base font-semibold text-slate-900">
                {isIOS ? 'Instalar no iPhone / iPad' : 'Instalar Gestor de Abonos no Desktop'}
              </h3>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2 text-sm text-slate-600 list-decimal pl-5">
                <li>
                  Toque no botão <strong>Compartilhar</strong> na barra do Safari.
                </li>
                <li>
                  Role as opções e toque em <strong>Adicionar à Tela de Início</strong>.
                </li>
                <li>
                  Confirme em <strong>Adicionar</strong> para gerar o ícone do aplicativo.
                </li>
              </ol>
            ) : (
              <div className="space-y-3 text-sm text-slate-600">
                <p>
                  Para criar o ícone do aplicativo na Área de Trabalho e abrir em janela dedicada:
                </p>
                <ol className="space-y-2 list-decimal pl-5">
                  <li>
                    Abra o endereço publicado diretamente em uma aba do <strong>Google Chrome</strong> ou <strong>Microsoft Edge</strong>.
                  </li>
                  <li>
                    Clique no ícone de <strong>Instalar</strong> na barra de endereços (lado direito) ou abra o menu <strong>⋮ → Salvar e compartilhar → Instalar Gestor de Abonos - UP Sobreira</strong>.
                  </li>
                  <li>
                    Confirme em <strong>Instalar</strong> para fixar o atalho no Desktop / Menu Iniciar.
                  </li>
                </ol>
              </div>
            )}

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="px-4 py-2 text-xs font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800"
              >
                Entendi
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
