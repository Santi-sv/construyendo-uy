import React from 'react'
import ReactDOM from 'react-dom/client'
import { Brand } from './components/Icons'
import { loadManagedContent } from './lib/managedContent'
import { applyManagedContent } from './lib/gallery'
import './styles.css'
import './brand.css'
import './motion.css'
import './coverage.css'
import './quote.css'
import './hero-scene.css'
import './quote-preview.css'
import './button-effects.css'
import './iconography.css'
import './next-buttons.css'
import './gradient-buttons.css'
import './contact-options.css'
import './portfolio-explorer.css'
import './payment-panel.css'
import './contact-morph.css'
import './header.css'
import './action-motion.css'
import './project-album.css'

const content = await loadManagedContent() || await loadManagedContent()
if (content) applyManagedContent(content)
const { default: App } = await import('./App')

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {content ? <App /> : <main className="site-unavailable"><Brand /><h1>No pudimos cargar el contenido actualizado.</h1><p>Revisá la conexión y volvé a intentar.</p><button className="button" type="button" onClick={() => location.reload()}>Volver a cargar</button><a href="https://wa.me/59898375863" target="_blank" rel="noopener noreferrer">Contactar por WhatsApp</a></main>}
  </React.StrictMode>,
)
