import { useEffect } from 'react'
import ErrorPage from './error-page.tsx'

// The catch-all route. index.html is served for every path, so without this an unknown URL hit React Router's
// built-in error screen. The robots tag keeps crawlers from indexing the shell under made-up URLs; it uses its own
// attribute because RouteSeo clears the ones it owns on every navigation.
export default function NotFoundPage() {
  useEffect(() => {
    const previousTitle = document.title
    document.title = 'Page not found | NetViz'
    const meta = document.createElement('meta')
    meta.name = 'robots'
    meta.content = 'noindex'
    meta.dataset.notFound = ''
    document.head.appendChild(meta)
    return () => {
      document.title = previousTitle
      meta.remove()
    }
  }, [])
  return <ErrorPage code={404} />
}
