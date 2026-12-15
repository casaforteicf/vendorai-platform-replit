import { describe,expect,it } from 'vitest'
import { calculateItemTotals } from './real-budget-engine/budgetUtils'
import { fromPreProjectRoom } from './design-studio/interior-environment'
describe('Arqdor • orçamento e pré-projeto',()=>{
  it.each([[2,300],[1.5,225],[0,0],[-1,0],[NaN,0],[Infinity,0]])('quantidade %s', (quantity,total)=>{
    const values=calculateItemTotals({quantity,materialValue:100,laborValue:50})
    expect(values.total).toBe(total)
  })
  const room={id:'sala',widthM:4,depthM:3,heightM:2.7,thicknessM:0.14}
  it('mantém as paredes e o vínculo sem compartilhar a lista',()=>{
    const draft=fromPreProjectRoom('A',room,'v1')
    expect(draft.walls).toHaveLength(4)
    expect(draft.roomId).toBe('sala')
    const copy=fromPreProjectRoom('A',{id:'sala',walls:draft.walls})
    expect(copy.walls).toEqual(draft.walls)
    expect(copy.walls[0]).not.toBe(draft.walls[0])
  })
  it('rejeita ausência de geometria, parede inválida e projeto divergente',()=>{
    expect(()=>fromPreProjectRoom('A',{id:'x'})).toThrow()
    expect(()=>fromPreProjectRoom('A',{...room,projectId:'B'})).toThrow()
    expect(()=>fromPreProjectRoom('A',{...room,walls:[{id:'x',x1:0,x2:0,y1:0,y2:0,heightM:2,thicknessM:0.1}]})).toThrow()
  })
})
