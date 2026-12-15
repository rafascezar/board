import React from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource-variable/dm-sans/standard.css'
import App from './App.tsx'
import './index.css'
import './whiteboard.css'
import './designSystem.css'
import { BOARD_NAME } from './version'

document.title = BOARD_NAME

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
	<React.StrictMode>
		<App />
	</React.StrictMode>
)
