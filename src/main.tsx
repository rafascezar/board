import React from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource-variable/dm-sans/standard.css'
import App from './App.tsx'
import './index.css'
import './whiteboard.css'
import './designSystem.css'
import './explo04/organise.css'
import './explo04/make.css'
import './explo04/review.css'
import './explo04/canvas.css'
import './explo04/app.css'
import { BOARD_NAME } from './version'

document.title = BOARD_NAME

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
	<React.StrictMode>
		<App />
	</React.StrictMode>
)
