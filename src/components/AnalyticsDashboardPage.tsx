import {ChartAnnouncement,markChartAnnouncementSeen} from './ChartAnnouncement';
import {formatScreenshotSizeKb} from '../services/chartScreenshot';
import {applyPageSeo} from '../services/seo';
import { WorkspaceTour } from './WorkspaceTour';
import { PerformanceOverview } from './PerformanceOverview';
import { AnalystCoachPopup, AnalystReportSection } from './AnalystReportCard';
import { generateAnalystReport } from '../services/analystReport';
import { DashboardOverview } from './DashboardOverview';
import { PropEvaluationCalculator } from './PropEvaluationCalculator';
import { StrategyNotes } from './StrategyNotes';
import { MotivationPreference } from './MotivationWelcome';
import React, { useEffect, useMemo, useState, useRef } from 'react';
import {
  AccountCurrency,
  BacktestPosition,
  CustomRuleProfile,
  InstrumentSymbol,
  StrategyRecord,
  ThemeMode,
  TradeJournalEntry,
  TradingSession,
} from '../types/trading';
import { INSTRUMENTS } from '../services/goldDataService';
import {
  computeLiveSessionMetrics,
  convertBetweenAccountCurrencies,
  CURRENCY_SYMBOLS,
  formatMoney,
  formatTimestampInTimezone,
  getEffectiveInstrumentSpec,
  getTradeContextCandles,
} from '../services/simulationEngine';
import {
  AnalyticsFilterState,
  computeAnalyticsReport,
  createFreshReplacementSessionForUser,
  exportFilteredTradesToCsv,
  formatDurationCompact,
  isSessionOwnedByUser,
  triggerCsvDownload,
} from '../services/storageAndAnalytics';
import {
  filterAndSortClosedTradeLedger,
  TRADE_LEDGER_SORT_OPTIONS,
  TradeLedgerOutcomeFilter,
  TradeLedgerSideFilter,
  TradeLedgerSortOption,
} from '../services/tradeLedgerSortFilter';
import { ChartFlowUser } from './LoginPage';
import { QuickStartGuide } from './QuickStartGuide';
import { DrawdownChart, EquityCurveChart, GradientBar } from './analytics/charts';
import { TradeSimulator } from './analytics/TradeSimulator';
import { PnlCalendar } from './analytics/PnlCalendar';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart2,
  BookOpen,
  Calculator,
  NotebookPen,
  ChevronRight,
  Compass,
  Download,
  Eye,
  Filter,
  FolderKanban,
  Info,
  Megaphone,
  LayoutDashboard,
  LogOut,
  Moon,
  Play,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Sun,
  Trophy,
  X,
  Zap,
  Trash2,
  Menu,
  CheckCircle2,
  Mail,
  Handshake,
} from 'lucide-react';
import { ContactPage } from './ContactPage';
import { PartnerPage } from './PartnerPage';
import { TradersInsightPage } from './TradersInsightPage';
import type { ContactInquiryCategory } from '../services/platformAccounts';

export type HubSidebarSection =
  | 'dashboard'
  | 'sessions'
  | 'analytics'
  | 'calculator'
  | 'strategies'
  | 'notes'
  | 'guide'
  | 'traders_insight'
  | 'partner'
  | 'contact'
  | 'settings';

interface AnalyticsDashboardPageProps {
  activeSession: TradingSession;
  sessions: TradingSession[];
  onSelectSessionAndResume: (sessionId: string) => void;
  onSelectSessionForAnalytics: (sessionId: string) => void;
  onDeleteSession?: (sessionId: string) => void;
  onUpdateSessionSettings?: (
    sessionId: string,
    updates: {
      name?: string;
      strategy?: string;
      description?: string;
      accountCurrency?: AccountCurrency;
    }
  ) => void;
  onStartNewChallengeAttempt?: (
    sessionId: string,
    targetPhase?: 'PHASE_1' | 'PHASE_2'
  ) => void;
  isSessionSetupOpen?: boolean;
  onCloseSessionSetup?: ()=>void;
  onOpenCreateSessionModal: (
    mode?: 'BACKTESTING' | 'PROP_FIRM',
    tourWizardStep?: 1 | 2 | 3
  ) => void;
  welcomeBlocking?: boolean;
  onWorkspaceTourOpenChange?: (open: boolean) => void;
  onSaveJournalEntry?: (
    sessionId: string,
    tradeId: string,
    entry: TradeJournalEntry
  ) => void;
  strategies?: StrategyRecord[];
  onSaveStrategies?: (strategies: StrategyRecord[]) => void;
  customRuleProfiles?: CustomRuleProfile[];
  currentUser?: ChartFlowUser | null;
  onDeleteUser?: (email: string) => void;
  onLogout?: () => void;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
  initialSection?: HubSidebarSection;
  onSectionChange?: (section: HubSidebarSection) => void;
  onReturnToChart: () => void;
  onOpenLanding?: () => void;
  onOpenTradersInsight?: () => void;
  onOpenContact?: () => void;
  onOpenPartners?: () => void;
  onAdvertise?: (spotId: import('../services/adPlacements').AdSpotId) => void;
}

export const AnalyticsDashboardPage: React.FC<AnalyticsDashboardPageProps> = ({
  activeSession: rawActiveSession,
  sessions: rawSessions,
  onSelectSessionAndResume,
  onSelectSessionForAnalytics,
  onDeleteSession,
  onUpdateSessionSettings,
  onStartNewChallengeAttempt,
  onOpenCreateSessionModal,
  isSessionSetupOpen=false,
  onCloseSessionSetup=()=>{},
  welcomeBlocking = false,
  onWorkspaceTourOpenChange,
  strategies = [],
  onSaveStrategies,
  currentUser,
  onDeleteUser,
  onLogout,
  theme = 'dark',
  onToggleTheme,
  initialSection = 'dashboard',
  onSectionChange,
  onReturnToChart,
  onOpenLanding,
  onOpenTradersInsight,
  onOpenContact,
  onOpenPartners,
  onAdvertise,
}) => {
  const announcementUser=currentUser?.email||'guest';
  const sessions = useMemo(
    () =>
      (rawSessions || []).filter((s) =>
        isSessionOwnedByUser(s, currentUser?.email)
      ),
    [rawSessions, currentUser?.email]
  );
  const activeSession = useMemo(() => {
    if (rawActiveSession && isSessionOwnedByUser(rawActiveSession, currentUser?.email)) {
      return rawActiveSession;
    }
    if (sessions.length > 0) return sessions[0];
    const base = createFreshReplacementSessionForUser(currentUser?.email || 'guest');
    return {
      ...base,
      id: `session-empty-${currentUser?.email || 'guest'}`,
      name: 'New Session',
      displayTimezone: 'Africa/Johannesburg' as const,
    };
  }, [rawActiveSession, sessions, currentUser?.email]);
  const isReturningUser=Boolean(currentUser?.isReturningLogin||(currentUser?.loginCount??1)>1);
  const [announcementManual,setAnnouncementManual]=useState(false);
  useEffect(()=>{
    markChartAnnouncementSeen(announcementUser);
    setAnnouncementManual(false);
  },[announcementUser]);
  const closeAnnouncement=()=>{markChartAnnouncementSeen(announcementUser);setAnnouncementManual(false);};
  const isLight = theme === 'light';
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showDeleteAccountModal, setShowDeleteAccountModal] = useState(false);
  const [deleteAccountInput, setDeleteAccountInput] = useState('');
  const [deleteAccountError, setDeleteAccountError] = useState<string | null>(null);
  const [deleteStrategyId, setDeleteStrategyId] = useState<string | null>(null);
  const [sessionSearch,setSessionSearch]=useState('');
  const [strategySearch, setStrategySearch] = useState('');
  const [sidebarSection, setSidebarSection] =
    useState<HubSidebarSection>(initialSection);
  const [insightArticleSlug, setInsightArticleSlug] = useState<string | null>(null);
  const [contactInitialCategory, setContactInitialCategory] =
    useState<ContactInquiryCategory>('general_inquiry');
  const workspaceRef=useRef<HTMLElement>(null);
  useEffect(()=>{
    workspaceRef.current?.scrollTo({top:0});
    onSectionChange?.(sidebarSection);
    const sectionTitles: Record<HubSidebarSection, { title: string; path: string; desc: string }> = {
      dashboard: {
        title: 'Client Dashboard – Backtesting & Prop Firm Hub | Chart Replay',
        path: '/dashboard',
        desc: 'Manage your historical Forex & XAUUSD bar replay sessions, FTMO prop firm challenges, strategies, and performance analytics.',
      },
      sessions: {
        title: 'Trading Sessions – Backtesting & Prop Firm Challenges | Chart Replay',
        path: '/sessions',
        desc: 'View, resume, or create historical bar replay and prop firm challenge sessions on Chart Replay.',
      },
      analytics: {
        title: 'Performance Analytics & Trading Journal | Chart Replay',
        path: '/analytics',
        desc: 'Analyze your equity curve, drawdown curve, R-multiple expectancy, win rate by session, and trade journal.',
      },
      calculator: {
        title: 'Interactive Evaluation Calculator – Prop Firm Planner | Chart Replay',
        path: '/calculator',
        desc: 'Calculate how many winning and losing trades you need to pass Step 1 or Step 2 of a prop firm evaluation.',
      },
      strategies: {
        title: 'Trading Strategies & Playbooks | Chart Replay',
        path: '/strategies',
        desc: 'Build and track rule-based Forex and Gold trading strategies and setup checklists.',
      },
      notes: {
        title: 'Strategy Notes & Trading Plan | Chart Replay',
        path: '/notes',
        desc: 'Document your trading plan, pre-session checklist, and post-session reflections.',
      },
      guide: {
        title: 'Quick Start Guide – How to Use Bar Replay | Chart Replay',
        path: '/guide',
        desc: 'Step-by-step guide to using Chart Replay historical bar replay, position sizing tools, and prop firm challenges.',
      },
      traders_insight: {
        title: "Trader's Insight – Quantitative Trading Guides | Chart Replay",
        path: '/dashboard',
        desc: 'Explore 10 in-depth Forex, XAUUSD Gold, and Prop Firm challenge playbooks inside your Chart Replay dashboard.',
      },
      partner: {
        title: 'Partner with Us – Support South African Traders | Chart Replay',
        path: '/dashboard',
        desc: 'Explore sponsorship, educational collaboration, and community partnership opportunities with Chart Replay.',
      },
      contact: {
        title: 'Contact Us – Support, Feedback & Inquiries | Chart Replay',
        path: '/dashboard',
        desc: 'Send a general inquiry, partnership proposal, improvement idea, or bug report directly from your dashboard.',
      },
      settings: {
        title: 'Account & Workspace Settings | Chart Replay',
        path: '/settings',
        desc: 'Configure your Chart Replay account preferences, theme, and workspace settings.',
      },
    };
    const meta = sectionTitles[sidebarSection] || sectionTitles.dashboard;
    applyPageSeo({
      title: meta.title,
      description: meta.desc,
      path: meta.path,
      type: 'website',
    });
  },[sidebarSection]);

  useEffect(() => {
    setSidebarSection(initialSection);
  }, [initialSection]);

  const [dashboardModeTab, setDashboardModeTab] = useState<
    'ALL' | 'BACKTESTING' | 'PROP_FIRM'
  >('ALL');
  const prevSessionsCountRef = React.useRef(sessions.length);
  useEffect(() => {
    if (sessions.length > prevSessionsCountRef.current) {
      setDashboardModeTab('ALL');
      setSessionSearch('');
    }
    prevSessionsCountRef.current = sessions.length;
  }, [sessions.length]);

  // Session Settings Modal State
  const [editingSession, setEditingSession] = useState<TradingSession | null>(null);
  const [editSessionName, setEditSessionName] = useState('');
  const [editSessionStrategy, setEditSessionStrategy] = useState('');
  const [editSessionDesc, setEditSessionDesc] = useState('');
  const [editSessionCurrency, setEditSessionCurrency] =
    useState<AccountCurrency>('USD');

  const [analyticsRange,setAnalyticsRange]=useState('ALL');

  // Analytics Filters State
  const [filters, setFilters] = useState<AnalyticsFilterState>({
    sessionId: activeSession?.id || 'ALL',
    mode: 'ALL',
    strategy: 'ALL',
    instrument: 'ALL',
    dateFrom: '',
    dateTo: '',
    direction: 'ALL',
    tag: 'ALL',
    searchQuery: '',
    displayCurrency: 'SESSION',
  });

  useEffect(() => {
    if (activeSession?.id) {
      setFilters((prev) => ({ ...prev, sessionId: activeSession.id }));
    }
  }, [activeSession?.id]);

  const [showFormulaModal, setShowFormulaModal] = useState(false);

  const [inspectedTrade, setInspectedTrade] = useState<{
    trade: BacktestPosition;
    session: TradingSession;
  } | null>(null);
  const [inspectedShotView, setInspectedShotView] = useState<
    'BOTH' | 'BEFORE' | 'AFTER' | 'MANUAL'
  >('BOTH');
  const [inspectedShotIndex, setInspectedShotIndex] = useState(0);
  const [lightboxShotUrl, setLightboxShotUrl] = useState<string | null>(null);

  useEffect(() => {
    setInspectedShotView('BOTH');
    setInspectedShotIndex(0);
    setLightboxShotUrl(null);
  }, [inspectedTrade?.trade.id]);

  // Strategy Manager Form
  const [newStrategyName, setNewStrategyName] = useState('');
  const [newStrategyDesc, setNewStrategyDesc] = useState('');
  const [newStrategyChecklist, setNewStrategyChecklist] = useState(
    'HTF bias aligned, Key liquidity sweep, >= 2R target'
  );

  // Calendar Month Navigation
  const [calendarMonthDate, setCalendarMonthDate] = useState<Date>(() => {
    const ts = activeSession?.replayTimestamp || Math.floor(Date.now() / 1000);
    return new Date(ts * 1000);
  });

  const report = useMemo(
    () => computeAnalyticsReport(sessions, activeSession, filters),
    [sessions, activeSession, filters]
  );

  const analystReport = useMemo(
    () => generateAnalystReport(report, currentUser?.name),
    [report, currentUser?.name]
  );
  const [coachPopupDismissed, setCoachPopupDismissed] = useState(false);

  const selectedAnalyticsSession = useMemo(() => {
    if (filters.sessionId === 'ALL') return activeSession;
    return sessions.find((s) => s.id === filters.sessionId) || activeSession;
  }, [filters.sessionId, sessions, activeSession]);

  useEffect(() => {
    const latestTrade =
      report.filteredClosedTrades[report.filteredClosedTrades.length - 1];
    const refTs =
      latestTrade?.exitTime ||
      latestTrade?.entryTime ||
      selectedAnalyticsSession?.replayTimestamp ||
      Math.floor(Date.now() / 1000);
    setCalendarMonthDate(new Date(refTs * 1000));
  }, [filters.sessionId, selectedAnalyticsSession?.id, report.filteredClosedTrades.length]);

  const allStrategyOptions = useMemo(() => {
    const set = new Set<string>();
    strategies.forEach((s) => set.add(s.name));
    sessions.forEach((s) => {
      if (s.strategyName) set.add(s.strategyName);
    });
    return Array.from(set);
  }, [strategies, sessions]);

  const allTagOptions = useMemo(() => {
    const set = new Set<string>();
    sessions.forEach((s) => {
      (s.positions || []).forEach((p) => {
        p.journalTags?.forEach((t) => set.add(t));
      });
      Object.values(s.journals || {}).forEach((j) => {
        j.setupTags?.forEach((t) => set.add(t));
      });
    });
    return Array.from(set);
  }, [sessions]);

  // Closed Trade Ledger Sort & Quick Filter State
  const [ledgerSortBy, setLedgerSortBy] =
    useState<TradeLedgerSortOption>('LATEST');
  const [ledgerOutcomeFilter, setLedgerOutcomeFilter] =
    useState<TradeLedgerOutcomeFilter>('ALL');
  const [ledgerSideFilter, setLedgerSideFilter] =
    useState<TradeLedgerSideFilter>('ALL');
  const [ledgerSymbolFilter, setLedgerSymbolFilter] = useState<string>('ALL');

  const resolveLedgerTradeSymbol = React.useCallback(
    (tr: BacktestPosition): string => {
      if (tr.symbol) return tr.symbol;
      const parentSess =
        sessions.find(
          (s) =>
            s.id === tr.sessionId ||
            (s.positions || []).some((p) => p.id === tr.id)
        ) || selectedAnalyticsSession;
      return parentSess?.activeAsset || 'XAUUSD';
    },
    [sessions, selectedAnalyticsSession]
  );

  const ledgerSymbolOptions = useMemo(() => {
    const set = new Set<string>();
    report.filteredClosedTrades.forEach((tr) => {
      set.add(resolveLedgerTradeSymbol(tr));
    });
    return Array.from(set).sort();
  }, [report.filteredClosedTrades, resolveLedgerTradeSymbol]);

  useEffect(() => {
    if (
      ledgerSymbolFilter !== 'ALL' &&
      !ledgerSymbolOptions.includes(ledgerSymbolFilter)
    ) {
      setLedgerSymbolFilter('ALL');
    }
  }, [ledgerSymbolFilter, ledgerSymbolOptions]);

  const ledgerCounts = useMemo(() => {
    let winners = 0;
    let losers = 0;
    let breakeven = 0;
    for (const tr of report.filteredClosedTrades) {
      if (tr.pnl > 0.005) winners++;
      else if (tr.pnl < -0.005) losers++;
      else breakeven++;
    }
    return {
      total: report.filteredClosedTrades.length,
      winners,
      losers,
      breakeven,
    };
  }, [report.filteredClosedTrades]);

  const displayedLedgerTrades = useMemo(
    () =>
      filterAndSortClosedTradeLedger(
        report.filteredClosedTrades,
        {
          outcome: ledgerOutcomeFilter,
          side: ledgerSideFilter,
          symbol: ledgerSymbolFilter,
          sortBy: ledgerSortBy,
        },
        resolveLedgerTradeSymbol
      ),
    [
      report.filteredClosedTrades,
      ledgerOutcomeFilter,
      ledgerSideFilter,
      ledgerSymbolFilter,
      ledgerSortBy,
      resolveLedgerTradeSymbol,
    ]
  );

  const hasActiveLedgerFilter =
    ledgerOutcomeFilter !== 'ALL' ||
    ledgerSideFilter !== 'ALL' ||
    ledgerSymbolFilter !== 'ALL' ||
    Boolean(filters.searchQuery.trim());

  const resetLedgerFilters = () => {
    setLedgerOutcomeFilter('ALL');
    setLedgerSideFilter('ALL');
    setLedgerSymbolFilter('ALL');
    if (filters.searchQuery) {
      setFilters((f) => ({ ...f, searchQuery: '' }));
    }
  };

  const handleColumnSortToggle = (
    primary: TradeLedgerSortOption,
    alternate?: TradeLedgerSortOption
  ) => {
    setLedgerSortBy((prev) =>
      prev === primary && alternate ? alternate : primary
    );
  };

  const handleExportCsv = () => {
    const csv = exportFilteredTradesToCsv(
      report.filteredClosedTrades,
      sessions,
      report.accountCurrency
    );
    const filename = `aurum_replay_trades_${
      filters.sessionId === 'ALL'
        ? 'all_sessions'
        : selectedAnalyticsSession.name.replace(/\s+/g, '_')
    }_${report.accountCurrency}.csv`;
    triggerCsvDownload(csv, filename);
  };

  const bgMain = isLight
    ? 'bg-[#f4f6fb] text-[#131722]'
    : 'bg-[#0b1017] text-[#e2e8f0]';
  const sidebarBg = isLight
    ? 'bg-white border-[#e0e3eb]'
    : 'bg-[#10161f] border-white/[0.07]';
  const cardBg = isLight
    ? 'bg-white border-[#e0e3eb] shadow-sm'
    : 'bg-[#131922] border-white/[0.08]';
  const subCardBg = isLight
    ? 'bg-[#f8f9fd] border-[#e0e3eb]'
    : 'bg-[#1a1e26] border-[#282d38]';
  // KPI cards: gradient top accent (colour set per card via before:from-/to-),
  // soft gradient surface and a gentle hover lift.
  const kpiCardCls = `relative overflow-hidden p-3.5 rounded-2xl border transition-all duration-300 hover:-translate-y-0.5 before:content-[''] before:absolute before:inset-x-0 before:top-0 before:h-[2px] before:bg-gradient-to-r ${
    isLight
      ? 'bg-gradient-to-b from-white to-[#f8f9fd] border-[#e0e3eb] shadow-sm hover:shadow-md'
      : 'bg-gradient-to-b from-[#171b23] to-[#12151b] border-[#242832] hover:border-[#343a47] hover:shadow-[0_8px_30px_-12px_rgba(59,130,246,0.35)]'
  }`;

  // Prop-firm guard rails reused by the forward trade simulator.
  const simulatorRules =
    selectedAnalyticsSession.frozenConfig?.propFirmRules ||
    selectedAnalyticsSession.propFirmRules;
  const simulatorIsProp =
    filters.mode !== 'BACKTESTING' &&
    selectedAnalyticsSession.mode === 'PROP_FIRM' &&
    !!simulatorRules;
  const simulatorTargetPct =
    filters.challengePhaseFilter === 'PHASE_2' && report.propChallengeSummary
      ? report.propChallengeSummary.phase2.targetPct
      : simulatorRules?.profitTargetPct ?? 0;
  const simulatorTargetLine =
    simulatorIsProp && simulatorRules
      ? report.startingBalance * (1 + simulatorTargetPct / 100)
      : null;
  const simulatorFloorLine =
    simulatorIsProp && simulatorRules
      ? report.startingBalance * (1 - simulatorRules.maxTotalDrawdownPct / 100)
      : null;

  const normalSessions = useMemo(
    () => sessions.filter((s) => s.mode === 'BACKTESTING'),
    [sessions]
  );
  const propSessions = useMemo(
    () => sessions.filter((s) => s.mode === 'PROP_FIRM'),
    [sessions]
  );
  const displayedDashboardSessions = useMemo(() => {
    const modeSessions=dashboardModeTab==='BACKTESTING'?normalSessions:dashboardModeTab==='PROP_FIRM'?propSessions:sessions;
    const query=sessionSearch.trim().toLowerCase();
    return query?modeSessions.filter(session=>[session.name,session.strategyName,...session.assets].join(' ').toLowerCase().includes(query)):modeSessions;
  }, [dashboardModeTab, normalSessions, propSessions, sessions, sessionSearch]);

  const renderSidebarContent = () => (
    <div className="h-full flex flex-col justify-between overflow-y-auto custom-scrollbar">
      <div className="p-4 space-y-5">
        {/* Brand Header */}
        <div className="flex items-center justify-between">
          <button
            onClick={onOpenLanding}
            className="flex items-center gap-2.5 text-left hover:opacity-85 transition"
            title="Return to Chart Replay Landing Page"
          >
            <div className="w-8 h-8 rounded-lg bg-[#1e222a] border border-[#2e333d] flex items-center justify-center text-emerald-400 font-black text-sm">
              CR
            </div>
            <div>
              <div
                className={`font-extrabold text-sm tracking-tight ${
                  isLight ? 'text-black' : 'text-white'
                }`}
              >
                CHART REPLAY
              </div>
              <div className="text-[10px] opacity-60 font-mono">
                Chart Flow · Prop Sim
              </div>
            </div>
          </button>
          {/* Mobile close button */}
          <button
            onClick={() => setMobileMenuOpen(false)}
            className="md:hidden p-1.5 rounded-lg hover:bg-white/10 text-gray-400 hover:text-white transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Primary Action: Create Session */}
        <button data-tour="hub-create"
          onClick={() => {
            setMobileMenuOpen(false);
            onOpenCreateSessionModal();
          }}
          className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs flex items-center justify-center gap-2 shadow-lg transition"
        >
          <Plus className="w-4 h-4" />
          <span>Create New Session</span>
        </button>

        {/* Resume Active Chart Button */}
        {sessions.length > 0 && activeSession && (
          <button
            onClick={() => {
              setMobileMenuOpen(false);
              onReturnToChart();
            }}
            className="w-full py-2 px-3 rounded-xl bg-[#1a1e26] hover:bg-[#222731] border border-[#2c313d] text-white font-bold text-xs flex items-center justify-between transition"
          >
            <span className="flex items-center gap-2 truncate">
              <Play className="w-3.5 h-3.5 fill-current text-emerald-400 shrink-0" />
              <span className="truncate">Resume: {activeSession.name}</span>
            </span>
            <ChevronRight className="w-3.5 h-3.5 shrink-0" />
          </button>
        )}

        {/* Sidebar Navigation Links */}
        <nav aria-label="Workspace navigation" className="space-y-1">
          <p className="text-[9px] font-bold tracking-[.18em] opacity-40 px-3 mb-3">WORKSPACE</p>
          {(
            [
              { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
              {
                id: 'sessions',
                label: 'Sessions',
                icon: FolderKanban,
                badge: sessions.length,
              },
              { id: 'analytics', label: 'Analytics', icon: BarChart2 },
              {
                id: 'calculator',
                label: 'Evaluation Calculator',
                icon: Calculator,
              },
              {
                id: 'strategies',
                label: 'Strategies',
                icon: Compass,
                badge: allStrategyOptions.length,
              },
              { id: 'notes', label: 'Notes', icon: NotebookPen },
              { id: 'guide', label: 'How-To Guide', icon: BookOpen },
              { id: 'settings', label: 'Settings', icon: Settings },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = sidebarSection === item.id;
            return (
              <button
                key={item.id}
                data-tour={`hub-nav-${item.id}`}
                aria-current={active ? 'page' : undefined}
                onClick={() => {
                  setSidebarSection(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full px-3 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between transition ${
                  active
                    ? isLight ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-emerald-500/10 text-emerald-100 border border-emerald-500/20'
                    : isLight ? 'text-slate-600 hover:bg-slate-100 border border-transparent' : 'text-slate-400 hover:text-white hover:bg-white/5 border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className={`w-4 h-4 ${active ? 'text-emerald-400' : ''}`} />
                  <span>{item.label}</span>
                </span>
                {'badge' in item && item.badge !== undefined && (
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-gray-500/20">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
          <button
            type="button"
            data-tour="hub-nav-traders_insight"
            aria-current={sidebarSection === 'traders_insight' ? 'page' : undefined}
            onClick={() => {
              setInsightArticleSlug(null);
              setSidebarSection('traders_insight');
              setMobileMenuOpen(false);
            }}
            className={`w-full px-3 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between transition ${
              sidebarSection === 'traders_insight'
                ? isLight
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-emerald-500/10 text-emerald-100 border border-emerald-500/20'
                : isLight
                ? 'text-slate-600 hover:bg-slate-100 border border-transparent'
                : 'text-slate-400 hover:text-white hover:bg-white/5 border border-transparent'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <BookOpen className="w-4 h-4 text-emerald-400" />
              <span>Trader&apos;s Insight</span>
            </span>
            <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400">
              10 Blogs
            </span>
          </button>
          <button
            type="button"
            data-tour="hub-nav-partner"
            aria-current={sidebarSection === 'partner' ? 'page' : undefined}
            onClick={() => {
              setSidebarSection('partner');
              setMobileMenuOpen(false);
            }}
            className={`w-full px-3 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between transition ${
              sidebarSection === 'partner'
                ? isLight
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-emerald-500/10 text-emerald-100 border border-emerald-500/20'
                : isLight
                ? 'text-slate-600 hover:bg-slate-100 border border-transparent'
                : 'text-slate-400 hover:text-white hover:bg-white/5 border border-transparent'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Handshake className="w-4 h-4 text-indigo-400" />
              <span>Partner with Us</span>
            </span>
          </button>
          <button
            type="button"
            data-tour="hub-nav-contact"
            aria-current={sidebarSection === 'contact' ? 'page' : undefined}
            onClick={() => {
              setContactInitialCategory('general_inquiry');
              setSidebarSection('contact');
              setMobileMenuOpen(false);
            }}
            className={`w-full px-3 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between transition ${
              sidebarSection === 'contact'
                ? isLight
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-emerald-500/10 text-emerald-100 border border-emerald-500/20'
                : isLight
                ? 'text-slate-600 hover:bg-slate-100 border border-transparent'
                : 'text-slate-400 hover:text-white hover:bg-white/5 border border-transparent'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Mail className="w-4 h-4 text-sky-400" />
              <span>Contact Us</span>
            </span>
          </button>
        </nav>
      </div>

      {/* User Account Footer */}
      <div className="p-4 border-t border-gray-500/20 space-y-2.5">
        {currentUser && (
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-full bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 font-bold text-xs shrink-0">
                {currentUser.name.charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="font-bold truncate">{currentUser.name}</div>
                <div className="text-[10px] opacity-60 truncate">
                  {currentUser.email}
                </div>
              </div>
            </div>
            {onLogout && (
              <button
                onClick={onLogout}
                className="p-1.5 rounded-lg hover:bg-rose-500/15 text-rose-400 transition"
                title="Sign Out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div data-hub-theme={isLight?'light':'dark'} className={`h-[100dvh] w-full max-w-full flex overflow-hidden hub-modern ${bgMain}`}>
      <ChartAnnouncement open={announcementManual&&sidebarSection==='dashboard'&&!isSessionSetupOpen} onClose={closeAnnouncement}/>
      {/* DESKTOP SIDEBAR */}
      <aside className={`hidden md:flex w-64 border-r flex-col justify-between shrink-0 ${sidebarBg}`}>
        {renderSidebarContent()}
      </aside>

      {/* MOBILE DRAWER OVERLAY */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm transition-opacity"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className={`relative w-72 max-w-[85vw] h-full shadow-2xl z-10 ${sidebarBg} border-r`}>
            {renderSidebarContent()}
          </div>
        </div>
      )}

      {/* MAIN WORKSPACE COLUMN */}
      <div className="hub-workspace-shell min-w-0 max-w-full flex-1 flex flex-col overflow-hidden">
        {/* Top Bar inside Hub */}
        <header
          className={`hub-header z-20 min-h-16 py-3 px-4 sm:px-8 border-b flex items-center justify-between gap-2 shrink-0 ${sidebarBg}`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {/* Mobile Hamburger Button */}
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden p-2 rounded-lg border border-gray-500/15 hover:bg-gray-500/10 shrink-0"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-xs sm:text-base font-extrabold tracking-tight capitalize truncate">
              {sidebarSection === 'dashboard'
                ? 'Overview'
                : sidebarSection === 'sessions'
                ? 'All Backtesting & Prop Firm Challenge Sessions'
                : sidebarSection === 'analytics'
                ? 'Performance Analytics & Audit'
                : sidebarSection === 'calculator'
                ? 'Interactive Evaluation Calculator'
                : sidebarSection === 'strategies'
                ? 'Strategy Playbooks & Prop Rule Profiles'
                : sidebarSection === 'notes'
                ? 'Your Notebook'
                : sidebarSection === 'guide'
                ? 'Step-by-Step Guide'
                : sidebarSection === 'traders_insight'
                ? "Trader's Insight"
                : sidebarSection === 'partner'
                ? 'Partner with Us'
                : sidebarSection === 'contact'
                ? 'Contact Us'
                : 'Account & Simulator Preferences'}
            </h1>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <button type="button" onClick={()=>{setSidebarSection('dashboard');setAnnouncementManual(true);}} aria-label="Read chart update" title="A note from Chart Replay" className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/20 bg-cyan-500/5 p-2 text-xs text-cyan-500 hover:bg-cyan-500/10"><Megaphone className="h-3.5 w-3.5"/><span className="hidden lg:inline">What's new</span></button>
            <WorkspaceTour blocked={announcementManual||welcomeBlocking} isReturning={isReturningUser} userKey={currentUser?.email||'guest'} name={currentUser?.name} section={sidebarSection} isSessionSetupOpen={isSessionSetupOpen} onNavigate={section=>{setSidebarSection(section);setMobileMenuOpen((section==='analytics'||section==='notes') && window.matchMedia('(max-width:767px)').matches);}} onOpenSessionSetup={(step)=>onOpenCreateSessionModal('BACKTESTING', step)} onCloseSessionSetup={onCloseSessionSetup} onOpenChange={onWorkspaceTourOpenChange} />
            {onToggleTheme && (
              <button
                onClick={onToggleTheme}
                className={`p-2 sm:px-3 sm:py-1.5 rounded-lg border text-xs font-bold flex items-center gap-1.5 ${subCardBg}`}
                title="Toggle Theme"
              >
                {isLight ? (
                  <>
                    <Moon className="w-3.5 h-3.5 text-indigo-600" />
                    <span className="hidden sm:inline">Dark Mode</span>
                  </>
                ) : (
                  <>
                    <Sun className="w-3.5 h-3.5 text-amber-400" />
                    <span className="hidden sm:inline">Light Mode</span>
                  </>
                )}
              </button>
            )}
            <button data-tour="hub-chart"
              onClick={onReturnToChart}
              className="px-2.5 sm:px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5 shadow transition shrink-0"
            >
              <Play className="w-3.5 h-3.5 fill-current shrink-0" />
              <span className="hidden xs:inline sm:inline">Chart Workspace</span>
              <span className="xs:hidden sm:hidden">Chart</span>
            </button>
          </div>
        </header>

        <main ref={workspaceRef} className="min-w-0 max-w-full flex-1 flex flex-col overflow-y-auto overflow-x-hidden custom-scrollbar">
        {/* SECTION 1 & 2: DASHBOARD & SESSIONS VIEW */}
        {(sidebarSection === 'dashboard' || sidebarSection === 'sessions') && (
          <div className="px-3.5 sm:px-8 pt-5 pb-10 sm:py-8 space-y-5 sm:space-y-6 max-w-7xl w-full min-w-0 mx-auto">
            {sidebarSection === 'dashboard' && (
              <DashboardOverview
                name={currentUser?.name}
                sessions={sessions}
                activeSession={activeSession}
                strategyCount={strategies.length}
                isLight={isLight}
                onResume={onReturnToChart}
                onCreate={onOpenCreateSessionModal}
                onNotes={() => setSidebarSection('notes')}
                onGuide={() => setSidebarSection('guide')}
                onAdvertise={onAdvertise}
                onChangeCurrency={
                  onUpdateSessionSettings && activeSession
                    ? (nextCurrency) =>
                        onUpdateSessionSettings(activeSession.id, {
                          accountCurrency: nextCurrency,
                        })
                    : undefined
                }
              />
            )}
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2.5 pt-2">
              <div className="min-w-0"><h2 className="text-base font-semibold tracking-tight">{sidebarSection==='dashboard'?'Your sessions':'All sessions'}</h2><p className="text-xs opacity-50 mt-1">Pick up where you left off.</p></div>
              <label className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs min-w-0 w-full sm:w-56 ${subCardBg}`}><Search className="w-4 h-4 opacity-50 shrink-0"/><input aria-label="Search sessions" value={sessionSearch} onChange={event=>setSessionSearch(event.target.value)} placeholder="Search sessions..." className="bg-transparent outline-none flex-1 min-w-0"/></label>
            </div>

            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
                {(
                  [
                    { id: 'ALL', label: `All Sessions (${sessions.length})` },
                    {
                      id: 'BACKTESTING',
                      label: `Backtesting (${normalSessions.length})`,
                    },
                    {
                      id: 'PROP_FIRM',
                      label: `Prop challenges (${propSessions.length})`,
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setDashboardModeTab(tab.id)}
                    className={`px-2.5 sm:px-3.5 py-1.5 rounded-full whitespace-nowrap text-[11px] sm:text-xs font-semibold border transition ${
                      dashboardModeTab === tab.id
                        ? isLight
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                          : 'bg-[#252a34] text-white border-[#3a404f]'
                        : `${subCardBg} opacity-75 hover:opacity-100`
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <button
                onClick={() => onOpenCreateSessionModal()}
                className="px-3.5 py-2 sm:py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" /> Create Session
              </button>
            </div>

            {/* Sessions Grid */}
            {displayedDashboardSessions.length === 0 ? (
              <div className={`p-6 sm:p-8 rounded-2xl border text-center space-y-3 ${cardBg}`}>
                <div className="w-11 h-11 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-400 flex items-center justify-center mx-auto">
                  <FolderKanban className="w-5 h-5" />
                </div>
                <div className="space-y-1 max-w-md mx-auto">
                  <h3 className="text-sm sm:text-base font-extrabold">
                    {sessions.length === 0 ? 'No trading sessions created yet' : 'No matching sessions found'}
                  </h3>
                  <p className="text-xs opacity-65 leading-relaxed">
                    {sessions.length === 0
                      ? 'Create your own Backtesting or Prop Firm Challenge session to select your instruments, account balance, and strategy.'
                      : 'Try adjusting your search or filter tab, or create a new session.'}
                  </p>
                </div>
                <div className="pt-1 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => onOpenCreateSessionModal('BACKTESTING')}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow transition"
                  >
                    <Plus className="w-3.5 h-3.5" /> Create Backtesting Session
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenCreateSessionModal('PROP_FIRM')}
                    className={`px-4 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition ${subCardBg} hover:border-emerald-500/50`}
                  >
                    <Trophy className="w-3.5 h-3.5 text-amber-400" /> Start Prop Challenge
                  </button>
                </div>
              </div>
            ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 min-w-0">
              {displayedDashboardSessions.map((sess) => {
                const metrics = computeLiveSessionMetrics(sess);
                const isProp = sess.mode === 'PROP_FIRM';
                const status =
                  sess.challengeState?.status || sess.status || 'ACTIVE';
                const isCurrent = sess.id === activeSession?.id;
                const closedCount = (sess.positions || []).filter((p) =>
                  p.status.startsWith('CLOSED_')
                ).length;
                const sessCurrency = sess.accountCurrency || 'USD';
                const sessReplayTs =
                  sess.replayTimestamp ||
                  sess.startTimestamp ||
                  Math.floor(Date.now() / 1000);
                const sessRules =
                  sess.frozenConfig?.propFirmRules || sess.propFirmRules;
                const sessPhase = sessRules?.challengePhase || 'PHASE_1';
                const sessPhaseLabel =
                  sessPhase === 'PHASE_2'
                    ? 'PHASE 2'
                    : sessPhase === 'FUNDED'
                    ? 'FUNDED'
                    : 'PHASE 1';

                return (
                  <div
                    key={sess.id}
                    className={`hub-session-card min-w-0 max-w-full p-4 sm:p-5 rounded-2xl border flex flex-col justify-between space-y-4 transition-colors hover:border-emerald-500/30 ${
                      status === 'FAILED'
                        ? 'border-rose-500/60'
                        : isCurrent
                        ? 'border-emerald-500/70'
                        : ''
                    } ${cardBg}`}
                  >
                    <div className="space-y-2.5 min-w-0">
                      <div className="flex items-start justify-between gap-2 min-w-0">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded uppercase ${
                                isProp
                                  ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                                  : isLight
                                  ? 'bg-slate-100 text-slate-800 border border-slate-300'
                                  : 'bg-[#222731] text-[#cbd5e1] keep-white border border-[#343a47]'
                              }`}
                            >
                              {isProp ? 'PROP CHALLENGE' : 'NORMAL BACKTEST'}
                            </span>
                            {isProp && (
                              <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded uppercase bg-blue-500/15 text-blue-400 border border-blue-500/30">
                                {sessPhaseLabel} ({sessRules?.profitTargetPct ?? 10}% Target)
                              </span>
                            )}
                            <span
                              className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded uppercase ${
                                status === 'FAILED'
                                  ? 'bg-rose-500 text-white keep-white'
                                  : status === 'PASSED'
                                  ? 'bg-emerald-500 text-white keep-white'
                                  : 'bg-emerald-500/15 text-emerald-400'
                              }`}
                            >
                              {status}
                            </span>
                          </div>
                          <h4 className="text-sm font-extrabold mt-1.5 truncate">
                            {sess.name}
                          </h4>
                          <p className="text-[11px] opacity-65 truncate">
                            Strategy: {sess.strategyName || 'Discretionary'}
                          </p>
                        </div>
                        <button
                          onClick={() => {
                            setEditingSession(sess);
                            setEditSessionName(sess.name);
                            setEditSessionStrategy(sess.strategyName || '');
                            setEditSessionDesc(sess.description || '');
                            setEditSessionCurrency(
                              sess.frozenConfig?.accountCurrency ||
                                sess.accountCurrency ||
                                'USD'
                            );
                          }}
                          className="p-1.5 rounded-lg hover:bg-gray-500/15 opacity-70 hover:opacity-100 shrink-0"
                          title="Session Settings"
                        >
                          <Settings className="w-4 h-4" />
                        </button>
                      </div>

                      {/* Instruments & Last Replay Date */}
                      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-mono pt-1">
                        <div className="flex items-center gap-1 flex-wrap">
                          {sess.assets.map((sym) => (
                            <span
                              key={sym}
                              className={`px-1.5 py-0.5 rounded font-bold text-[10px] ${
                                isLight
                                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                  : 'bg-[#222731] text-emerald-400'
                              }`}
                            >
                              {sym}
                            </span>
                          ))}
                        </div>
                        <span className="opacity-70 text-[10px] truncate">
                          Clock:{' '}
                          {formatTimestampInTimezone(
                            sessReplayTs,
                            sess.displayTimezone
                          )}
                        </span>
                      </div>

                      {/* Balance, Net P&L & Return */}
                      <div
                        className={`grid grid-cols-3 gap-2.5 p-2.5 rounded-xl border font-mono text-[10px] ${subCardBg}`}
                      >
                        <div className="min-w-0">
                          <div className="text-[9px] uppercase opacity-60">Account / Bal</div>
                          <div className="font-bold truncate">
                            {formatMoney(metrics.currentBalance, sessCurrency)}
                          </div>
                          <div className="text-[9px] opacity-55 truncate">
                            Start {formatMoney(metrics.startingBalance, sessCurrency)}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[9px] uppercase opacity-60">Net P&L</div>
                          <div
                            className={`font-extrabold truncate ${
                              (metrics.currentBalance - metrics.startingBalance) >= 0
                                ? 'text-emerald-400'
                                : 'text-rose-400'
                            }`}
                          >
                            {formatMoney(
                              Number((metrics.currentBalance - metrics.startingBalance).toFixed(2)),
                              sessCurrency,
                              true
                            )}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[9px] uppercase opacity-60">Trades</div>
                          <div className="font-bold truncate">{closedCount} closed</div>
                        </div>
                      </div>

                      {/* Prop Firm Failed / Passed Prompt Box */}
                      {isProp && status === 'FAILED' && (
                        <div className="p-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 space-y-2 text-[11px]">
                          <div className="font-extrabold text-rose-400 flex items-center justify-between">
                            <span>CHALLENGE FAILED ({sessPhaseLabel})</span>
                            <span className="text-[10px] font-mono">Redo Challenge:</span>
                          </div>
                          {sess.failReason && (
                            <p className="text-[10px] opacity-85 line-clamp-2">
                              {sess.failReason}
                            </p>
                          )}
                          {onStartNewChallengeAttempt && (
                            <div className="grid grid-cols-2 gap-1.5">
                              {sessPhase === 'PHASE_2' ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onStartNewChallengeAttempt(sess.id, 'PHASE_2')
                                    }
                                    className="py-1.5 px-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white keep-white font-extrabold text-[10px] flex items-center justify-center gap-1 transition"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    <span>Redo Phase 2</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onStartNewChallengeAttempt(sess.id, 'PHASE_1')
                                    }
                                    className="py-1.5 px-2 rounded-lg bg-[#252a34] hover:bg-[#2f3542] border border-[#3a404f] text-white keep-white font-extrabold text-[10px] flex items-center justify-center gap-1 transition"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    <span>Restart Phase 1</span>
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onStartNewChallengeAttempt(sess.id, 'PHASE_1')
                                    }
                                    className="py-1.5 px-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-[10px] flex items-center justify-center gap-1 transition"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    <span>Redo Phase 1</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onStartNewChallengeAttempt(sess.id, 'PHASE_2')
                                    }
                                    className="py-1.5 px-2 rounded-lg bg-[#252a34] hover:bg-[#2f3542] border border-[#3a404f] text-white keep-white font-extrabold text-[10px] flex items-center justify-center gap-1 transition"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    <span>Go to Phase 2</span>
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Actions: Resume, Analytics, Settings / New Attempt */}
                    <div className="flex flex-wrap items-center gap-2 pt-1 min-w-0">
                      <button
                        onClick={() => onSelectSessionAndResume(sess.id)}
                        className="flex-1 min-w-[100px] py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white keep-white text-xs font-extrabold flex items-center justify-center gap-1.5 transition"
                      >
                        <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                        <span>Resume</span>
                      </button>
                      <button
                        onClick={() => {
                          setFilters((prev) => ({ ...prev, sessionId: sess.id }));
                          onSelectSessionForAnalytics(sess.id);
                          setSidebarSection('analytics');
                        }}
                        className={`py-2 px-3 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition ${subCardBg} hover:border-emerald-500/60`}
                      >
                        <BarChart2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span>Analytics</span>
                      </button>
                      {isProp &&
                        status === 'PASSED' &&
                        onStartNewChallengeAttempt && (
                          <button
                            onClick={() =>
                              onStartNewChallengeAttempt(sess.id, 'PHASE_1')
                            }
                            className="py-2 px-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold flex items-center gap-1"
                            title="Start New Challenge Attempt (Phase 1)"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        )}
                      {onDeleteSession &&
                        (confirmDeleteId === sess.id ? (
                          <div className="flex items-center gap-1 text-[11px] font-bold">
                            <span className="text-rose-400">Delete?</span>
                            <button
                              onClick={() => {
                                onDeleteSession(sess.id);
                                setConfirmDeleteId(null);
                              }}
                              className="py-1.5 px-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white keep-white"
                            >
                              Yes
                            </button>
                            <button
                              onClick={() => setConfirmDeleteId(null)}
                              className={`py-1.5 px-2 rounded-lg border ${subCardBg}`}
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => setConfirmDeleteId(sess.id)}
                            className={`py-2 px-2.5 rounded-xl border text-xs flex items-center transition ${subCardBg} hover:border-rose-500/60 text-rose-400`}
                            title="Delete session"
                            aria-label="Delete session"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        ))}
                    </div>
                  </div>
                );
              })}
            </div>
            )}
          </div>
        )}

        {/* SECTION 9: ANALYTICS VIEW */}
        {sidebarSection === 'analytics' && (
          <div className="px-3.5 sm:px-8 pt-5 pb-10 sm:py-8 space-y-5 sm:space-y-6 max-w-7xl w-full min-w-0 mx-auto">
            <div><h2 className="text-2xl lg:text-3xl font-semibold tracking-tight">Performance analytics</h2><p className="text-sm opacity-60 mt-2">Understand your edge. Improve every session.</p></div>
            {/* Filters Bar */}
            <div className="hub-surface p-3.5 sm:p-4 rounded-2xl space-y-3 min-w-0 max-w-full overflow-hidden">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider">
                  <Filter className="w-4 h-4 text-[#2962ff]" />
                  <span>Analytics Filters</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-0.5 text-[11px] font-mono font-bold">
                    <button
                      type="button"
                      onClick={() =>
                        setFilters((prev) => ({
                          ...prev,
                          displayCurrency: 'USD',
                        }))
                      }
                      className={`px-2 py-1 rounded-md transition ${
                        report.accountCurrency === 'USD'
                          ? 'bg-emerald-600 text-white shadow'
                          : 'opacity-75 hover:opacity-100'
                      }`}
                      title="Display analytics in US Dollar ($)"
                    >
                      USD ($)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setFilters((prev) => ({
                          ...prev,
                          displayCurrency: 'ZAR',
                        }))
                      }
                      className={`px-2 py-1 rounded-md transition ${
                        report.accountCurrency === 'ZAR'
                          ? 'bg-emerald-600 text-white shadow'
                          : 'opacity-75 hover:opacity-100'
                      }`}
                      title="Display analytics in South African Rand (R)"
                    >
                      ZAR (R)
                    </button>
                  </div>
                  <button
                    onClick={() => setShowFormulaModal(true)}
                    className={`px-2.5 sm:px-3 py-1.5 rounded-lg border text-[11px] sm:text-xs font-bold flex items-center gap-1.5 ${subCardBg}`}
                  >
                    <Info className="w-3.5 h-3.5 text-[#2962ff] shrink-0" />
                    <span>Metric Formulas</span>
                  </button>
                  <button
                    onClick={handleExportCsv}
                    className="px-3 sm:px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] sm:text-xs font-extrabold flex items-center gap-1.5 shadow transition"
                  >
                    <Download className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Export CSV ({report.filteredClosedTrades.length} trades)
                    </span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <label className="space-y-1.5"><span className="block opacity-55 text-[10px]">Session &amp; Trading Account</span><select aria-label="Analytics session" value={filters.sessionId} onChange={event=>setFilters(previous=>({...previous,sessionId:event.target.value}))} className={`w-full rounded-xl border px-3 py-2.5 outline-none ${subCardBg}`}><option value="ALL">All sessions</option>{sessions.map(session=>{const bal=session.frozenConfig?.startingBalance??session.startingBalance;const cur=session.frozenConfig?.accountCurrency||session.accountCurrency||'USD';return <option key={session.id} value={session.id}>{session.name} ({formatMoney(bal,cur)})</option>;})}</select></label>
                <label className="space-y-1.5"><span className="block opacity-55 text-[10px]">Account Currency</span><select aria-label="Analytics currency" value={filters.displayCurrency||'SESSION'} onChange={event=>setFilters(previous=>({...previous,displayCurrency:event.target.value as AnalyticsFilterState['displayCurrency']}))} className={`w-full rounded-xl border px-3 py-2.5 outline-none ${subCardBg}`}><option value="SESSION">Session Default ({selectedAnalyticsSession?.frozenConfig?.accountCurrency||selectedAnalyticsSession?.accountCurrency||'USD'})</option><option value="ZAR">ZAR (R) · South African Rand</option><option value="USD">USD ($)</option><option value="EUR">EUR (€)</option><option value="GBP">GBP (£)</option><option value="AUD">AUD (A$)</option><option value="CAD">CAD (C$)</option><option value="JPY">JPY (¥)</option></select></label>
                <label className="space-y-1.5"><span className="block opacity-55 text-[10px]">Instrument</span><select aria-label="Analytics instrument" value={filters.instrument} onChange={event=>setFilters(previous=>({...previous,instrument:event.target.value as AnalyticsFilterState['instrument']}))} className={`w-full rounded-xl border px-3 py-2.5 outline-none ${subCardBg}`}><option value="ALL">All instruments</option>{INSTRUMENTS.map(instrument=><option key={instrument.symbol} value={instrument.symbol}>{instrument.symbol}</option>)}</select></label>
                <label className="space-y-1.5"><span className="block opacity-55 text-[10px]">Date range · UTC</span><select aria-label="Analytics date range" value={!filters.dateFrom&&!filters.dateTo&&analyticsRange!=='CUSTOM'?'ALL':analyticsRange} onChange={event=>{const range=event.target.value;setAnalyticsRange(range);if(range==='CUSTOM')return;const today=new Date().toISOString().slice(0,10);setFilters(previous=>({...previous,dateFrom:range==='ALL'?'':new Date(Date.now()-(Number(range)-1)*86400000).toISOString().slice(0,10),dateTo:range==='ALL'?'':today}));}} className={`w-full rounded-xl border px-3 py-2.5 outline-none ${subCardBg}`}><option value="ALL">All time</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="365">Last 365 days</option><option value="CUSTOM">Custom dates</option></select></label>
              </div>
              {analyticsRange==='CUSTOM'&&<div className="flex flex-wrap gap-3 text-xs">{(['dateFrom','dateTo'] as const).map(field=><label key={field} className="flex items-center gap-2"><span className="opacity-60">{field==='dateFrom'?'From':'To'}</span><input aria-label={field==='dateFrom'?'Analytics from date':'Analytics to date'} type="date" value={filters[field]} onChange={event=>setFilters(previous=>({...previous,[field]:event.target.value}))} className={`rounded-lg border px-3 py-2 ${subCardBg}`}/></label>)}</div>}
              <details><summary className="text-[11px] opacity-60 cursor-pointer mb-2">More filters</summary>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 text-xs">
                <div>
                  <label className="block text-[10px] font-bold opacity-65 mb-1">
                    Session
                  </label>
                  <select
                    value={filters.sessionId}
                    onChange={(e) =>
                      setFilters((f) => ({ ...f, sessionId: e.target.value }))
                    }
                    className={`w-full px-2.5 py-1.5 rounded-lg border font-semibold outline-none ${subCardBg}`}
                  >
                    <option value="ALL">All Sessions</option>
                    {sessions.map((s) => {
                      const bal = s.frozenConfig?.startingBalance ?? s.startingBalance;
                      const cur = s.frozenConfig?.accountCurrency || s.accountCurrency || 'USD';
                      return (
                        <option key={s.id} value={s.id}>
                          {s.name} ({formatMoney(bal, cur)})
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold opacity-65 mb-1">
                    Mode
                  </label>
                  <select
                    value={filters.mode}
                    onChange={(e) =>
                      setFilters((f) => ({
                        ...f,
                        mode: e.target.value as AnalyticsFilterState['mode'],
                      }))
                    }
                    className={`w-full px-2.5 py-1.5 rounded-lg border font-semibold outline-none ${subCardBg}`}
                  >
                    <option value="ALL">All Modes</option>
                    <option value="BACKTESTING">Normal Backtesting</option>
                    <option value="PROP_FIRM">Prop Firm Challenge</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold opacity-65 mb-1">
                    Instrument
                  </label>
                  <select
                    value={filters.instrument}
                    onChange={(e) =>
                      setFilters((f) => ({
                        ...f,
                        instrument: e.target
                          .value as AnalyticsFilterState['instrument'],
                      }))
                    }
                    className={`w-full px-2.5 py-1.5 rounded-lg border font-semibold outline-none ${subCardBg}`}
                  >
                    <option value="ALL">All Instruments</option>
                    {INSTRUMENTS.map((inst) => (
                      <option key={inst.symbol} value={inst.symbol}>
                        {inst.symbol}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold opacity-65 mb-1">
                    Strategy
                  </label>
                  <select
                    value={filters.strategy}
                    onChange={(e) =>
                      setFilters((f) => ({ ...f, strategy: e.target.value }))
                    }
                    className={`w-full px-2.5 py-1.5 rounded-lg border font-semibold outline-none ${subCardBg}`}
                  >
                    <option value="ALL">All Strategies</option>
                    {allStrategyOptions.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold opacity-65 mb-1">
                    Direction
                  </label>
                  <select
                    value={filters.direction}
                    onChange={(e) =>
                      setFilters((f) => ({
                        ...f,
                        direction: e.target
                          .value as AnalyticsFilterState['direction'],
                      }))
                    }
                    className={`w-full px-2.5 py-1.5 rounded-lg border font-semibold outline-none ${subCardBg}`}
                  >
                    <option value="ALL">Long & Short</option>
                    <option value="LONG">Long Only</option>
                    <option value="SHORT">Short Only</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold opacity-65 mb-1">
                    Setup / Tag
                  </label>
                  <select
                    value={filters.tag}
                    onChange={(e) =>
                      setFilters((f) => ({ ...f, tag: e.target.value }))
                    }
                    className={`w-full px-2.5 py-1.5 rounded-lg border font-semibold outline-none ${subCardBg}`}
                  >
                    <option value="ALL">All Tags</option>
                    {allTagOptions.map((tg) => (
                      <option key={tg} value={tg}>
                        {tg}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-end">
                  <button
                    onClick={() =>
                      setFilters({
                        sessionId: 'ALL',
                        mode: 'ALL',
                        strategy: 'ALL',
                        instrument: 'ALL',
                        dateFrom: '',
                        dateTo: '',
                        direction: 'ALL',
                        tag: 'ALL',
                        searchQuery: '',
                        displayCurrency: 'SESSION',
                      })
                    }
                    className={`w-full py-1.5 px-2.5 rounded-lg border font-bold text-xs ${subCardBg} hover:border-blue-400`}
                  >
                    Reset Filters
                  </button>
                </div>
              </div>
              </details>
              {/* Session Trading Account Balance Banner */}
              <div className="pt-4 border-t border-gray-500/15 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div
                  className={`relative overflow-hidden p-4 rounded-2xl border transition-all ${
                    isLight
                      ? 'bg-gradient-to-br from-white via-slate-50/90 to-blue-50/40 border-slate-200/90 shadow-sm'
                      : 'bg-gradient-to-br from-[#111726]/95 via-[#0f1420]/95 to-blue-950/20 border-blue-500/20 shadow-[0_12px_30px_-16px_rgba(37,99,235,0.35)]'
                  }`}
                >
                  <div className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-blue-500 via-cyan-400 to-transparent opacity-80" />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider opacity-60">
                      Trading Account Balance
                    </span>
                    <span className="w-2 h-2 rounded-full bg-blue-400/80 shadow-[0_0_8px_rgba(96,165,250,0.8)]" />
                  </div>
                  <div className="text-base sm:text-lg font-mono font-extrabold text-blue-400 mt-1.5 tabular-nums whitespace-nowrap">
                    {formatMoney(report.startingBalance, report.accountCurrency)}
                  </div>
                  <div className="text-[11px] opacity-65 truncate mt-1">
                    {filters.sessionId === 'ALL'
                      ? `All filtered sessions (${report.accountCurrency})`
                      : `${selectedAnalyticsSession.name} (${
                          selectedAnalyticsSession.mode === 'PROP_FIRM'
                            ? 'Prop Challenge'
                            : 'Backtesting'
                        })`}
                  </div>
                </div>

                <div
                  className={`relative overflow-hidden p-4 rounded-2xl border transition-all ${
                    isLight
                      ? 'bg-gradient-to-br from-white via-slate-50/90 to-indigo-50/35 border-slate-200/90 shadow-sm'
                      : 'bg-gradient-to-br from-[#111726]/95 via-[#0f1420]/95 to-indigo-950/20 border-white/10 shadow-[0_12px_30px_-16px_rgba(15,23,42,0.6)]'
                  }`}
                >
                  <div className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-cyan-400 via-indigo-400 to-transparent opacity-75" />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider opacity-60">
                      Current Account Balance
                    </span>
                    <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md bg-white/5 border border-white/10 opacity-75">
                      Closed
                    </span>
                  </div>
                  <div className="text-base sm:text-lg font-mono font-extrabold mt-1.5 tabular-nums whitespace-nowrap">
                    {formatMoney(report.currentBalance, report.accountCurrency)}
                  </div>
                  <div className="text-[11px] font-mono opacity-65 truncate mt-1">
                    Start {formatMoney(report.startingBalance, report.accountCurrency)}{' '}
                    <span className={report.netPnl >= 0 ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                      {report.netPnl >= 0 ? '+' : '-'}{' '}
                      {formatMoney(Math.abs(report.netPnl), report.accountCurrency)}
                    </span>
                  </div>
                </div>

                <div
                  className={`relative overflow-hidden p-4 rounded-2xl border transition-all ${
                    isLight
                      ? 'bg-gradient-to-br from-white via-slate-50/90 to-cyan-50/35 border-slate-200/90 shadow-sm'
                      : 'bg-gradient-to-br from-[#111726]/95 via-[#0f1420]/95 to-cyan-950/20 border-white/10 shadow-[0_12px_30px_-16px_rgba(15,23,42,0.6)]'
                  }`}
                >
                  <div className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-teal-400 via-cyan-400 to-transparent opacity-75" />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider opacity-60">
                      Current Account Equity
                    </span>
                    <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
                      Live
                    </span>
                  </div>
                  <div className="text-base sm:text-lg font-mono font-extrabold mt-1.5 tabular-nums whitespace-nowrap">
                    {formatMoney(report.currentEquity, report.accountCurrency)}
                  </div>
                  <div className="text-[11px] font-mono opacity-65 truncate mt-1">
                    {report.filteredOpenTrades.length > 0
                      ? `${report.filteredOpenTrades.length} open position(s)`
                      : 'No open floating trades'}
                  </div>
                </div>

                <div
                  className={`relative overflow-hidden p-4 rounded-2xl border transition-all ${
                    report.netPnl >= 0
                      ? isLight
                        ? 'bg-gradient-to-br from-white via-emerald-50/40 to-teal-50/40 border-emerald-300/70 shadow-sm'
                        : 'bg-gradient-to-br from-[#101c1a]/95 via-[#0f151e]/95 to-emerald-950/30 border-emerald-500/25 shadow-[0_12px_30px_-16px_rgba(16,185,129,0.3)]'
                      : isLight
                      ? 'bg-gradient-to-br from-white via-rose-50/40 to-orange-50/30 border-rose-300/70 shadow-sm'
                      : 'bg-gradient-to-br from-[#1d1218]/95 via-[#0f151e]/95 to-rose-950/30 border-rose-500/25 shadow-[0_12px_30px_-16px_rgba(244,63,94,0.3)]'
                  }`}
                >
                  <div
                    className={`absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r ${
                      report.netPnl >= 0
                        ? 'from-emerald-400 via-teal-400 to-transparent'
                        : 'from-rose-500 via-orange-400 to-transparent'
                    }`}
                  />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider opacity-60">
                      Account Return
                    </span>
                    <span
                      className={`text-[10px] font-mono font-extrabold px-1.5 py-0.5 rounded-md border ${
                        report.netPnl >= 0
                          ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                          : 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                      }`}
                    >
                      {report.netPnl >= 0 ? 'PROFIT' : 'DRAWDOWN'}
                    </span>
                  </div>
                  <div
                    className={`text-base sm:text-lg font-mono font-extrabold mt-1.5 tabular-nums whitespace-nowrap ${
                      report.netPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {report.returnPct !== null
                      ? `${report.returnPct >= 0 ? '+' : ''}${report.returnPct.toFixed(2)}%`
                      : '0.00%'}
                  </div>
                  <div className="text-[11px] font-mono opacity-70 truncate mt-1">
                    Net P&amp;L: {formatMoney(report.netPnl, report.accountCurrency, true)}
                  </div>
                </div>
              </div>
            </div>

            {report.propChallengeSummary && (
              <div
                className={`relative overflow-hidden p-5 sm:p-6 rounded-3xl border space-y-5 ${
                  isLight
                    ? 'bg-gradient-to-br from-white via-slate-50/95 to-emerald-50/30 border-slate-200/90 shadow-lg'
                    : 'bg-gradient-to-br from-[#0e1420]/95 via-[#0b101a]/98 to-[#0d1922]/90 border-white/10 shadow-[0_20px_50px_-24px_rgba(0,0,0,0.85)]'
                }`}
              >
                <div className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full bg-emerald-500/10 blur-3xl" />
                <div className="pointer-events-none absolute -bottom-24 -left-24 w-72 h-72 rounded-full bg-cyan-500/10 blur-3xl" />

                <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-3 border-b border-gray-500/15">
                  <div className="space-y-1">
                    <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full text-[10px] font-mono font-extrabold uppercase tracking-widest bg-amber-500/15 text-amber-400 border border-amber-500/30">
                      <Trophy className="w-3.5 h-3.5" />
                      <span>2-Step Prop Firm Evaluation Progression</span>
                    </div>
                    <h3 className="text-base sm:text-lg font-extrabold tracking-tight pt-0.5">
                      Challenge 1 (Phase 1) &amp; Challenge 2 (Phase 2) Breakdown
                    </h3>
                    <p className="text-xs opacity-65 max-w-2xl">
                      Inspect each evaluation phase individually or view your combined challenge performance across all analytics charts and trade records below.
                    </p>
                  </div>
                  <div className="inline-flex flex-wrap items-center gap-1.5 p-1 rounded-2xl border border-gray-500/20 bg-black/20">
                    {(
                      [
                        { id: 'ALL', label: 'All Phases (Combined)' },
                        {
                          id: 'PHASE_1',
                          label: `Challenge 1 (${report.propChallengeSummary.phase1.targetPct}%)`,
                        },
                        {
                          id: 'PHASE_2',
                          label: `Challenge 2 (${report.propChallengeSummary.phase2.targetPct}%)`,
                        },
                      ] as const
                    ).map((tab) => {
                      const activePhaseFilter =
                        filters.challengePhaseFilter || 'ALL';
                      const isSelected = activePhaseFilter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() =>
                            setFilters((prev) => ({
                              ...prev,
                              challengePhaseFilter: tab.id,
                            }))
                          }
                          className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold transition-all ${
                            isSelected
                              ? 'bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 shadow-[0_0_20px_rgba(16,185,129,0.35)]'
                              : 'opacity-75 hover:opacity-100 hover:bg-white/5'
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="relative grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
                  {[
                    report.propChallengeSummary.phase1,
                    report.propChallengeSummary.phase2,
                  ].map((phase) => {
                    const isFocused =
                      filters.challengePhaseFilter === phase.phaseId;
                    const progressPct =
                      phase.targetAmount > 0
                        ? Math.min(
                            100,
                            Math.max(
                              0,
                              Number(
                                (
                                  (Math.max(0, phase.netPnl) /
                                    phase.targetAmount) *
                                  100
                                ).toFixed(1)
                              )
                            )
                          )
                        : 0;
                    const isPhasePassed =
                      phase.status === 'PASSED' || progressPct >= 100;
                    const effectiveStatus =
                      phase.status === 'FAILED'
                        ? 'FAILED'
                        : isPhasePassed
                        ? 'PASSED'
                        : phase.status;
                    const badgeCls =
                      effectiveStatus === 'PASSED'
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40 shadow-[0_0_15px_rgba(16,185,129,0.25)]'
                        : effectiveStatus === 'FAILED'
                        ? 'bg-rose-500/20 text-rose-300 border border-rose-400/40 shadow-[0_0_15px_rgba(244,63,94,0.25)]'
                        : effectiveStatus === 'ACTIVE'
                        ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-400/35'
                        : 'bg-gray-500/15 text-gray-400 border border-gray-500/25';
                    return (
                      <div
                        key={phase.phaseId}
                        className={`relative overflow-hidden p-5 rounded-2xl border space-y-4 transition-all ${
                          isFocused
                            ? 'border-emerald-400/80 ring-1 ring-emerald-400/30'
                            : effectiveStatus === 'PASSED'
                            ? 'border-emerald-500/40'
                            : effectiveStatus === 'FAILED'
                            ? 'border-rose-500/40'
                            : isLight
                            ? 'border-slate-200/90'
                            : 'border-white/10'
                        } ${
                          isLight
                            ? 'bg-white/90 shadow-sm'
                            : 'bg-[#121826]/90 shadow-inner'
                        }`}
                      >
                        <div
                          className={`absolute inset-x-0 top-0 h-1 ${
                            effectiveStatus === 'PASSED'
                              ? 'bg-gradient-to-r from-emerald-400 via-teal-400 to-cyan-400'
                              : effectiveStatus === 'FAILED'
                              ? 'bg-gradient-to-r from-rose-500 via-orange-400 to-rose-400'
                              : effectiveStatus === 'ACTIVE'
                              ? 'bg-gradient-to-r from-cyan-400 via-blue-500 to-indigo-500'
                              : 'bg-gray-500/25'
                          }`}
                        />

                        <div className="flex items-start justify-between gap-3 pt-0.5">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm sm:text-base font-extrabold tracking-tight">
                                {phase.label}
                              </span>
                              <span className="text-[10px] font-mono font-extrabold px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                                {phase.targetPct}% Target (
                                {formatMoney(
                                  phase.targetAmount,
                                  report.accountCurrency
                                )}
                                )
                              </span>
                            </div>
                            <div className="text-[11px] opacity-65 font-mono">
                              Max Daily Loss: {phase.maxDailyDrawdownPct}% · Max
                              Overall Loss: {phase.maxOverallDrawdownPct}%
                            </div>
                          </div>
                          <span
                            className={`text-[10px] font-mono font-extrabold px-2.5 py-1 rounded-full uppercase tracking-wider shrink-0 ${badgeCls}`}
                          >
                            {effectiveStatus === 'PENDING'
                              ? 'Unlocks After Phase 1'
                              : effectiveStatus === 'PASSED'
                              ? '✓ PASSED'
                              : effectiveStatus === 'FAILED'
                              ? '✕ FAILED'
                              : '● ACTIVE'}
                          </span>
                        </div>

                        <div className="grid grid-cols-3 gap-2.5 p-3 rounded-xl border border-gray-500/15 bg-black/20 text-xs font-mono">
                          <div>
                            <div className="text-[9px] uppercase tracking-wider opacity-60">
                              Net P&amp;L / Return
                            </div>
                            <div
                              className={`font-extrabold mt-0.5 ${
                                phase.netPnl >= 0
                                  ? 'text-emerald-400'
                                  : 'text-rose-400'
                              }`}
                            >
                              {formatMoney(
                                phase.netPnl,
                                report.accountCurrency,
                                true
                              )}{' '}
                              <span className="opacity-85">
                                ({phase.returnPct >= 0 ? '+' : ''}
                                {phase.returnPct.toFixed(2)}%)
                              </span>
                            </div>
                          </div>
                          <div className="border-l border-gray-500/15 pl-2.5">
                            <div className="text-[9px] uppercase tracking-wider opacity-60">
                              Balance
                            </div>
                            <div className="font-extrabold mt-0.5">
                              {formatMoney(
                                phase.finalBalance,
                                report.accountCurrency
                              )}
                            </div>
                          </div>
                          <div className="border-l border-gray-500/15 pl-2.5">
                            <div className="text-[9px] uppercase tracking-wider opacity-60">
                              Trades &amp; Win Rate
                            </div>
                            <div className="font-extrabold mt-0.5">
                              {phase.tradesCount}T ·{' '}
                              {phase.winRatePct !== null
                                ? `${phase.winRatePct}% WR`
                                : 'N/A'}
                            </div>
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[11px] font-mono">
                            <span className="font-bold opacity-85">
                              Target Progress:{' '}
                              <span
                                className={
                                  effectiveStatus === 'PASSED'
                                    ? 'text-emerald-400'
                                    : 'text-cyan-400'
                                }
                              >
                                {progressPct}%
                              </span>
                            </span>
                            <span className="opacity-70">
                              Trading Days: {phase.tradingDaysCompleted}/
                              {phase.minTradingDaysRequired}
                            </span>
                          </div>
                          <div className="h-2.5 rounded-full bg-gray-500/20 overflow-hidden p-0.5">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${
                                effectiveStatus === 'PASSED'
                                  ? 'bg-gradient-to-r from-emerald-500 via-emerald-400 to-teal-300 shadow-[0_0_12px_rgba(16,185,129,0.6)]'
                                  : effectiveStatus === 'FAILED'
                                  ? 'bg-gradient-to-r from-rose-600 to-orange-400'
                                  : 'bg-gradient-to-r from-blue-500 via-cyan-400 to-emerald-400'
                              }`}
                              style={{ width: `${progressPct}%` }}
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              setFilters((prev) => ({
                                ...prev,
                                challengePhaseFilter: isFocused
                                  ? 'ALL'
                                  : phase.phaseId,
                              }))
                            }
                            className={`px-3.5 py-1.5 rounded-xl text-[11px] font-extrabold border transition-all ${
                              isFocused
                                ? 'bg-emerald-500 text-slate-950 border-emerald-400 shadow'
                                : 'border-emerald-500/35 text-emerald-400 hover:bg-emerald-500/10'
                            }`}
                          >
                            {isFocused
                              ? `Showing ${phase.label} Only (Show All)`
                              : `Filter by ${phase.label}`}
                          </button>

                          {phase.phaseId === 'PHASE_1' &&
                            effectiveStatus === 'PASSED' &&
                            report.propChallengeSummary?.currentPhase === 'PHASE_1' &&
                            onStartNewChallengeAttempt && (
                              <button
                                type="button"
                                onClick={() =>
                                  onStartNewChallengeAttempt(
                                    selectedAnalyticsSession.id,
                                    'PHASE_2'
                                  )
                                }
                                className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:brightness-110 text-slate-950 text-[11px] font-extrabold inline-flex items-center gap-1.5 shadow-lg transition"
                              >
                                <Trophy className="w-3.5 h-3.5" />
                                <span>Move to Phase 2 →</span>
                              </button>
                            )}

                          {effectiveStatus === 'FAILED' &&
                            onStartNewChallengeAttempt && (
                              <button
                                type="button"
                                onClick={() =>
                                  onStartNewChallengeAttempt(
                                    selectedAnalyticsSession.id,
                                    phase.phaseId
                                  )
                                }
                                className="px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-extrabold inline-flex items-center gap-1.5 shadow transition"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>
                                  Redo{' '}
                                  {phase.phaseId === 'PHASE_2'
                                    ? 'Phase 2'
                                    : 'Phase 1'}
                                </span>
                              </button>
                            )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <PerformanceOverview report={report} isLight={isLight} />
            <AnalystReportSection
              analystReport={analystReport}
              currency={report.accountCurrency}
              isLight={isLight}
            />
            <details className="hub-surface rounded-2xl p-4 space-y-4"><summary className="cursor-pointer text-xs font-semibold opacity-75">Advanced metrics, drawdown &amp; execution costs</summary>
            {/* 13 Explicit KPIs Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {/* 1. Net P&L & Return % */}
              <div className={`${kpiCardCls} before:from-emerald-400 before:to-cyan-400`}>
                <div className="text-[10px] font-bold uppercase opacity-60">
                  Net Realised P&L
                </div>
                <div
                  className={`text-sm sm:text-base font-mono font-bold mt-1 tabular-nums whitespace-nowrap ${
                    report.netPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {formatMoney(report.netPnl, report.accountCurrency, true)}
                </div>
                <div className="text-[10px] font-mono opacity-75">
                  Return:{' '}
                  {report.returnPct !== null
                    ? `${report.returnPct >= 0 ? '+' : ''}${report.returnPct.toFixed(2)}%`
                    : 'N/A'}
                </div>
              </div>

              {/* 2. Trading Account Balance & Equity */}
              <div className={`${kpiCardCls} before:from-blue-500 before:to-cyan-400`}>
                <div className="text-[10px] font-bold uppercase opacity-60">
                  Account Balance / Equity
                </div>
                <div className="text-sm sm:text-base font-mono font-bold mt-1 tabular-nums whitespace-nowrap">
                  {formatMoney(report.currentBalance, report.accountCurrency)}
                </div>
                <div className="text-[10px] font-mono opacity-75 truncate">
                  Account Size: {formatMoney(report.startingBalance, report.accountCurrency)}
                </div>
                <div className="text-[10px] font-mono text-blue-400 truncate">
                  Eq: {formatMoney(report.currentEquity, report.accountCurrency)}
                </div>
              </div>

              {/* 3 & 4. Closed Trades + Wins/Losses/BE */}
              <div className={`${kpiCardCls} before:from-violet-500 before:to-fuchsia-400`}>
                <div className="text-[10px] font-bold uppercase opacity-60">
                  Closed Trades
                </div>
                <div className="text-sm sm:text-base font-mono font-bold mt-1 tabular-nums">
                  {report.totalClosedTrades}
                </div>
                <div className="text-[10px] font-mono opacity-80">
                  <span className="text-emerald-400">{report.winsCount}W</span> ·{' '}
                  <span className="text-rose-400">{report.lossesCount}L</span> ·{' '}
                  <span>{report.breakevensCount}BE</span>
                </div>
              </div>

              {/* 5. Win Rate */}
              <div className={`${kpiCardCls} before:from-emerald-500 before:to-lime-300`}>
                <div className="text-[10px] font-bold uppercase opacity-60">
                  Win Rate
                </div>
                <div className="text-sm sm:text-base font-mono font-bold mt-1 text-emerald-400 tabular-nums">
                  {report.winRatePct !== null
                    ? `${report.winRatePct.toFixed(1)}%`
                    : 'N/A'}
                </div>
                <div className="text-[10px] opacity-65">
                  Formula: Wins / Total Closed
                </div>
              </div>

              {/* 6. Profit Factor */}
              <div className={`${kpiCardCls} before:from-blue-500 before:to-indigo-400`}>
                <div className="text-[10px] font-bold uppercase opacity-60">
                  Profit Factor
                </div>
                <div className="text-sm sm:text-base font-mono font-bold mt-1 text-blue-400 tabular-nums">
                  {report.profitFactor !== null
                    ? report.profitFactor.toFixed(2)
                    : report.grossProfit > 0 && report.grossLossAbs === 0
                    ? '∞ (No Losses)'
                    : 'N/A'}
                </div>
                <div className="text-[10px] opacity-65">
                  Gross Profit / |Gross Loss|
                </div>
              </div>

              {/* 7. Average Win & Loss */}
              <div className={`${kpiCardCls} before:from-emerald-400 before:to-rose-400`}>
                <div className="text-[10px] font-bold uppercase opacity-60">
                  Avg Win / Avg Loss
                </div>
                <div className="text-xs font-mono font-bold mt-1.5 space-y-0.5 tabular-nums">
                  <div className="text-emerald-400">
                    W:{' '}
                    {report.avgWin !== null
                      ? formatMoney(report.avgWin, report.accountCurrency, true)
                      : 'N/A'}
                  </div>
                  <div className="text-rose-400">
                    L:{' '}
                    {report.avgLoss !== null
                      ? formatMoney(-report.avgLoss, report.accountCurrency)
                      : 'N/A'}
                  </div>
                </div>
              </div>

              {/* 8. Expectancy per Trade */}
              <div className={`${kpiCardCls} before:from-cyan-400 before:to-blue-500`}>
                <div className="text-[10px] font-bold uppercase opacity-60">
                  Expectancy / Trade
                </div>
                <div
                  className={`text-sm sm:text-base font-mono font-bold mt-1 tabular-nums whitespace-nowrap ${
                    (report.expectancyPerTrade || 0) >= 0
                      ? 'text-emerald-400'
                      : 'text-rose-400'
                  }`}
                >
                  {report.expectancyPerTrade !== null
                    ? formatMoney(
                        report.expectancyPerTrade,
                        report.accountCurrency,
                        true
                      )
                    : 'N/A'}
                </div>
                <div className="text-[10px] opacity-65">Net P&L / Closed Trades</div>
              </div>

              {/* 9. Average Realised R-Multiple */}
              <div className={`${kpiCardCls} before:from-indigo-500 before:to-violet-400`}>
                <div className="text-[10px] font-bold uppercase opacity-60">
                  Avg Realised R
                </div>
                <div className="text-sm sm:text-base font-mono font-bold mt-1 text-indigo-400 tabular-nums">
                  {report.avgRealisedR !== null
                    ? `${report.avgRealisedR >= 0 ? '+' : ''}${report.avgRealisedR.toFixed(
                        2
                      )}R`
                    : 'N/A'}
                </div>
                <div className="text-[10px] opacity-65">
                  {report.tradesWithDefinedRiskCount} trade(s) with initial SL
                </div>
              </div>

              {/* 10. Max Equity Drawdown */}
              <div className={`${kpiCardCls} before:from-rose-500 before:to-orange-400`}>
                <div className="text-[10px] font-bold uppercase opacity-60">
                  Max Equity Drawdown
                </div>
                <div className="text-sm sm:text-base font-mono font-bold mt-1 text-rose-400 tabular-nums">
                  {report.maxEquityDrawdownPct.toFixed(2)}%
                </div>
                <div className="text-[10px] font-mono opacity-75">
                  {formatMoney(
                    report.maxEquityDrawdownDollars,
                    report.accountCurrency
                  )}{' '}
                  peak-to-trough
                </div>
              </div>

              {/* 11, 12, 13. Streaks, Avg Hold Time & Trading Costs */}
              <div className={`${kpiCardCls} before:from-amber-400 before:to-orange-500`}>
                <div className="text-[10px] font-bold uppercase opacity-60">
                  Streaks / Hold / Costs
                </div>
                <div className="text-[11px] font-mono mt-1 space-y-0.5">
                  <div>
                    Streak:{' '}
                    <span className="text-emerald-400 font-bold">
                      {report.longestWinStreak}W
                    </span>{' '}
                    /{' '}
                    <span className="text-rose-400 font-bold">
                      {report.longestLossStreak}L
                    </span>
                  </div>
                  <div>
                    Avg Hold: {formatDurationCompact(report.avgHoldingTimeSeconds)}
                  </div>
                  <div className="text-amber-400">
                    Costs:{' '}
                    {formatMoney(report.totalTradingCosts, report.accountCurrency)}
                  </div>
                </div>
              </div>
            </div>

            {/* Balance & Equity Curve + Drawdown Over Time Charts */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-w-0">
              {(() => {
                const pts = report.equityCurve;
                const initBal = report.startingBalance;
                const rules =
                  selectedAnalyticsSession.frozenConfig?.propFirmRules ||
                  selectedAnalyticsSession.propFirmRules;
                const isProp = selectedAnalyticsSession.mode === 'PROP_FIRM' && !!rules;
                const targetLine = isProp
                  ? initBal * (1 + rules.profitTargetPct / 100)
                  : null;
                const floorLine = isProp
                  ? initBal * (1 - rules.maxTotalDrawdownPct / 100)
                  : null;
                const lastPt = pts[pts.length - 1];
                const curEquity = lastPt ? lastPt.equity : initBal;
                const changeAbs = curEquity - initBal;
                const changePct = initBal > 0 ? (changeAbs / initBal) * 100 : 0;
                const peakEquity = pts.length
                  ? Math.max(...pts.map((p) => p.equity))
                  : initBal;
                const currentDD = lastPt ? lastPt.drawdownPct : 0;
                const currentDDDollars = lastPt ? lastPt.drawdownDollars : 0;
                const maxDDPoint = pts.reduce<(typeof pts)[number] | null>(
                  (best, p) => (!best || p.drawdownPct > best.drawdownPct ? p : best),
                  null
                );

                return (
                  <>
                    <div
                      className={`lg:col-span-8 min-w-0 relative overflow-hidden p-4 sm:p-5 rounded-2xl border space-y-4 ${cardBg}`}
                    >
                      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-blue-500/70 to-transparent" />
                      <div className="pointer-events-none absolute -top-24 -right-24 h-56 w-56 rounded-full bg-blue-500/10 blur-3xl" />
                      <div className="relative flex items-start justify-between flex-wrap gap-3">
                        <div>
                          <h3 className="text-xs font-extrabold uppercase tracking-wider bg-gradient-to-r from-blue-400 via-indigo-400 to-cyan-300 bg-clip-text text-transparent">
                            Balance &amp; Equity Curve
                          </h3>
                          <p className="text-[11px] opacity-65">
                            Trading Account Balance: {formatMoney(initBal, report.accountCurrency)} · Includes Prop Firm Profit Target &amp; Max Loss Drawdown Boundary Overlays
                          </p>
                          <div className="mt-2 flex items-baseline gap-2.5 flex-wrap">
                            <span className="text-lg sm:text-xl font-mono font-bold tracking-tight tabular-nums">
                              {formatMoney(curEquity, report.accountCurrency)}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-bold border ${
                                changeAbs >= 0
                                  ? 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30'
                                  : 'text-rose-400 bg-rose-500/10 border-rose-500/30'
                              }`}
                            >
                              {formatMoney(changeAbs, report.accountCurrency, true)} (
                              {changePct >= 0 ? '+' : ''}
                              {changePct.toFixed(2)}%)
                            </span>
                            <span className="text-[10px] font-mono opacity-60">
                              Peak {formatMoney(peakEquity, report.accountCurrency)}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-3 text-[10px] font-mono flex-wrap">
                          <span className="flex items-center gap-1.5 text-blue-400">
                            <span className="w-4 h-1 rounded-full bg-gradient-to-r from-indigo-400 via-blue-500 to-cyan-300" />{' '}
                            Equity
                          </span>
                          <span className="flex items-center gap-1.5 text-emerald-400">
                            <span className="w-4 border-t-2 border-dashed border-emerald-400" />{' '}
                            Balance
                          </span>
                          {isProp && (
                            <>
                              <span className="flex items-center gap-1 text-emerald-300">
                                --- Profit Target
                              </span>
                              <span className="flex items-center gap-1 text-rose-400">
                                --- Loss Floor
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <div
                        className={`relative rounded-xl border p-2 pt-3 ${
                          isLight
                            ? 'bg-gradient-to-b from-slate-50 to-white border-slate-200'
                            : 'bg-gradient-to-b from-[#111520] to-[#0e1117] border-white/5'
                        }`}
                      >
                        <EquityCurveChart
                          points={pts}
                          initialBalance={initBal}
                          targetLine={targetLine}
                          floorLine={floorLine}
                          currency={report.accountCurrency}
                          isLight={isLight}
                          height={300}
                        />
                      </div>
                    </div>

                    {/* Drawdown Over Time & Outcome Distribution */}
                    <div className="lg:col-span-4 min-w-0 flex flex-col gap-4">
                      <div
                        className={`relative overflow-hidden p-4 rounded-2xl border space-y-3 ${cardBg}`}
                      >
                        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-rose-500/70 to-transparent" />
                        <div className="pointer-events-none absolute -top-20 -left-16 h-44 w-44 rounded-full bg-rose-500/10 blur-3xl" />
                        <div className="relative flex items-start justify-between gap-2">
                          <div>
                            <h3 className="text-xs font-extrabold uppercase tracking-wider bg-gradient-to-r from-rose-400 via-pink-400 to-orange-300 bg-clip-text text-transparent">
                              Drawdown Curve (%)
                            </h3>
                            <p className="text-[11px] opacity-65">
                              Peak-to-trough equity drawdown progression
                            </p>
                          </div>
                        </div>

                        <div className="relative grid grid-cols-2 gap-2">
                          <div className="rounded-xl border border-rose-500/25 bg-gradient-to-br from-rose-500/15 to-rose-500/[0.02] px-3 py-2">
                            <div className="text-[9px] font-bold uppercase tracking-wider opacity-70">
                              Max Drawdown
                            </div>
                            <div className="text-base font-mono font-black text-rose-400">
                              -{report.maxEquityDrawdownPct.toFixed(2)}%
                            </div>
                            <div className="text-[10px] font-mono opacity-70 truncate">
                              {formatMoney(
                                -report.maxEquityDrawdownDollars,
                                report.accountCurrency
                              )}
                              {maxDDPoint && maxDDPoint.drawdownPct > 0
                                ? ` · ${maxDDPoint.label}`
                                : ''}
                            </div>
                          </div>
                          <div
                            className={`rounded-xl border px-3 py-2 ${
                              currentDD > 0
                                ? 'border-orange-500/25 bg-gradient-to-br from-orange-500/15 to-orange-500/[0.02]'
                                : 'border-emerald-500/25 bg-gradient-to-br from-emerald-500/15 to-emerald-500/[0.02]'
                            }`}
                          >
                            <div className="text-[9px] font-bold uppercase tracking-wider opacity-70">
                              Current Drawdown
                            </div>
                            <div
                              className={`text-base font-mono font-black ${
                                currentDD > 0 ? 'text-orange-300' : 'text-emerald-400'
                              }`}
                            >
                              {currentDD > 0 ? `-${currentDD.toFixed(2)}%` : '0.00%'}
                            </div>
                            <div className="text-[10px] font-mono opacity-70 truncate">
                              {currentDD > 0
                                ? formatMoney(-currentDDDollars, report.accountCurrency)
                                : 'At equity peak'}
                            </div>
                          </div>
                        </div>

                        <div
                          className={`relative rounded-xl border p-1.5 pt-2 ${
                            isLight
                              ? 'bg-gradient-to-b from-rose-50/60 to-white border-slate-200'
                              : 'bg-gradient-to-b from-[#121019] to-[#0e1117] border-white/5'
                          }`}
                        >
                          <DrawdownChart
                            points={pts}
                            currency={report.accountCurrency}
                            isLight={isLight}
                            height={200}
                            limitPct={isProp ? rules.maxTotalDrawdownPct : null}
                          />
                        </div>
                      </div>

                      {/* Outcome R-Multiple Distribution */}
                      <div
                        className={`relative overflow-hidden flex-1 p-4 rounded-2xl border space-y-2.5 ${cardBg}`}
                      >
                        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-indigo-500/70 to-transparent" />
                        <div className="flex items-center justify-between">
                          <div className="text-[10px] font-extrabold uppercase tracking-wider bg-gradient-to-r from-indigo-400 to-cyan-300 bg-clip-text text-transparent">
                            Trade Outcome Distribution
                          </div>
                          <span className="text-[10px] font-mono opacity-60">
                            {report.outcomeDistribution.reduce((s, b) => s + b.count, 0)}{' '}
                            trades
                          </span>
                        </div>
                        <div className="space-y-1.5 text-[10px] font-mono">
                          {(() => {
                            const maxBucket = Math.max(
                              1,
                              ...report.outcomeDistribution.map((x) => x.count)
                            );
                            return report.outcomeDistribution.map((b) => (
                              <GradientBar
                                key={b.bucketLabel}
                                label={b.bucketLabel}
                                value={b.count}
                                max={maxBucket}
                                tone={b.tone}
                              />
                            ));
                          })()}
                        </div>
                      </div>
                    </div>
                  </>
                );
              })()}
            </div>

            </details>

            {/* P&L Calendar (Daily / Weekly / Monthly / Yearly) & Breakdowns by Instrument / Strategy / Hour */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-w-0">
              {/* P&L Calendar */}
              <PnlCalendar
                trades={report.filteredClosedTrades}
                accountCurrency={report.accountCurrency}
                startingBalance={report.startingBalance}
                calendarMonthDate={calendarMonthDate}
                onChangeCalendarMonthDate={setCalendarMonthDate}
                isLight={isLight}
                cardBg={cardBg}
                subCardBg={subCardBg}
              />

              {/* Performance by Instrument, Strategy, Direction & Hour */}
              <div className={`lg:col-span-6 min-w-0 overflow-hidden p-4 rounded-2xl border space-y-4 ${cardBg}`}>
                <h3 className="text-xs font-extrabold uppercase tracking-wider">
                  Performance Breakdowns (Instrument · Strategy · Direction · Month)
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px] font-mono">
                  <div className={`p-3 rounded-xl border space-y-1.5 ${subCardBg}`}>
                    <div className="text-[10px] font-bold uppercase opacity-70">
                      By Instrument
                    </div>
                    {report.byInstrument.length === 0 ? (
                      <div className="opacity-50">No closed trades</div>
                    ) : (
                      report.byInstrument.map((row) => (
                        <div
                          key={row.symbol}
                          className="flex items-center justify-between"
                        >
                          <span className="font-bold">
                            {row.symbol} ({row.trades})
                          </span>
                          <span
                            className={
                              row.netPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }
                          >
                            {formatMoney(row.netPnl, report.accountCurrency, true)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>

                  <div className={`p-3 rounded-xl border space-y-1.5 ${subCardBg}`}>
                    <div className="text-[10px] font-bold uppercase opacity-70">
                      By Strategy
                    </div>
                    {report.byStrategy.length === 0 ? (
                      <div className="opacity-50">No closed trades</div>
                    ) : (
                      report.byStrategy.map((row) => (
                        <div
                          key={row.strategy}
                          className="flex items-center justify-between"
                        >
                          <span className="truncate max-w-[120px]">
                            {row.strategy} ({row.trades})
                          </span>
                          <span
                            className={
                              row.netPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }
                          >
                            {formatMoney(row.netPnl, report.accountCurrency, true)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>

                  <div className={`p-3 rounded-xl border space-y-1.5 ${subCardBg}`}>
                    <div className="text-[10px] font-bold uppercase opacity-70">
                      By Direction
                    </div>
                    {report.byDirection.map((row) => (
                      <div
                        key={row.direction}
                        className="flex items-center justify-between"
                      >
                        <span className="font-bold">
                          {row.direction} ({row.trades})
                        </span>
                        <span
                          className={
                            row.netPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }
                        >
                          {formatMoney(row.netPnl, report.accountCurrency, true)}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className={`p-3 rounded-xl border space-y-1.5 ${subCardBg}`}>
                    <div className="text-[10px] font-bold uppercase opacity-70">
                      Monthly Summary
                    </div>
                    {report.byMonth.slice(0, 4).map((m) => (
                      <div
                        key={m.monthKey}
                        className="flex items-center justify-between"
                      >
                        <span>
                          {m.monthKey} ({m.trades}T)
                        </span>
                        <span
                          className={
                            m.netPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }
                        >
                          {formatMoney(m.netPnl, report.accountCurrency, true)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* OPEN / ACTIVE POSITIONS (if any) */}
            {report.filteredOpenTrades.length > 0 && (
              <div className={`min-w-0 max-w-full overflow-hidden p-4 rounded-2xl border space-y-3 ${cardBg}`}>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-extrabold uppercase tracking-wider">
                      Open &amp; Pending Positions ({report.filteredOpenTrades.length})
                    </h3>
                    <p className="text-[11px] opacity-65">
                      Active or pending trades currently open in your selected session(s).
                    </p>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs font-mono">
                    <thead>
                      <tr className="border-b border-gray-500/20 text-[10px] uppercase opacity-60">
                        <th className="py-2 px-2">Symbol</th>
                        <th className="py-2 px-2">Side</th>
                        <th className="py-2 px-2">Status</th>
                        <th className="py-2 px-2">Entry</th>
                        <th className="py-2 px-2">Lots</th>
                        <th className="py-2 px-2">SL / TP</th>
                        <th className="py-2 px-2">Opened</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-500/15">
                      {report.filteredOpenTrades.map((tr) => (
                        <tr key={tr.id}>
                          <td className="py-2 px-2 font-bold">{tr.symbol || 'XAUUSD'}</td>
                          <td className={`py-2 px-2 font-bold ${tr.side === 'LONG' ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {tr.side}
                          </td>
                          <td className="py-2 px-2">
                            <span className="rounded-md bg-cyan-500/15 text-cyan-400 px-2 py-0.5 text-[10px] font-bold">
                              {tr.status}
                            </span>
                          </td>
                          <td className="py-2 px-2">{Number(tr.entryPrice || 0).toFixed(2)}</td>
                          <td className="py-2 px-2">{tr.lotSize}</td>
                          <td className="py-2 px-2 opacity-75">
                            {tr.stopLoss ? Number(tr.stopLoss).toFixed(2) : '—'} / {tr.takeProfit ? Number(tr.takeProfit).toFixed(2) : '—'}
                          </td>
                          <td className="py-2 px-2 opacity-75">
                            {tr.entryTime ? new Date(tr.entryTime * 1000).toLocaleDateString() : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* SEARCHABLE TRADE TABLE */}
            <div className={`min-w-0 max-w-full overflow-hidden p-4 rounded-2xl border space-y-3 ${cardBg}`}>
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <h3 className="text-xs font-extrabold uppercase tracking-wider">
                    Searchable Closed Trade Ledger (
                    {displayedLedgerTrades.length !==
                    report.filteredClosedTrades.length
                      ? `${displayedLedgerTrades.length} of ${report.filteredClosedTrades.length} Trades`
                      : `${report.filteredClosedTrades.length} Trades`}
                    )
                  </h3>
                  <p className="text-[11px] opacity-65">
                    Click any trade row to inspect its execution fills, journal entry, and historical candlestick chart context (without altering the active replay clock).
                  </p>
                </div>
                <div className="relative w-full lg:w-72 shrink-0">
                  <Search className="w-3.5 h-3.5 opacity-50 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={filters.searchQuery}
                    onChange={(e) =>
                      setFilters((f) => ({ ...f, searchQuery: e.target.value }))
                    }
                    placeholder="Search symbol, strategy, notes, tag..."
                    className={`w-full pl-8 pr-7 py-1.5 rounded-lg border text-xs outline-none focus:border-blue-500/60 transition ${subCardBg}`}
                  />
                  {filters.searchQuery && (
                    <button
                      type="button"
                      aria-label="Clear ledger search"
                      onClick={() =>
                        setFilters((f) => ({ ...f, searchQuery: '' }))
                      }
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 opacity-55 hover:opacity-100 transition"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* SORT & QUICK FILTER CONTROLS */}
              <div
                className={`flex flex-col xl:flex-row xl:items-center justify-between gap-2.5 p-2.5 rounded-xl border text-xs ${subCardBg}`}
              >
                {/* Sort Presets + Full Sort Selector */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider opacity-65 mr-1">
                    <ArrowUpDown className="w-3 h-3" />
                    <span>Sort:</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setLedgerSortBy('LATEST')}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition ${
                      ledgerSortBy === 'LATEST'
                        ? 'bg-blue-600 text-white border-blue-500 shadow-sm'
                        : `${cardBg} opacity-80 hover:opacity-100 hover:border-blue-400/60`
                    }`}
                  >
                    Latest Trades
                  </button>
                  <button
                    type="button"
                    onClick={() => setLedgerSortBy('MOST_PROFITABLE')}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition ${
                      ledgerSortBy === 'MOST_PROFITABLE'
                        ? 'bg-emerald-600 text-white border-emerald-500 shadow-sm'
                        : `${cardBg} opacity-80 hover:opacity-100 hover:border-emerald-400/60`
                    }`}
                  >
                    Most Profitable
                  </button>
                  <button
                    type="button"
                    onClick={() => setLedgerSortBy('BIGGEST_LOSS')}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition ${
                      ledgerSortBy === 'BIGGEST_LOSS'
                        ? 'bg-rose-600 text-white border-rose-500 shadow-sm'
                        : `${cardBg} opacity-80 hover:opacity-100 hover:border-rose-400/60`
                    }`}
                  >
                    Biggest Loss
                  </button>
                  <select
                    aria-label="Sort closed trade ledger"
                    value={ledgerSortBy}
                    onChange={(e) =>
                      setLedgerSortBy(e.target.value as TradeLedgerSortOption)
                    }
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold outline-none focus:border-blue-500/60 cursor-pointer ${cardBg}`}
                  >
                    {TRADE_LEDGER_SORT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Quick Outcome, Side & Symbol Filters */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider opacity-65 mr-1">
                    <Filter className="w-3 h-3" />
                    <span>Filter:</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setLedgerOutcomeFilter('ALL')}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition ${
                      ledgerOutcomeFilter === 'ALL'
                        ? 'bg-blue-600 text-white border-blue-500 shadow-sm'
                        : `${cardBg} opacity-80 hover:opacity-100`
                    }`}
                  >
                    All ({ledgerCounts.total})
                  </button>
                  <button
                    type="button"
                    onClick={() => setLedgerOutcomeFilter('WINNERS')}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition ${
                      ledgerOutcomeFilter === 'WINNERS'
                        ? 'bg-emerald-600 text-white border-emerald-500 shadow-sm'
                        : `${cardBg} opacity-80 hover:opacity-100 hover:border-emerald-400/60`
                    }`}
                  >
                    Winners ({ledgerCounts.winners})
                  </button>
                  <button
                    type="button"
                    onClick={() => setLedgerOutcomeFilter('LOSERS')}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition ${
                      ledgerOutcomeFilter === 'LOSERS'
                        ? 'bg-rose-600 text-white border-rose-500 shadow-sm'
                        : `${cardBg} opacity-80 hover:opacity-100 hover:border-rose-400/60`
                    }`}
                  >
                    Losses ({ledgerCounts.losers})
                  </button>
                  {(ledgerCounts.breakeven > 0 ||
                    ledgerOutcomeFilter === 'BREAKEVEN') && (
                    <button
                      type="button"
                      onClick={() => setLedgerOutcomeFilter('BREAKEVEN')}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition ${
                        ledgerOutcomeFilter === 'BREAKEVEN'
                          ? 'bg-slate-600 text-white border-slate-500 shadow-sm'
                          : `${cardBg} opacity-80 hover:opacity-100`
                      }`}
                    >
                      BE ({ledgerCounts.breakeven})
                    </button>
                  )}

                  <select
                    aria-label="Filter closed trade ledger by side"
                    value={ledgerSideFilter}
                    onChange={(e) =>
                      setLedgerSideFilter(
                        e.target.value as TradeLedgerSideFilter
                      )
                    }
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold outline-none focus:border-blue-500/60 cursor-pointer ${cardBg}`}
                  >
                    <option value="ALL">All Sides</option>
                    <option value="LONG">Long Only</option>
                    <option value="SHORT">Short Only</option>
                  </select>

                  {(ledgerSymbolOptions.length > 1 ||
                    ledgerSymbolFilter !== 'ALL') && (
                    <select
                      aria-label="Filter closed trade ledger by symbol"
                      value={ledgerSymbolFilter}
                      onChange={(e) => setLedgerSymbolFilter(e.target.value)}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold outline-none focus:border-blue-500/60 cursor-pointer ${cardBg}`}
                    >
                      <option value="ALL">All Symbols</option>
                      {ledgerSymbolOptions.map((sym) => (
                        <option key={sym} value={sym}>
                          {sym}
                        </option>
                      ))}
                    </select>
                  )}

                  {hasActiveLedgerFilter && (
                    <button
                      type="button"
                      onClick={resetLedgerFilters}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold hover:border-blue-400/70 transition ${cardBg}`}
                      title="Reset ledger filters and search"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reset</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs font-mono">
                  <thead>
                    <tr className="border-b border-gray-500/20 text-[10px] uppercase opacity-75">
                      <th className="py-2 px-2">
                        <button
                          type="button"
                          onClick={() =>
                            handleColumnSortToggle('LATEST', 'OLDEST')
                          }
                          className="inline-flex items-center gap-1 uppercase font-bold hover:text-blue-500 transition"
                          title="Sort by Exit Time"
                        >
                          <span>Exit Time</span>
                          {ledgerSortBy === 'LATEST' ? (
                            <ArrowDown className="w-3 h-3 text-blue-500" />
                          ) : ledgerSortBy === 'OLDEST' ? (
                            <ArrowUp className="w-3 h-3 text-blue-500" />
                          ) : (
                            <ArrowUpDown className="w-3 h-3 opacity-40" />
                          )}
                        </button>
                      </th>
                      <th className="py-2 px-2">Account Balance</th>
                      <th className="py-2 px-2">Symbol</th>
                      <th className="py-2 px-2">Side</th>
                      <th className="py-2 px-2">
                        <button
                          type="button"
                          onClick={() => handleColumnSortToggle('LARGEST_LOTS')}
                          className="inline-flex items-center gap-1 uppercase font-bold hover:text-blue-500 transition"
                          title="Sort by Lot Size"
                        >
                          <span>Lots</span>
                          {ledgerSortBy === 'LARGEST_LOTS' ? (
                            <ArrowDown className="w-3 h-3 text-blue-500" />
                          ) : (
                            <ArrowUpDown className="w-3 h-3 opacity-40" />
                          )}
                        </button>
                      </th>
                      <th className="py-2 px-2">Entry → Exit</th>
                      <th className="py-2 px-2">Strategy / Tags</th>
                      <th className="py-2 px-2">
                        <button
                          type="button"
                          onClick={() =>
                            handleColumnSortToggle('HIGHEST_R', 'LOWEST_R')
                          }
                          className="inline-flex items-center gap-1 uppercase font-bold hover:text-blue-500 transition"
                          title="Sort by Realised R-Multiple"
                        >
                          <span>Realised R</span>
                          {ledgerSortBy === 'HIGHEST_R' ? (
                            <ArrowDown className="w-3 h-3 text-emerald-500" />
                          ) : ledgerSortBy === 'LOWEST_R' ? (
                            <ArrowUp className="w-3 h-3 text-rose-500" />
                          ) : (
                            <ArrowUpDown className="w-3 h-3 opacity-40" />
                          )}
                        </button>
                      </th>
                      <th className="py-2 px-2">
                        <button
                          type="button"
                          onClick={() =>
                            handleColumnSortToggle('HIGHEST_COSTS')
                          }
                          className="inline-flex items-center gap-1 uppercase font-bold hover:text-blue-500 transition"
                          title="Sort by Execution Costs"
                        >
                          <span>Costs</span>
                          {ledgerSortBy === 'HIGHEST_COSTS' ? (
                            <ArrowDown className="w-3 h-3 text-amber-500" />
                          ) : (
                            <ArrowUpDown className="w-3 h-3 opacity-40" />
                          )}
                        </button>
                      </th>
                      <th className="py-2 px-2">
                        <button
                          type="button"
                          onClick={() =>
                            handleColumnSortToggle(
                              'MOST_PROFITABLE',
                              'BIGGEST_LOSS'
                            )
                          }
                          className="inline-flex items-center gap-1 uppercase font-bold hover:text-blue-500 transition"
                          title="Sort by Net P&L (Most Profitable / Biggest Loss)"
                        >
                          <span>Net P&amp;L</span>
                          {ledgerSortBy === 'MOST_PROFITABLE' ? (
                            <ArrowDown className="w-3 h-3 text-emerald-500" />
                          ) : ledgerSortBy === 'BIGGEST_LOSS' ? (
                            <ArrowUp className="w-3 h-3 text-rose-500" />
                          ) : (
                            <ArrowUpDown className="w-3 h-3 opacity-40" />
                          )}
                        </button>
                      </th>
                      <th className="py-2 px-2 text-right">Inspect Context</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-500/15">
                    {displayedLedgerTrades.length === 0 ? (
                      <tr>
                        <td
                          colSpan={11}
                          className="py-8 text-center opacity-70 font-sans space-y-2"
                        >
                          <div>No closed trades match the current filters.</div>
                          {hasActiveLedgerFilter && (
                            <button
                              type="button"
                              onClick={resetLedgerFilters}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Clear Ledger Filters</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    ) : (
                      displayedLedgerTrades.map((tr) => {
                        const parentSess =
                          sessions.find(
                            (s) =>
                              s.id === tr.sessionId ||
                              (s.positions || []).some((p) => p.id === tr.id)
                          ) || selectedAnalyticsSession;
                        const parentAcctBalance =
                          parentSess.frozenConfig?.startingBalance ??
                          parentSess.startingBalance;
                        const parentAcctCurrency =
                          parentSess.frozenConfig?.accountCurrency ||
                          parentSess.accountCurrency ||
                          'USD';
                        const displayAcctBalance = convertBetweenAccountCurrencies(
                          parentAcctBalance,
                          parentAcctCurrency,
                          report.accountCurrency
                        );
                        const trSym =
                          tr.symbol || parentSess.activeAsset || 'XAUUSD';
                        const spec = getEffectiveInstrumentSpec(trSym, parentSess);
                        const costs =
                          (tr.commissionPaid || 0) +
                          (tr.spreadCost || 0) +
                          (tr.slippageCost || 0);
                        return (
                          <tr
                            key={tr.id}
                            onClick={() =>
                              setInspectedTrade({ trade: tr, session: parentSess })
                            }
                            className="hover:bg-blue-500/10 cursor-pointer transition"
                          >
                            <td className="py-2.5 px-2 text-[11px] opacity-80">
                              {formatTimestampInTimezone(
                                tr.exitTime || tr.entryTime,
                                parentSess.displayTimezone
                              )}
                            </td>
                            <td className="py-2.5 px-2 font-semibold text-blue-400">
                              {formatMoney(displayAcctBalance, report.accountCurrency)}
                            </td>
                            <td className="py-2.5 px-2 font-bold">{trSym}</td>
                            <td className="py-2.5 px-2">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  tr.side === 'LONG'
                                    ? 'bg-emerald-500/15 text-emerald-400'
                                    : 'bg-rose-500/15 text-rose-400'
                                }`}
                              >
                                {tr.side}
                              </span>
                            </td>
                            <td className="py-2.5 px-2">{tr.lotSize.toFixed(2)}</td>
                            <td className="py-2.5 px-2">
                              {tr.entryPrice.toFixed(spec.decimals)} →{' '}
                              {(tr.exitPrice || tr.entryPrice).toFixed(spec.decimals)}
                            </td>
                            <td className="py-2.5 px-2 font-sans text-[11px]">
                              <span className="font-semibold">
                                {parentSess.strategyName || 'Price Action'}
                              </span>
                              {tr.journalTags && tr.journalTags.length > 0 && (
                                <span className="ml-1 text-[10px] opacity-70">
                                  · {tr.journalTags[0]}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-2 font-bold">
                              {tr.rMultiple !== null && tr.rMultiple !== undefined ? (
                                <span
                                  className={
                                    tr.rMultiple >= 0
                                      ? 'text-emerald-400'
                                      : 'text-rose-400'
                                  }
                                >
                                  {tr.rMultiple >= 0 ? '+' : ''}
                                  {tr.rMultiple.toFixed(2)}R
                                </span>
                              ) : (
                                <span className="opacity-50">N/A</span>
                              )}
                            </td>
                            <td className="py-2.5 px-2 text-amber-400">
                              {formatMoney(costs, report.accountCurrency)}
                            </td>
                            <td
                              className={`py-2.5 px-2 font-extrabold ${
                                tr.pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {formatMoney(tr.pnl, report.accountCurrency, true)}
                            </td>
                            <td className="py-2.5 px-2 text-right font-sans">
                              <span className="px-2 py-1 rounded bg-blue-500/15 text-blue-400 text-[10px] font-bold inline-flex items-center gap-1">
                                <Eye className="w-3 h-3" /> Chart & Journal
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Forward trade simulator sits at the bottom of the analytics view,
                below the historical metrics and the trade log it resamples. */}
            <TradeSimulator
              report={report}
              isLight={isLight}
              targetLine={simulatorTargetLine}
              floorLine={simulatorFloorLine}
            />
          </div>
        )}

        {/* EVALUATION CALCULATOR SECTION */}
        {sidebarSection === 'calculator' && (
          <div className="px-3.5 sm:px-8 pt-5 pb-10 sm:py-8 space-y-5 sm:space-y-6 max-w-7xl w-full min-w-0 mx-auto">
            <PropEvaluationCalculator
              isLight={isLight}
              onCreatePropChallenge={() => onOpenCreateSessionModal('PROP_FIRM')}
            />
          </div>
        )}

        {/* STRATEGIES SECTION */}
        {sidebarSection === 'strategies' && (
          <div className="px-3.5 sm:px-8 pt-5 pb-10 sm:py-8 space-y-5 sm:space-y-6 max-w-7xl w-full min-w-0 mx-auto">
            {/* Header & Description */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-gray-500/20 pb-4">
              <div>
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#2962ff]/10 border border-[#2962ff]/30 text-[#2962ff] text-[11px] font-mono font-bold mb-2">
                  <Compass className="w-3.5 h-3.5" />
                  <span>STRATEGY PLAYBOOKS &amp; EXECUTION CHECKLISTS</span>
                </div>
                <h2 className="text-xl sm:text-2xl font-black tracking-tight">
                  Trading Strategies &amp; Setups
                </h2>
                <p className="text-xs opacity-75 mt-1 max-w-2xl leading-relaxed">
                  Active strategy rules and playbooks used across backtesting sessions and prop challenges. Select, create, or delete strategies to keep your playbooks organized.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className={`px-3 py-1.5 rounded-xl border text-xs font-mono font-bold ${subCardBg}`}>
                  {strategies.length} Strategies Available
                </span>
              </div>
            </div>

            {/* Create New Strategy Form */}
            <div className={`p-5 rounded-2xl border space-y-4 ${cardBg}`}>
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-extrabold flex items-center gap-2">
                    <Plus className="w-4 h-4 text-emerald-400" />
                    <span>Create Custom Trading Strategy</span>
                  </h3>
                  <p className="text-[11px] opacity-70 mt-0.5">
                    Define strategy name, core rationale, and step-by-step checklist points required before entering a trade.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase opacity-70">
                    Strategy Name *
                  </label>
                  <input
                    type="text"
                    value={newStrategyName}
                    onChange={(e) => setNewStrategyName(e.target.value)}
                    placeholder="e.g. ICT Silver Bullet (NY Open)"
                    className={`w-full px-3 py-2 rounded-xl border outline-none font-medium ${subCardBg}`}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase opacity-70">
                    Pointed Description *
                  </label>
                  <input
                    type="text"
                    value={newStrategyDesc}
                    onChange={(e) => setNewStrategyDesc(e.target.value)}
                    placeholder="Clear setup rationale and time-price window..."
                    className={`w-full px-3 py-2 rounded-xl border outline-none font-medium ${subCardBg}`}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase opacity-70">
                    How to Use / Rules Checklist (comma separated)
                  </label>
                  <input
                    type="text"
                    value={newStrategyChecklist}
                    onChange={(e) => setNewStrategyChecklist(e.target.value)}
                    placeholder="HTF bias, Session liquidity sweep, FVG test, SL at swing"
                    className={`w-full px-3 py-2 rounded-xl border outline-none font-medium ${subCardBg}`}
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  onClick={() => {
                    if (!newStrategyName.trim() || !onSaveStrategies) return;
                    const next: StrategyRecord = {
                      id: `strat-${Date.now()}`,
                      name: newStrategyName.trim(),
                      description:
                        newStrategyDesc.trim() ||
                        'Systematic price action strategy playbook with defined checklist execution.',
                      defaultChecklist: newStrategyChecklist
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean),
                      setupTags: [newStrategyName.trim().slice(0, 18), 'Custom Setup'],
                      createdAt: new Date().toISOString().slice(0, 10),
                    };
                    onSaveStrategies([...strategies, next]);
                    setNewStrategyName('');
                    setNewStrategyDesc('');
                    setNewStrategyChecklist('HTF bias aligned, Key liquidity sweep, >= 2R target');
                  }}
                  disabled={!newStrategyName.trim()}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-extrabold flex items-center gap-1.5 transition shadow"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Save Strategy Playbook</span>
                </button>
              </div>
            </div>

            {/* Strategies Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {strategies.map((st) => {
                const isConfirmingDelete = deleteStrategyId === st.id;
                return (
                  <div
                    key={st.id}
                    className={`hub-session-card p-4 rounded-2xl border flex flex-col justify-between space-y-3.5 ${cardBg} hover:border-[#2962ff]/40 transition`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className={`font-extrabold text-sm leading-snug ${isLight ? 'text-slate-900' : 'text-white'}`}>
                          {st.name}
                        </div>
                        {onSaveStrategies && (
                          <div className="shrink-0">
                            {isConfirmingDelete ? (
                              <div className="flex items-center gap-1">
                                <button
                                  onClick={() => {
                                    const next = strategies.filter((s) => s.id !== st.id);
                                    onSaveStrategies(next);
                                    setDeleteStrategyId(null);
                                  }}
                                  className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold text-[10px] shadow"
                                  title="Confirm delete"
                                >
                                  Delete
                                </button>
                                <button
                                  onClick={() => setDeleteStrategyId(null)}
                                  className={`px-2 py-1 rounded-lg border text-[10px] font-bold ${subCardBg}`}
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                onClick={() => setDeleteStrategyId(st.id)}
                                className="p-1.5 rounded-lg text-gray-400 hover:text-rose-400 hover:bg-rose-500/10 transition"
                                title="Delete strategy"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      <p className="text-xs opacity-75 leading-relaxed">
                        {st.description}
                      </p>

                      <div className="pt-2 border-t border-gray-500/15 space-y-1.5">
                        <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>How to Use / Execution Rules</span>
                        </div>
                        <ul className="text-[11px] font-sans opacity-85 space-y-1 pl-1">
                          {st.defaultChecklist && st.defaultChecklist.length > 0 ? (
                            st.defaultChecklist.map((item, i) => (
                              <li key={i} className="flex items-start gap-1.5">
                                <span className="text-emerald-400 font-bold leading-tight mt-0.5">•</span>
                                <span className="leading-tight">{item}</span>
                              </li>
                            ))
                          ) : (
                            <li className="opacity-50 text-[10px]">No checklist specified</li>
                          )}
                        </ul>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-gray-500/15 flex items-center justify-between text-[10px] font-mono opacity-60">
                      <span>Created {st.createdAt || 'Standard'}</span>
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 font-bold">
                        Ready to Tag
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {sidebarSection === 'notes' && (
          <div className="px-3.5 sm:px-8 pt-5 pb-10 sm:py-8 space-y-5 sm:space-y-6 max-w-7xl w-full min-w-0 mx-auto">
            <div><p className="text-[10px] uppercase tracking-[.18em] font-bold text-emerald-500 mb-2">Personal notebook</p><h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">Make room for your ideas.</h2><p className="text-sm opacity-60 mt-2">Setup reminders, observations, and lessons for your next session.</p></div>
            <StrategyNotes key={currentUser?.email || 'guest'} userId={currentUser?.email || 'guest'} isLight={isLight} />
          </div>
        )}

        {/* HOW-TO GUIDE SECTION */}
        {sidebarSection === 'guide' && (
          <div className="px-3.5 sm:px-8 pt-5 pb-10 sm:py-8 space-y-5 sm:space-y-6 max-w-7xl w-full min-w-0 mx-auto">
            <QuickStartGuide
              isInsideApp={true}
              isLight={isLight}
              onActionClick={(action) => {
                if (action === 'create_session') {
                  onOpenCreateSessionModal();
                } else if (action === 'open_chart') {
                  onReturnToChart();
                }
              }}
            />
          </div>
        )}

        {/* TRADER'S INSIGHT SECTION IN DASHBOARD */}
        {sidebarSection === 'traders_insight' && (
          <TradersInsightPage
            embedded
            isLight={isLight}
            activeSlug={insightArticleSlug}
            onAdvertise={onAdvertise}
            onSelectArticle={(slug) => setInsightArticleSlug(slug)}
            onBackToHome={() => {
              setInsightArticleSlug(null);
              setSidebarSection('dashboard');
            }}
            onLaunchSimulator={(action) => {
              if (action === 'prop_firm') {
                onOpenCreateSessionModal('PROP_FIRM');
                return;
              }
              if (action === 'new_backtest') {
                onOpenCreateSessionModal('BACKTESTING');
                return;
              }
              if (action === 'analytics') {
                setSidebarSection('analytics');
                return;
              }
              onReturnToChart();
            }}
          />
        )}

        {/* PARTNER WITH US PAGE IN DASHBOARD */}
        {sidebarSection === 'partner' && (
          <PartnerPage
            embedded
            isLight={isLight}
            onBack={() => setSidebarSection('dashboard')}
            onOpenAdStudio={() => onAdvertise?.('chart_loader')}
            onOpenContactUs={() => {
              setContactInitialCategory('partnership');
              setSidebarSection('contact');
            }}
          />
        )}

        {/* CONTACT US SECTION IN DASHBOARD */}
        {sidebarSection === 'contact' && (
          <ContactPage
            embedded
            isLight={isLight}
            initialName={currentUser?.name || ''}
            initialEmail={currentUser?.email || ''}
            userId={currentUser?.id || null}
            initialCategory={contactInitialCategory}
            onBackToPlatform={() => setSidebarSection('dashboard')}
            onOpenPartners={() => setSidebarSection('partner')}
          />
        )}

        {/* SETTINGS SECTION */}
        {sidebarSection === 'settings' && (
          <div className="px-3.5 sm:px-8 pt-5 pb-10 sm:py-8 space-y-5 sm:space-y-6 max-w-7xl w-full min-w-0 mx-auto">
            {/* Header */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-gray-500/20 pb-4">
              <div>
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#2962ff]/10 border border-[#2962ff]/30 text-[#2962ff] text-[11px] font-mono font-bold mb-2">
                  <Settings className="w-3.5 h-3.5" />
                  <span>USER PROFILE &amp; PREFERENCES</span>
                </div>
                <h2 className="text-xl sm:text-2xl font-black tracking-tight">
                  Settings &amp; Account
                </h2>
                <p className="text-xs opacity-75 mt-1 max-w-2xl leading-relaxed">
                  View and manage your trader profile, interface themes, session storage, and account data deletion.
                </p>
              </div>
            </div>

            {/* Profile Overview Card */}
            <div className={`p-5 sm:p-6 rounded-2xl border space-y-5 ${cardBg}`}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gray-500/15 pb-5">
                <div className="flex items-center gap-3.5">
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center text-white font-black text-xl shadow-lg shrink-0">
                    {(currentUser?.name || 'Alex Mercer').charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className={`text-base sm:text-lg font-black ${isLight ? 'text-slate-900' : 'text-white'}`}>
                        {currentUser?.name || 'Alex Mercer'}
                      </h3>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                        {currentUser?.plan || 'FREE FOREVER'}
                      </span>
                    </div>
                    <p className="text-xs opacity-75 font-mono mt-0.5">
                      {currentUser?.email || 'trader@chartflow.io'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {onLogout && (
                    <button
                      onClick={onLogout}
                      className={`px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-2 transition ${isLight ? 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-800' : 'bg-white/5 hover:bg-white/10 border-white/10'}`}
                    >
                      <LogOut className="w-3.5 h-3.5 text-rose-400" />
                      <span>Log Out</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Profile Details Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                <div className={`p-3.5 rounded-xl border ${subCardBg} space-y-1`}>
                  <div className="text-[10px] font-mono uppercase opacity-60">Full Name / Alias</div>
                  <div className={`font-bold truncate ${isLight ? 'text-slate-900' : 'text-white'}`}>{currentUser?.name || 'Alex Mercer'}</div>
                </div>
                <div className={`p-3.5 rounded-xl border ${subCardBg} space-y-1`}>
                  <div className="text-[10px] font-mono uppercase opacity-60">Email Address</div>
                  <div className={`font-bold truncate ${isLight ? 'text-slate-900' : 'text-white'}`}>{currentUser?.email || 'trader@chartflow.io'}</div>
                </div>
                <div className={`p-3.5 rounded-xl border ${subCardBg} space-y-1`}>
                  <div className="text-[10px] font-mono uppercase opacity-60">Account Plan</div>
                  <div className="font-bold text-emerald-400">100% Free Lifetime Replay</div>
                </div>
                <div className={`p-3.5 rounded-xl border ${subCardBg} space-y-1`}>
                  <div className="text-[10px] font-mono uppercase opacity-60">Sessions Created</div>
                  <div className={`font-bold font-mono ${isLight ? 'text-slate-900' : 'text-white'}`}>{sessions.length} Active Sessions</div>
                </div>
              </div>
            </div>

            {/* Application Preferences Card */}
            <div className={`p-5 sm:p-6 rounded-2xl border space-y-4 ${cardBg}`}>
              <h3 className="text-sm font-extrabold flex items-center gap-2">
                <Sun className="w-4 h-4 text-amber-400" />
                <span>Display &amp; Simulator Preferences</span>
              </h3>
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-1">
                <div>
                  <div className={`text-xs font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>Color Theme</div>
                  <p className="text-[11px] opacity-70">
                    Switch between pro dark trading terminal and clean high-contrast light mode.
                  </p>
                </div>
                {onToggleTheme && (
                  <button
                    onClick={onToggleTheme}
                    className="px-4 py-2 rounded-xl bg-[#2962ff] hover:bg-[#1e53e5] text-white text-xs font-extrabold flex items-center gap-2 transition shrink-0"
                  >
                    {isLight ? (
                      <>
                        <Moon className="w-3.5 h-3.5" />
                        <span>Switch to Dark Theme</span>
                      </>
                    ) : (
                      <>
                        <Sun className="w-3.5 h-3.5" />
                        <span>Switch to Light Theme</span>
                      </>
                    )}
                  </button>
                )}
              </div>
              <MotivationPreference userKey={currentUser?.email || 'trader@chartflow.io'} />
            </div>

            {/* Danger Zone: Delete Account */}
            <div className="p-5 sm:p-6 rounded-2xl border border-rose-500/30 bg-rose-500/[0.04] space-y-4">
              <div className="flex items-center gap-2.5 text-rose-400 font-extrabold text-sm">
                <Trash2 className="w-4 h-4" />
                <span>Danger Zone · Account Deletion</span>
              </div>
              <p className={`text-xs leading-relaxed ${isLight ? 'text-slate-700' : 'text-[#9ca3af]'}`}>
                Permanently delete your account profile, all backtest sessions, orders, trades, equity curves, strategies, and saved notes. This action is irreversible.
              </p>

              <div>
                <button
                  onClick={() => {
                    setShowDeleteAccountModal(true);
                    setDeleteAccountInput('');
                    setDeleteAccountError(null);
                  }}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold flex items-center gap-2 transition shadow-lg shadow-rose-900/20"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete My Account</span>
                </button>
              </div>
            </div>
          </div>
        )}
        </main>
      </div>

      {/* MODAL: DELETE ACCOUNT CONFIRMATION */}
      {showDeleteAccountModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`w-full max-w-md rounded-2xl border border-rose-500/40 p-5 sm:p-6 space-y-4 shadow-2xl ${cardBg}`}>
            <div className="flex items-center justify-between border-b border-rose-500/20 pb-3">
              <div className="flex items-center gap-2 text-rose-400 font-extrabold text-sm">
                <Trash2 className="w-4 h-4" />
                <span>Confirm Account Deletion</span>
              </div>
              <button
                onClick={() => setShowDeleteAccountModal(false)}
                className={`p-1 rounded ${isLight ? 'hover:bg-slate-100 text-slate-500 hover:text-slate-900' : 'hover:bg-white/10 text-gray-400 hover:text-white'}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className={`text-xs leading-relaxed ${isLight ? 'text-slate-700' : 'text-[#9ca3af]'}`}>
              Are you sure you want to permanently delete your account (<strong className={isLight ? 'text-slate-900' : 'text-white'}>{currentUser?.email || 'this account'}</strong>)? All sessions, trades, and playbooks will be wiped immediately. This removes this browser’s records. Server registration records, if any, require a separate request to info@chartreplay.co.za.
            </p>

            <div className="space-y-1.5 text-xs">
              <label className="text-[10px] font-mono uppercase text-gray-400 font-bold">
                Type &ldquo;DELETE&rdquo; to confirm:
              </label>
              <input
                type="text"
                value={deleteAccountInput}
                onChange={(e) => {
                  setDeleteAccountInput(e.target.value);
                  setDeleteAccountError(null);
                }}
                placeholder="DELETE"
                className={`w-full px-3 py-2 rounded-xl border outline-none font-mono text-center font-bold tracking-widest ${subCardBg}`}
              />
              {deleteAccountError && (
                <div className="text-[11px] text-rose-400 font-bold">
                  {deleteAccountError}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-500/15">
              <button
                onClick={() => setShowDeleteAccountModal(false)}
                className={`px-3.5 py-2 rounded-xl border text-xs font-bold ${subCardBg}`}
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  if (deleteAccountInput.trim().toUpperCase() !== 'DELETE') {
                    setDeleteAccountError('Please type "DELETE" exactly to confirm.');
                    return;
                  }
                  if (onDeleteUser && currentUser?.email) {
                    onDeleteUser(currentUser.email);
                  } else if (onLogout) {
                    onLogout();
                  }
                  setShowDeleteAccountModal(false);
                }}
                disabled={deleteAccountInput.trim().toUpperCase() !== 'DELETE'}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-extrabold flex items-center gap-1.5 transition shadow"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Permanently Delete</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 1: HISTORICAL TRADE CONTEXT, EXECUTION FILLS & JOURNAL MODAL */}
      {inspectedTrade && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div
            className={`w-full max-w-4xl rounded-2xl border p-5 space-y-4 max-h-[90vh] overflow-y-auto ${cardBg}`}
          >
            <div className="flex items-center justify-between border-b border-gray-500/20 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-extrabold">
                    Trade Execution & Historical Chart Context —{' '}
                    {inspectedTrade.trade.symbol} {inspectedTrade.trade.side}
                  </span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-bold">
                    REPLAY CLOCK UNCHANGED
                  </span>
                </div>
                <p className="text-[11px] opacity-70 font-mono mt-0.5">
                  Session: {inspectedTrade.session.name} · Active Session Clock remains at{' '}
                  {formatTimestampInTimezone(
                    inspectedTrade.session.replayTimestamp ||
                      inspectedTrade.trade.entryTime,
                    inspectedTrade.session.displayTimezone
                  )}
                </p>
              </div>
              <button
                onClick={() => setInspectedTrade(null)}
                className="p-1.5 rounded-lg hover:bg-gray-500/20"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {(() => {
              const tr = inspectedTrade.trade;
              const sess = inspectedTrade.session;
              const journal = sess.journals?.[tr.id];
              const beforeShot = journal?.entryScreenshot || null;
              const afterShot = journal?.exitScreenshot || null;
              const manualShots =
                (journal?.screenshots?.length
                  ? journal.screenshots
                  : tr.journalScreenshots) || [];
              const hasAnyShot = Boolean(
                beforeShot || afterShot || manualShots.length > 0
              );

              if (hasAnyShot) {
                const outcomeLabel =
                  tr.status === 'CLOSED_TP'
                    ? 'TP HIT'
                    : tr.status === 'CLOSED_SL'
                    ? 'SL HIT'
                    : tr.status === 'CLOSED_BREACH'
                    ? 'BREACH'
                    : tr.status === 'CLOSED_MANUAL'
                    ? 'MANUAL EXIT'
                    : 'EXIT';
                const outcomeTone =
                  tr.pnl >= 0
                    ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30'
                    : 'bg-rose-500/15 text-rose-500 border-rose-500/30';

                // Resolve active view cleanly based on what screenshots exist
                const effectiveView: 'BOTH' | 'BEFORE' | 'AFTER' | 'MANUAL' =
                  inspectedShotView === 'BOTH' && beforeShot && afterShot
                    ? 'BOTH'
                    : inspectedShotView === 'BEFORE' && beforeShot
                    ? 'BEFORE'
                    : inspectedShotView === 'AFTER' && afterShot
                    ? 'AFTER'
                    : inspectedShotView === 'MANUAL' && manualShots.length > 0
                    ? 'MANUAL'
                    : beforeShot && afterShot
                    ? 'BOTH'
                    : afterShot
                    ? 'AFTER'
                    : beforeShot
                    ? 'BEFORE'
                    : 'MANUAL';

                const safeManualIdx = Math.min(
                  inspectedShotIndex,
                  Math.max(0, manualShots.length - 1)
                );

                return (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[11px] font-bold opacity-85">
                          Trade Chart Screenshots
                        </span>
                        <span
                          className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${outcomeTone}`}
                        >
                          {outcomeLabel}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 flex-wrap">
                        {beforeShot && afterShot && (
                          <button
                            type="button"
                            onClick={() => setInspectedShotView('BOTH')}
                            className={`px-2 py-1 rounded-md text-[10px] font-bold transition ${
                              effectiveView === 'BOTH'
                                ? 'bg-blue-600 text-white'
                                : 'bg-gray-500/15 hover:bg-gray-500/25 opacity-80'
                            }`}
                          >
                            Before & After
                          </button>
                        )}
                        {beforeShot && (
                          <button
                            type="button"
                            onClick={() => setInspectedShotView('BEFORE')}
                            className={`px-2 py-1 rounded-md text-[10px] font-bold transition ${
                              effectiveView === 'BEFORE'
                                ? 'bg-blue-600 text-white'
                                : 'bg-gray-500/15 hover:bg-gray-500/25 opacity-80'
                            }`}
                          >
                            Before (Entry)
                          </button>
                        )}
                        {afterShot && (
                          <button
                            type="button"
                            onClick={() => setInspectedShotView('AFTER')}
                            className={`px-2 py-1 rounded-md text-[10px] font-bold transition ${
                              effectiveView === 'AFTER'
                                ? 'bg-blue-600 text-white'
                                : 'bg-gray-500/15 hover:bg-gray-500/25 opacity-80'
                            }`}
                          >
                            After (Exit)
                          </button>
                        )}
                        {manualShots.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setInspectedShotView('MANUAL')}
                            className={`px-2 py-1 rounded-md text-[10px] font-bold transition ${
                              effectiveView === 'MANUAL'
                                ? 'bg-blue-600 text-white'
                                : 'bg-gray-500/15 hover:bg-gray-500/25 opacity-80'
                            }`}
                          >
                            Manual ({manualShots.length})
                          </button>
                        )}
                      </div>
                    </div>

                    {effectiveView === 'BOTH' && beforeShot && afterShot && (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[10px] font-mono">
                            <span className="font-bold text-blue-400">
                              BEFORE · ENTRY
                            </span>
                            <span className="opacity-65">
                              {formatScreenshotSizeKb(beforeShot)} · click to expand
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setLightboxShotUrl(beforeShot)}
                            className="block w-full rounded-xl overflow-hidden border border-gray-500/25 bg-[#0b0e14] hover:border-blue-500/60 transition"
                            title="Click to expand Before (Entry) screenshot"
                          >
                            <img
                              src={beforeShot}
                              alt={`${tr.symbol} ${tr.side} before entry chart`}
                              className="w-full h-56 object-contain mx-auto"
                            />
                          </button>
                        </div>
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[10px] font-mono">
                            <span
                              className={`font-bold ${
                                tr.pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              AFTER · {outcomeLabel}
                            </span>
                            <span className="opacity-65">
                              {formatScreenshotSizeKb(afterShot)} · click to expand
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setLightboxShotUrl(afterShot)}
                            className="block w-full rounded-xl overflow-hidden border border-gray-500/25 bg-[#0b0e14] hover:border-blue-500/60 transition"
                            title="Click to expand After (Exit) screenshot"
                          >
                            <img
                              src={afterShot}
                              alt={`${tr.symbol} ${tr.side} after exit chart`}
                              className="w-full h-56 object-contain mx-auto"
                            />
                          </button>
                        </div>
                      </div>
                    )}

                    {effectiveView === 'BEFORE' && beforeShot && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[10px] font-mono">
                          <span className="font-bold text-blue-400">
                            BEFORE · ENTRY ({tr.entryPrice})
                          </span>
                          <span className="opacity-65">
                            {formatScreenshotSizeKb(beforeShot)} · click to expand
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setLightboxShotUrl(beforeShot)}
                          className="block w-full rounded-xl overflow-hidden border border-gray-500/25 bg-[#0b0e14] hover:border-blue-500/60 transition"
                        >
                          <img
                            src={beforeShot}
                            alt={`${tr.symbol} ${tr.side} before entry chart`}
                            className="w-full max-h-[380px] object-contain mx-auto"
                          />
                        </button>
                      </div>
                    )}

                    {effectiveView === 'AFTER' && afterShot && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[10px] font-mono">
                          <span
                            className={`font-bold ${
                              tr.pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            AFTER · {outcomeLabel}
                          </span>
                          <span className="opacity-65">
                            {formatScreenshotSizeKb(afterShot)} · click to expand
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setLightboxShotUrl(afterShot)}
                          className="block w-full rounded-xl overflow-hidden border border-gray-500/25 bg-[#0b0e14] hover:border-blue-500/60 transition"
                        >
                          <img
                            src={afterShot}
                            alt={`${tr.symbol} ${tr.side} after exit chart`}
                            className="w-full max-h-[380px] object-contain mx-auto"
                          />
                        </button>
                      </div>
                    )}

                    {effectiveView === 'MANUAL' && manualShots.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-[10px] font-mono">
                          <span className="font-bold opacity-80">
                            MANUAL SNAPSHOT #{safeManualIdx + 1}
                          </span>
                          <span className="opacity-65">
                            {formatScreenshotSizeKb(manualShots[safeManualIdx])} · click to expand
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setLightboxShotUrl(manualShots[safeManualIdx])
                          }
                          className="block w-full rounded-xl overflow-hidden border border-gray-500/25 bg-[#0b0e14] hover:border-blue-500/60 transition"
                        >
                          <img
                            src={manualShots[safeManualIdx]}
                            alt={`${tr.symbol} ${tr.side} manual chart snapshot`}
                            className="w-full max-h-[380px] object-contain mx-auto"
                          />
                        </button>
                        {manualShots.length > 1 && (
                          <div className="flex items-center gap-2 overflow-x-auto pb-1">
                            {manualShots.map((shot, idx) => (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => setInspectedShotIndex(idx)}
                                className={`relative shrink-0 w-24 h-14 rounded-lg overflow-hidden border-2 transition ${
                                  idx === safeManualIdx
                                    ? 'border-blue-500'
                                    : 'border-transparent opacity-70 hover:opacity-100'
                                }`}
                              >
                                <img
                                  src={shot}
                                  alt={`Snapshot ${idx + 1}`}
                                  className="w-full h-full object-cover"
                                />
                                <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-black/75 text-[8px] font-mono text-white">
                                  #{idx + 1}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              }

              const trSym = tr.symbol || sess.activeAsset || 'XAUUSD';
              const spec = getEffectiveInstrumentSpec(trSym, sess);
              const ctxCandles = getTradeContextCandles(tr, '15m', sess);
              const prices = [
                tr.entryPrice,
                ...(tr.exitPrice ? [tr.exitPrice] : []),
                ...(tr.stopLoss > 0 ? [tr.stopLoss] : []),
                ...(tr.takeProfit > 0 ? [tr.takeProfit] : []),
                ...ctxCandles.flatMap((c) => [c.high, c.low]),
              ];
              const minP = Math.min(...prices);
              const maxP = Math.max(...prices);
              const span = Math.max(spec.minMove * 10, maxP - minP);
              const w = 780;
              const h = 220;
              const toY = (p: number) => h - 20 - ((p - minP) / span) * (h - 40);
              const toX = (i: number) =>
                30 + (i / Math.max(1, ctxCandles.length - 1)) * (w - 90);

              return (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[11px] font-bold opacity-75">
                      15m Historical Price Context Around Entry & Exit
                    </div>
                    <span className="text-[10px] font-mono opacity-60">
                      No chart snapshot recorded (older trade)
                    </span>
                  </div>
                  <svg
                    viewBox={`0 0 ${w} ${h}`}
                    className="w-full h-56 bg-[#0b0e14] rounded-xl border border-gray-500/25"
                  >
                    <line
                      x1={20}
                      y1={toY(tr.entryPrice)}
                      x2={w - 20}
                      y2={toY(tr.entryPrice)}
                      stroke="#3b82f6"
                      strokeDasharray="4 4"
                      strokeWidth={1.5}
                    />
                    {tr.stopLoss > 0 && (
                      <line
                        x1={20}
                        y1={toY(tr.stopLoss)}
                        x2={w - 20}
                        y2={toY(tr.stopLoss)}
                        stroke="#f43f5e"
                        strokeDasharray="3 3"
                        strokeWidth={1.2}
                      />
                    )}
                    {tr.takeProfit > 0 && (
                      <line
                        x1={20}
                        y1={toY(tr.takeProfit)}
                        x2={w - 20}
                        y2={toY(tr.takeProfit)}
                        stroke="#10b981"
                        strokeDasharray="3 3"
                        strokeWidth={1.2}
                      />
                    )}
                    {ctxCandles.map((c, i) => {
                      const x = toX(i);
                      const isUp = c.close >= c.open;
                      const color = isUp ? '#10b981' : '#f43f5e';
                      const topY = toY(Math.max(c.open, c.close));
                      const botY = toY(Math.min(c.open, c.close));
                      return (
                        <g key={c.time}>
                          <line
                            x1={x}
                            y1={toY(c.high)}
                            x2={x}
                            y2={toY(c.low)}
                            stroke={color}
                            strokeWidth={1}
                          />
                          <rect
                            x={x - 3}
                            y={topY}
                            width={6}
                            height={Math.max(2, botY - topY)}
                            fill={color}
                          />
                        </g>
                      );
                    })}
                  </svg>
                </div>
              );
            })()}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className={`p-3.5 rounded-xl border space-y-1.5 font-mono ${subCardBg}`}>
                <div className="font-sans font-bold uppercase text-[10px] opacity-70">
                  Execution Details
                </div>
                <div>
                  Trading Account Balance:{' '}
                  {formatMoney(
                    convertBetweenAccountCurrencies(
                      inspectedTrade.session.frozenConfig?.startingBalance ??
                        inspectedTrade.session.startingBalance,
                      inspectedTrade.session.frozenConfig?.accountCurrency ||
                        inspectedTrade.session.accountCurrency ||
                        'USD',
                      report.accountCurrency
                    ),
                    report.accountCurrency
                  )}
                </div>
                <div>
                  Entry: {inspectedTrade.trade.entryPrice} (
                  {formatTimestampInTimezone(
                    inspectedTrade.trade.entryTime,
                    inspectedTrade.session.displayTimezone
                  )}
                  )
                </div>
                <div>
                  Exit: {inspectedTrade.trade.exitPrice ?? 'Open'} (
                  {inspectedTrade.trade.exitTime
                    ? formatTimestampInTimezone(
                        inspectedTrade.trade.exitTime,
                        inspectedTrade.session.displayTimezone
                      )
                    : '-'}
                  )
                </div>
                <div>
                  Realised R:{' '}
                  {inspectedTrade.trade.rMultiple !== null
                    ? `${inspectedTrade.trade.rMultiple.toFixed(2)}R`
                    : 'N/A (No Initial SL)'}
                </div>
                <div>
                  Net P&L:{' '}
                  {formatMoney(
                    inspectedTrade.trade.pnl,
                    report.accountCurrency,
                    true
                  )}
                </div>
                {inspectedTrade.trade.isAmbiguous && (
                  <div className="text-amber-400 font-bold">
                    ⚠️ Ambiguous 1m Bar: Conservative SL-first policy applied.
                  </div>
                )}
              </div>

              <div className={`p-3.5 rounded-xl border space-y-1.5 ${subCardBg}`}>
                <div className="font-bold uppercase text-[10px] opacity-70">
                  Linked Trade Journal
                </div>
                {(() => {
                  const j =
                    inspectedTrade.session.journals?.[inspectedTrade.trade.id];
                  return (
                    <div className="space-y-1">
                      <div>
                        <strong>Strategy / Setup:</strong>{' '}
                        {j?.strategyTag ||
                          inspectedTrade.session.strategyName ||
                          'Price Action'}{' '}
                        · {j?.setupTags?.join(', ') || 'Standard'}
                      </div>
                      <div>
                        <strong>Emotional State:</strong>{' '}
                        {j?.emotionalState || 'Calm & Focused'}
                      </div>
                      <div>
                        <strong>Entry Reasoning:</strong>{' '}
                        {j?.entryReasoning || 'Logged during session execution.'}
                      </div>
                      <div>
                        <strong>Notes / Lessons:</strong>{' '}
                        {j?.notes ||
                          inspectedTrade.trade.journalNotes ||
                          'No additional notes recorded.'}
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* FULLSCREEN LIGHTBOX FOR CAPTURED TRADE CHART SCREENSHOT */}
      {lightboxShotUrl && (
        <div
          className="fixed inset-0 z-[60] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxShotUrl(null)}
        >
          <div
            className="relative max-w-[95vw] max-h-[92vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightboxShotUrl(null)}
              className="absolute -top-3 -right-3 w-8 h-8 rounded-full bg-slate-900 border border-white/20 text-white flex items-center justify-center shadow-lg hover:bg-slate-800"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>
            <img
              src={lightboxShotUrl}
              alt="Expanded trade chart screenshot"
              className="max-w-[95vw] max-h-[90vh] object-contain rounded-xl border border-white/15 shadow-2xl"
            />
          </div>
        </div>
      )}

      {/* MODAL 2: EXPLICIT METRIC FORMULAS REFERENCE */}
      {showFormulaModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div
            className={`w-full max-w-2xl rounded-2xl border p-5 space-y-3 ${cardBg}`}
          >
            <div className="flex items-center justify-between border-b border-gray-500/20 pb-2.5">
              <h3 className="text-sm font-extrabold">
                Explicit Analytics Metric Formulas & Edge-Case Handling
              </h3>
              <button
                onClick={() => setShowFormulaModal(false)}
                className="p-1 rounded hover:bg-gray-500/20"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 text-xs font-mono">
              <div>
                <strong>Net P&L:</strong> Σ(Closed Trade Net P&L after Spread, Commission & Slippage)
              </div>
              <div>
                <strong>Return %:</strong> (Net P&L / Initial Session Balance) × 100
              </div>
              <div>
                <strong>Win Rate:</strong> (Winning Trades / Total Closed Trades) × 100. Shows &quot;N/A&quot; when 0 trades.
              </div>
              <div>
                <strong>Profit Factor:</strong> Gross Profit / |Gross Loss|. Shows &quot;∞ (No Losses)&quot; when Gross Profit &gt; 0 and Gross Loss = 0, or &quot;N/A&quot; when 0 trades.
              </div>
              <div>
                <strong>Expectancy per Trade:</strong> Net P&L / Total Closed Trades. Shows &quot;N/A&quot; when 0 trades.
              </div>
              <div>
                <strong>Realised R-Multiple:</strong> Net P&L / Initial Dollar Risk at Entry SL. Explicitly shows &quot;N/A&quot; when initial Stop Loss was never defined.
              </div>
              <div>
                <strong>Maximum Equity Drawdown:</strong> Peak-to-trough decline across the session equity snapshot curve.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: SESSION SETTINGS MODAL */}
      {editingSession && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`w-full max-w-md rounded-2xl border p-5 space-y-4 ${cardBg}`}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold">Session Settings</h3>
              <button onClick={() => setEditingSession(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold mb-1">Session Name</label>
                <input
                  type="text"
                  value={editSessionName}
                  onChange={(e) => setEditSessionName(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl border ${subCardBg}`}
                />
              </div>
              <div>
                <label className="block font-bold mb-1">Strategy</label>
                <input
                  type="text"
                  value={editSessionStrategy}
                  onChange={(e) => setEditSessionStrategy(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl border ${subCardBg}`}
                />
              </div>
              <div>
                <label className="block font-bold mb-1">Description</label>
                <textarea
                  rows={2}
                  value={editSessionDesc}
                  onChange={(e) => setEditSessionDesc(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl border ${subCardBg}`}
                />
              </div>
              <div>
                <label className="block font-bold mb-1">Account Currency</label>
                <select
                  value={editSessionCurrency}
                  onChange={(e) =>
                    setEditSessionCurrency(e.target.value as AccountCurrency)
                  }
                  className={`w-full px-3 py-2 rounded-xl border ${subCardBg}`}
                >
                  <option value="USD">USD ($) · US Dollar</option>
                  <option value="ZAR">ZAR (R) · South African Rand</option>
                  <option value="EUR">EUR (€) · Euro</option>
                  <option value="GBP">GBP (£) · British Pound</option>
                  <option value="AUD">AUD (A$) · Australian Dollar</option>
                  <option value="CAD">CAD (C$) · Canadian Dollar</option>
                  <option value="JPY">JPY (¥) · Japanese Yen</option>
                </select>
              </div>
              {editingSession.mode === 'PROP_FIRM' && (
                <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[11px]">
                  Note: Prop Firm Challenge rules are frozen once the challenge starts. To change challenge rules, start a new challenge or a new attempt.
                </div>
              )}
            </div>
            <div className="flex items-center justify-between pt-2">
              {onDeleteSession && sessions.length > 1 ? (
                <button
                  onClick={() => {
                    onDeleteSession(editingSession.id);
                    setEditingSession(null);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-rose-500/20 text-rose-400 text-xs font-bold"
                >
                  Delete Session
                </button>
              ) : (
                <div />
              )}
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setEditingSession(null)}
                  className="px-3 py-1.5 rounded-xl border border-gray-500/30 text-xs"
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    onUpdateSessionSettings?.(editingSession.id, {
                      name: editSessionName.trim() || editingSession.name,
                      strategy: editSessionStrategy.trim(),
                      description: editSessionDesc.trim(),
                      accountCurrency: editSessionCurrency,
                    });
                    setEditingSession(null);
                  }}
                  className="px-4 py-1.5 rounded-xl bg-[#2962ff] text-white text-xs font-extrabold"
                >
                  Save Changes
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {sidebarSection === 'analytics' &&
        !coachPopupDismissed &&
        report.totalClosedTrades > 0 && (
          <AnalystCoachPopup
            analystReport={analystReport}
            isLight={isLight}
            onDismiss={() => setCoachPopupDismissed(true)}
            onViewReport={() => {
              document
                .getElementById('analyst-report-section')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
          />
        )}
    </div>
  );
};
