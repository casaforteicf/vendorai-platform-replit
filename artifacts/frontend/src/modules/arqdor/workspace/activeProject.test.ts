import {it,expect} from 'vitest'
import {getProject as read0} from './ai-enterprise/aiEnterpriseUtils'
import {getProject as read1} from './billing-subscription-studio/billingUtils'
import {getProjectId as read2} from './client-portal-approval/portalUtils'
import {getProject as read3} from './integration-automation-studio/integrationUtils'
import {getProject as read4} from './launch-studio/launchUtils'
import {getProject as read5} from './pilot-operations-studio/pilotUtils'
import {getProjectId as read6} from './post-sale-delivery-success/postSaleUtils'
import {getProjectId as read7} from './production-procurement-execution/productionUtils'
import {getProject as read8} from './production-studio/productionUtils'
import {getProjectId as read9} from './real-budget-engine/budgetUtils'
import {getProjectId as read10} from './real-render-gallery/renderGalleryUtils'
import {getProjectId as read11} from './real-specification-catalog/specCatalogUtils'
import {getProject as read12} from './release-candidate/releaseUtils'
import {getProject as read13} from './revenue-operations-studio/revenueUtils'
import {getProject as read14} from './specification-studio/specificationUtils'
import {getProject as read15} from './system-consolidation-studio/consolidationUtils'
import {getProject as read16} from './tenant-admin-provisioning-studio/tenantAdminUtils'
const A={id:'A'}, B={id:'B'}
const readers: Array<(s:any)=>string> = [
  s => read0(s)?.id ?? '',
  s => read1(s)?.id ?? '',
  s => read2(s),
  s => read3(s)?.id ?? '',
  s => read4(s)?.id ?? '',
  s => read5(s)?.id ?? '',
  s => read6(s),
  s => read7(s),
  s => read8(s)?.id ?? '',
  s => read9(s),
  s => read10(s),
  s => read11(s),
  s => read12(s)?.id ?? '',
  s => read13(s)?.id ?? '',
  s => read14(s)?.id ?? '',
  s => read15(s)?.id ?? '',
  s => read16(s)?.id ?? '',
]
readers.forEach((read,i)=>it('isolates active project in selector '+i,()=>{
  const state={projects:[A,B],projectId:'B'}
  expect(read(state)).toBe('B')
  expect(read({...state,projects:[B,A],projectId:'A'})).toBe('A')
  expect(read({...state,projectId:null})).toBe('')
  expect(read({...state,projectMeta:A})).toBe('')
  expect(read({...state,loading:true})).toBe('')
}))
