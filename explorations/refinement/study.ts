import { boardStorageKey, createBoardMeta, loadBoards, saveBoards } from '../../src/boards'
import './study.css'

const root = document.documentElement
const study = root.dataset.boardStudy!
const name = root.dataset.studyName!
root.dataset.boardStudyStorage = study
const activeKey = boardStorageKey('board.active-board.v1')

function prepareStudy() {
	const boards = loadBoards()
	if (boards.some((board) => board.id !== 'primary')) return

	const board = createBoardMeta(name)
	board.settings = {
		background: root.dataset.studyPaper ?? '#f6f6f4',
		darkBackground: root.dataset.studyNight ?? '#0f0f10',
		darkMode: Boolean(root.dataset.studyNight),
		gridEnabled: false,
		gridSize: 20,
	}
	saveBoards([board])
	localStorage.setItem(boardStorageKey('board.study.seed'), board.id)
	localStorage.setItem(activeKey, board.id)
}

prepareStudy()
await import('../../src/main')

const feedback = document.createElement('div')
feedback.className = 'study-drop-feedback'
feedback.hidden = true
feedback.setAttribute('role', 'status')
feedback.textContent = 'Drop to add to board'
document.body.append(feedback)

let hideTimer: number | undefined
function hideDropFeedback() {
	window.clearTimeout(hideTimer)
	feedback.hidden = true
}

document.addEventListener('dragover', (event) => {
	const onCanvas = event.target instanceof Element && event.target.closest('.canvas-area')
	if (!onCanvas || !event.dataTransfer?.types.some((type) => type === 'Files' || type === 'text/uri-list')) return
	feedback.hidden = false
	window.clearTimeout(hideTimer)
	hideTimer = window.setTimeout(hideDropFeedback, 240)
})
document.addEventListener('drop', hideDropFeedback, true)
window.addEventListener('blur', hideDropFeedback)
