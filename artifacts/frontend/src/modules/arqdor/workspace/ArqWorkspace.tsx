// ─── ArqWorkspace — PROJECT PHOENIX: UX Redesign ─────────────────────────────
// Antes: dashboard de IA complexo, escuro, muitos menus.
// Depois: software premium para arquitetos. Figma + Notion + Linear.
//
// Princípios aplicados:
// • Esconder complexidade — usuário pensa em objetivos, não em módulos
// • Espaço em branco — menos elementos, mais impacto
// • Verde tecnológico como destaque único — premium, comercial e arquitetônico
// • Navegação aprovada — Projetos → Modelagem 2D/3D → Materiais → Render → Especificações → Orçamento → Entrega
// • Render acessível uma vez no menu principal, sem CTA duplicado
// • Linguagem humana — sem termos técnicos no UI

import { useState, useEffect, useRef, useCallback, Suspense, lazy } from 'react'
import { createContext, useContext, useMemo } from 'react'
import { ArqCopilot }            from '../copilot/ui/ArqCopilot'
import { WorkspaceProvider, useWorkspaceProject } from './WorkspaceContext'
import { ArqdorDraftRecoveryPanel } from './ArqdorDraftRecoveryPanel'
import { useArqProject, type ArqProjectState } from '../hooks/useArqProject'
import { RenderProgressModal } from './project-experience/ProjectHomePhoenix'
import { computeNextAction }     from './project-experience/ProjectHome'
import { ArqCommandPalette }     from './ArqCommandPalette'
import { runAIE }                from '../engines/aie/aie-engine'
import { PHX, T }                from '../shared/arqdor-theme'
import type { ProjectContext }   from '../engines/aie/aie-types'
import { ArqdorThemeProvider } from '../theme/ArqdorThemeProvider'
import { HistoryNav } from "@/components/layout/HistoryNav";
import { ArqdorThemeToggle } from '../theme/ArqdorThemeToggle'

const EcosystemModule = lazy(() => import('./modules/EcosystemModule').then((m) => ({ default: m.EcosystemModule })))
const KnowledgeModule = lazy(() => import('./modules/KnowledgeModule').then((m) => ({ default: m.KnowledgeModule })))
const OfficeModule = lazy(() => import('./modules/OfficeModule').then((m) => ({ default: m.OfficeModule })))
const LibraryModule = lazy(() => import('./modules/LibraryModule').then((m) => ({ default: m.LibraryModule })))
const PromptPlaygroundModule = lazy(() => import('./modules/PromptPlaygroundModule').then((m) => ({ default: m.PromptPlaygroundModule })))
const AIMemoryModule = lazy(() => import('./modules/AIMemoryModule').then((m) => ({ default: m.AIMemoryModule })))
const SettingsModule = lazy(() => import('./modules/SettingsModule').then((m) => ({ default: m.SettingsModule })))
const ArqHubView = lazy(() => import('../arqhub/ArqHubView').then((m) => ({ default: m.ArqHubView })))
const AIEnterpriseCore = lazy(() => import('./ai-enterprise/AIEnterpriseCore'))
const ProjectHomeV2 = lazy(() => import('./project-experience/ApprovedProjectsHome'))
const SmartProjectModule = lazy(() => import('./modules/SmartProjectModule'))
const SmartSpecModule = lazy(() => import('./modules/SmartSpecModule').then((m) => ({ default: m.SmartSpecModule })))
const SpecificationStudio = lazy(() => import('./specification-studio/SpecificationStudio'))
const ProcurementStudio = lazy(() => import('./procurement-studio/ProcurementStudio'))
const MarketplaceEnterprise = lazy(() => import('./marketplace-enterprise/MarketplaceEnterprise'))
const OperationsCenter = lazy(() => import('./operations-center/OperationsCenter'))
const AutomationAuditCenter = lazy(() => import('./operations-center/automation-audit/AutomationAuditCenter'))
const AICommandIntelligence = lazy(() => import('./operations-center/ai-command-intelligence/AICommandIntelligence'))
const ExecutiveCockpit = lazy(() => import('./operations-center/executive-command/ExecutiveCockpit'))
const DesignStudio = lazy(() => import('./design-studio/DesignStudio'))
const ConstructionHub = lazy(() => import('./construction-hub/ConstructionHub'))
const SmartBuildingCenter = lazy(() => import('./iot-smart-building/SmartBuildingCenter'))
const FacilityManagementCenter = lazy(() => import('./facility-management/FacilityManagementCenter'))
const IntegrationHub = lazy(() => import('./integration-hub/IntegrationHub'))
const DataSyncCenter = lazy(() => import('./integration-hub/data-sync/DataSyncCenter'))
const UnifiedCopilotCenter = lazy(() => import('./integration-hub/unified-copilot/UnifiedCopilotCenter'))
const MigrationAuditCenter = lazy(() => import('./integration-hub/migration-audit/MigrationAuditCenter'))
const MockApiInventoryCenter = lazy(() => import('./integration-hub/mock-api-inventory/MockApiInventoryCenter'))
const BudgetDisciplinesProposal = lazy(() => import('./executive-budget/disciplines/BudgetDisciplinesProposal'))
const AlignedStudioShell = lazy(() => import('./ux-alignment/AlignedStudioShell'))
const ReleaseCandidateCenter = lazy(() => import('./release-candidate/ReleaseCandidateCenter'))
const LaunchStudio = lazy(() => import('./launch-studio/LaunchStudio'))
const PilotOperationsStudio = lazy(() => import('./pilot-operations-studio/PilotOperationsStudio'))
const RevenueOperationsStudio = lazy(() => import('./revenue-operations-studio/RevenueOperationsStudio'))
const BillingSubscriptionStudio = lazy(() => import('./billing-subscription-studio/BillingSubscriptionStudio'))
const TenantAdminProvisioningStudio = lazy(() => import('./tenant-admin-provisioning-studio/TenantAdminProvisioningStudio'))
const IntegrationAutomationStudio = lazy(() => import('./integration-automation-studio/IntegrationAutomationStudio'))
const SystemConsolidationStudio = lazy(() => import('./system-consolidation-studio/SystemConsolidationStudio'))
const ThemeSystemStudio = lazy(() => import('./theme-system/ThemeSystemStudio'))
const RealRenderGalleryStudio = lazy(() => import('./real-render-gallery/RealRenderGalleryStudio'))
const RealSpecificationCatalogStudio = lazy(() => import('./real-specification-catalog/RealSpecificationCatalogStudio'))
const RealBudgetEngineStudio = lazy(() => import('./real-budget-engine/RealBudgetEngineStudio'))
const ClientPortalApprovalStudio = lazy(() => import('./client-portal-approval/ClientPortalApprovalStudio'))
const ProductionProcurementExecutionStudio = lazy(() => import('./production-procurement-execution/ProductionProcurementExecutionStudio'))
const PostSaleDeliverySuccessStudio = lazy(() => import('./post-sale-delivery-success/PostSaleDeliverySuccessStudio'))
const SystemConsolidationQAStudio = lazy(() => import('./system-consolidation-qa/SystemConsolidationQAStudio'))

// ─── Types ────────────────────────────────────────────────────────────────────
export type ModuleId =
  | 'home'
  | 'projeto' | 'biblioteca' | 'prompt' | 'render' | 'renders' | 'cliente'
  | 'especificacao'
  | 'ai-review' | 'correcoes' | 'memoria' | 'config'
  | 'arqhub' | 'ai-intel' | 'ai-enterprise' | 'ai' | 'integracao-legado' | 'ecosystem' | 'knowledge' | 'office'
  | 'orcamento' | 'orcamento-pro'
  | 'ux-alignment'
  | 'specification' | 'especificacao-produto'
  | 'production' | 'producao' | 'production-studio'
  | 'budget'
  | 'procurement' | 'compras'
  | 'marketplace' | 'arq-marketplace'
  | 'client' | 'portal-cliente'
  | 'operations' | 'command-center' | 'operacoes'
  | 'automation-audit' | 'audit' | 'automacoes'
  | 'ai-command' | 'ai-intelligence' | 'cerebro-ia'
  | 'executive' | 'executive-command' | 'cockpit'
  | 'bim' | 'digital-twin' | 'twin'
  | 'construction' | 'obra' | 'construction-hub'
  | 'iot' | 'smart-building' | 'building'
  | 'facility' | 'facility-management' | 'manutencao'
  | 'integration' | 'integration-hub'
  | 'data-sync' | 'api-connectors' | 'event-bus'
  | 'unified-copilot' | 'copilot' | 'ai-copilot'
  | 'migration' | 'migration-audit' | 'mock-migration'
  | 'mock-api-inventory' | 'mock-inventory' | 'api-inventory'
  | 'release' | 'release-candidate' | 'rc'
  | 'launch' | 'go-to-market' | 'gtm'
  | 'pilot' | 'pilots' | 'pilot-operations'
  | 'revenue' | 'revops' | 'revenue-operations'
  | 'billing' | 'subscriptions' | 'billing-subscription'
  | 'tenant-admin' | 'provisioning' | 'saas-admin'
  | 'integrations' | 'automation' | 'integration-automation'
  | 'consolidation' | 'system-consolidation' | 'real-integration'
  | 'real-render-gallery' | 'render-gallery' | 'post-render'
  | 'real-specification' | 'spec-catalog' | 'spec-objects'
  | 'real-budget' | 'orcamento-real' | 'budget-engine'
  | 'client-portal-approval' | 'proposal-delivery' | 'portal-aprovacao'
  | 'execution' | 'production-procurement'
  | 'post-sale' | 'pos-venda' | 'delivery-success' | 'customer-success' | 'success'
  | 'system-consolidation-qa' | 'qa' | 'system-qa' | 'consolidation-qa'
  | 'theme-system' | 'appearance' | 'aparencia' | 'dark-mode'

export type JourneyId = 'create' | 'design' | 'visualize' | 'deliver' | 'business'

// ─── Flow steps — nova navegação por objetivos ──────────────────────────────
// "O usuário nunca deve pensar em módulos. Ele deve pensar em objetivos."
interface FlowStep {
  id:      string
  icon:    string
  label:   string
  sublabel:string
  primary: ModuleId
  extras:  ModuleId[]
  color:   string
}

const FLOW_STEPS: FlowStep[] = [
  { id:'projetos', icon:'📁', label:'Projetos', sublabel:'Projetos e clientes', primary:'home', extras:['projeto','office'], color:PHX.purple },
  { id:'modelagem', icon:'📐', label:'Modelagem 2D/3D', sublabel:'Modelagem e BIM', primary:'bim', extras:[], color:PHX.blue },
  { id:'materiais', icon:'🎨', label:'Materiais', sublabel:'Catálogo e biblioteca', primary:'biblioteca', extras:['arqhub','knowledge'], color:PHX.cyan },
  { id:'render', icon:'✨', label:'Render', sublabel:'Criar, aprimorar e revisar renders', primary:'renders', extras:['prompt','render','correcoes','ai-review','real-render-gallery','render-gallery','post-render'], color:PHX.purple },
  { id:'especificacoes', icon:'📋', label:'Especificações', sublabel:'Memorial técnico e documentação', primary:'especificacao', extras:['specification','especificacao-produto','real-specification','spec-catalog','spec-objects'], color:'#16a34a' },
  { id:'orcamento', icon:'💰', label:'Orçamento', sublabel:'Quantitativos e custos', primary:'orcamento', extras:['orcamento-pro','real-budget','orcamento-real','budget-engine','budget'], color:'#0369a1' },
  { id:'entrega', icon:'📦', label:'Entrega', sublabel:'Proposta, apresentação e entrega', primary:'cliente', extras:['client','portal-cliente','client-portal-approval','proposal-delivery','portal-aprovacao','delivery-success'], color:'#0d9488' },
]

// Legado — mantido para keyboard shortcuts e command palette
const MODULE_MAP_INTERNAL: Record<ModuleId, { icon:string; label:string }> = {
  'home':       { icon:'🏠', label:'Início'       },
  'projeto':    { icon:'🏗️', label:'Projeto'       },
  'biblioteca': { icon:'🖼️', label:'Inspirar'      },
  'prompt':     { icon:'⚡', label:'Prompt'        },
  'render':     { icon:'✨', label:'Renderizar'    },
  'renders':    { icon:'✨', label:'Renderizar'    },
  'cliente':    { icon:'👤', label:'Apresentar'    },
  'especificacao':{ icon:'📋', label:'Especificar' },
  'ai-review':  { icon:'🔍', label:'AI Review'     },
  'correcoes':  { icon:'🔄', label:'Melhorar'      },
  'memoria':    { icon:'🧠', label:'Memória IA'    },
  'config':     { icon:'⚙️', label:'Config'        },
  'arqhub':     { icon:'🏛️', label:'ARQ HUB'      },
  'ai-intel':   { icon:'🧠', label:'AI Intel'      },
  'ai-enterprise': { icon:'🤖', label:'AI Enterprise' },
  'ai':            { icon:'🤖', label:'AI'            },
  'integracao-legado': { icon:'🔗', label:'Integração (Legado)' },
  'ecosystem':  { icon:'🌐', label:'Parceiros'     },
  'knowledge':  { icon:'🧠', label:'Knowledge'     },
  'office':     { icon:'🏢', label:'Escritório'     },
  'orcamento':  { icon:'💰', label:'Orçamento'     },
  'orcamento-pro': { icon:'📐', label:'Orç. Disciplinas' },
  'ux-alignment': { icon:'🎨', label:'UX Alignment'    },
  'specification': { icon:'📋', label:'Especificar'    },
  'especificacao-produto': { icon:'📦', label:'Spec. Produto' },
  'production': { icon:'🏭', label:'Produção'         },
  'producao':   { icon:'🏭', label:'Produção'         },
  'production-studio': { icon:'🏭', label:'Production Studio' },
  'budget':      { icon:'💰', label:'Orçamento'        },
  'procurement':     { icon:'🛒', label:'Compras'          },
  'compras':         { icon:'🛒', label:'Compras'          },
  'marketplace':     { icon:'🏪', label:'Marketplace'      },
  'arq-marketplace': { icon:'🏪', label:'Marketplace'      },
  'client':          { icon:'👤', label:'Portal Cliente'   },
  'portal-cliente':  { icon:'👤', label:'Portal Cliente'   },
  'operations':        { icon:'⚙️', label:'Operações'        },
  'command-center':    { icon:'⚙️', label:'Command Center'   },
  'operacoes':         { icon:'⚙️', label:'Operações'        },
  'automation-audit':  { icon:'🔐', label:'Automação & Audit' },
  'audit':             { icon:'🔐', label:'Audit'            },
  'automacoes':        { icon:'🔐', label:'Automações'        },
  'ai-command':        { icon:'🧠', label:'AI Command'       },
  'ai-intelligence':   { icon:'🧠', label:'AI Intelligence'  },
  'cerebro-ia':        { icon:'🧠', label:'Cérebro IA'       },
  'executive':         { icon:'🎯', label:'Executive'        },
  'executive-command': { icon:'🎯', label:'Executive Command'},
  'cockpit':           { icon:'🎯', label:'Cockpit'          },
  'bim':               { icon:'🏗️', label:'Estúdio'              },
  'digital-twin':      { icon:'🏗️', label:'Digital Twin'    },
  'twin':              { icon:'🏗️', label:'Twin'             },
  'construction':      { icon:'🦺', label:'Construction Hub' },
  'obra':              { icon:'🦺', label:'Obra'             },
  'construction-hub':  { icon:'🦺', label:'Construction Hub' },
  'iot':               { icon:'📡', label:'IoT'              },
  'smart-building':    { icon:'📡', label:'Smart Building'   },
  'building':          { icon:'📡', label:'Building'         },
  'facility':           { icon:'🔧', label:'Facility'         },
  'facility-management':{ icon:'🔧', label:'Facility Mgmt'   },
  'manutencao':         { icon:'🔧', label:'Manutenção'       },
  'integration':        { icon:'🔗', label:'Integration Hub'  },
  'integration-hub':    { icon:'🔗', label:'Integration Hub'  },
  'data-sync':          { icon:'🔄', label:'Data Sync'        },
  'api-connectors':     { icon:'🔄', label:'API Connectors'   },
  'event-bus':          { icon:'🔄', label:'Event Bus'        },
  'unified-copilot':    { icon:'🤖', label:'Unified Copilot'  },
  'copilot':            { icon:'🤖', label:'Copilot'          },
  'ai-copilot':         { icon:'🤖', label:'AI Copilot'       },
  'migration':          { icon:'🗺️', label:'Migration'        },
  'migration-audit':    { icon:'🗺️', label:'Migration Audit'  },
  'mock-migration':     { icon:'🗺️', label:'Mock Migration'   },
  'mock-api-inventory': { icon:'📦', label:'Mock/API Inventory'},
  'mock-inventory':     { icon:'📦', label:'Mock Inventory'   },
  'api-inventory':      { icon:'📦', label:'API Inventory'    },
  'release':            { icon:'🚀', label:'Release Candidate' },
  'release-candidate':  { icon:'🚀', label:'Release Candidate' },
  'rc':                 { icon:'🚀', label:'RC'                },
  'launch':             { icon:'🎯', label:'Launch Studio'     },
  'go-to-market':       { icon:'🎯', label:'Go-to-Market'      },
  'gtm':                { icon:'🎯', label:'GTM'               },
  'pilot':              { icon:'🧪', label:'Pilot Operations'  },
  'pilots':             { icon:'🧪', label:'Pilots'            },
  'pilot-operations':   { icon:'🧪', label:'Pilot Ops'        },
  'revenue':            { icon:'💹', label:'Revenue Ops'       },
  'revops':             { icon:'💹', label:'RevOps'            },
  'revenue-operations': { icon:'💹', label:'Revenue Operations'},
  'billing':             { icon:'💳', label:'Billing'            },
  'subscriptions':       { icon:'💳', label:'Subscriptions'      },
  'billing-subscription':{ icon:'💳', label:'Billing & Subscriptions'},
  'tenant-admin':        { icon:'🏢', label:'Tenant Admin'          },
  'provisioning':        { icon:'🏢', label:'Provisioning'          },
  'saas-admin':          { icon:'🏢', label:'SaaS Admin'            },
  'integrations':        { icon:'🔗', label:'Integrations'          },
  'automation':          { icon:'🔗', label:'Automation'            },
  'integration-automation': { icon:'🔗', label:'Integration & Automation' },
  'consolidation':          { icon:'🧩', label:'Consolidation'            },
  'system-consolidation':   { icon:'🧩', label:'System Consolidation'     },
  'real-integration':       { icon:'🧩', label:'Real Integration'         },
  'real-render-gallery':    { icon:'🖼️', label:'Render Gallery'           },
  'render-gallery':         { icon:'🖼️', label:'Render Gallery'           },
  'post-render':            { icon:'🖼️', label:'Post-Render'              },
  'real-specification':  { icon:'📐', label:'Spec Catalog'              },
  'spec-catalog':        { icon:'📐', label:'Spec Catalog'              },
  'spec-objects':        { icon:'📐', label:'SpecObjects'               },
  'real-budget':         { icon:'💰', label:'Budget Engine'             },
  'orcamento-real':      { icon:'💰', label:'Orçamento Real'            },
  'budget-engine':       { icon:'💰', label:'Budget Engine'             },
  'client-portal-approval': { icon:'🤝', label:'Portal Cliente'          },
  'proposal-delivery':   { icon:'🤝', label:'Envio de Proposta'         },
  'portal-aprovacao':    { icon:'🤝', label:'Portal Aprovação'          },
  'execution':           { icon:'⚙️', label:'Execução'                  },
  'production-procurement': { icon:'⚙️', label:'Produção & Compras'      },
  'post-sale':          { icon:'🌟', label:'Pós-Venda'                },
  'pos-venda':          { icon:'🌟', label:'Pós-Venda'                },
  'delivery-success':   { icon:'🌟', label:'Entrega & Sucesso'        },
  'customer-success':   { icon:'🌟', label:'Customer Success'         },
  'success':            { icon:'🌟', label:'Sucesso do Cliente'       },
  'system-consolidation-qa': { icon:'🔬', label:'QA / Release'           },
  'qa':                      { icon:'🔬', label:'QA / Release'           },
  'system-qa':               { icon:'🔬', label:'System QA'              },
  'consolidation-qa':        { icon:'🔬', label:'Consolidation QA'       },
  'theme-system':            { icon:'🎨', label:'Tema do Sistema'         },
  'appearance':              { icon:'🎨', label:'Aparência'               },
  'aparencia':               { icon:'🎨', label:'Aparência'               },
  'dark-mode':               { icon:'🌙', label:'Dark Mode'               },
}

// ─── Legado: Journeys (keyboard shortcuts 1–5) ────────────────────────────────
const JOURNEYS_LEGACY = [
  { id:'create' as JourneyId,    default:'home'          as ModuleId, key:'1' },
  { id:'design' as JourneyId,    default:'renders'       as ModuleId, key:'2' },
  { id:'visualize' as JourneyId, default:'biblioteca'    as ModuleId, key:'3' },
  { id:'deliver' as JourneyId,   default:'especificacao' as ModuleId, key:'4' },
  { id:'business' as JourneyId,  default:'office'        as ModuleId, key:'5' },
]

// ─── Project context (exported for consumer modules) ─────────────────────────
export const ArqProjectContext = createContext<ArqProjectState | null>(null)
export function useArqProjectContext(): ArqProjectState | null {
  return useContext(ArqProjectContext)
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function getActiveFlowStep(module: ModuleId): FlowStep | null {
  if (module === 'twin' || module === 'digital-twin') return FLOW_STEPS[1]
  return FLOW_STEPS.find(s => s.primary === module || s.extras.includes(module)) ?? FLOW_STEPS[0]
}

function scoreColor(s: number) {
  if (s >= 85) return '#16a34a'
  if (s >= 70) return PHX.amber
  if (s >= 50) return '#ea580c'
  return PHX.red
}

// ─── CSS ──────────────────────────────────────────────────────────────────────
const CSS = `
  .phx-module-wrap :is(.text-xs,.text-sm):not(:where(svg *,canvas *, .aq-studio *)) {font-size:16px;line-height:1.45}
  .arq-route {display:flex;align-items:center;justify-content:center;gap:4px;padding:6px 12px;background:${PHX.sidebar};border-bottom:1px solid ${PHX.border};flex:none}
  .arq-route button,.arq-route select {display:flex;align-items:center;gap:8px;min-height:42px;padding:0 12px;color:${PHX.text};background:${PHX.sidebar};font:600 16px/1.3 Inter,system-ui,sans-serif;border:0;border-radius:8px;cursor:pointer;white-space:nowrap}
  .arq-route button span {font-size:14px;border:1px solid currentColor;border-radius:50%;width:23px;height:23px;display:grid;place-items:center}
  .arq-route button:hover {background:${PHX.muted}}
  .arq-route button[aria-current] {background:linear-gradient(110deg,#065f46,#047857);color:white}
  .arq-route select {display:none;width:100%;border:1px solid ${PHX.border}}
  .arq-route :focus-visible {outline:3px solid #10b981;outline-offset:2px}
  .arq-controls {margin-left:auto}
  @media(max-width:1320px){.arq-route button{display:none}.arq-route select{display:block}}
  @media(max-width:900px){.arq-top{flex-wrap:wrap;height:auto!important}.arq-top>div{min-height:46px;height:auto!important}.arq-controls{flex:1 0 100%;overflow-x:auto;max-width:100%}.arq-controls>*{flex-shrink:0}}

  @keyframes phx-shell-in  { from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:translateY(0)} }
  @keyframes phx-shell-pulse{ 0%,100%{opacity:1}50%{opacity:0.5} }
  @keyframes phx-spin       { to{transform:rotate(360deg)} }
  @keyframes phx-shell-glow {
    from { box-shadow: 0 0 0 0 rgba(124,58,237,0.4); }
    to   { box-shadow: 0 0 0 8px rgba(124,58,237,0); }
  }

  /* ─── Flow step navigation ─── */
  .phx-flow-step {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 12px;
    border-radius: 8px;
    border: 1px solid transparent;
    cursor: pointer;
    transition: all 0.15s ease !important;
    white-space: nowrap;
    position: relative;
  }
  .phx-flow-step:hover {
    background: rgba(124,58,237,0.06) !important;
    border-color: rgba(124,58,237,0.15) !important;
  }
  .phx-flow-step.active {
    background: rgba(124,58,237,0.1) !important;
    border-color: rgba(124,58,237,0.2) !important;
  }
  .phx-flow-step .step-dot {
    width: 6px; height: 6px; border-radius: 50%;
    background: ${PHX.dim};
    flex-shrink: 0;
    transition: background 0.15s ease !important;
  }
  .phx-flow-step.active .step-dot { background: ${PHX.purple} !important; }
  .phx-flow-step .step-connector {
    width: 10px; height: 1px; background: ${PHX.border};
    flex-shrink: 0;
  }

  /* ─── Render CTA button ─── */
  .phx-cta {
    background: linear-gradient(135deg, ${PHX.purple} 0%, ${PHX.purpleL} 100%) !important;
    border: none !important;
    border-radius: 10px !important;
    color: #fff !important;
    padding: 8px 18px !important;
    font-size: 16px !important;
    font-weight: 800 !important;
    cursor: pointer !important;
    display: flex !important;
    align-items: center !important;
    gap: 7px !important;
    box-shadow: 0 2px 10px rgba(124,58,237,0.28) !important;
    transition: all 0.18s ease !important;
    flex-shrink: 0;
  }
  .phx-cta:hover {
    transform: translateY(-1px) !important;
    box-shadow: 0 6px 20px rgba(124,58,237,0.40) !important;
    animation: phx-shell-glow 0.4s ease !important;
  }
  .phx-cta:active { transform: translateY(0) !important; }

  /* ─── Top bar buttons ─── */
  .phx-btn {
    transition: all 0.13s ease !important;
    cursor: pointer;
  }
  .phx-btn:hover {
    background: ${PHX.muted} !important;
    border-color: ${PHX.borderM} !important;
  }

  /* ─── Module sub-steps ─── */
  .phx-sub-step {
    transition: all 0.13s ease !important;
    cursor: pointer;
  }
  .phx-sub-step:hover {
    background: rgba(124,58,237,0.06) !important;
    color: ${PHX.purple} !important;
  }
  .phx-sub-step.active {
    background: rgba(124,58,237,0.1) !important;
    color: ${PHX.purple} !important;
    font-weight: 700 !important;
  }

  /* ─── Project selector ─── */
  .phx-proj-btn {
    transition: all 0.13s ease !important;
    cursor: pointer;
  }
  .phx-proj-btn:hover {
    background: ${PHX.muted} !important;
    border-color: ${PHX.borderM} !important;
  }

  /* ─── Module content panel ─── */
  .phx-module-wrap {
    min-height: 0;
    overscroll-behavior: contain;
    animation: phx-shell-in 0.2s ease both;
  }
`

// ─── Real render route bridge ─────────────────────────────────────────────────
// The experimental SmartRenderEngine still exists in the codebase, but it only
// creates local UI versions. Tenant-facing render actions must use the real
// RenderStudio route until the new Studio is wired to the production engine.
function RenderStudioRouteBridge({ projectId }: { projectId: string | null }) {
  useEffect(() => {
    const params = new URLSearchParams()
    if (projectId) params.set('project_id', projectId)
    const query = params.toString()
    window.location.assign(`/arch/render${query ? `?${query}` : ''}`)
  }, [projectId])

  return (
    <div style={{ minHeight: 360, display: 'grid', placeItems: 'center', color: PHX.textSub }}>
      Abrindo o Studio de Render…
    </div>
  )
}

// ─── Module renderer ──────────────────────────────────────────────────────────
function renderModule(id: ModuleId, arqState: ArqProjectState, setActive: (m: ModuleId) => void, openAssistant: () => void) {
  switch (id) {
    case 'home':          return <ProjectHomeV2 arqState={arqState} onNavigate={m => setActive(m as ModuleId)} />
    case 'projeto':       return <SmartProjectModule arqState={arqState} projectId={arqState.projectId} onNavigate={m => setActive(m as ModuleId)} />
    case 'biblioteca':    return <LibraryModule/>
    case 'especificacao': return <SmartSpecModule projectId={arqState.projectId} onBack={() => setActive('home')} onOpenRender={() => setActive('renders')} />
    case 'specification':
    case 'especificacao-produto': return <SpecificationStudio arqState={arqState} onNavigate={m => setActive(m as ModuleId)} />
    case 'prompt':        return <PromptPlaygroundModule/>
    case 'render':
    case 'renders':       return <RenderStudioRouteBridge projectId={arqState.projectId} />
    case 'ai-review':
    case 'correcoes':     return <RealRenderGalleryStudio arqState={arqState} onNavigate={m => setActive(m as ModuleId)} />
    case 'memoria':       return <AIMemoryModule/>
    case 'config':        return <SettingsModule/>
    case 'marketplace':
    case 'arq-marketplace': return <MarketplaceEnterprise arqState={arqState} onNavigate={m => setActive(m as ModuleId)} />
    case 'arqhub':        return <ArqHubView/>
    case 'ai-intel':
    case 'ai-enterprise':
    case 'ai':            return <AIEnterpriseCore arqState={arqState} onNavigate={m => setActive(m as ModuleId)} />
    case 'cliente':
    case 'client':
    case 'portal-cliente': return <ClientPortalApprovalStudio arqState={arqState} onNavigate={m => setActive(m as ModuleId)} />
    case 'operations':
    case 'command-center':
    case 'operacoes':       return <OperationsCenter arqState={arqState} onNavigate={m => setActive(m as ModuleId)} />
    case 'automation-audit':
    case 'audit':
    case 'automacoes':      return <AutomationAuditCenter onNavigate={m => setActive(m as ModuleId)} />
    case 'ai-command':
    case 'ai-intelligence':
    case 'cerebro-ia':      return <AICommandIntelligence onNavigate={m => setActive(m as ModuleId)} />
    case 'executive':
    case 'executive-command':
    case 'cockpit':         return <ExecutiveCockpit onNavigate={m => setActive(m as ModuleId)} />
    case 'bim':
    case 'digital-twin':
    case 'twin': return <DesignStudio onOpenAssistant={openAssistant} arqState={{ ...arqState, currentProject: arqState.projectMeta, projects: [] }} onNavigate={m => setActive(m === 'documentacao' ? 'especificacao' : m as ModuleId)} />
    case 'construction':
    case 'obra':
    case 'construction-hub': return <ConstructionHub arqState={arqState} onNavigate={m => setActive(m as ModuleId)} />
    case 'iot':
    case 'smart-building':
    case 'building':         return <SmartBuildingCenter arqState={arqState} onNavigate={m => setActive(m as ModuleId)} />
    case 'facility':
    case 'facility-management':
    case 'manutencao':       return <FacilityManagementCenter arqState={arqState} onNavigate={m => setActive(m as ModuleId)} />
    case 'integracao-legado':
    case 'integration':
    case 'integration-hub':  return <IntegrationHub arqState={arqState} onNavigate={m => setActive(m as ModuleId)} />
    case 'data-sync':
    case 'api-connectors':
    case 'event-bus':        return <DataSyncCenter onNavigate={m => setActive(m as ModuleId)} />
    case 'unified-copilot':
    case 'copilot':
    case 'ai-copilot':       return <UnifiedCopilotCenter onNavigate={m => setActive(m as ModuleId)} />
    case 'migration':
    case 'migration-audit':
    case 'mock-migration':   return <MigrationAuditCenter onNavigate={m => setActive(m as ModuleId)} />
    case 'mock-api-inventory':
    case 'mock-inventory':
    case 'api-inventory':    return <MockApiInventoryCenter onNavigate={m => setActive(m as ModuleId)} />
    case 'release':
    case 'release-candidate':
    case 'rc':               return <ReleaseCandidateCenter arqState={arqState} onNavigate={m => setActive(m as ModuleId)} />
    case 'launch':
    case 'go-to-market':
    case 'gtm':              return <LaunchStudio arqState={arqState} onNavigate={m => setActive(m as ModuleId)} />
    case 'pilot':
    case 'pilots':
    case 'pilot-operations': return <PilotOperationsStudio arqState={arqState} onNavigate={m => setActive(m as ModuleId)} />
    case 'revenue':
    case 'revops':
    case 'revenue-operations': return <RevenueOperationsStudio arqState={arqState} onNavigate={m => setActive(m as ModuleId)} />
    case 'billing':
    case 'subscriptions':
    case 'billing-subscription': return <BillingSubscriptionStudio arqState={arqState} onNavigate={m => setActive(m as ModuleId)} />
    case 'tenant-admin':
    case 'provisioning':
    case 'saas-admin': return <TenantAdminProvisioningStudio arqState={arqState} onNavigate={m => setActive(m as ModuleId)} />
    case 'integrations':
    case 'automation':
    case 'integration-automation': return <IntegrationAutomationStudio arqState={arqState} onNavigate={m => setActive(m as ModuleId)} />
    case 'consolidation':
    case 'system-consolidation':
    case 'real-integration': return <SystemConsolidationStudio arqState={arqState} onNavigate={m => setActive(m as ModuleId)} />
    case 'system-consolidation-qa':
    case 'qa':
    case 'system-qa':
    case 'consolidation-qa': return <SystemConsolidationQAStudio arqState={arqState} onNavigate={m => setActive(m as ModuleId)} />
    case 'real-render-gallery':
    case 'render-gallery':
    case 'post-render': return <RealRenderGalleryStudio arqState={arqState} onNavigate={m => setActive(m as ModuleId)} />
    case 'real-specification':
    case 'spec-catalog':
    case 'spec-objects': return <RealSpecificationCatalogStudio arqState={arqState} onNavigate={m => setActive(m as ModuleId)} />
    case 'real-budget':
    case 'orcamento-real':
    case 'budget-engine': return <RealBudgetEngineStudio arqState={arqState} onNavigate={m => setActive(m as ModuleId)} />
    case 'client-portal-approval':
    case 'proposal-delivery':
    case 'portal-aprovacao': return <ClientPortalApprovalStudio arqState={arqState} onNavigate={m => setActive(m as ModuleId)} />
    case 'execution':
    case 'production-procurement': return <ProductionProcurementExecutionStudio arqState={arqState} onNavigate={m => setActive(m as ModuleId)} />
    case 'post-sale':
    case 'pos-venda':
    case 'delivery-success':
    case 'customer-success':
    case 'success': return <PostSaleDeliverySuccessStudio arqState={arqState} onNavigate={m => setActive(m as ModuleId)} />
    case 'ecosystem':     return <EcosystemModule/>
    case 'knowledge':     return <KnowledgeModule/>
    case 'office':        return <OfficeModule/>
    case 'production':
    case 'producao':
    case 'production-studio': return <ProductionProcurementExecutionStudio arqState={arqState} onNavigate={m => setActive(m as ModuleId)} />
    case 'orcamento':
    case 'budget':        return <RealBudgetEngineStudio arqState={arqState} onNavigate={m => setActive(m as ModuleId)} />
    case 'procurement':
    case 'compras':       return <ProcurementStudio arqState={arqState} onNavigate={m => setActive(m as ModuleId)} />
    case 'orcamento-pro': return <BudgetDisciplinesProposal />
    case 'ux-alignment':  return <AlignedStudioShell />
    case 'theme-system':
    case 'appearance':
    case 'aparencia':
    case 'dark-mode':    return <ThemeSystemStudio arqState={arqState} onNavigate={m => setActive(m as ModuleId)} />
  }
}

// ─── Project selector compact ────────────────────────────────────────────────
function ProjectSelectorBar({ arqState }: { arqState: ArqProjectState }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  const projectName = arqState.loading ? 'Carregando…' : (arqState.projectMeta?.titulo ?? 'Selecionar projeto')

  return (
    <div ref={ref} style={{ position:'relative', flexShrink:0 }}>
      <button
        className="phx-proj-btn"
        onClick={() => setOpen(p => !p)}
        style={{
          display:'flex', alignItems:'center', gap:7, padding:'5px 12px 5px 8px',
          border:`1px solid ${PHX.border}`, borderRadius:8,
          background:PHX.surface, cursor:'pointer', color:PHX.text,
          boxShadow: PHX.shadow,
        }}
      >
        <span style={{ fontSize:16 }}>📁</span>
        <span style={{ fontSize:16, fontWeight:600, maxWidth:160, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', color: arqState.projectId ? PHX.text : PHX.textSub }}>
          {projectName}
        </span>
        <span style={{ fontSize:16, color:PHX.dim }}>{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <div style={{
          position:'absolute', top:'calc(100% + 8px)', left:0, width:260, zIndex:600,
          background:PHX.surface, border:`1px solid ${PHX.border}`, borderRadius:12,
          boxShadow:PHX.shadowXL, overflow:'hidden', animation:'phx-shell-in 0.15s ease',
        }}>
          {/* Project list */}
          <div style={{ maxHeight:200, overflowY:'auto' }}>
            {arqState.projects.map(p => (
              <button key={p.id} onClick={() => { arqState.selectProject(p.id); setOpen(false) }} style={{
                width:'100%', textAlign:'left', padding:'9px 14px', border:'none',
                background: p.id === arqState.projectId ? 'rgba(124,58,237,0.06)' : 'transparent',
                cursor:'pointer', display:'block', transition:'background 0.12s',
              }}>
                <p style={{ margin:0, fontSize:16, color: p.id === arqState.projectId ? PHX.purple : PHX.text, fontWeight:p.id === arqState.projectId ? 700 : 500 }}>{p.titulo}</p>
                <p style={{ margin:0, fontSize:16, color:PHX.dim }}>{p.tipoObra ?? p.status ?? ''}</p>
              </button>
            ))}
            {arqState.projects.length === 0 && (
              <p style={{ margin:0, padding:'12px 14px', fontSize:16, color:PHX.dim }}>Nenhum projeto ainda</p>
            )}
          </div>
          {/* Workspace do cliente: projetos/pastas do cliente ativo apenas */}
          <div style={{ borderTop:`1px solid ${PHX.border}`, padding:'10px', display:'flex', flexDirection:'column', gap:7 }}>
            {arqState.projectMeta?.clienteNome && (
              <p style={{ margin:0, padding:'0 2px 2px', fontSize:16, color:PHX.dim }}>
                Cliente ativo: <strong style={{ color:PHX.text }}>{arqState.projectMeta.clienteNome}</strong>
              </p>
            )}
            <button
              onClick={() => window.location.assign('/arch/projetos/novo')}
              style={{
                width:'100%', padding:'8px 12px', borderRadius:8, border:'none',
                background:PHX.purple, color:'#fff', cursor:'pointer', fontSize:16, fontWeight:800,
              }}
            >
              ＋ Novo projeto deste cliente
            </button>
            <button
              onClick={() => window.location.assign('/arch/projetos')}
              style={{
                width:'100%', padding:'7px 12px', borderRadius:8, border:`1px solid ${PHX.border}`,
                background:'transparent', color:PHX.textSub, cursor:'pointer', fontSize:16, fontWeight:700,
              }}
            >
              Trocar cliente
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Flow step navigation ────────────────────────────────────────────────────
function FlowNav({
  activeModule, onNavigate,
}: { activeModule:ModuleId; onNavigate:(m:ModuleId)=>void }) {
  const active = getActiveFlowStep(activeModule)
  return <nav className="arq-route" aria-label="Etapas do projeto">
    <select aria-label="Etapa do projeto" value={active?.primary===activeModule ? activeModule : ''}
      onChange={e=>onNavigate(e.target.value as ModuleId)}>
      <option value="" disabled>{active?.label} · Escolher etapa</option>
      {FLOW_STEPS.map((step,i)=><option key={step.id} value={step.primary}>{i+1} · {step.label}</option>)}
    </select>
    {FLOW_STEPS.map((step,i)=><button key={step.id} type="button"
      aria-current={active?.id===step.id?'step':undefined} title={step.sublabel}
      onClick={()=>onNavigate(step.primary)}>
      <span aria-hidden="true">{i+1}</span>{step.label}
    </button>)}
  </nav>
}

// ─── Sub-step tabs (when a flow step has extras) ──────────────────────────────
function SubStepNav({
  activeModule, activeFlow, onNavigate,
}: { activeModule:ModuleId; activeFlow:FlowStep|null; onNavigate:(m:ModuleId)=>void }) {
  if (!activeFlow || (activeFlow.extras.length === 0)) return null

  const aliases: Record<string,ModuleId> = {
    'render-gallery':'real-render-gallery','post-render':'real-render-gallery',
    'spec-catalog':'real-specification','spec-objects':'real-specification',
    'especificacao-produto':'specification',
    'real-budget':'orcamento','orcamento-real':'orcamento','budget-engine':'orcamento',budget:'orcamento',
    client:'cliente','portal-cliente':'cliente','client-portal-approval':'cliente',
    'proposal-delivery':'cliente','portal-aprovacao':'cliente'
  }
  const current = aliases[activeModule] ?? activeModule
  const allModules = [activeFlow.primary, ...activeFlow.extras].filter(id => !aliases[id])
  // Uma aba por rótulo visível. Se o módulo ativo compartilhar rótulo,
  // manter a aba ativa; os demais destinos continuam acessíveis pelo roteamento.
  const uniqueModules = allModules.filter((id, index) => {
    const label = MODULE_MAP_INTERNAL[id]?.label ?? id
    const group = allModules.filter(item => (MODULE_MAP_INTERNAL[item]?.label ?? item) === label)
    return group.includes(current) ? id === current : id === group[0]
  })
  const icons: Partial<Record<ModuleId, string>> = {
    home:'🏠', projeto:'🏗️', renders:'✨', prompt:'⚡',
    correcoes:'🔄', 'ai-review':'🔍', memoria:'🧠',
    ecosystem:'🌐', knowledge:'🧠', arqhub:'🏛️',
  }

  return (
    <div style={{
      minHeight:36, borderBottom:`1px solid ${PHX.border}`,
      background:PHX.surface, display:'flex', alignItems:'center',
      padding:'0 12px', gap:2, flexShrink:0, overflowX:'auto', maxWidth:'100%',
      scrollbarWidth:'thin',
    }}>
      {uniqueModules.map(id => {
        const isActive = current === id
        const label = MODULE_MAP_INTERNAL[id]?.label ?? id
        const icon  = icons[id] ?? '◦'
        return (
          <button
            type="button"
            key={id}
            aria-current={isActive ? 'page' : undefined}
            className={`phx-sub-step${isActive ? ' active' : ''}`}
            onClick={() => onNavigate(id)}
            style={{
              padding:'8px 12px', borderRadius:6, fontSize:16,
              color: isActive ? '#068669' : PHX.textSub,
              display:'flex', alignItems:'center', gap:5, flexShrink:0,
              whiteSpace:'nowrap', cursor:'pointer', border:0, background:'transparent',
            }}
          >
            <span style={{ fontSize:16 }}>{icon}</span>
            {label}
          </button>
        )
      })}
    </div>
  )
}

// ─── Keyboard shortcuts tooltip ───────────────────────────────────────────────
function ShortcutsToast({ visible }: { visible: boolean }) {
  if (!visible) return null
  return (
    <div style={{
      position:'fixed', bottom:20, right:20, zIndex:800,
      background:PHX.surface, border:`1px solid ${PHX.border}`, borderRadius:14,
      padding:'16px 20px', boxShadow:PHX.shadowXL,
      animation:'phx-shell-in 0.2s ease',
    }}>
      <p style={{ margin:'0 0 10px', fontSize:16, fontWeight:800, color:PHX.purple, letterSpacing:'0.05em' }}>
        ATALHOS DE TECLADO
      </p>
      {[
        ['⌘K',    'Busca rápida'],
        ['G H',   'Início'],
        ['G R',   'Renders'],
        ['G B',   'Biblioteca'],
        ['G S',   'Especificação'],
        ['G P',   'Prompt'],
        ['1–5',   'Trocar fluxo'],
        ['Esc',   'Fechar'],
      ].map(([k, l]) => (
        <div key={k} style={{ display:'flex', gap:12, alignItems:'center', marginBottom:4 }}>
          <kbd style={{
            padding:'2px 7px', borderRadius:5, fontSize:16,
            background:PHX.muted, color:PHX.text, border:`1px solid ${PHX.border}`,
            minWidth:38, textAlign:'center', fontFamily:'monospace',
          }}>{k}</kbd>
          <span style={{ fontSize:16, color:PHX.textSub }}>{l}</span>
        </div>
      ))}
    </div>
  )
}

// ─── Status badge ─────────────────────────────────────────────────────────────
function StatusBadge({ arqState }: { arqState: ArqProjectState }) {
  const { saving, saveError, loadError, isInitializing } = useWorkspaceProject()
  const failed = saveError || loadError || arqState.error
  const label = failed ? 'Sincronização pendente'
    : saving || arqState.saving ? 'Salvando…'
    : isInitializing || arqState.loading ? 'Carregando…'
    : arqState.projectId ? 'Projeto aberto' : ''
  return label ? <span role="status" style={{ fontSize:16, color:failed ? '#be123c' : PHX.text, fontWeight:600 }}>{label}</span> : null
}

// ─── Main export ──────────────────────────────────────────────────────────────
export default function ArqWorkspace() {
  const [activeModule,     setActiveModuleRaw]  = useState<ModuleId>(() => {
    if (typeof window !== 'undefined') {
      if (window.location.pathname === '/arch/render') return 'render-gallery'
      const params = new URLSearchParams(window.location.search)
      const requestedModule = params.get('module') as ModuleId | null
      if (String(requestedModule) === "integracoes") return "integration"
      if (requestedModule && Object.prototype.hasOwnProperty.call(MODULE_MAP_INTERNAL,requestedModule)) return requestedModule
    }
    return 'home'
  })
  const state = useArqProject()
  const arqState: ArqProjectState = { ...state, selectProject: async id => {
    if (state.saving) return false
    if (id === state.projectId && !state.loading) return true
    if (id !== state.projectId && !window.dispatchEvent(new Event('arqdor:before-leave', {cancelable:true}))) return false
    return state.selectProject(id)
  } }
  const source = useMemo(() => arqState.getProjectContext(), [
    arqState.projectId, arqState.projectMeta, arqState.objects, arqState.materials,
  ])
  return (
    <ArqdorThemeProvider>
      <WorkspaceProvider key={arqState.projectId} source={source}>
        <WorkspaceInner arqState={arqState} activeModule={activeModule} setActiveModuleRaw={setActiveModuleRaw} />
      </WorkspaceProvider>
    </ArqdorThemeProvider>
  )
}

// ─── WorkspaceInner ───────────────────────────────────────────────────────────
function WorkspaceInner({ arqState, activeModule, setActiveModuleRaw }: { arqState: ArqProjectState; activeModule: ModuleId; setActiveModuleRaw: (m: ModuleId) => void }) {
  const [copilotCollapsed, setCopilotCollapsed] = useState(true)   // starts collapsed
  const [paletteOpen,      setPaletteOpen]      = useState(false)
  const [shortcutsVisible, setShortcutsVisible] = useState(false)
  const [showRenderProgress, setShowRenderProgress] = useState(false)



  const setActiveModule = useCallback((m: ModuleId) => {
    if (!window.dispatchEvent(new Event('arqdor:before-leave', {cancelable:true}))) return
    if (String(m) === 'crm') { window.location.assign('/leads'); return }
    const target = String(m) === 'integracoes' ? 'integration' : String(m) === 'dashboard' ? 'executive' : m
    setActiveModuleRaw(Object.prototype.hasOwnProperty.call(MODULE_MAP_INTERNAL, target) ? target : 'home')
  }, [])

  // AIE score
  const { projectCtx, saveError, loadError } = useWorkspaceProject()
  const workspaceSaveError = saveError || loadError
  const aieResult    = useMemo(() => runAIE(projectCtx), [projectCtx])
  const overallScore = aieResult.scores.overall
  const badgeColor   = scoreColor(overallScore)

  // arqdor:navigate — permite módulos filhos navegarem sem prop drilling
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ module: string }>).detail
      if (detail?.module) setActiveModule(detail.module as ModuleId)
    }
    window.addEventListener('arqdor:navigate', handler)
    return () => window.removeEventListener('arqdor:navigate', handler)
  }, [])

  // ─── Keyboard shortcuts ───────────────────────────────────────────────────
  useEffect(() => {
    let pendingG = false
    let gTimer: ReturnType<typeof setTimeout>

    const handler = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName
      const editing = tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement).isContentEditable

      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault(); setPaletteOpen(p => !p); return
      }
      if (e.key === 'Escape') { setPaletteOpen(false); setShortcutsVisible(false); return }
      if (e.key === '?' && !editing && !e.ctrlKey) { setShortcutsVisible(p => !p); return }
      if (editing) return

      // 1–7 → seven approved environments (mapped to primary modules)
      if (['1','2','3','4','5','6','7'].includes(e.key) && !e.ctrlKey && !e.metaKey) {
        const step = FLOW_STEPS[parseInt(e.key) - 1]
        if (step) setActiveModule(step.primary)
        return
      }

      // G prefix
      if (e.key === 'g') {
        pendingG = true
        clearTimeout(gTimer)
        gTimer = setTimeout(() => { pendingG = false }, 1500)
        return
      }
      if (pendingG && !e.ctrlKey) {
        pendingG = false
        clearTimeout(gTimer)
        const map: Partial<Record<string, ModuleId>> = {
          h:'home', r:'renders', b:'biblioteca', p:'prompt',
          s:'especificacao', d:'cliente', c:'projeto',
        }
        const target = map[e.key]
        if (target) setActiveModule(target)
      }
    }

    document.addEventListener('keydown', handler)
    return () => { document.removeEventListener('keydown', handler); clearTimeout(gTimer) }
  }, [setActiveModule])

  const activeFlow = getActiveFlowStep(activeModule)

  // ─── Render ───────────────────────────────────────────────────────────────
  return (
    <ArqProjectContext.Provider value={arqState}>
      <div style={{
        height:'100vh', display:'flex', flexDirection:'column',
        background:PHX.bg, fontFamily:'Inter,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
        overflow:'hidden', color:PHX.text,
      }}>
        <style>{CSS}</style>
        <ArqdorDraftRecoveryPanel />
        {workspaceSaveError && (
          <div role="alert" style={{ flexShrink:0, padding:'8px 14px', background:'#7f1d1d', color:'#fee2e2', fontSize:16, fontWeight:700 }}>
            {workspaceSaveError}
          </div>
        )}
        {arqState.error && (
          <div role="alert" style={{
            flexShrink:0, padding:'8px 14px', background:'#7f1d1d', color:'#fee2e2',
            fontSize:16, fontWeight:700, borderBottom:'1px solid #991b1b'
          }}>
            Falha de sincronização: {arqState.error}. As alterações locais só devem ser consideradas salvas após a sincronização voltar ao normal.
          </div>
        )}

        {activeModule !== 'home' && <>
        {/* ════════════════════════════════════════════════════════════
            TOP BAR — Chrome Premium
            Branco puro, shadow sutil, ✨ CTA sempre visível.
            ════════════════════════════════════════════════════════════ */}
        <div className="arq-top" style={{
          height:58, flexShrink:0, display:'flex', alignItems:'center',
          background:PHX.sidebar, borderBottom:`1px solid ${PHX.border}`,
          boxShadow:PHX.shadow, gap:0, zIndex:200, position:'relative',
        }}>

          {/* Marca oficial ARQDOR: sem SVG recriado nem duplicação de logotipo. */}
          <div style={{ width:72, flexShrink:0, display:'flex', alignItems:'center', padding:'0 10px', borderRight:`1px solid ${PHX.border}`, height:'100%' }}>
            <img
              src="/brand/arqdor-logo.png"
              alt="ARQDOR"
              width={34}
              height={34}
              decoding="async"
              style={{ display:'block', width:34, height:34, objectFit:'contain', flexShrink:0 }}
            />
          </div>

          {/* Project selector */}
          <div style={{ padding:'0 12px', borderRight:`1px solid ${PHX.border}`, height:'100%', display:'flex', alignItems:'center' }}>
            <ProjectSelectorBar arqState={arqState} />
          </div>

          <div className="arq-controls" style={{ display:'flex', gap:8, alignItems:'center', padding:'0 14px', borderLeft:`1px solid ${PHX.border}`, height:'100%', flexShrink:0 }}>
            {/* Voltar / avançar — mesma navegação global do shell do app */}
            <HistoryNav compact />
            {/* Status */}
            <StatusBadge arqState={arqState} />

            {/* AIE score — subtle */}
            <span style={{
              fontSize:16, padding:'3px 8px', borderRadius:20, fontWeight:700,
              background:`${badgeColor}0f`, color:badgeColor, flexShrink:0,
            }}>
              {overallScore}
            </span>

            {/* Theme toggle */}
            <ArqdorThemeToggle compact />

            {/* ⌘K search */}
            <button
              className="phx-btn"
              onClick={() => setPaletteOpen(true)}
              style={{
                display:'flex', alignItems:'center', gap:6, padding:'5px 11px',
                border:`1px solid ${PHX.border}`, borderRadius:8,
                background:PHX.surface, cursor:'pointer', color:PHX.textSub,
              }}
            >
              <span style={{ fontSize:16 }}>🔍</span>
              <span style={{ fontSize:16 }}>Buscar</span>
              <kbd style={{ fontSize:16, padding:'1px 5px', borderRadius:4, background:PHX.muted, color:PHX.dim, border:`1px solid ${PHX.border}`, fontFamily:'monospace' }}>⌘K</kbd>
            </button>

            {/* Vendi contextual toggle */}
            <button
              onClick={() => setCopilotCollapsed(p => !p)}
              title={copilotCollapsed ? 'Abrir Vendi — ajuda contextual desta tela' : 'Recolher Vendi'}
              style={{
                padding:'5px 11px', borderRadius:8,
                border:`1px solid ${copilotCollapsed ? PHX.border : PHX.purple}`,
                background:copilotCollapsed ? PHX.surface : `rgba(124,58,237,0.08)`,
                color:copilotCollapsed ? PHX.textSub : PHX.purple,
                cursor:'pointer', fontSize:16, fontWeight:600,
                display:'flex', alignItems:'center', gap:5, flexShrink:0,
                transition:'all 0.15s ease',
              }}
            >
              {copilotCollapsed ? 'Vendi' : 'Vendi ▸'}
            </button>

            {/* Shortcuts hint */}
            <button
              onClick={() => setShortcutsVisible(p => !p)}
              style={{ background:'none', border:'none', cursor:'pointer', color:PHX.dim, fontSize:16, padding:'4px' }}
            >?</button>
          </div>
        </div>

        {/* ── MODULE SUB-STEPS (when step has extras) ── */}
        <FlowNav activeModule={activeModule} onNavigate={setActiveModule} />
        <SubStepNav activeModule={activeModule} activeFlow={activeFlow} onNavigate={setActiveModule} />
        </>}

        {/* ══════════════════════════════════════════════════════════
            BODY ROW — content area + copilot sidebar side by side
            ══════════════════════════════════════════════════════════ */}
        <div style={{ flex:1, overflow:'hidden', display:'flex', flexDirection:'row', minHeight:0 }}>
          {/* ── module content ── */}
          <div style={{ flex:1, overflow:'hidden', position:'relative', minWidth:0, minHeight:0 }}>
            <div key={activeModule} className="phx-module-wrap" style={{ height:'100%', width:'100%', minWidth:0, overflowX:'hidden', overflowY:'auto' }}>
              <Suspense fallback={
                <div style={{
                  height:'100%', display:'flex', alignItems:'center', justifyContent:'center',
                  background:PHX.bg, gap:10, flexDirection:'column',
                }}>
                  <div style={{ width:32, height:32, border:`3px solid ${PHX.border}`, borderTopColor:PHX.purple, borderRadius:'50%', animation:'phx-spin 0.8s linear infinite' }} />
                  <p style={{ margin:0, fontSize:16, color:PHX.dim }}>Carregando…</p>
                </div>
              }>
                {arqState.loading || arqState.projectsLoading
                  ? <p role="status" style={{padding:24}}>Carregando projeto…</p>
                  : renderModule(activeModule, arqState, setActiveModule, () => setCopilotCollapsed(false))}
              </Suspense>
            </div>
          </div>

          {/* ── Vendi contextual sidebar (right, same row as content) ── */}
          {activeModule !== 'home' && activeFlow?.id !== 'entrega' && <ArqCopilot
            collapsed={copilotCollapsed}
            onToggle={() => setCopilotCollapsed(p => !p)}
            nextAction={computeNextAction(arqState, 0)}
          />}
        </div>

        {/* ── COMMAND PALETTE ── */}
        <ArqCommandPalette
          open={paletteOpen}
          onClose={() => setPaletteOpen(false)}
          onNavigate={m => { setActiveModule(m); setPaletteOpen(false) }}
          onSelectProject={id => { arqState.selectProject(id); setPaletteOpen(false) }}
          projects={arqState.projects}
        />

        {/* ── SHORTCUTS TOAST ── */}
        <ShortcutsToast visible={shortcutsVisible} />

        {/* ── RENDER PROGRESS MODAL ── */}
        {showRenderProgress && (
          <RenderProgressModal onClose={() => { setShowRenderProgress(false); setActiveModule('renders') }} />
        )}
      </div>
    </ArqProjectContext.Provider>
  )
}
