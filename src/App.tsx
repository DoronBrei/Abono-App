import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CalendarRange,
  ClipboardCheck,
  Database,
  FileBarChart2,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { InstitutionalHeader } from './components/InstitutionalHeader';
import { PWAInstallButton } from './components/PWAInstallButton';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { PainelGeralView } from './components/PainelGeralView';
import { CadastrosView } from './components/CadastrosView';
import { IntersticiosVagasView } from './components/IntersticiosVagasView';
import { DistribuicaoAjustesView } from './components/DistribuicaoAjustesView';
import { CalendarioAlocacaoView } from './components/CalendarioAlocacaoView';
import { PortalInscricaoView } from './components/PortalInscricaoView';
import { ListaInscritosView } from './components/ListaInscritosView';
import { PortalDestaqueView } from './components/PortalDestaqueView';
import { RelatoriosView } from './components/RelatoriosView';
import { ControleAcessoView } from './components/ControleAcessoView';
import type {
  AppSection,
  CriterioPrioridade,
  Equipe,
  Intersticio,
  PendenciaCadastro,
  Posto,
  Servidor,
  ServidorContato,
  Unidade,
} from './types';
import {
  fetchCriterios,
  fetchEquipes,
  fetchIntersticios,
  fetchPendenciasCadastro,
  fetchPostos,
  fetchServidores,
  fetchServidoresContato,
  fetchUnidades,
  subscribePendingCadastrosCount,
  subscribePendingIndicacoesDestaqueCount,
  syncMissingMatriculaLookups,
  syncMissingQraLookups,
} from './services/firestoreService';

function getInitialRouteFromUrl(): {
  inscricaoId: string | null;
  destaqueId: string | null;
  isPublicPortal: boolean;
} {
  const params = new URLSearchParams(window.location.search);
  const inscricaoId = params.get('inscricao');
  const destaqueId = params.get('destaque');
  const isPublicPortal = Boolean(inscricaoId) || params.get('portal') === '1';
  return { inscricaoId, destaqueId, isPublicPortal };
}

function AppWorkspace() {
  const {
    authReady,
    user,
    isAdmin,
    accessProfile,
    hasPermission,
    canManageAccess,
    signingIn,
    authError,
    signIn,
    signOut,
  } = useAuth();
  const initialRoute = getInitialRouteFromUrl();

  const [standaloneInscricaoId, setStandaloneInscricaoId] = useState<string | null>(
    initialRoute.inscricaoId
  );
  const [standaloneDestaqueId] = useState<string | null>(initialRoute.destaqueId);
  const [publicPortalMode, setPublicPortalMode] = useState<boolean>(
    initialRoute.isPublicPortal
  );
  const [section, setSection] = useState<AppSection>(
    initialRoute.inscricaoId ? 'inscricao' : 'painel'
  );
  const [selectedIntersticioId, setSelectedIntersticioId] = useState<string>(
    initialRoute.inscricaoId ?? ''
  );
  const [autoExpandIntersticio, setAutoExpandIntersticio] = useState<boolean>(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [portalResetKey, setPortalResetKey] = useState(0);

  // Admin catalog states
  const [unidades, setUnidades] = useState<Unidade[]>([]);
  const [equipes, setEquipes] = useState<Equipe[]>([]);
  const [postos, setPostos] = useState<Posto[]>([]);
  const [criterios, setCriterios] = useState<CriterioPrioridade[]>([]);
  const [servidores, setServidores] = useState<Servidor[]>([]);
  const [contatosMap, setContatosMap] = useState<Map<string, ServidorContato>>(new Map());
  const [pendencias, setPendencias] = useState<PendenciaCadastro[]>([]);
  const [livePendingCadastrosCount, setLivePendingCadastrosCount] = useState(0);
  const [pendingDestaqueCount, setPendingDestaqueCount] = useState(0);
  const [intersticios, setIntersticios] = useState<Intersticio[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(false);

  const loadAdminData = useCallback(async () => {
    if (!authReady || !user || !isAdmin) return;
    setLoadingCatalog(true);
    try {
      const [uList, eList, pList, cList, sList, cMap, pndList, iList] = await Promise.all([
        fetchUnidades(true),
        fetchEquipes(true),
        fetchPostos(true),
        fetchCriterios(true),
        fetchServidores(),
        fetchServidoresContato(),
        fetchPendenciasCadastro(true, user.uid),
        fetchIntersticios(true),
      ]);
      setUnidades(uList);
      setEquipes(eList);
      setPostos(pList);
      setCriterios(cList);
      setServidores(sList);
      setContatosMap(cMap);
      setPendencias(pndList);
      setIntersticios(iList);
      void syncMissingMatriculaLookups(sList, cMap);
      void syncMissingQraLookups(sList);
      setSelectedIntersticioId((prev) =>
        prev && iList.some((i) => i.id === prev) ? prev : iList[0]?.id ?? ''
      );
    } finally {
      setLoadingCatalog(false);
    }
  }, [authReady, user?.uid, isAdmin]);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  useEffect(() => {
    if (!authReady || !user || !isAdmin) {
      setLivePendingCadastrosCount(0);
      setPendingDestaqueCount(0);
      return;
    }
    const unsubCad = subscribePendingCadastrosCount((count) => {
      setLivePendingCadastrosCount(count);
    });
    const unsubDst = subscribePendingIndicacoesDestaqueCount((count) => {
      setPendingDestaqueCount(count);
    });
    return () => {
      unsubCad();
      unsubDst();
    };
  }, [authReady, user?.uid, isAdmin]);

  // Se o usuário autorizado não possuir permissão para a seção atual, direciona à primeira permitida
  useEffect(() => {
    if (!authReady || !user || !isAdmin || !accessProfile) return;
    if (section === 'controle_acesso' && !canManageAccess) {
      const firstAllowed = accessProfile.permissoes.find((p) => p !== 'controle_acesso') ?? 'painel';
      setSection(firstAllowed);
      return;
    }
    const allowed =
      section === 'lista_inscritos'
        ? hasPermission('inscricao') || hasPermission('intersticios')
        : hasPermission(section);
    if (!allowed) {
      const firstAllowed = accessProfile.permissoes[0];
      if (firstAllowed) {
        setSection(firstAllowed);
      }
    }
  }, [authReady, user, isAdmin, accessProfile, section, canManageAccess]);

  const handleEnterPublicPortal = () => {
    const url = new URL(window.location.href);
    url.searchParams.set('portal', '1');
    window.history.replaceState(null, '', url.toString());
    setPublicPortalMode(true);
  };

  // Se usuário não é admin (candidato acessando link ou usuário comum), renderiza Portal de Inscrição diretamente
  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-sm text-slate-600">Inicializando Gestor de Abonos - UP Sobreira...</div>
      </div>
    );
  }

  if (standaloneDestaqueId) {
    return (
      <div className="min-h-screen bg-slate-50">
        <div className="max-w-3xl mx-auto px-4 pt-6">
          <InstitutionalHeader subtitle="Indicação — Destaque do Mês" />
        </div>
        <PortalDestaqueView intersticioId={standaloneDestaqueId} />
      </div>
    );
  }

  if (standaloneInscricaoId || (!user && publicPortalMode)) {
    return (
      <div className="min-h-screen bg-slate-50">
        <div className="max-w-4xl mx-auto px-4 pt-6">
          <InstitutionalHeader
            subtitle="Formulário de Inscrição em Vagas Extras"
            rightSlot={
              user ? (
                <>
                  <span className="text-xs text-slate-600 truncate max-w-[240px]">
                    {user.email}
                  </span>
                  <button
                    type="button"
                    onClick={signOut}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sair
                  </button>
                </>
              ) : undefined
            }
          />
        </div>
        <PortalInscricaoView initialIntersticioId={standaloneInscricaoId} />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 sm:p-6">
        <div className="max-w-2xl w-full space-y-5">
          <InstitutionalHeader subtitle="Portal de Acesso" />

          <div className="max-w-md mx-auto w-full bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">
              Gestor de Abonos - UP Sobreira
            </h1>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              Sistema institucional para controle, inscrição, distribuição igualitária e acompanhamento de vagas de serviço extra.
            </p>

            {authError && (
              <div className="mt-4 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                {authError}
              </div>
            )}

            <div className="mt-6 space-y-3">
              <button
                type="button"
                onClick={handleEnterPublicPortal}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800 transition-colors"
              >
                <ClipboardCheck className="w-4 h-4" />
                Acessar Formulário de Inscrição (Sem Login)
              </button>

              <div className="pt-3 border-t border-slate-200 space-y-2.5">
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={signIn}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium border border-slate-300 bg-white text-slate-700 rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-50"
                >
                  <LogIn className="w-4 h-4" />
                  {signingIn ? 'Autenticando...' : 'Acesso do Gestor (Conta Google)'}
                </button>

                <PWAInstallButton />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="min-h-screen bg-slate-50">
        <div className="max-w-4xl mx-auto px-4 pt-6">
          <InstitutionalHeader
            subtitle="Formulário de Inscrição em Vagas Extras"
            rightSlot={
              <>
                <span className="text-xs text-slate-600 truncate max-w-[240px]">
                  {user.email}
                </span>
                <button
                  type="button"
                  onClick={signOut}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sair
                </button>
              </>
            }
          />
        </div>
        <PortalInscricaoView initialIntersticioId={selectedIntersticioId} />
      </div>
    );
  }

  const pendingCadastrosCount =
    Math.max(
      pendencias.filter((p) => p.status === 'pendente').length,
      livePendingCadastrosCount
    ) + pendingDestaqueCount;

  type NavGroup = {
    label?: string;
    items: { id: AppSection; label: string; icon: React.ComponentType<{ className?: string }> }[];
  };

  const baseNavGroups: NavGroup[] = [
    {
      items: [{ id: 'painel', label: 'Painel Geral', icon: LayoutDashboard }],
    },
    {
      label: 'Gestão de interstícios',
      items: [
        { id: 'intersticios', label: 'Interstícios e Vagas', icon: CalendarRange },
        { id: 'distribuicao', label: 'Distribuição e Ajustes', icon: SlidersHorizontal },
        { id: 'calendario', label: 'Calendário de Alocação', icon: CalendarDays },
      ],
    },
    {
      label: 'Inscrições',
      items: [
        { id: 'inscricao', label: 'Formulário de Inscrição', icon: ClipboardCheck },
        { id: 'lista_inscritos', label: 'Lista de Inscritos', icon: Users },
      ],
    },
    {
      label: 'Cadastros',
      items: [{ id: 'cadastros', label: 'Cadastros', icon: Database }],
    },
    {
      label: 'Relatórios',
      items: [{ id: 'relatorios', label: 'Relatórios', icon: FileBarChart2 }],
    },
    {
      label: 'Administrativo',
      items: [{ id: 'controle_acesso', label: 'Controle de Acesso', icon: ShieldCheck }],
    },
  ];

  const navGroups: NavGroup[] = baseNavGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) =>
        item.id === 'controle_acesso'
          ? canManageAccess
          : item.id === 'lista_inscritos'
          ? hasPermission('inscricao') || hasPermission('intersticios')
          : hasPermission(item.id)
      ),
    }))
    .filter((group) => group.items.length > 0);

  const actorLabel =
    accessProfile?.servidorQra && accessProfile.servidorMatricula
      ? `${accessProfile.servidorQra} - ${accessProfile.servidorMatricula}`
      : accessProfile?.servidorNome || user.displayName || 'Gestor';

  const handleNavigate = (nextSection: AppSection, intId?: string) => {
    if (intId) {
      setSelectedIntersticioId(intId);
      setAutoExpandIntersticio(nextSection === 'intersticios');
    } else {
      setAutoExpandIntersticio(false);
    }
    setSection(nextSection);
    setMobileMenuOpen(false);
  };

  const handleOpenPortalLink = (intId: string) => {
    setSelectedIntersticioId(intId);
    setAutoExpandIntersticio(false);
    setSection('inscricao');
    setMobileMenuOpen(false);
  };

  if (section === 'calendario') {
    return (
      <CalendarioAlocacaoView
        intersticios={intersticios}
        servidores={servidores}
        equipes={equipes}
        criterios={criterios}
        selectedIntersticioId={selectedIntersticioId}
        onSelectIntersticio={setSelectedIntersticioId}
        onBack={() => handleNavigate('distribuicao', selectedIntersticioId || undefined)}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Sidebar Desktop fixa durante rolagem (verde institucional) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto bg-ceara-800 text-white border-r border-ceara-900 no-print">
        <div className="px-4 py-4 border-b border-ceara-700/80 bg-ceara-800 text-white shrink-0 flex items-center gap-3">
          <img
            src="/favicon.ico"
            alt="Ícone do Gestor de Abonos - UP Sobreira"
            className="w-10 h-10 object-cover rounded-lg border border-ceara-600/70 shrink-0"
          />
          <div className="min-w-0">
            <div className="text-[11px] font-medium uppercase tracking-wider text-ceara-100 truncate">
              UP Sobreira · SAP-CE
            </div>
            <div className="mt-0.5 text-base font-display font-bold tracking-tight leading-snug truncate">
              Gestor de Abonos
            </div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-5 overflow-y-auto">
          {navGroups.map((group, gIdx) => (
            <div key={group.label ?? `root-${gIdx}`} className="space-y-1">
              {group.label && (
                <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-widest text-ceara-200/80">
                  {group.label}
                </div>
              )}
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                const showPendingAlert = item.id === 'cadastros' && pendingCadastrosCount > 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavigate(item.id)}
                    title={
                      showPendingAlert
                        ? `${pendingCadastrosCount} pendência(s) aguardando aprovação (cadastros / Destaque do Mês)`
                        : undefined
                    }
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-white text-ceara-900 shadow-xs'
                        : 'text-ceara-50/90 hover:bg-ceara-700/80 hover:text-white'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${active ? 'text-ceara-700' : 'text-ceara-200/90'}`}
                    />
                    <span className="truncate">{item.label}</span>
                    {showPendingAlert && (
                      <span
                        className={`ml-auto inline-flex items-center gap-1 font-mono tabular-nums text-xs font-bold shrink-0 ${
                          active ? 'text-amber-700' : 'text-amber-300'
                        }`}
                        aria-label={`${pendingCadastrosCount} pendências de cadastro`}
                      >
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        {pendingCadastrosCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="p-4 border-t border-ceara-700/80 space-y-2.5 shrink-0 bg-ceara-900/35">
          <div className="text-xs">
            <div className="font-semibold text-white truncate">{actorLabel}</div>
            <div className="text-ceara-200/85 truncate">{user.email}</div>
          </div>
          <div className="[&_button]:border-ceara-600/80 [&_button]:bg-ceara-700/70 [&_button]:text-white [&_button:hover]:bg-ceara-600/80">
            <PWAInstallButton />
          </div>
          <button
            type="button"
            onClick={signOut}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium border border-ceara-600/80 bg-ceara-800 text-ceara-50 rounded-lg hover:bg-ceara-700 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Encerrar Sessão
          </button>
        </div>
      </aside>

      {/* Mobile Top Bar */}
      <header className="lg:hidden bg-ceara-800 text-white border-b border-ceara-900 px-4 py-3 flex items-center justify-between gap-3 sticky top-0 z-40 no-print">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/favicon.ico"
            alt="Ícone do Gestor de Abonos - UP Sobreira"
            className="w-8 h-8 object-cover rounded-md border border-ceara-600/60 shrink-0"
          />
          <span className="text-base font-display font-bold tracking-tight truncate">
            Gestor de Abonos - UP Sobreira
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          className="p-2 text-white rounded-lg hover:bg-ceara-700 shrink-0"
          aria-label="Abrir menu"
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </header>

      {/* Mobile Drawer (verde institucional) */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50 bg-slate-900/50 no-print">
          <div className="bg-ceara-800 text-white w-72 h-full p-4 flex flex-col justify-between border-r border-ceara-900 overflow-y-auto">
            <div>
              <div className="flex items-center justify-between gap-2 pb-4 border-b border-ceara-700/80">
                <div className="flex items-center gap-2.5 min-w-0">
                  <img
                    src="/favicon.ico"
                    alt="Ícone do Gestor de Abonos - UP Sobreira"
                    className="w-8 h-8 object-cover rounded-md border border-ceara-600/70 shrink-0"
                  />
                  <span className="text-sm font-display font-bold text-white truncate">
                    Gestor de Abonos
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1.5 text-ceara-100 hover:text-white shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="mt-4 space-y-4">
                {navGroups.map((group, gIdx) => (
                  <div key={group.label ?? `mroot-${gIdx}`} className="space-y-1">
                    {group.label && (
                      <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-widest text-ceara-200/80">
                        {group.label}
                      </div>
                    )}
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const active = section === item.id;
                      const showPendingAlert = item.id === 'cadastros' && pendingCadastrosCount > 0;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleNavigate(item.id)}
                          className={`w-full min-h-[44px] flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg ${
                            active
                              ? 'bg-white text-ceara-900 shadow-xs'
                              : 'text-ceara-50/90 hover:bg-ceara-700/80 hover:text-white'
                          }`}
                        >
                          <Icon
                            className={`w-4 h-4 shrink-0 ${active ? 'text-ceara-700' : 'text-ceara-200/90'}`}
                          />
                          <span className="truncate">{item.label}</span>
                          {showPendingAlert && (
                            <span
                              className={`ml-auto inline-flex items-center gap-1 font-mono tabular-nums text-xs font-bold shrink-0 ${
                                active ? 'text-amber-700' : 'text-amber-300'
                              }`}
                              aria-label={`${pendingCadastrosCount} pendências de cadastro`}
                            >
                              <AlertTriangle className="w-4 h-4 shrink-0" />
                              {pendingCadastrosCount}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </nav>
            </div>
            <div className="pt-4 mt-4 border-t border-ceara-700/80 space-y-2">
              <div className="text-xs font-semibold text-white truncate">{actorLabel}</div>
              <div className="text-xs text-ceara-200/85 truncate">{user.email}</div>
              <div className="[&_button]:border-ceara-600/80 [&_button]:bg-ceara-700/70 [&_button]:text-white">
                <PWAInstallButton />
              </div>
              <button
                type="button"
                onClick={signOut}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium border border-ceara-600/80 bg-ceara-800 text-ceara-50 rounded-lg hover:bg-ceara-700"
              >
                <LogOut className="w-4 h-4" />
                Sair
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Viewport */}
      <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8">
        <div className="max-w-7xl mx-auto">
          {section !== 'relatorios' && (
            <InstitutionalHeader compact className="mb-6 no-print" />
          )}

          {loadingCatalog && unidades.length === 0 && intersticios.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              Carregando dados operacionais...
            </div>
          ) : (
            <>
              {section === 'painel' && (
                <PainelGeralView
                  servidores={servidores}
                  unidades={unidades}
                  postos={postos}
                  criterios={criterios}
                  intersticios={intersticios}
                  pendencias={pendencias}
                  onNavigate={handleNavigate}
                  onOpenPortal={handleOpenPortalLink}
                />
              )}
              {section === 'cadastros' && (
                <CadastrosView
                  unidades={unidades}
                  equipes={equipes}
                  postos={postos}
                  criterios={criterios}
                  servidores={servidores}
                  contatosMap={contatosMap}
                  pendencias={pendencias}
                  intersticios={intersticios}
                  selectedIntersticioId={selectedIntersticioId}
                  onSelectIntersticio={setSelectedIntersticioId}
                  pendingDestaqueCount={pendingDestaqueCount}
                  onReload={loadAdminData}
                />
              )}
              {section === 'intersticios' && (
                <IntersticiosVagasView
                  intersticios={intersticios}
                  postos={postos}
                  selectedIntersticioId={selectedIntersticioId}
                  autoExpand={autoExpandIntersticio}
                  onSelectIntersticio={setSelectedIntersticioId}
                  onOpenPortalInscricao={handleOpenPortalLink}
                  onGoToDistribuicao={(id) => handleNavigate('distribuicao', id)}
                  onOpenListaInscritos={(id) => handleNavigate('lista_inscritos', id)}
                  onReloadIntersticios={loadAdminData}
                />
              )}
              {section === 'distribuicao' && (
                <DistribuicaoAjustesView
                  intersticios={intersticios}
                  servidores={servidores}
                  equipes={equipes}
                  postos={postos}
                  criterios={criterios}
                  selectedIntersticioId={selectedIntersticioId}
                  onSelectIntersticio={setSelectedIntersticioId}
                  onReloadIntersticios={loadAdminData}
                  onOpenCalendario={(id) => handleNavigate('calendario', id)}
                />
              )}
              {section === 'inscricao' && (
                <PortalInscricaoView
                  key={portalResetKey}
                  initialIntersticioId={selectedIntersticioId}
                  servidores={servidores}
                  isAdminPortalView
                  onSelectIntersticio={setSelectedIntersticioId}
                  onResetPortal={() => {
                    window.scrollTo({ top: 0, behavior: 'auto' });
                    setPortalResetKey((k) => k + 1);
                  }}
                />
              )}
              {section === 'lista_inscritos' && (
                <ListaInscritosView
                  intersticios={intersticios}
                  servidores={servidores}
                  equipes={equipes}
                  selectedIntersticioId={selectedIntersticioId}
                  onSelectIntersticio={setSelectedIntersticioId}
                  onOpenPortalInscricao={handleOpenPortalLink}
                />
              )}
              {section === 'relatorios' && (
                <RelatoriosView
                  intersticios={intersticios}
                  servidores={servidores}
                  unidades={unidades}
                  equipes={equipes}
                  postos={postos}
                  selectedIntersticioId={selectedIntersticioId}
                  onSelectIntersticio={setSelectedIntersticioId}
                />
              )}
              {section === 'controle_acesso' && (
                <ControleAcessoView
                  servidores={servidores}
                  equipes={equipes}
                  selectedIntersticioId={selectedIntersticioId}
                  contatosMap={contatosMap}
                />
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <AppWorkspace />
      </AuthProvider>
    </ErrorBoundary>
  );
}
