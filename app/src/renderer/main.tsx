import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { Settings } from './components/Settings'
import './index.css'

const isSettings = window.location.hash === '#settings' || window.location.hash === '#stats'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isSettings ? <Settings /> : <App />}
  </React.StrictMode>
)
