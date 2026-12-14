// ─── useArqProject ────────────────────────────────────────────────────────────
// Loads/saves the active workspace project to the API.
// Exposes: project, objects, materials + mutators that auto-sync to the server.

import { useState, useEffect, useCallback, useRef } from 'react'
import type { ProjectContext, ProjectObject, ProjectMaterial } from '../engines/aie/aie-types'

const BASE = '/api'

function getToken(): string | null {
  return localStorage.getItem('vendorai_token')
}

function authHeaders(extra: Record<string, string> = {}) {
  const tok = getToken()
  return {
    'Content-Type': 'application/json',
    ...(tok ? { Authorization: `Bearer ${tok}` } : {}),
    ...extra,
  }
}

export interface ArqProjectMeta {
  id:          string
  titulo:      string
  clienteNome: string | null
  status:      string | null
  tipoObra:    string | null
  areaM2:      string | null
  createdAt:   string
  updatedAt:   string
}

export interface ArqProjectState {
  loading:        boolean
  saving:         boolean
  error:          string | null
  projectId:      string | null
  projectMeta:    ArqProjectMeta | null
  objects:        ProjectObject[]
  materials:      ProjectMaterial[]

  // Project list
  projects:       ArqProjectMeta[]
  projectsLoading: boolean

  // Mutators
  createProject:  (titulo: string, tipoObra?: string) => Promise<string>
  selectProject:  (id: string) => Promise<boolean | void>
  saveObjects:    (objects: ProjectObject[]) => Promise<void>
  saveMaterials:  (materials: ProjectMaterial[]) => Promise<void>
  saveAieSnapshot:(ctx: ProjectContext, result: any) => Promise<void>
  getProjectContext: () => ProjectContext | null
}

export function useArqProject(): ArqProjectState {
  const [loading,         setLoading]        = useState(false)
  const [saving,          setSaving]         = useState(false)
  const [error,            setError]          = useState<string | null>(null)
  const [projectId,       setProjectId]      = useState<string | null>(null)
  const [projectMeta,     setProjectMeta]    = useState<ArqProjectMeta | null>(null)
  const [objects,         setObjects]        = useState<ProjectObject[]>([])
  const [materials,       setMaterials]      = useState<ProjectMaterial[]>([])
  const [projects,        setProjects]       = useState<ArqProjectMeta[]>([])
  const [projectsLoading, setProjectsLoading] = useState(true)
  const generation = useRef(0)
  const activeId = useRef<string|null>(null)
  // Revisão otimista (xmin) devolvida pela API para evitar sobrescrita silenciosa.
  const revisionRef = useRef<string | null>(null)

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  async function fetchProjects() {
    setProjectsLoading(true)
    setError(null)
    try {
      const res = await fetch(`${BASE}/arq/projects`, { headers: authHeaders() })
      if (res.ok) {
        const data: ArqProjectMeta[] = await res.json()
        setProjects(data)
        return data
      }
      throw new Error('Não foi possível carregar os projetos.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível carregar os projetos.')
    }
    finally { setProjectsLoading(false) }
    return []
  }

  async function loadProject(id: string) {
    const request = ++generation.current
    activeId.current = null
    revisionRef.current = null
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`${BASE}/arq/projects/${id}`, { headers: authHeaders() })
      if (!res.ok) throw new Error('Não foi possível carregar o projeto.')
      const data = await res.json()
      if (request !== generation.current) return false
      if (!id || data?.projeto?.id !== id) throw new Error('Projeto recebido não corresponde à seleção.')
      activeId.current = id
      revisionRef.current = typeof data.revision === 'string' ? data.revision : null
      setProjectMeta(data.projeto as ArqProjectMeta)
      setProjectId(id)
      setObjects(
        (data.objects ?? []).map((o: any): ProjectObject => ({
          id:             o.objectClientId,
          name:           o.name,
          category:       o.category,
          material:       o.material ?? undefined,
          finish:         o.finish ?? undefined,
          color:          o.color ?? undefined,
          dimensions:     o.dimensions ?? undefined,
          position:       o.position ?? undefined,
          visualWeight:   o.visualWeight ?? undefined,
          designIntent:   o.designIntent ?? undefined,
          componentId:    o.componentId ?? undefined,
          manufacturerId: o.manufacturerId ?? undefined,
          locked:         o.locked ?? undefined,
        }))
      )
      setMaterials(
        (data.materials ?? []).map((m: any): ProjectMaterial => ({
          id:            m.materialClientId,
          name:          m.name,
          category:      m.category,
          manufacturer:  m.manufacturer ?? '',
          finish:        m.finish ?? '',
          gloss:         m.gloss ?? 0,
          palette:       m.palette ?? [],
          usedByObjects: m.usedByObjects ?? [],
        }))
      )
      localStorage.setItem('arq_last_project_id', id)
      window.dispatchEvent(new CustomEvent('arqdor:project-context', { detail: { projectId: id } }))
      return true
    } catch (err) {
      if (request !== generation.current) return false
      activeId.current = null
      revisionRef.current = null
      setProjectId(null)
      setProjectMeta(null)
      setObjects([])
      setMaterials([])
      setError(err instanceof Error ? err.message : 'Não foi possível carregar o projeto.')
      return false
    }
    finally { if (request === generation.current) setLoading(false) }
  }

  useEffect(() => {
    const stored = localStorage.getItem('arq_last_project_id')
    const requestedProjectId = new URLSearchParams(window.location.search).get('project_id')?.trim() || null
    const initial = generation.current
    fetchProjects().then(list => {
      if (generation.current !== initial) return
      const target = requestedProjectId || stored
      if (target && list.some(p => p.id === target)) void loadProject(target)
      else if (requestedProjectId) setError('Projeto solicitado indisponível. Selecione outro projeto.')
    })
    return () => { generation.current++; activeId.current = null }
  }, [])

  async function createProject(titulo: string, tipoObra?: string): Promise<string> {
    const res = await fetch(`${BASE}/arq/projects`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ titulo, tipoObra }),
    })
    if (!res.ok) throw new Error('Erro ao criar projeto')
    const projeto = await res.json()
    const newProj: ArqProjectMeta = projeto
    setProjects(prev => [newProj, ...prev])
    if (!await loadProject(newProj.id)) throw new Error('Projeto criado. Reabra pela lista.')
    return newProj.id
  }

  async function selectProject(id: string) {
    return loadProject(id)
  }

  async function saveObjects(objs: ProjectObject[]) {
    if (!projectId || activeId.current !== projectId) return
    const request = generation.current
    setSaving(true)
    setError(null)
    try {
      const response = await fetch(`${BASE}/arq/projects/${projectId}/objects`, {
        method: 'PUT',
        headers: authHeaders(revisionRef.current ? { 'If-Match': `W/"${revisionRef.current}"` } : {}),
        body: JSON.stringify(objs.map(o => ({
          objectClientId:  o.id,
          name:            o.name,
          category:        o.category,
          material:        o.material,
          finish:          o.finish,
          color:           o.color,
          dimensions:      o.dimensions,
          position:        o.position,
          visualWeight:    o.visualWeight,
          designIntent:    o.designIntent,
          componentId:     o.componentId,
          manufacturerId:  o.manufacturerId,
          locked:          o.locked,
        }))),
      })
      if (response.status === 409) {
        throw new Error('O projeto foi alterado em outra sessão. Recarregue antes de salvar novamente.')
      }
      if (!response.ok) throw new Error('Não foi possível salvar os objetos do projeto.')
      if (request !== generation.current) return
      revisionRef.current = response.headers.get('X-Project-Revision') ?? revisionRef.current
      setObjects(objs)
    } catch (err) {
      if (request !== generation.current) return
      setError(err instanceof Error ? err.message : 'Não foi possível salvar os objetos do projeto.')
    }
    finally { setSaving(false) }
  }

  async function saveMaterials(mats: ProjectMaterial[]) {
    if (!projectId || activeId.current !== projectId) return
    const request = generation.current
    setSaving(true)
    setError(null)
    try {
      const response = await fetch(`${BASE}/arq/projects/${projectId}/materials`, {
        method: 'PUT',
        headers: authHeaders(revisionRef.current ? { 'If-Match': `W/"${revisionRef.current}"` } : {}),
        body: JSON.stringify(mats.map(m => ({
          materialClientId: m.id,
          name:             m.name,
          category:         m.category,
          manufacturer:     m.manufacturer,
          finish:           m.finish,
          gloss:            m.gloss,
          palette:          m.palette,
          usedByObjects:    m.usedByObjects,
        }))),
      })
      if (response.status === 409) {
        throw new Error('O projeto foi alterado em outra sessão. Recarregue antes de salvar novamente.')
      }
      if (!response.ok) throw new Error('Não foi possível salvar os materiais do projeto.')
      if (request !== generation.current) return
      revisionRef.current = response.headers.get('X-Project-Revision') ?? revisionRef.current
      setMaterials(mats)
    } catch (err) {
      if (request !== generation.current) return
      setError(err instanceof Error ? err.message : 'Não foi possível salvar os materiais do projeto.')
    }
    finally { setSaving(false) }
  }

  async function saveAieSnapshot(ctx: ProjectContext, result: any) {
    if (!projectId || activeId.current !== projectId) return
    const request = generation.current
    try {
      const response = await fetch(`${BASE}/arq/projects/${projectId}/aie-snapshots`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          scores: result.scores,
          fullResult: result,
          projectSnapshot: ctx,
        }),
      })
      if (!response.ok) throw new Error('Não foi possível salvar a análise inteligente do projeto.')
    } catch (err) {
      if (request !== generation.current) return
      setError(err instanceof Error ? err.message : 'Não foi possível salvar a análise inteligente do projeto.')
    }
  }

  function getProjectContext(): ProjectContext | null {
    if (!projectMeta) return null
    return {
      id:       projectMeta.id,
      name:     projectMeta.titulo,
      objects,
      materials,
    }
  }

  return {
    loading,
    saving,
    error,
    projectId,
    projectMeta,
    objects,
    materials,
    projects,
    projectsLoading,
    createProject,
    selectProject,
    saveObjects,
    saveMaterials,
    saveAieSnapshot,
    getProjectContext,
  }
}
