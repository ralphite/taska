// What the box writes to here, with the page's data: the project, what the box is in, its role (worked out by the
// model) and its draft's key.

import { useLayout, useServices, useStores, useStoreValue } from '../context'
import { useProjectModel, type ProjectRoute } from '../hooks'
import { boxRole } from '../../model/boxFoot'

export function useBoxHere(route: ProjectRoute) {
  const app = useServices('answers', 'box')
  const stores = useStores('box', 'forms', 'outbox', 'docView')
  const desk = useLayout() === 'desk'
  const m = useProjectModel(route.slug)
  const title = m?.facts.title || route.slug
  const mode = useStoreValue(stores.box, (s) => s.mode)
  const pick = useStoreValue(stores.docView, (s) => s)
  useStoreValue(stores.forms, (s) => s) // what is filled in, and what is on its way, change what waits
  useStoreValue(stores.outbox, (s) => s.list)
  const role = boxRole(m, route, desk, title, mode, pick, (d) => app.answers.docNotSent(route.slug, d))
  const key = app.box.key(role.scope, mode, role.doc)
  return { m, desk, title, mode, pick, role, key }
}
