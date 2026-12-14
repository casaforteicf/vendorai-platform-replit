/** One explicit selection. List order is never a selection signal. */
export function activeProject(state: any) {
  if (!state || state.loading) return null
  const idOf = (p: any) => String(p?.id ?? p?._id ?? p?.projectId ?? '').trim()
  const candidates = [state.projectMeta, state.currentProject, state.selectedProject, state.project]
  const id = 'projectId' in state
    ? String(state.projectId ?? '').trim()
    : idOf(candidates.find(p => idOf(p)))
  if (!id || (state.projectMeta && idOf(state.projectMeta) !== id)) return null
  const list = state.projects ?? state.projetos ?? state.allProjects
  const selected = candidates.find(p => idOf(p) === id)
  const listed = Array.isArray(list) ? list.find(p => idOf(p) === id) : null
  return selected ?? listed ?? null
}
